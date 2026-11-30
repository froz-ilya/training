import { MAX_PROTEIN_PER_100 } from '../db/safety';
import type { Food, Lang } from '../types';
import { OFF_NAME } from './openFoodFacts';
import { barcodeDigits, foodByBarcode } from './store';

export { barcodeDigits };

/**
 * Online lookup in Open Food Facts (docs/plan-nutrition.md, N3): the app's only network call. It's
 * off until the user turns it on, runs only on a tap, and sends only the barcode or the typed search
 * text: no key, no account, no cookie, no referrer. Every call has a timeout and is made once, with
 * no retry. The answer is never cached by the service worker: a food the user picks is saved to
 * `foods`, and that row is the cache. The sheet loads this module with a dynamic import.
 */

/** Every request is cancelled after this long. */
export const LOOKUP_TIMEOUT_MS = 8000;

export const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product/';
export const SEARCH_URL = 'https://search.openfoodfacts.org/search';
/** The credit stored on a saved food. */
export const OFF_CREDIT = OFF_NAME;
/** How many search hits are asked for. */
export const SEARCH_PAGE_SIZE = 20;
/** The longest search text sent. */
export const MAX_SEARCH_TEXT = 100;
/** The largest portion read from a label, in grams. */
const MAX_PORTION_G = 5000;

const NAME_FIELDS = ['product_name', 'product_name_de', 'product_name_en', 'product_name_ru'] as const;
export const PRODUCT_FIELDS = [...NAME_FIELDS, 'brands', 'nutriments', 'serving_quantity'].join(',');
export const SEARCH_FIELDS = ['code', ...NAME_FIELDS, 'brands', 'nutriments', 'serving_quantity'].join(',');

/** A product as the sheet shows it, before it's saved. Protein is per 100 g; none when the page has none. */
export interface OnlineFood {
  name: string;
  brand?: string;
  proteinPer100?: number;
  portionG?: number;
  barcode?: string;
}

/**
 * Why a lookup gave nothing: switched off, no connection, digits that can't be a barcode, not in Open
 * Food Facts, too many requests or the service down (busy), or no answer in time or a broken one.
 */
export type LookupError = 'off' | 'offline' | 'invalid' | 'notFound' | 'busy' | 'failed';

export type BarcodeAnswer =
  /** Already saved on the device: no request was made. */
  | { kind: 'local'; food: Food }
  | { kind: 'found'; food: OnlineFood & { proteinPer100: number } }
  /** The product is there, with no protein value on its page. */
  | { kind: 'noProtein'; food: OnlineFood }
  | { kind: 'error'; reason: LookupError };

export type SearchAnswer = { kind: 'found'; foods: (OnlineFood & { proteinPer100: number })[] } | { kind: 'error'; reason: LookupError };

export interface LookupOptions {
  /** `settings.nutrition.onlineLookup`: nothing is requested while it's off. */
  enabled: boolean;
  /** The interface language, for the product's name. */
  lang: Lang;
  /** Cancels the request, as closing the sheet does. */
  signal?: AbortSignal;
  /** For tests. */
  fetch?: typeof fetch;
  online?: () => boolean;
  local?: (barcode: string) => Promise<Food | undefined>;
  timeoutMs?: number;
}

/** Whether the device says it has a connection; true where it can't tell. */
export function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/** The product URL for a barcode: the digits and the fixed list of fields, nothing else. */
export function productUrl(barcode: string): string {
  return `${PRODUCT_URL}${barcode}?fields=${PRODUCT_FIELDS}`;
}

/** The search URL: the text and fixed parameters, nothing else. */
export function searchUrl(text: string): string {
  const params = new URLSearchParams({ q: text, page_size: String(SEARCH_PAGE_SIZE), fields: SEARCH_FIELDS });
  return `${SEARCH_URL}?${params}`;
}

// ---------- Reading an answer ----------

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const tenth = (n: number) => Math.round(n * 10) / 10;

/** A number as Open Food Facts gives it, a number or a numeric text. */
function numberOf(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** A text field; the search service can give a name per language as an object. */
function textOf(value: unknown, lang: Lang): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value)) return value.map((v) => textOf(v, lang)).find(Boolean);
  if (isRaw(value)) return textOf(value[lang], lang) ?? Object.values(value).map((v) => textOf(v, lang)).find(Boolean);
  return undefined;
}

/** The product's name in the interface language when it has one, else its main name, else any. */
function nameOf(product: Raw, lang: Lang): string | undefined {
  return textOf(product[`product_name_${lang}`], lang) ?? NAME_FIELDS.map((field) => textOf(product[field], lang)).find(Boolean);
}

/** The first brand: Open Food Facts lists them comma-separated, or as a list in search. */
function brandOf(product: Raw, lang: Lang): string | undefined {
  return textOf(product.brands, lang)?.split(',')[0]?.trim() || undefined;
}

