<script lang="ts">
  import { untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { useModal } from '../Sheet.svelte';
  import Icon from '../Icon.svelte';
  import { dur, MOTION } from '../../lib/motion';
  import { fmtNumber, t } from '../../lib/i18n.svelte';
  import { openOverlay } from '../../lib/ui/overlay';
  import { isIOS } from '../../lib/platform';
  import { barcodeDigits } from '../../lib/nutrition/store';
  import { clampZoom, videoPoint, zoomFailures, zoomPresets, type CameraControls } from '../../lib/nutrition/camera';
  import type { Camera, Detector } from '../../lib/nutrition/scanner';

  /**
   * The full-screen barcode scanner (docs/plan-nutrition.md, N3). The scanner module, the polyfill and
   * its .wasm load only when it opens. Two ways to read a code: a photo from the phone's own camera
   * app (its zoom, focus and lenses), and the live preview, which reads the part under the guide.
   * On iOS the photo comes first and the preview starts only on a tap; elsewhere the preview starts
   * at once. The camera stops as soon as it closes. When neither works, it takes the digits typed.
   */
  let {
    open = $bindable(false),
    onfound,
  }: {
    open?: boolean;
    /** The barcode's digits, read or typed. The scanner has closed by then. */
    onfound: (barcode: string) => void;
  } = $props();

  const uid = $props.id();
  /** How often a frame is read. */
  const READ_EVERY_MS = 120;
  /** Every so many reads takes the whole frame, for a code held outside the guide. */
  const WHOLE_FRAME_EVERY = 5;
  /** A pointer that moves less than this is a tap, which focuses. */
  const TAP_SLOP_PX = 10;
  /** After the window is back from the photo picker with no photo, it was cancelled. */
  const PICKER_CANCEL_MS = 1500;

  const ios = isIOS();

  type Scanner = typeof import('../../lib/nutrition/scanner');

  let phase = $state<'off' | 'starting' | 'scanning' | 'noCamera' | 'noScanner'>('off');
  /** The live preview is wanted: at once off iOS, after a tap on iOS. */
  let liveWanted = $state(false);
  let photo = $state<'idle' | 'reading' | 'notFound' | 'noScanner'>('idle');
  let digits = $state('');
  let video = $state<HTMLVideoElement | null>(null);
  let field = $state<HTMLInputElement | null>(null);
  let picker = $state<HTMLInputElement | null>(null);
  /** The open camera's controls; each goes when the camera refuses it. */
  let controls = $state<CameraControls>({ zoom: null, torch: false, focus: null });
  let zoom = $state(1);
  let torch = $state(false);
  /** Where a tap asked for focus, shown for a moment. */
  let focusMark = $state<{ x: number; y: number; key: number } | null>(null);
  const typed = $derived(barcodeDigits(digits));
  const presets = $derived(zoomPresets(controls.zoom));
  /** The page is in the background: the camera and the reader stop, and start again on return. */
  let hidden = $state(typeof document !== 'undefined' && document.hidden);
  /** The one line read out as the scanner's state changes. */
  const line = $derived(
    photo === 'reading'
      ? t('lookup.scan.reading')
      : photo === 'notFound'
        ? t('lookup.scan.photoNotFound')
        : photo === 'noScanner' || phase === 'noScanner'
          ? t('lookup.scan.noScanner')
          : phase === 'starting'
            ? t('lookup.scan.starting')
            : phase === 'scanning'
              ? controls.zoom
                ? t('lookup.scan.hintZoom')
                : t('lookup.scan.hint')
              : phase === 'noCamera'
                ? t('lookup.scan.noCamera')
                : t('lookup.scan.photoIntro'),
  );

  /** The scanner module and a detector, loaded once each time the scanner opens. */
  let loading: Promise<{ scanner: Scanner; detector: Detector }> | null = null;
  function load() {
    loading ??= (async () => {
      const scanner = await import('../../lib/nutrition/scanner');
      return { scanner, detector: await scanner.makeDetector() };
    })();
    // A failed load is tried again on the next use.
    loading.catch(() => (loading = null));
    return loading;
  }

  /** The live camera while it's open, for the controls. */
  let camera: Camera | null = null;
  /** Stops the live camera at once, while it runs: the photo needs the camera free before it opens. */
  let stopLive: (() => void) | null = null;
  /** Counts each opening, so a photo read from an earlier one is ignored. */
  let session = 0;
  /** The photo picker is open; `resume` says whether the preview ran before it. */
  let picking: { resume: boolean; session: number } | null = null;
  let pickerTimer: ReturnType<typeof setTimeout> | undefined;
  let zoomAsk = 0;
  let zoomFails = 0;

  function close() {
    open = false;
  }

  function found(code: string) {
    if (!open) return;
    open = false;
    onfound(code);
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (typed) found(typed);
  }

  function takePhoto() {
    // The phone's camera app needs the camera, and the preview would freeze or fight it.
    picking = { resume: liveWanted, session };
    liveWanted = false;
    stopLive?.();
    photo = 'idle';
    picker?.click();
  }

  /** The picker closed with no photo: the preview comes back if it ran before. */
  function pickerCancelled() {
    clearTimeout(pickerTimer);
    const was = picking;
    picking = null;
    if (was && was.session === session && was.resume && open) liveWanted = true;
  }

  /** Not every browser sends `cancel`: back in the window with no photo after a moment means one. */
  function pickerMaybeClosed() {
    if (!picking) return;
    clearTimeout(pickerTimer);
    pickerTimer = setTimeout(() => {
      if (picking) pickerCancelled();
    }, PICKER_CANCEL_MS);
  }

  async function onphoto(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    // The same photo can be chosen again.
    input.value = '';
    clearTimeout(pickerTimer);
    if (!file) return pickerCancelled();
    picking = null;
    if (!open) return;
    const mine = session;
    const current = () => open && mine === session;
    liveWanted = false;
    photo = 'reading';
    let parts: Awaited<ReturnType<typeof load>>;
    try {
      parts = await load();
    } catch (error) {
      console.error(error);
      if (current()) photo = 'noScanner';
      return;
    }
    let code: string | null = null;
    try {
      code = await parts.scanner.readPhoto(parts.detector, file);
    } catch (error) {
      console.error(error);
    }
    if (!current()) return;
    if (code) return found(code);
    // The preview was started meanwhile: it has the line, not an old photo.
    photo = liveWanted ? 'idle' : 'notFound';
  }

  function typeDigits() {
    field?.focus();
  }

  function startLive() {
    photo = 'idle';
    liveWanted = true;
  }

  async function setZoom(value: number) {
    const z = controls.zoom;
    const cam = camera;
    if (!z || !cam) return;
    const ask = ++zoomAsk;
    zoom = clampZoom(value, z);
    const result = await cam.setZoom(zoom);
    if (cam !== camera) return;
    const fails = zoomFailures(zoomFails, result.ok);
    zoomFails = fails.count;
    if (fails.hide) {
      controls.zoom = null;
      return;
    }
    // What the camera is at, once nothing newer was asked and no pinch is under way.
    if (ask === zoomAsk && !pinch && result.zoom !== null) zoom = result.zoom;
  }

  async function toggleTorch() {
    if (!camera) return;
    const next = !torch;
    if (await camera.setTorch(next)) torch = next;
    else controls.torch = false;
  }

  // Pinch to zoom and tap to focus, on the preview.
  const pointers = new Map<number, { x: number; y: number; startX: number; startY: number }>();
  let pinch: { distance: number; zoom: number } | null = null;
  /** More than one finger touched during this gesture: no tap to focus at its end. */
  let multi = false;
  let pinchFrame = 0;
  let pendingZoom: number | null = null;
  let markKey = 0;
  let markTimer: ReturnType<typeof setTimeout> | undefined;

  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  function onpointerdown(e: PointerEvent) {
    if (phase !== 'scanning') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    if (pointers.size === 1) multi = false;
    if (pointers.size >= 2) multi = true;
    if (pointers.size === 2 && controls.zoom) pinch = { distance: distance(), zoom };
  }

  function onpointermove(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 2 && pinch && pinch.distance > 0 && controls.zoom) {
      pendingZoom = clampZoom((pinch.zoom * distance()) / pinch.distance, controls.zoom);
      zoom = pendingZoom;
      if (!pinchFrame) {
        pinchFrame = requestAnimationFrame(() => {
          pinchFrame = 0;
          if (pendingZoom !== null) void setZoom(pendingZoom);
          pendingZoom = null;
        });
      }
    }
  }

  function onpointerup(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2 && pinch) {
      pinch = null;
      // The pinch has ended: show what the camera settled on.
      const now = camera?.zoomNow();
      if (now != null && controls.zoom) zoom = now;
    }
    if (!p || multi || e.type !== 'pointerup' || !camera || !controls.focus || !video) return;
    if (Math.hypot(p.x - p.startX, p.y - p.startY) > TAP_SLOP_PX) return;
    const box = video.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const point = videoPoint(x, y, { w: box.width, h: box.height }, { w: video.videoWidth, h: video.videoHeight });
    focusMark = { x, y, key: ++markKey };
    clearTimeout(markTimer);
    markTimer = setTimeout(() => (focusMark = null), 900);
    void camera.focusAt(point).then((ok) => {
      if (!ok) {
        controls.focus = null;
        focusMark = null;
      }
    });
  }

  $effect(() => {
    if (!open) return;
    untrack(() => {
      digits = '';
      photo = 'idle';
      phase = 'off';
      liveWanted = !ios;
      session += 1;
      picking = null;
    });
    hidden = document.hidden;
    // The module and its .wasm start loading now, for the photo as much as the preview.
    load().catch(() => {});
    const onvisibility = () => {
      hidden = document.hidden;
      if (!hidden) pickerMaybeClosed();
    };
    document.addEventListener('visibilitychange', onvisibility);
    window.addEventListener('focus', pickerMaybeClosed);
    return () => {
      document.removeEventListener('visibilitychange', onvisibility);
      window.removeEventListener('focus', pickerMaybeClosed);
      loading = null;
      picking = null;
      clearTimeout(markTimer);
      clearTimeout(pickerTimer);
    };
  });

  // Starts the camera and the reader when the preview is wanted and the page is in front; everything
  // stops when it closes, the preview is put away or the page goes to the background.
  $effect(() => {
    if (!open || hidden || !liveWanted) {
      untrack(() => {
        if (phase === 'starting' || phase === 'scanning') phase = 'off';
      });
      return;
    }
    let alive = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopCamera: (s: MediaStream | null) => void = () => {};
    let reader: { free: () => void } | null = null;
    untrack(() => {
      phase = 'starting';
      controls = { zoom: null, torch: false, focus: null };
      torch = false;
    });

    (async () => {
      let scanner: Scanner;
      try {
        scanner = await import('../../lib/nutrition/scanner');
      } catch (error) {
        console.error(error);
        if (alive) phase = 'noScanner';
        return;
      }
      stopCamera = scanner.closeCamera;
      const [opened, parts] = await Promise.allSettled([scanner.openCamera(), load()]);
      if (opened.status === 'fulfilled') stream = opened.value.stream;
      if (!alive) return scanner.closeCamera(stream);
      if (opened.status === 'rejected' || parts.status === 'rejected') {
        console.error(opened.status === 'rejected' ? opened.reason : (parts as PromiseRejectedResult).reason);
        scanner.closeCamera(stream);
        stream = null;
        phase = opened.status === 'rejected' ? 'noCamera' : 'noScanner';
        return;
      }
      const cam = opened.value;
      const detector = parts.value.detector;
      camera = cam;
      stopLive = () => {
        alive = false;
        clearTimeout(timer);
        cam.dispose();
        scanner.closeCamera(stream);
      };
      controls = cam.controls;
      zoomFails = 0;
      zoom = cam.zoomNow() ?? cam.controls.zoom?.min ?? 1;
      phase = 'scanning';
      await Promise.resolve();
      if (!alive || !video) return;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay of a muted inline video is allowed; a refusal here just leaves the frame still.
      }
      // About 2× to start, so the pack can be held far enough away to be sharp.
      const start = cam.controls.zoom?.start;
      if (alive && start !== undefined && start !== zoom) void setZoom(start);
      const guide = scanner.guideReader();
      reader = guide;
      let reads = 0;
      const read = async () => {
        if (!alive || !video) return;
        if (video.readyState >= 2 && video.videoWidth > 0) {
          try {
            reads += 1;
            const whole = reads % WHOLE_FRAME_EVERY === 0;
            const source = whole ? video : (guide.read(video, { w: video.clientWidth, h: video.clientHeight }) ?? video);
            const codes = await detector.detect(source);
            const code = codes.map((c) => barcodeDigits(c.rawValue)).find(Boolean);
            if (code && alive) return found(code);
          } catch {
            // A frame that can't be read is skipped.
          }
        }
        if (alive) timer = setTimeout(read, READ_EVERY_MS);
      };
      void read();
    })();

    return () => {
      alive = false;
      clearTimeout(timer);
      cancelAnimationFrame(pinchFrame);
      pinchFrame = 0;
      pointers.clear();
      pinch = null;
      camera?.dispose();
      camera = null;
      stopLive = null;
      reader?.free();
      stopCamera(stream);
      if (video) video.srcObject = null;
    };
  });

  $effect(() => {
    if ((phase === 'noCamera' || phase === 'noScanner') && field) field.focus();
  });

  // System back closes the scanner, not the sheet under it.
  $effect(() => {
    if (!open) return;
    const overlay = openOverlay(close);
    return () => overlay.release();
  });

  $effect(() => {
    if (!open) return;
    const onkey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onkey, true);
    return () => window.removeEventListener('keydown', onkey, true);
  });

  const modal = useModal(() => open);
  const live = $derived(phase === 'starting' || phase === 'scanning');
