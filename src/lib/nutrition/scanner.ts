// The ZXing reader's .wasm, served from the app itself (never the package's default CDN). Vite copies
// it into the build with a hashed name; the service worker caches it the first time the scanner opens.
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { barcodeDigits } from './store';
import {
  betterBackCamera,
  cameraControls,
  clampZoom,
  fitSize,
  guideRect,
  latestOnly,
  photoAttempts,
  type CameraCapabilities,
  type CameraControls,
  type Size,
} from './camera';

/**
 * Reading a barcode with the camera (docs/plan-nutrition.md, N3): the browser's own `BarcodeDetector`
 * where it reads product codes, else the `barcode-detector` package, which is the same API over ZXing
 * in WebAssembly. Both the package and its .wasm load only here, and this module itself is loaded only
 * when the user taps the barcode button.
 */

/** Product codes on food packs. */
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

export interface Detector {
  detect(source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap): Promise<{ rawValue: string }[]>;
}

interface DetectorClass {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

/** The browser's own detector, when it reads at least one product code format. */
async function nativeDetector(): Promise<Detector | null> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!Native) return null;
  try {
    const supported = await Native.getSupportedFormats();
    const formats = FORMATS.filter((format) => supported.includes(format));
    return formats.length ? new Native({ formats }) : null;
  } catch {
    return null;
  }
}

/**
 * The one set of overrides, kept for the page's life: ZXing compares them with the last ones and
 * builds its module again when they differ, so a fresh object on each open would reload the .wasm.
 */
const ZXING_OVERRIDES = {
  locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
};

/** The ZXing module getting ready, once per page; dropped after a failure so the next open tries again. */
let zxingReady: Promise<unknown> | null = null;

/** A detector for product codes. Throws when the package or its .wasm can't be loaded. */
export async function makeDetector(): Promise<Detector> {
  const native = await nativeDetector();
  if (native) return native;
  const { BarcodeDetector, prepareZXingModule, purgeZXingModule } = await import('barcode-detector/ponyfill');
  // Loads the .wasm now, from the app, so a failure shows here rather than on the first frame.
  zxingReady ??= prepareZXingModule({ overrides: ZXING_OVERRIDES, fireImmediately: true });
  try {
    await zxingReady;
  } catch (error) {
    zxingReady = null;
    purgeZXingModule();
    throw error;
  }
  return new BarcodeDetector({ formats: FORMATS as never });
}

/** The back camera's video, at a size where a barcode has pixels enough, focusing on its own. */
const CAMERA_VIDEO = {
  facingMode: { ideal: 'environment' },
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  // Not in TypeScript's DOM types yet: an advanced set a browser can't meet is skipped.
  advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
} satisfies MediaTrackConstraints as MediaTrackConstraints;

/** What every browser takes, for one that refuses the size or focus asked for. */
const PLAIN_VIDEO: MediaTrackConstraints = { facingMode: { ideal: 'environment' } };

/** Errors that mean the constraints, not the camera or the permission, were the trouble. */
function constraintsRefused(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'TypeError';
}

/** A live back camera: its stream and the controls its track offers. */
export interface Camera {
  stream: MediaStream;
  controls: CameraControls;
  /**
   * Asks for a zoom; calls made while one runs keep only the newest. Says whether the camera took
   * it and the zoom it's at now (null when it doesn't say).
   */
  setZoom(zoom: number): Promise<{ ok: boolean; zoom: number | null }>;
  /** The zoom the camera is at, when it says. */
  zoomNow(): number | null;
  /** Each call returns false when the camera refused it; the control is then best hidden. */
  setTorch(on: boolean): Promise<boolean>;
  /** Focuses on a point of the frame, as a share of it (0 to 1 each way). */
  focusAt(point: { x: number; y: number } | null): Promise<boolean>;
  /** Stops anything still waiting, such as the return to continuous focus. The tracks are closed apart. */
  dispose(): void;
}

async function getVideo(video: MediaTrackConstraints): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ video, audio: false });
}

/**
 * The back camera, without sound, asked for at a large size with continuous focus; a browser that
 * refuses that gets the plain request. Where the camera's label says it's the ultra-wide lens, which
 * can't focus close, it moves to the main one when the labels show it. Throws when the camera is
 * refused or missing.
 */
export async function openCamera(): Promise<Camera> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
  let constraints = CAMERA_VIDEO;
  let stream: MediaStream;
  try {
    stream = await getVideo(CAMERA_VIDEO);
  } catch (error) {
    if (!constraintsRefused(error)) throw error;
    constraints = PLAIN_VIDEO;
    stream = await getVideo(PLAIN_VIDEO);
  }
  // Set while no camera is open between closing the ultra-wide and opening another.
  let closed = false;
  try {
    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings?.() ?? {};
    const devices = (await navigator.mediaDevices.enumerateDevices?.()) ?? [];
    const better = betterBackCamera(devices, { deviceId: settings.deviceId, label: track?.label });
    if (better) {
      const byId = { ...constraints, facingMode: undefined, deviceId: { exact: better } };
      // A phone opens one camera at a time.
      closeCamera(stream);
      closed = true;
      try {
        stream = await getVideo(byId);
        constraints = byId;
      } catch {
        stream = await getVideo(constraints);
      }
      closed = false;
    }
  } catch (error) {
    // The label check is only a preference: the camera that opened is kept, unless it was closed
    // for the switch and couldn't be opened again.
    if (closed) throw error;
  }
  return liveCamera(stream, constraints);
}

type Advanced = Record<string, unknown>;

