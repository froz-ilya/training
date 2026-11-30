import { describe, expect, it } from 'vitest';
import { betterBackCamera, cameraControls, clampZoom, fitSize, guideRect, isUltraWide, latestOnly, photoAttempts, videoPoint, zoomFailures, zoomPresets } from './camera';

describe('guideRect', () => {
  it('maps the guide through object-fit: cover', () => {
    // A 1920×1080 video in a 360×480 portrait box: 810×1080 of it is shown.
    const r = guideRect({ w: 1920, h: 1080 }, { w: 360, h: 480 }, { width: 0.8, height: 0.3 }, 0)!;
    expect(r).toEqual({ x: 636, y: 378, w: 648, h: 324 });
  });

  it('adds the margin and stays inside the video', () => {
    const r = guideRect({ w: 1080, h: 1920 }, { w: 400, h: 300 }, { width: 0.8, height: 0.3 }, 0.1)!;
    // 1080×810 shown; guide 864×243, with a tenth on each side 1036.8×291.6.
    expect(r.w).toBe(1037);
    expect(r.h).toBe(292);
    expect(r.x).toBe(21);
    expect(r.x + r.w).toBeLessThanOrEqual(1080);
    expect(r.y + r.h).toBeLessThanOrEqual(1920);
  });

  it('clamps a margin larger than the video', () => {
    const r = guideRect({ w: 100, h: 100 }, { w: 100, h: 100 }, { width: 1, height: 1 }, 0.5)!;
    expect(r).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });

  it('takes a share of the whole video with no view size, and nothing with no video', () => {
    expect(guideRect({ w: 1000, h: 500 }, { w: 0, h: 0 }, { width: 0.8, height: 0.3 }, 0)).toEqual({ x: 100, y: 175, w: 800, h: 150 });
    expect(guideRect({ w: 0, h: 0 }, { w: 300, h: 300 })).toBeNull();
  });
});

describe('videoPoint', () => {
  it('maps a tap through the cover cut', () => {
    // 1920×1080 in 360×480: scale 4/9, video drawn 853.3 wide, 246.7 cut off on each side.
    expect(videoPoint(180, 240, { w: 360, h: 480 }, { w: 1920, h: 1080 })).toEqual({ x: 0.5, y: 0.5 });
    const left = videoPoint(0, 0, { w: 360, h: 480 }, { w: 1920, h: 1080 })!;
    expect(left.x).toBeCloseTo(246.67 / 853.33, 3);
    expect(left.y).toBe(0);
  });

  it('is null with an unknown size', () => {
    expect(videoPoint(1, 1, { w: 0, h: 0 }, { w: 10, h: 10 })).toBeNull();
  });
});

describe('cameraControls', () => {
  it('offers nothing when nothing is reported', () => {
    expect(cameraControls(undefined)).toEqual({ zoom: null, torch: false, focus: null });
    expect(cameraControls({})).toEqual({ zoom: null, torch: false, focus: null });
  });

  it('starts zoom at 2× when the range has it', () => {
    expect(cameraControls({ zoom: { min: 1, max: 10, step: 0.1 } }).zoom).toEqual({ min: 1, max: 10, step: 0.1, start: 2 });
    expect(cameraControls({ zoom: { min: 1, max: 1.5, step: 0.1 } }).zoom?.start).toBe(1);
  });

  it('drops a zoom with no range and fills a missing step', () => {
    expect(cameraControls({ zoom: { min: 1, max: 1 } }).zoom).toBeNull();
    expect(cameraControls({ zoom: { max: 4 } }).zoom).toBeNull();
    expect(cameraControls({ zoom: { min: 1, max: 4 } }).zoom?.step).toBe(0.1);
  });

  it('reads torch as true or a list with true', () => {
    expect(cameraControls({ torch: true }).torch).toBe(true);
    expect(cameraControls({ torch: [false, true] }).torch).toBe(true);
    expect(cameraControls({ torch: false }).torch).toBe(false);
  });

  it('focuses with single-shot, else continuous at a point', () => {
    expect(cameraControls({ focusMode: ['continuous', 'single-shot'] }, true).focus).toEqual({ mode: 'single-shot', point: true, back: true });
    expect(cameraControls({ focusMode: ['single-shot'] }, false).focus).toEqual({ mode: 'single-shot', point: false, back: false });
    expect(cameraControls({ focusMode: ['continuous'] }, true).focus).toEqual({ mode: 'continuous', point: true, back: false });
    expect(cameraControls({ focusMode: ['continuous'] }, false).focus).toBeNull();
    expect(cameraControls({ focusMode: ['manual'] }, true).focus).toBeNull();
  });
});

