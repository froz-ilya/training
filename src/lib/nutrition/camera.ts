/**
 * Pure helpers for the barcode scanner's camera (src/lib/nutrition/scanner.ts): where the on-screen
 * guide falls in the video's own pixels, which camera controls a track offers, which back camera to
 * prefer, and how a photo is tried. Nothing here touches the camera, so it's all tested in node.
 */

export interface Size {
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The guide box, as a share of the preview: centred, the same as `.aim` in BarcodeScanner.svelte. */
export const GUIDE = { width: 0.8, height: 0.3 } as const;

/** How much is read around the guide, as a share of its size on each side, for a code at its edge. */
export const GUIDE_MARGIN = 0.1;

/**
 * The part of the video under the guide, in the video's own pixels. The preview fills its box with
 * `object-fit: cover`, so the video is scaled to cover it and cut evenly on the long side. With no
 * size for the preview yet, the guide is taken as a share of the whole video.
 */
export function guideRect(video: Size, view: Size, guide: { width: number; height: number } = GUIDE, margin = GUIDE_MARGIN): Rect | null {
  if (!(video.w > 0 && video.h > 0)) return null;
  // The part of the video that's on screen.
  let shownW = video.w;
  let shownH = video.h;
  if (view.w > 0 && view.h > 0) {
    const scale = Math.max(view.w / video.w, view.h / video.h);
    shownW = Math.min(video.w, view.w / scale);
    shownH = Math.min(video.h, view.h / scale);
  }
  const w = Math.min(video.w, shownW * guide.width * (1 + 2 * margin));
  const h = Math.min(video.h, shownH * guide.height * (1 + 2 * margin));
  const x = (video.w - w) / 2;
  const y = (video.h - h) / 2;
  const rx = Math.max(0, Math.floor(x));
  const ry = Math.max(0, Math.floor(y));
  return {
    x: rx,
    y: ry,
    w: Math.max(1, Math.min(video.w - rx, Math.round(w))),
    h: Math.max(1, Math.min(video.h - ry, Math.round(h))),
  };
}

/**
 * A point on the preview as a share of the video frame (0 to 1 each way), for `pointsOfInterest`.
 * Takes the `object-fit: cover` cut into account. Null when either size is unknown.
 */
export function videoPoint(px: number, py: number, view: Size, video: Size): { x: number; y: number } | null {
  if (!(view.w > 0 && view.h > 0 && video.w > 0 && video.h > 0)) return null;
  const scale = Math.max(view.w / video.w, view.h / video.h);
  const offsetX = (video.w * scale - view.w) / 2;
  const offsetY = (video.h * scale - view.h) / 2;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return { x: clamp((px + offsetX) / (video.w * scale)), y: clamp((py + offsetY) / (video.h * scale)) };
}

/** What `MediaStreamTrack.getCapabilities()` may report for the controls the scanner uses. */
export interface CameraCapabilities {
  zoom?: { min?: number; max?: number; step?: number };
  torch?: boolean | boolean[];
  focusMode?: string[];
}

export interface ZoomControl {
  min: number;
  max: number;
  step: number;
  /** Where the zoom starts: about 2×, so the pack can be held far enough away to be sharp. */
  start: number;
}

export interface CameraControls {
  zoom: ZoomControl | null;
  torch: boolean;
  /** Tap to focus: the mode a tap asks for, and whether the tapped point can be passed. */
  focus: { mode: 'single-shot' | 'continuous'; point: boolean; back: boolean } | null;
}

/** The zoom a preview starts at when the camera offers it. */
export const START_ZOOM = 2;

/** Rounds to the track's zoom step and keeps within its range. */
export function clampZoom(value: number, zoom: Pick<ZoomControl, 'min' | 'max' | 'step'>): number {
  const stepped = zoom.step > 0 ? zoom.min + Math.round((value - zoom.min) / zoom.step) * zoom.step : value;
  const clamped = Math.min(zoom.max, Math.max(zoom.min, stepped));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * The controls a track offers, from what it reports. Anything missing or odd means no control:
 * nothing is assumed. `pointsOfInterest` is a supported constraint, never a capability.
 */
export function cameraControls(caps: CameraCapabilities | null | undefined, pointsOfInterest = false): CameraControls {
  const z = caps?.zoom;
  let zoom: ZoomControl | null = null;
  if (z && Number.isFinite(z.min) && Number.isFinite(z.max) && (z.max as number) > (z.min as number)) {
    const min = z.min as number;
    const max = z.max as number;
    const step = Number.isFinite(z.step) && (z.step as number) > 0 ? (z.step as number) : 0.1;
    const base = { min, max, step };
    zoom = { ...base, start: max >= START_ZOOM && min <= START_ZOOM ? clampZoom(START_ZOOM, base) : min };
  }
  const torch = caps?.torch === true || (Array.isArray(caps?.torch) && caps.torch.includes(true));
  const modes = Array.isArray(caps?.focusMode) ? caps.focusMode : [];
  const continuous = modes.includes('continuous');
  const focus = modes.includes('single-shot')
    ? { mode: 'single-shot' as const, point: pointsOfInterest, back: continuous }
    : continuous && pointsOfInterest
      ? { mode: 'continuous' as const, point: true, back: false }
      : null;
  return { zoom, torch, focus };
}

/** The quick zoom buttons: ×1 and ×2 where the range has them. */
export function zoomPresets(zoom: ZoomControl | null): number[] {
  if (!zoom) return [];
  return [1, 2].filter((z) => z >= zoom.min && z <= zoom.max);
}

/** A back camera's label that names the ultra-wide lens, which can't focus close. */
const ULTRA_WIDE = /ultra|wide[\s-]?angle|\b0[.,]5\s*[x×]|сверхширок/i;
/** A label that names another lens than the main one. */
const OTHER_LENS = /tele|dual|triple|macro|depth|tof|infrared|\bir\b|теле|двойн|тройн/i;
/** A label for a front camera. */
const FRONT = /front|user|vorder|фронт|передн/i;

export function isUltraWide(label: string | undefined | null): boolean {
  return !!label && ULTRA_WIDE.test(label);
}

export interface DeviceLike {
  deviceId: string;
  kind: string;
  label: string;
}

/**
 * When the open camera's label says ultra-wide, another back camera to switch to: one whose label
 * names no particular lens (iPhone's "Back Camera"), else any back camera that isn't ultra-wide.
 * Best effort: with no labels, or no better choice, it's null and the open camera stays.
 */
export function betterBackCamera(devices: readonly DeviceLike[], current: { deviceId?: string; label?: string }): string | null {
  if (!isUltraWide(current.label)) return null;
  const others = devices.filter(
    (d) => d.kind === 'videoinput' && d.deviceId && d.deviceId !== current.deviceId && d.label && !FRONT.test(d.label) && !isUltraWide(d.label),
  );
  const plain = others.find((d) => !OTHER_LENS.test(d.label));
  return (plain ?? others.find((d) => !/tele|теле/i.test(d.label)) ?? null)?.deviceId ?? null;
}

/** One way of reading a photo: a part of it, at most so big, maybe turned a quarter. */
export interface PhotoAttempt {
  crop: Rect;
  /** The longest side it's drawn at. */
  maxSide: number;
  rotate: boolean;
}

/** The longest side a whole photo is read at: large enough for a code, small enough to be quick. */
export const PHOTO_SIDE = 1600;
/** The longest side a crop is read at: a phone photo's own pixels in most cases. */
export const PHOTO_CROP_SIDE = 2400;

/**
 * The ways a photo is tried, in order: the whole picture, its middle (where the code usually is,
 * at more pixels), then both turned a quarter, for a code that stands upright in the picture.
 */
export function photoAttempts(image: Size): PhotoAttempt[] {
  if (!(image.w > 0 && image.h > 0)) return [];
  const centre = (fw: number, fh: number): Rect => {
    const w = Math.max(1, Math.round(image.w * fw));
    const h = Math.max(1, Math.round(image.h * fh));
    return { x: Math.floor((image.w - w) / 2), y: Math.floor((image.h - h) / 2), w, h };
  };
  const whole = { x: 0, y: 0, w: image.w, h: image.h };
  return [
    { crop: whole, maxSide: PHOTO_SIDE, rotate: false },
    { crop: centre(0.7, 0.5), maxSide: PHOTO_CROP_SIDE, rotate: false },
    { crop: whole, maxSide: PHOTO_SIDE, rotate: true },
    { crop: centre(0.5, 0.7), maxSide: PHOTO_CROP_SIDE, rotate: true },
  ];
}

/** The size a crop is drawn at: its own, or smaller to keep the longest side within `maxSide`. */
export function fitSize(crop: Size, maxSide: number): Size {
  const scale = Math.min(1, maxSide / Math.max(crop.w, crop.h));
  return { w: Math.max(1, Math.round(crop.w * scale)), h: Math.max(1, Math.round(crop.h * scale)) };
}

/**
 * Runs one call at a time and keeps only the newest value asked for while one runs: a pinch asks
 * for many zooms, and the camera only needs the last. Each caller gets the result of the run that
 * used its value or a newer one.
 */
export function latestOnly<T, R>(run: (value: T) => Promise<R>): (value: T) => Promise<R> {
  type Job = { value: T; done: ((result: R) => void)[]; failed: ((error: unknown) => void)[] };
  let pending: Job | null = null;
  let busy = false;
  const pump = async () => {
    busy = true;
    while (pending) {
      const job: Job = pending;
      pending = null;
      try {
        const result = await run(job.value);
        for (const done of job.done) done(result);
      } catch (error) {
        for (const failed of job.failed) failed(error);
      }
    }
    busy = false;
  };
  return (value) =>
    new Promise<R>((resolve, reject) => {
      if (pending) {
        pending.value = value;
        pending.done.push(resolve);
        pending.failed.push(reject);
      } else {
        pending = { value, done: [resolve], failed: [reject] };
      }
      if (!busy) void pump();
    });
}

/** Zoom is hidden only after this many refusals in a row: one refused step mid-pinch isn't enough. */
export const ZOOM_FAILURES_TO_HIDE = 3;

/** The count of zoom refusals in a row after a call, and whether the control should now go. */
export function zoomFailures(before: number, ok: boolean): { count: number; hide: boolean } {
  const count = ok ? 0 : before + 1;
  return { count, hide: count >= ZOOM_FAILURES_TO_HIDE };
}
