import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/schema';
import type { Food } from '../types';
import {
  byBarcode,
  foodFromProduct,
  LOOKUP_TIMEOUT_MS,
  OFF_CREDIT,
  PRODUCT_FIELDS,
  PRODUCT_URL,
  savedFields,
  search,
  SEARCH_URL,
  type LookupOptions,
} from './lookup';
import { barcodeDigits, barcodeForms, foodByBarcode, saveFood, saveOnlineFood } from './store';

// Invented products and barcodes.
const CODE = '4000000000017';
const product = {
  product_name: 'Skyr Natur',
  product_name_de: 'Skyr natur',
  product_name_ru: 'Скир натуральный',
  brands: 'Hofgut, Andere Marke',
  nutriments: { proteins_100g: 11.04, energy_100g: 260 },
  serving_quantity: '150',
};

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function options(fetcher: typeof fetch, change: Partial<LookupOptions> = {}): LookupOptions {
  return { enabled: true, lang: 'de', fetch: fetcher, online: () => true, local: async () => undefined, ...change };
}

const fetchReturning = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => answer(status, body));

describe('reading a product', () => {
  it('maps a product to a food, named in the interface language', () => {
    expect(foodFromProduct(product, 'de', CODE)).toEqual({
      name: 'Skyr natur',
      brand: 'Hofgut',
      proteinPer100: 11,
      portionG: 150,
      barcode: CODE,
    });
    expect(foodFromProduct(product, 'en', CODE)?.name).toBe('Skyr Natur');
    expect(foodFromProduct(product, 'ru', CODE)?.name).toBe('Скир натуральный');
  });

  it('leaves out protein and portions it cannot trust', () => {
    const odd = { product_name: 'X', nutriments: { proteins_100g: 140 }, serving_quantity: 0 };
    expect(foodFromProduct(odd, 'en')).toEqual({ name: 'X' });
    expect(foodFromProduct({ brands: '' }, 'en')).toBeNull();
  });

  it('saves with its barcode and the credit', () => {
    const food = foodFromProduct(product, 'de', CODE) as Parameters<typeof savedFields>[0];
    expect(savedFields(food)).toEqual({ name: 'Skyr natur (Hofgut)', proteinPer100: 11, portionG: 150, barcode: CODE, credit: OFF_CREDIT });
  });
});

