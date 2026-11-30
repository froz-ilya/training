<script lang="ts">
  import { untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { useModal } from '../Sheet.svelte';
  import { dur, MOTION } from '../../lib/motion';
  import { t } from '../../lib/i18n.svelte';
  import { openOverlay } from '../../lib/ui/overlay';
  import { barcodeDigits } from '../../lib/nutrition/store';

  /**
   * The full-screen barcode scanner (docs/plan-nutrition.md, N3). The scanner module, the polyfill and
   * its .wasm load only when it opens. The camera stops as soon as it closes. When the camera is
   * refused or missing, or the scanner doesn't load, it says so and takes the digits typed instead.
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
  const READ_EVERY_MS = 200;

  let phase = $state<'starting' | 'scanning' | 'noCamera' | 'noScanner'>('starting');
  let digits = $state('');
  let video = $state<HTMLVideoElement | null>(null);
  let field = $state<HTMLInputElement | null>(null);
  const typed = $derived(barcodeDigits(digits));
  /** The page is in the background: the camera and the reader stop, and start again on return. */
  let hidden = $state(typeof document !== 'undefined' && document.hidden);
  /** The one line read out as the scanner's state changes. */
  const line = $derived(
    phase === 'starting'
      ? t('lookup.scan.starting')
      : phase === 'scanning'
        ? t('lookup.scan.hint')
        : phase === 'noCamera'
          ? t('lookup.scan.noCamera')
          : t('lookup.scan.noScanner'),
  );

  function close() {
    open = false;
  }

  function found(code: string) {
    open = false;
    onfound(code);
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (typed) found(typed);
  }

  $effect(() => {
    if (!open) return;
    untrack(() => (digits = ''));
    hidden = document.hidden;
    const onvisibility = () => (hidden = document.hidden);
    document.addEventListener('visibilitychange', onvisibility);
    return () => document.removeEventListener('visibilitychange', onvisibility);
  });

  // Starts the camera and the reader each time it opens or the page comes back; everything stops
  // when it closes or the page goes to the background.
  $effect(() => {
    if (!open || hidden) return;
    let alive = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopCamera: (s: MediaStream | null) => void = () => {};
    untrack(() => (phase = 'starting'));

    (async () => {
      let scanner: typeof import('../../lib/nutrition/scanner');
      try {
        scanner = await import('../../lib/nutrition/scanner');
      } catch (error) {
        console.error(error);
        if (alive) phase = 'noScanner';
        return;
      }
      stopCamera = scanner.closeCamera;
      const [camera, detector] = await Promise.allSettled([scanner.openCamera(), scanner.makeDetector()]);
      if (camera.status === 'fulfilled') stream = camera.value;
      if (!alive) return scanner.closeCamera(stream);
      if (camera.status === 'rejected' || detector.status === 'rejected') {
        console.error(camera.status === 'rejected' ? camera.reason : (detector as PromiseRejectedResult).reason);
        scanner.closeCamera(stream);
        stream = null;
        phase = camera.status === 'rejected' ? 'noCamera' : 'noScanner';
        return;
      }
      phase = 'scanning';
      await Promise.resolve();
      if (!alive || !video) return;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay of a muted inline video is allowed; a refusal here just leaves the frame still.
      }
      const read = async () => {
        if (!alive || !video) return;
        if (video.readyState >= 2) {
          try {
            const codes = await detector.value.detect(video);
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
</script>

{#if open}
  <div class="scanner" role="dialog" aria-modal="true" aria-label={t('lookup.scan.title')} tabindex="-1" {@attach modal} transition:fade={{ duration: dur(MOTION.base) }}>
    <div class="top">
      <h2 class="heading">{t('lookup.scan.title')}</h2>
      <button type="button" class="btn btn-ghost cancel" onclick={close}>{t('common.cancel')}</button>
    </div>

    {#if phase === 'starting' || phase === 'scanning'}
      <div class="frame">
        <!-- svelte-ignore a11y_media_has_caption -->
        <video bind:this={video} playsinline muted autoplay class:live={phase === 'scanning'}></video>
        <span class="aim" aria-hidden="true"></span>
      </div>
    {/if}
    <p class="hint" role="status" aria-live="polite">{line}</p>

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
  .hint {
    margin: 0 4px;
    color: var(--muted);
    text-align: center;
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