function liveCamera(stream: MediaStream, base: MediaTrackConstraints): Camera {
  const track = stream.getVideoTracks()[0];
  let caps: CameraCapabilities | undefined;
  try {
    caps = track?.getCapabilities?.() as CameraCapabilities | undefined;
  } catch {
    caps = undefined;
  }
  let pointsOfInterest = false;
  try {
    pointsOfInterest = !!(navigator.mediaDevices.getSupportedConstraints?.() as Record<string, boolean> | undefined)?.pointsOfInterest;
  } catch {
    pointsOfInterest = false;
  }
  const controls = cameraControls(caps, pointsOfInterest);
  // Every change is applied over the request the stream was opened with, so the size isn't lost.
  // Each control is its own advanced set: one the camera can't meet doesn't drop the others.
  const state: { zoom?: Advanced; torch?: Advanced; focus?: Advanced } = {};
  let disposed = false;
  const apply = async (key: keyof typeof state, value: Advanced | undefined): Promise<boolean> => {
    if (disposed || !track || track.readyState !== 'live') return false;
    const before = state[key];
    state[key] = value;
    const advanced = [state.zoom, state.torch, state.focus, ...(((base as { advanced?: Advanced[] }).advanced) ?? [])].filter(Boolean);
    try {
      await track.applyConstraints({ ...base, advanced } as MediaTrackConstraints);
      return true;
    } catch {
      state[key] = before;
      return false;
    }
  };
  let focusTimer: ReturnType<typeof setTimeout> | undefined;
  const zoomNow = (): number | null => {
    try {
      const zoom = (track?.getSettings?.() as { zoom?: unknown } | undefined)?.zoom;
      return typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : null;
    } catch {
      return null;
    }
  };
  const zoomTo = latestOnly(async (zoom: number) => {
    const ok = await apply('zoom', { zoom });
    return { ok, zoom: zoomNow() ?? (ok ? zoom : null) };
  });
  return {
    stream,
    controls,
    zoomNow,
    setZoom: (zoom) => (controls.zoom ? zoomTo(clampZoom(zoom, controls.zoom)) : Promise.resolve({ ok: false, zoom: null })),
    setTorch: (on) => (controls.torch ? apply('torch', { torch: on }) : Promise.resolve(false)),
    async focusAt(point) {
      const focus = controls.focus;
      if (!focus) return false;
      clearTimeout(focusTimer);
      const at = focus.point && point ? { pointsOfInterest: [point] } : {};
      const ok = await apply('focus', { ...at, focusMode: focus.mode });
      // A single focus holds, so the camera goes back to following the pack afterwards.
      if (ok && focus.mode === 'single-shot' && focus.back) {
        focusTimer = setTimeout(() => void apply('focus', { ...at, focusMode: 'continuous' }), REFOCUS_AFTER_MS);
      }
      return ok;
    },
    dispose() {
      disposed = true;
      clearTimeout(focusTimer);
    },
  };
}

/** How long a tapped focus holds before the camera focuses on its own again. */
const REFOCUS_AFTER_MS = 3000;

/** Stops every track, so the camera light goes off. */
export function closeCamera(stream: MediaStream | null | undefined): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

/** Gives a canvas's memory back at once, rather than when it's collected (iOS caps the total). */
function freeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Reads the part of each frame under the guide, at the video's own pixels, through one canvas kept
 * while the preview runs. `free()` gives the canvas back when it stops.
 */
export function guideReader(): { read: (video: HTMLVideoElement, view: Size) => HTMLCanvasElement | null; free: () => void } {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return {
    read(video, view) {
      const rect = guideRect({ w: video.videoWidth, h: video.videoHeight }, view);
      if (!rect || !context) return null;
      if (canvas.width !== rect.w) canvas.width = rect.w;
      if (canvas.height !== rect.h) canvas.height = rect.h;
      context.drawImage(video, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      return canvas;
    },
    free: () => freeCanvas(canvas),
  };
}

type Picture = ImageBitmap | HTMLImageElement;

async function loadPicture(file: Blob): Promise<{ picture: Picture; size: Size; done: () => void }> {
  if (typeof createImageBitmap === 'function') {
    // Turned the way the camera held it; a browser that doesn't take the option gets the plain call.
    const tries: (() => Promise<ImageBitmap>)[] = [
      () => createImageBitmap(file, { imageOrientation: 'from-image' }),
      () => createImageBitmap(file),
    ];
    for (const make of tries) {
      try {
        const bitmap = await make();
        return { picture: bitmap, size: { w: bitmap.width, h: bitmap.height }, done: () => bitmap.close() };
      } catch {
        // Some browsers can't make a bitmap from every photo: the image element below can.
      }
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { picture: image, size: { w: image.naturalWidth, h: image.naturalHeight }, done: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/**
 * The barcode in a photo, or null when none is found: the whole picture, its middle, then both turned
 * a quarter (`photoAttempts()`). Throws when the photo can't be opened.
 */
export async function readPhoto(detector: Detector, file: Blob): Promise<string | null> {
  const { picture, size, done } = await loadPicture(file);
  const canvas = document.createElement('canvas');
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    for (const attempt of photoAttempts(size)) {
      const { crop, rotate } = attempt;
      const out = fitSize(crop, attempt.maxSide);
      canvas.width = rotate ? out.h : out.w;
      canvas.height = rotate ? out.w : out.h;
      context.setTransform(1, 0, 0, 1, 0, 0);
      if (rotate) {
        context.translate(canvas.width, 0);
        context.rotate(Math.PI / 2);
      }
      context.drawImage(picture, crop.x, crop.y, crop.w, crop.h, 0, 0, out.w, out.h);
      try {
        const codes = await detector.detect(canvas);
        const code = codes.map((c) => barcodeDigits(c.rawValue)).find(Boolean);
        if (code) return code;
      } catch {
        // This way didn't read: the next one may.
      }
    }
    return null;
  } finally {
    freeCanvas(canvas);
    done();
  }
}