describe('zoom', () => {
  it('rounds to the step within the range', () => {
    const z = { min: 1, max: 5, step: 0.5 };
    expect(clampZoom(2.3, z)).toBe(2.5);
    expect(clampZoom(9, z)).toBe(5);
    expect(clampZoom(0.2, z)).toBe(1);
  });

  it('offers ×1 and ×2 only within the range', () => {
    expect(zoomPresets({ min: 1, max: 8, step: 0.1, start: 2 })).toEqual([1, 2]);
    expect(zoomPresets({ min: 1, max: 1.8, step: 0.1, start: 1 })).toEqual([1]);
    expect(zoomPresets(null)).toEqual([]);
  });
});

describe('camera labels', () => {
  const devices = [
    { kind: 'videoinput', deviceId: 'front', label: 'Front Camera' },
    { kind: 'videoinput', deviceId: 'ultra', label: 'Back Ultra Wide Camera' },
    { kind: 'videoinput', deviceId: 'dual', label: 'Back Dual Wide Camera' },
    { kind: 'videoinput', deviceId: 'main', label: 'Back Camera' },
    { kind: 'videoinput', deviceId: 'tele', label: 'Back Telephoto Camera' },
    { kind: 'audioinput', deviceId: 'mic', label: 'iPhone Microphone' },
  ];

  it('knows the ultra-wide lens in the three languages', () => {
    expect(isUltraWide('Back Ultra Wide Camera')).toBe(true);
    expect(isUltraWide('Rückseitige Ultraweitwinkelkamera')).toBe(true);
    expect(isUltraWide('Сверхширокоугольная камера на задней панели')).toBe(true);
    expect(isUltraWide('camera 0.5x, facing back')).toBe(true);
    expect(isUltraWide('Back Camera')).toBe(false);
    expect(isUltraWide('')).toBe(false);
  });

  it('moves from the ultra-wide to the main back camera', () => {
    expect(betterBackCamera(devices, { deviceId: 'ultra', label: 'Back Ultra Wide Camera' })).toBe('main');
  });

  it('keeps any camera that isn’t ultra-wide', () => {
    expect(betterBackCamera(devices, { deviceId: 'main', label: 'Back Camera' })).toBeNull();
    expect(betterBackCamera(devices, { deviceId: 'x', label: '' })).toBeNull();
  });

  it('never breaks on empty labels', () => {
    const blank = devices.map((d) => ({ ...d, label: '' }));
    expect(betterBackCamera(blank, { deviceId: 'ultra', label: 'Back Ultra Wide Camera' })).toBeNull();
    expect(betterBackCamera([], { label: 'Ultra Wide' })).toBeNull();
  });

  it('falls back to a lens other than the telephoto', () => {
    const some = devices.filter((d) => d.deviceId !== 'main');
    expect(betterBackCamera(some, { deviceId: 'ultra', label: 'Back Ultra Wide Camera' })).toBe('dual');
  });
});

describe('photoAttempts', () => {
  it('tries the whole photo, its middle, then both turned', () => {
    const attempts = photoAttempts({ w: 3000, h: 4000 });
    expect(attempts.map((a) => a.rotate)).toEqual([false, false, true, true]);
    expect(attempts[0].crop).toEqual({ x: 0, y: 0, w: 3000, h: 4000 });
    expect(attempts[1].crop).toEqual({ x: 450, y: 1000, w: 2100, h: 2000 });
    expect(attempts[3].crop).toEqual({ x: 750, y: 600, w: 1500, h: 2800 });
    expect(photoAttempts({ w: 0, h: 10 })).toEqual([]);
  });

  it('draws within the longest side asked for, never larger than the crop', () => {
    expect(fitSize({ w: 4000, h: 3000 }, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize({ w: 800, h: 600 }, 1600)).toEqual({ w: 800, h: 600 });
  });
});

describe('latestOnly', () => {
  it('runs one at a time and keeps only the newest value asked for meanwhile', async () => {
    const ran: number[] = [];
    let release: () => void = () => {};
    const run = latestOnly(async (n: number) => {
      ran.push(n);
      if (n === 1) await new Promise<void>((r) => (release = r));
      return n * 10;
    });
    const first = run(1);
    const second = run(2);
    const third = run(3);
    release();
    expect(await first).toBe(10);
    expect(await second).toBe(30);
    expect(await third).toBe(30);
    expect(ran).toEqual([1, 3]);
    expect(await run(4)).toBe(40);
    expect(ran).toEqual([1, 3, 4]);
  });

  it('passes a failure to the callers of that run only', async () => {
    const run = latestOnly(async (n: number) => {
      if (n < 0) throw new Error('no');
      return n;
    });
    await expect(run(-1)).rejects.toThrow('no');
    expect(await run(5)).toBe(5);
  });
});

describe('zoomFailures', () => {
  it('hides zoom only after refusals in a row', () => {
    let count = 0;
    const step = (ok: boolean) => {
      const r = zoomFailures(count, ok);
      count = r.count;
      return r.hide;
    };
    expect(step(false)).toBe(false);
    expect(step(false)).toBe(false);
    expect(step(true)).toBe(false);
    expect(count).toBe(0);
    expect([step(false), step(false), step(false)]).toEqual([false, false, true]);
  });
});