/** A product from an answer, or null when it has nothing to show it by. */
export function foodFromProduct(product: unknown, lang: Lang, barcode?: string): OnlineFood | null {
  if (!isRaw(product)) return null;
  const code = barcode ?? (typeof product.code === 'string' || typeof product.code === 'number' ? barcodeDigits(String(product.code)) : null) ?? undefined;
  const brand = brandOf(product, lang);
  const name = nameOf(product, lang) ?? brand;
  if (!name) return null;
  const protein = isRaw(product.nutriments) ? numberOf(product.nutriments.proteins_100g) : undefined;
  const portion = numberOf(product.serving_quantity);
  return {
    name,
    ...(brand && brand !== name ? { brand } : {}),
    ...(protein !== undefined && protein > 0 && protein <= MAX_PROTEIN_PER_100 ? { proteinPer100: tenth(protein) } : {}),
    ...(portion !== undefined && portion > 0 && portion <= MAX_PORTION_G ? { portionG: tenth(portion) } : {}),
    ...(code ? { barcode: code } : {}),
  };
}

const hasProtein = (food: OnlineFood): food is OnlineFood & { proteinPer100: number } => food.proteinPer100 !== undefined;

/** What a saved online food stores: its values, barcode and credit. */
export function savedFields(food: OnlineFood & { proteinPer100: number }): Omit<Food, 'id' | 'source'> {
  return {
    name: food.brand ? `${food.name} (${food.brand})` : food.name,
    proteinPer100: food.proteinPer100,
    ...(food.portionG ? { portionG: food.portionG } : {}),
    ...(food.barcode ? { barcode: food.barcode } : {}),
    credit: OFF_CREDIT,
  };
}

// ---------- Requests ----------

/** Why a request gave no answer to read: refused or a service down (busy), not there, or broken. */
function statusError(response: Response): LookupError | null {
  if (response.status === 429 || response.status === 503) return 'busy';
  if (response.status === 404) return 'notFound';
  return response.ok ? null : 'failed';
}

/**
 * One GET with the timeout, no credentials and no referrer, so nothing but the URL goes out. The
 * timeout and the caller's cancel stay on until the body is read, so a stalled body is cut off too.
 * Returns the parsed JSON, or why there's none.
 */
async function getJson(url: string, options: LookupOptions): Promise<{ body: unknown } | LookupError> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? LOOKUP_TIMEOUT_MS);
  const stop = () => controller.abort();
  options.signal?.addEventListener('abort', stop);
  try {
    if (options.signal?.aborted) return 'failed';
    const response = await (options.fetch ?? fetch)(url, {
      method: 'GET',
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
    const error = statusError(response);
    if (error) return error;
    return { body: await response.json() };
  } catch (error) {
    if (error instanceof SyntaxError) return 'failed';
    return (options.online ?? isOnline)() ? 'failed' : 'offline';
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', stop);
  }
}

/** Why no request may go out now, or null when it may. */
function blocked(options: LookupOptions): LookupError | null {
  if (!options.enabled) return 'off';
  return (options.online ?? isOnline)() ? null : 'offline';
}

/**
 * A barcode: the user's foods first, which works offline, then Open Food Facts when the lookup is on
 * and there's a connection. The barcode is read in its GTIN-13 form (`barcodeDigits()`) for all three:
 * the local lookup (which also finds rows saved in another form), the request and the saved row.
 */
export async function byBarcode(code: string, options: LookupOptions): Promise<BarcodeAnswer> {
  const barcode = barcodeDigits(code);
  if (!barcode) return { kind: 'error', reason: 'invalid' };
  const local = await (options.local ?? foodByBarcode)(barcode);
  if (local) return { kind: 'local', food: local };
  const no = blocked(options);
  if (no) return { kind: 'error', reason: no };
  const answer = await getJson(productUrl(barcode), options);
  if (typeof answer === 'string') return { kind: 'error', reason: answer };
  const body = answer.body;
  if (!isRaw(body)) return { kind: 'error', reason: 'failed' };
  const food = body.status === 0 ? null : foodFromProduct(body.product, options.lang, barcode);
  if (!food) return { kind: 'error', reason: 'notFound' };
  return hasProtein(food) ? { kind: 'found', food } : { kind: 'noProtein', food };
}

/** A text search in Open Food Facts, made only when the user submits it. Hits with no protein value are left out. */
export async function search(text: string, options: LookupOptions): Promise<SearchAnswer> {
  const query = text.trim().slice(0, MAX_SEARCH_TEXT);
  if (!query) return { kind: 'error', reason: 'invalid' };
  const no = blocked(options);
  if (no) return { kind: 'error', reason: no };
  const answer = await getJson(searchUrl(query), options);
  if (typeof answer === 'string') return { kind: 'error', reason: answer };
  const body = answer.body;
  if (!isRaw(body) || !Array.isArray(body.hits)) return { kind: 'error', reason: 'failed' };
  const seen = new Set<string>();
  const foods = body.hits
    .map((hit) => foodFromProduct(hit, options.lang))
    .filter((food): food is OnlineFood & { proteinPer100: number } => !!food && hasProtein(food))
    .filter((food) => {
      if (!food.barcode) return true;
      if (seen.has(food.barcode)) return false;
      seen.add(food.barcode);
      return true;
    });
  return foods.length ? { kind: 'found', foods } : { kind: 'error', reason: 'notFound' };
}
