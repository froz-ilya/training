// The ZXing reader's .wasm, served from the app itself (never the package's default CDN). Vite copies
// it into the build with a hashed name; the service worker caches it the first time the scanner opens.
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

/**
 * Reading a barcode with the camera (docs/plan-nutrition.md, N3): the browser's own `BarcodeDetector`
 * where it reads product codes, else the `barcode-detector` package, which is the same API over ZXing
 * in WebAssembly. Both the package and its .wasm load only here, and this module itself is loaded only
 * when the user taps the barcode button.
 */

/** Product codes on food packs. */
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

export interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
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

/** The back camera, without sound. Throws when it's refused or missing. */
export function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error('no camera'));
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
}

/** Stops every track, so the camera light goes off. */
export function closeCamera(stream: MediaStream | null | undefined): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
}