</script>

{#snippet photoAction(primary: boolean)}
  <button
    type="button"
    class="btn btn-block"
    class:btn-primary={primary}
    class:btn-lg={primary}
    disabled={photo === 'reading'}
    onclick={takePhoto}
  >
    <Icon name="camera" />
    <span>{t('lookup.scan.photo')}</span>
  </button>
{/snippet}

{#if open}
  <div class="scanner" role="dialog" aria-modal="true" aria-label={t('lookup.scan.title')} tabindex="-1" {@attach modal} transition:fade={{ duration: dur(MOTION.base) }}>
    <div class="top">
      <h2 class="heading">{t('lookup.scan.title')}</h2>
      <button type="button" class="btn btn-ghost cancel" onclick={close}>{t('common.cancel')}</button>
    </div>

    <input
      bind:this={picker}
      class="picker"
      type="file"
      accept="image/*"
      capture="environment"
      tabindex="-1"
      aria-hidden="true"
      onchange={onphoto}
      oncancel={pickerCancelled}
    />

    {#if ios}
      {@render photoAction(true)}
    {/if}

    {#if live}
      <div class="frame">
        <!-- svelte-ignore a11y_media_has_caption -->
        <video bind:this={video} playsinline muted autoplay class:live={phase === 'scanning'}></video>
        <!-- Pinch zooms and a tap focuses; the buttons below do the same without gestures. -->
        <div
          class="touch"
          aria-hidden="true"
          onpointerdown={onpointerdown}
          onpointermove={onpointermove}
          onpointerup={onpointerup}
          onpointercancel={onpointerup}
        ></div>
        <span class="aim" aria-hidden="true"></span>
        {#if focusMark}
          {#key focusMark.key}
            <span class="focus" style="left: {focusMark.x}px; top: {focusMark.y}px" aria-hidden="true" transition:fade={{ duration: dur(MOTION.fast) }}></span>
          {/key}
        {/if}
        {#if phase === 'scanning' && controls.torch}
          <button type="button" class="tool torch" aria-label={t('lookup.scan.torch')} aria-pressed={torch} onclick={toggleTorch}>
            <Icon name="flash" filled={torch} />
          </button>
        {/if}
        {#if phase === 'scanning' && controls.zoom}
          {@const z = controls.zoom}
          <div class="zoom">
            {#each presets as preset (preset)}
              <button
                type="button"
                class="tool level"
                aria-label={t('lookup.scan.zoomTo', { n: fmtNumber(preset) })}
                aria-pressed={Math.abs(zoom - preset) < z.step / 2 + 0.001}
                onclick={() => setZoom(preset)}
              >
                {t('lookup.scan.zoomLevel', { n: fmtNumber(preset) })}
              </button>
            {/each}
            <input
              class="slider"
              type="range"
              min={z.min}
              max={z.max}
              step={z.step}
              value={zoom}
              aria-label={t('lookup.scan.zoom')}
              aria-valuetext={t('lookup.scan.zoomLevel', { n: fmtNumber(Math.round(zoom * 10) / 10) })}
              oninput={(e) => setZoom(Number((e.currentTarget as HTMLInputElement).value))}
            />
          </div>
        {/if}
      </div>
    {/if}

    <p class="hint" role="status" aria-live="polite">{line}</p>

    {#if photo === 'notFound'}
      <div class="again">
        <button type="button" class="btn" onclick={takePhoto}>{t('lookup.scan.retry')}</button>
        <button type="button" class="btn btn-ghost" onclick={typeDigits}>{t('lookup.scan.typeDigits')}</button>
      </div>
    {/if}

    {#if !live && phase !== 'noCamera' && phase !== 'noScanner' && photo !== 'noScanner' && photo !== 'reading'}
      <button type="button" class="btn btn-block" onclick={startLive}>{t('lookup.scan.live')}</button>
    {/if}

    {#if !ios}
      {@render photoAction(false)}
    {/if}

    <form class="digits" onsubmit={submit}>
      <div class="field grow">
        <label class="label" for="{uid}-digits">{t('lookup.scan.digits')}</label>
        <input id="{uid}-digits" class="input" type="text" inputmode="numeric" autocomplete="off" bind:this={field} bind:value={digits} />
      </div>
      <button class="btn btn-primary" type="submit" disabled={!typed}>{t('lookup.scan.find')}</button>
    </form>
  </div>
{/if}

<style>
  .scanner {
    position: fixed;
    inset: 0;
    z-index: 85;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: calc(var(--safe-top) + 12px) 16px calc(var(--safe-bottom) + 16px);
    background: var(--bg);
    outline: none;
    overflow-y: auto;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .heading {
    flex: 1;
    min-width: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 800;
  }
  .cancel {
    min-height: 40px;
  }
  .picker {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
  .frame {
    position: relative;
    flex: 1;
    min-height: 200px;
    max-height: 60vh;
    border-radius: var(--radius-lg);
    overflow: hidden;
    background: #000;
  }
  video {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
  }
  video.live {
    opacity: 1;
  }
  /* One finger still scrolls the scanner; two pinch, handled here. */
  .touch {
    position: absolute;
    inset: 0;
    touch-action: pan-y;
  }
  /* The same box as GUIDE in src/lib/nutrition/camera.ts. */
  .aim {
    position: absolute;
    left: 10%;
    right: 10%;
    top: 50%;
    height: 30%;
    transform: translateY(-50%);
    border: 2px solid rgb(255 255 255 / 0.8);
    border-radius: 12px;
    pointer-events: none;
  }
  .focus {
    position: absolute;
    width: 64px;
    height: 64px;
    margin: -32px 0 0 -32px;
    border: 2px solid rgb(255 214 10 / 0.95);
    border-radius: 10px;
    pointer-events: none;
  }
  .tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    height: 44px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: rgb(0 0 0 / 0.55);
    color: #fff;
    font-weight: 700;
    cursor: pointer;
  }
  .tool[aria-pressed='true'] {
    background: rgb(255 255 255 / 0.9);
    color: #000;
  }
  .torch {
    position: absolute;
    top: 10px;
    right: 10px;
  }
  .zoom {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 10px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .slider {
    flex: 1;
    min-width: 0;
    height: 44px;
    accent-color: #fff;
  }
  .hint {
    margin: 0 4px;
    color: var(--muted);
    text-align: center;
  }
  .again {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
  }
  .digits {
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
</style>