describe('byBarcode', () => {
  it('finds a product', async () => {
    const fetcher = fetchReturning(200, { status: 1, product });
    const result = await byBarcode(CODE, options(fetcher));
    expect(result).toEqual({ kind: 'found', food: { name: 'Skyr natur', brand: 'Hofgut', proteinPer100: 11, portionG: 150, barcode: CODE } });
  });

  it('asks for the barcode and the fixed fields only, with no credentials or referrer', async () => {
    const fetcher = fetchReturning(200, { status: 1, product });
    await byBarcode(CODE, options(fetcher));
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(`${PRODUCT_URL}${CODE}?fields=${PRODUCT_FIELDS}`);
    const parsed = new URL(String(url));
    expect(parsed.origin + parsed.pathname).toBe(PRODUCT_URL + CODE);
    expect([...parsed.searchParams.keys()]).toEqual(['fields']);
    expect(init?.headers).toBeUndefined();
    expect(init?.credentials).toBe('omit');
    expect(init?.referrerPolicy).toBe('no-referrer');
  });

  it('says when a product has no protein value', async () => {
    const result = await byBarcode(CODE, options(fetchReturning(200, { status: 1, product: { product_name: 'Cola' } })));
    expect(result).toEqual({ kind: 'noProtein', food: { name: 'Cola', barcode: CODE } });
  });

  it('reads a 404 and an empty answer as not found', async () => {
    expect(await byBarcode(CODE, options(fetchReturning(404, { status: 0, status_verbose: 'product not found' })))).toEqual({ kind: 'error', reason: 'notFound' });
    expect(await byBarcode(CODE, options(fetchReturning(200, { status: 0 })))).toEqual({ kind: 'error', reason: 'notFound' });
  });

  it('reads a 503 as busy, once, with no retry', async () => {
    const fetcher = fetchReturning(503, {});
    expect(await byBarcode(CODE, options(fetcher))).toEqual({ kind: 'error', reason: 'busy' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reads other errors and broken answers as failed', async () => {
    expect(await byBarcode(CODE, options(fetchReturning(500, {})))).toEqual({ kind: 'error', reason: 'failed' });
    const broken = vi.fn<typeof fetch>(async () => new Response('<html>', { status: 200 }));
    expect(await byBarcode(CODE, options(broken))).toEqual({ kind: 'error', reason: 'failed' });
  });

  it('makes no request while offline', async () => {
    const fetcher = fetchReturning(200, { status: 1, product });
    expect(await byBarcode(CODE, options(fetcher, { online: () => false }))).toEqual({ kind: 'error', reason: 'offline' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reads a network error while the connection drops as offline', async () => {
    let up = true;
    const fetcher = vi.fn<typeof fetch>(async () => {
      up = false;
      throw new TypeError('Failed to fetch');
    });
    expect(await byBarcode(CODE, options(fetcher, { online: () => up }))).toEqual({ kind: 'error', reason: 'offline' });
  });

  it('makes no request while the lookup is off', async () => {
    const fetcher = fetchReturning(200, { status: 1, product });
    expect(await byBarcode(CODE, options(fetcher, { enabled: false }))).toEqual({ kind: 'error', reason: 'off' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('makes no request for digits that cannot be a barcode', async () => {
    const fetcher = fetchReturning(200, {});
    expect(await byBarcode('12a45', options(fetcher))).toEqual({ kind: 'error', reason: 'invalid' });
    expect(await byBarcode('1234567', options(fetcher))).toEqual({ kind: 'error', reason: 'invalid' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  describe('with a timeout', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('aborts after LOOKUP_TIMEOUT_MS and reads it as failed', async () => {
      let signal: AbortSignal | undefined;
      const fetcher = vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            signal = init?.signal ?? undefined;
            signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          }),
      );
      const pending = byBarcode(CODE, options(fetcher));
      await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS - 1);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(signal?.aborted).toBe(true);
      expect(await pending).toEqual({ kind: 'error', reason: 'failed' });
    });

    it('keeps the timeout on while the body is read', async () => {
      let signal: AbortSignal | undefined;
      const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
        signal = init?.signal ?? undefined;
        const body = new ReadableStream({
          start(controller) {
            signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
          },
        });
        return new Response(body, { status: 200 });
      });
      const pending = byBarcode(CODE, options(fetcher));
      await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS);
      expect(signal?.aborted).toBe(true);
      expect(await pending).toEqual({ kind: 'error', reason: 'failed' });
    });

    it('is cancelled by the caller', async () => {
      const fetcher = vi.fn<typeof fetch>(
        (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
      );
      const controller = new AbortController();
      const pending = byBarcode(CODE, options(fetcher, { signal: controller.signal }));
      await vi.advanceTimersByTimeAsync(10);
      controller.abort();
      expect(await pending).toEqual({ kind: 'error', reason: 'failed' });
    });
  });
});

describe('barcode forms', () => {
  it('keeps the GTIN-13 form', () => {
    expect(barcodeDigits('012345678905')).toBe('0012345678905');
    expect(barcodeDigits('00012345678905')).toBe('0012345678905');
    expect(barcodeDigits('0012345678905')).toBe('0012345678905');
    expect(barcodeDigits('4000 0000-00017')).toBe(CODE);
    expect(barcodeDigits('12345670')).toBe('12345670');
    expect(barcodeDigits('10012345678902')).toBe('10012345678902');
    expect(barcodeDigits('1234567')).toBeNull();
  });

  it('lists every form a row may hold', () => {
    expect(barcodeForms('012345678905')).toEqual(['0012345678905', '012345678905', '00012345678905']);
    expect(barcodeForms(CODE)).toEqual([CODE, `0${CODE}`]);
    expect(barcodeForms('12345670')).toEqual(['12345670']);
  });

  it('asks Open Food Facts for the GTIN-13 form', async () => {
    const fetcher = fetchReturning(200, { status: 1, product });
    const result = await byBarcode('012345678905', options(fetcher));
    expect(String(fetcher.mock.calls[0][0])).toContain('/product/0012345678905?');
    expect(result).toMatchObject({ kind: 'found', food: { barcode: '0012345678905' } });
  });
});

describe('a barcode already saved', () => {
  beforeEach(async () => {
    await db.foods.clear();
  });

  it('is found on the device with no request, even offline or with the lookup off', async () => {
    const saved: Food = { id: 'food-s', name: 'Skyr', proteinPer100: 11, barcode: CODE, source: 'online', credit: OFF_CREDIT };
    await saveFood(saved);
    const fetcher = fetchReturning(200, { status: 1, product });
    for (const change of [{}, { online: () => false }, { enabled: false }]) {
      expect(await byBarcode(CODE, options(fetcher, { ...change, local: undefined }))).toEqual({ kind: 'local', food: saved });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('is saved once per barcode, and a deleted one comes back under its id', async () => {
    const fields = { name: 'Skyr', proteinPer100: 11, barcode: CODE, credit: OFF_CREDIT };
    const first = await saveOnlineFood(fields);
    expect(first).toMatchObject({ ...fields, source: 'online' });
    expect((await saveOnlineFood({ ...fields, proteinPer100: 12 })).id).toBe(first.id);
    await db.foods.update(first.id, { hidden: true });
    expect(await foodByBarcode(CODE)).toBeUndefined();
    const back = await saveOnlineFood({ ...fields, proteinPer100: 12 });
    expect(back).toEqual({ ...fields, proteinPer100: 12, id: first.id, source: 'online' });
    expect(await db.foods.count()).toBe(1);
  });

  it('finds a row saved in another form, with no request, and saves the GTIN-13 form', async () => {
    const upc: Food = { id: 'food-u', name: 'Oats', proteinPer100: 13, barcode: '012345678905', source: 'own' };
    await saveFood(upc);
    const fetcher = fetchReturning(200, { status: 1, product });
    for (const code of ['012345678905', '0012345678905', '00012345678905']) {
      expect(await byBarcode(code, options(fetcher, { local: undefined }))).toEqual({ kind: 'local', food: upc });
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect((await saveOnlineFood({ name: 'Oats', proteinPer100: 12, barcode: '00012345678905' })).id).toBe('food-u');
    const fresh = await saveOnlineFood({ name: 'Rice', proteinPer100: 7, barcode: '076543210980' });
    expect(fresh.barcode).toBe('0076543210980');
  });

  it('keeps one row for a search hit with no barcode, by name and brand', async () => {
    const fields = { name: 'Skyr (Hofgut)', proteinPer100: 11, credit: OFF_CREDIT };
    const first = await saveOnlineFood(fields);
    expect(first.barcode).toBeUndefined();
    expect((await saveOnlineFood({ ...fields, proteinPer100: 12 })).id).toBe(first.id);
    expect((await saveOnlineFood({ ...fields, name: 'Skyr (Other)' })).id).not.toBe(first.id);
    expect(await db.foods.count()).toBe(2);
  });
});

describe('search', () => {
  const hits = {
    hits: [
      { code: CODE, product_name: 'Skyr', brands: ['Hofgut'], nutriments: { proteins_100g: 11 } },
      { code: CODE, product_name: 'Skyr again', nutriments: { proteins_100g: 11 } },
      { code: '4000000000024', product_name: 'Skyr Drink', nutriments: {} },
      { code: '4000000000031', product_name: { de: 'Skyr Vanille', en: 'Vanilla skyr' }, nutriments: { proteins_100g: '9,5' } },
    ],
  };

  it('maps hits with protein, once per barcode', async () => {
    const result = await search('skyr', options(fetchReturning(200, hits)));
    expect(result).toEqual({
      kind: 'found',
      foods: [
        { name: 'Skyr', brand: 'Hofgut', proteinPer100: 11, barcode: CODE },
        { name: 'Skyr Vanille', proteinPer100: 9.5, barcode: '4000000000031' },
      ],
    });
  });

  it('sends the search text and fixed parameters only', async () => {
    const fetcher = fetchReturning(200, hits);
    await search('  griechischer joghurt & co  ', options(fetcher));
    const url = new URL(String(fetcher.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe(SEARCH_URL);
    expect(url.searchParams.get('q')).toBe('griechischer joghurt & co');
    expect([...url.searchParams.keys()].sort()).toEqual(['fields', 'page_size', 'q']);
    expect(fetcher.mock.calls[0][1]?.headers).toBeUndefined();
  });

  it('reads no hit with protein as not found, and a 503 as busy', async () => {
    expect(await search('cola', options(fetchReturning(200, { hits: [] })))).toEqual({ kind: 'error', reason: 'notFound' });
    expect(await search('cola', options(fetchReturning(503, {})))).toEqual({ kind: 'error', reason: 'busy' });
  });

  it('makes no request while off, offline or for blank text', async () => {
    const fetcher = fetchReturning(200, hits);
    expect(await search('skyr', options(fetcher, { enabled: false }))).toEqual({ kind: 'error', reason: 'off' });
    expect(await search('skyr', options(fetcher, { online: () => false }))).toEqual({ kind: 'error', reason: 'offline' });
    expect(await search('   ', options(fetcher))).toEqual({ kind: 'error', reason: 'invalid' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('the scanner', () => {
  it('loads the same ZXing build as the .wasm the app ships', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(import.meta.dirname, '../../..');
    const pkg = (path: string) => JSON.parse(readFileSync(join(root, 'node_modules', path, 'package.json'), 'utf8'));
    expect(pkg('zxing-wasm').version).toBe(pkg('barcode-detector').dependencies['zxing-wasm']);
    const app = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(app.dependencies['zxing-wasm']).toBe(pkg('zxing-wasm').version);
  });
});
