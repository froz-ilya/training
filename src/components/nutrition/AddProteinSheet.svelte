<script lang="ts">
  import { tick, untrack } from 'svelte';
  import Icon from '../Icon.svelte';
  import Sheet from '../Sheet.svelte';
  import FoodForm from './FoodForm.svelte';
  import BarcodeScanner from './BarcodeScanner.svelte';
  import { toISODate } from '../../lib/dates';
  import { db } from '../../lib/db/schema';
  import { FOODS_SOURCE } from '../../lib/catalog/foods';
  import { i18n, locale, t, tParts } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import {
    addProteinEntry,
    builtInFood,
    defaultAmount,
    deleteProteinEntry,
    editedEntry,
    entryFromFood,
    fieldNumber,
    hasGrams,
    hasPortion,
    parseAmount,
    parseProteinGrams,
    proteinIn,
    recentFoods,
    saveOnlineFood,
    saveProteinEntry,
    searchCatalogFoods,
    searchFoods,
    timeOf,
  } from '../../lib/nutrition/store';
  import { entryLabel, fmtG, foodFacts, whenLabel } from '../../lib/nutrition/text';
  import { confirmAction, showToast } from '../../lib/ui/dialogs.svelte';
  import { writeFailed } from '../../lib/nutrition/failed';
  import { OFF_NAME, OFF_SITE } from '../../lib/nutrition/openFoodFacts';
  import { settings } from '../../lib/settings.svelte';
  import { newId } from '../../lib/db/schema';
  import type { Food, ProteinEntry } from '../../lib/types';
  import type { LookupError, OnlineFood } from '../../lib/nutrition/lookup';

  /**
   * The add sheet (docs/plan-nutrition.md, N1, N2): recent foods, a search over the user's foods and
   * then the built-in ones (src/lib/catalog/foods.ts), an amount in grams of food or portions with the
   * protein it comes to, and "Just grams". A built-in food works like an own one, and "Save as a food"
   * copies it into the user's foods with its catalogue id. With the online lookup on (N3), a barcode
   * button and "Search online" ask Open Food Facts, only on a tap; a product picked is saved to the
   * user's foods. A lookup never holds anything else up, and its errors stay in the sheet. The day
   * defaults to `date` and the time to now; the chip changes both. With `entry` it edits that entry.
   */
  let {
    open = $bindable(false),
    date = toISODate(),
    entry,
  }: {
    open?: boolean;
    /** The day a new entry goes under unless the chip changes it. */
    date?: string;
    /** The entry being edited; none to add one. */
    entry?: ProteinEntry;
  } = $props();

  const uid = $props.id();

  /** Grams a stepper tap moves, and portions. */
  const GRAM_STEP = 10;
  const PORTION_STEP = 0.5;
  /** The most grams of a food or portions the stepper goes to. */
  const MAX_FOOD_G = 5000;
  const MAX_PORTIONS = 50;

  const foods = live(() => db.foods.toArray());
  const entries = live(() => db.proteinEntries.toArray());

  let day = $state(toISODate());
  let time = $state(timeOf());
  let editingWhen = $state(false);
  let query = $state('');
  let justGrams = $state('');
  let picked = $state<Food | null>(null);
  let unit = $state<'grams' | 'portions'>('grams');
  let amount = $state('');
  let newFood = $state(false);
  /** A built-in food being saved as the user's own; none for a new food. */
  let copyOf = $state<Food | undefined>(undefined);

  // ---------- Online lookup (N3) ----------

  type Online =
    | { status: 'idle' }
    | { status: 'busy'; query?: string }
    | { status: 'found'; query: string; foods: (OnlineFood & { proteinPer100: number })[] }
    | { status: 'error'; query?: string; reason: LookupError | 'unavailable'; product?: OnlineFood };

  const lookupOn = $derived(settings.nutrition.onlineLookup);
  let online = $state<Online>({ status: 'idle' });
  let scanning = $state(false);
  let offline = $state(typeof navigator !== 'undefined' && navigator.onLine === false);
  let gramsField = $state<HTMLInputElement | null>(null);
  /** Where focus goes after a barcode lookup: the picked food's name, or the line saying why not. */
  let pickedName = $state<HTMLElement | null>(null);
  let lookupLineEl = $state<HTMLElement | null>(null);
  /** A product being saved: a second tap does nothing until it's stored. */
  let savingOnline = false;
  /** Cancels the lookup in flight when the sheet closes or another one starts. */
  let lookupAbort: AbortController | null = null;
  /** A food from a barcode with no protein value, being added as the user's own. */
  let ownFrom = $state<Food | undefined>(undefined);

  // Starts afresh each time it opens.
  $effect.pre(() => {
    if (!open) return;
    untrack(() => {
      const now = new Date();
      day = entry?.date ?? date;
      // An entry logged without a time stays without one unless the user sets it.
      time = entry ? (entry.time ?? '') : timeOf(now);
      editingWhen = false;
      query = '';
      justGrams = entry ? fieldNumber(entry.grams) : '';
      picked = null;
      newFood = false;
      copyOf = undefined;
      ownFrom = undefined;
      online = { status: 'idle' };
    });
  });

  // The connection is watched only while the lookup is on.
  $effect(() => {
    if (!lookupOn) return;
    const update = () => (offline = navigator.onLine === false);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  });

  // A lookup still running when the sheet closes is cancelled; its answer is dropped.
  $effect(() => {
    if (open) return;
    lookupAbort?.abort();
    lookupAbort = null;
    scanning = false;
  });

  const visible = $derived((foods.value ?? []).filter((food) => !food.hidden));
  const recent = $derived(recentFoods(entries.value ?? [], visible, 6, (id) => builtInFood(id, i18n.lang)));
  const collator = $derived(new Intl.Collator(locale()));
  const matches = $derived(searchFoods(visible, query, collator));
  const builtIn = $derived(searchCatalogFoods(query, i18n.lang, visible));
  const searching = $derived(query.trim().length > 0);
  /** The user's foods that match, or all of them past the recent ones when there's no search. */
  const showOwn = $derived(searching ? matches.length > 0 : visible.length > recent.length);
  /** A built-in food the user hasn't saved: it can be copied into their foods. */
  const canCopy = $derived(!!picked && picked.source === 'catalog' && !visible.some((food) => food.id === picked?.id));

  const grams = $derived(parseProteinGrams(justGrams));
  const amountValue = $derived(parseAmount(amount, unit === 'portions' ? MAX_PORTIONS : MAX_FOOD_G));
  const foodAmount = $derived(amountValue === null ? null : unit === 'portions' ? { portions: amountValue } : { grams: amountValue });
  const foodProtein = $derived(picked && foodAmount ? proteinIn(picked, foodAmount) : null);
  const canSaveWhen = $derived(!!day && day <= toISODate() && (/^\d{2}:\d{2}$/.test(time) || (!!entry && !time)));
  /** A save in flight: a second tap does nothing until it's stored. */
  let saving = $state(false);

  function pick(food: Food) {
    picked = food;
    const start = defaultAmount(food);
    unit = start.portions !== undefined ? 'portions' : 'grams';
    amount = fieldNumber(start.portions ?? start.grams ?? 100);
  }

  function setUnit(next: 'grams' | 'portions') {
    if (!picked || unit === next) return;
    unit = next;
    amount = fieldNumber(next === 'portions' ? 1 : (picked.portionG ?? 100));
  }

  function step(direction: 1 | -1) {
    const by = unit === 'portions' ? PORTION_STEP : GRAM_STEP;
    const max = unit === 'portions' ? MAX_PORTIONS : MAX_FOOD_G;
    const current = amountValue ?? 0;
    const next = Math.round((current + direction * by) * 10) / 10;
    if (next > 0 && next <= max) amount = fieldNumber(next);
  }

  function undoable(id: string, grams: number) {
    showToast(t('nutrition.add.added', { g: fmtG(grams) }), { actionLabel: t('common.undo'), onAction: () => void deleteProteinEntry(id).catch(writeFailed) });
  }

  async function addGrams(e: SubmitEvent) {
    e.preventDefault();
    if (grams === null || !canSaveWhen || saving) return;
    saving = true;
    try {
      if (entry) {
        await saveProteinEntry(editedEntry($state.snapshot(entry) as ProteinEntry, { date: day, time, grams }));
      } else {
        const id = await addProteinEntry({ date: day, time, at: Date.now(), grams });
        undoable(id, grams);
      }
      open = false;
    } catch (err) {
      writeFailed(err);
    } finally {
      saving = false;
    }
  }

  async function addFood() {
    if (!picked || !foodAmount || !canSaveWhen || saving) return;
    const row = entryFromFood($state.snapshot(picked) as Food, foodAmount, { date: day, time, at: Date.now() });
    if (!row) return;
    saving = true;
    try {
      undoable(await addProteinEntry(row), row.grams);
      open = false;
    } catch (err) {
      writeFailed(err);
    } finally {
      saving = false;
    }
  }

  async function remove() {
    if (!entry || saving) return;
    if (!(await confirmAction({ title: t('nutrition.entry.deleteConfirm'), confirmLabel: t('common.delete'), destructive: true }))) return;
    saving = true;
    try {
      const row = await deleteProteinEntry(entry.id);
      open = false;
      if (row) showToast(t('nutrition.entry.removed'), { actionLabel: t('common.undo'), onAction: () => void saveProteinEntry(row).catch(writeFailed) });
    } catch (err) {
      writeFailed(err);
    } finally {
      saving = false;
    }
  }

  /** The lookup module, loaded on the first tap; null when it can't be loaded. */
  async function lookupModule() {
    try {
      return await import('../../lib/nutrition/lookup');
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  /** A fresh controller for a lookup, cancelling the one before. */
  function startLookup(): AbortSignal {
    lookupAbort?.abort();
    lookupAbort = new AbortController();
    return lookupAbort.signal;
  }

  const lookupOptions = (signal: AbortSignal) => ({ enabled: lookupOn, lang: i18n.lang, signal });

  async function searchOnline(e?: SubmitEvent) {
    e?.preventDefault();
    const text = query.trim();
    // A new search cancels whatever runs (a barcode lookup or another search); the same one again waits.
    if (!lookupOn || !text || offline || (online.status === 'busy' && online.query === text)) return;
    const signal = startLookup();
    online = { status: 'busy', query: text };
    const lookup = await lookupModule();
    if (signal.aborted) return;
    if (!lookup) {
      online = { status: 'error', query: text, reason: 'unavailable' };
      return;
    }
    const answer = await lookup.search(text, lookupOptions(signal));
    if (signal.aborted) return;
    online = answer.kind === 'found' ? { status: 'found', query: text, foods: answer.foods } : { status: 'error', query: text, reason: answer.reason };
  }

  async function lookUpBarcode(code: string) {
    if (!lookupOn) return;
    const signal = startLookup();
    online = { status: 'busy' };
    const lookup = await lookupModule();
    if (signal.aborted) return;
    if (!lookup) {
      online = { status: 'error', reason: 'unavailable' };
      return;
    }
    const answer = await lookup.byBarcode(code, lookupOptions(signal));
    if (signal.aborted) return;
    if (answer.kind === 'local') {
      online = { status: 'idle' };
      pick(answer.food);
    } else if (answer.kind === 'found') {
      await pickOnline(answer.food);
    } else if (answer.kind === 'noProtein') {
      online = { status: 'error', reason: 'notFound', product: answer.food };
    } else {
      online = { status: 'error', reason: answer.reason };
    }
    // The scanner gave focus back to the barcode button, which goes once a food is picked.
    await tick();
    (picked ? pickedName : lookupLineEl)?.focus({ preventScroll: false });
  }

  /** Saves a product to the user's foods, so it's found offline next time, and opens its amount. */
  async function pickOnline(food: OnlineFood & { proteinPer100: number }) {
    if (savingOnline) return;
    savingOnline = true;
    const lookup = await lookupModule();
    if (!lookup) {
      savingOnline = false;
      online = { status: 'error', reason: 'unavailable' };
      return;
    }
    try {
      const row = await saveOnlineFood(lookup.savedFields($state.snapshot(food) as OnlineFood & { proteinPer100: number }));
      online = { status: 'idle' };
      pick(row);
    } catch (err) {
      writeFailed(err);
    } finally {
      savingOnline = false;
    }
  }

  function typeGrams() {
    online = { status: 'idle' };
    gramsField?.focus();
  }

  /** A product with no protein value: the food editor with its name and barcode, for the label's figures. */
  function addAsOwn(product: OnlineFood) {
    ownFrom = {
      id: `food-${newId()}`,
      name: product.brand ? `${product.name} (${product.brand})` : product.name,
      source: 'own',
      ...(product.barcode ? { barcode: product.barcode } : {}),
    };
    online = { status: 'idle' };
    newFood = true;
  }

  /** The line a failed lookup shows. */
  function lookupLine(reason: LookupError | 'unavailable', product?: OnlineFood): string {
    if (product) return t('lookup.noProtein');
    switch (reason) {
      case 'offline':
        return t('lookup.offline');
      case 'notFound':
        return t('lookup.notFound');
      case 'busy':
        return t('lookup.busy');
      case 'invalid':
        return t('lookup.invalid');
      case 'unavailable':
        return t('lookup.unavailable');
      default:
        return t('lookup.failed');
    }
  }

  function saved(food: Food) {
    newFood = false;
    copyOf = undefined;
    ownFrom = undefined;
    query = '';
    pick(food);
  }

  function saveCopy() {
    if (!picked) return;
    copyOf = $state.snapshot(picked) as Food;
    newFood = true;
  }

  function back() {
    newFood = false;
    copyOf = undefined;
    ownFrom = undefined;
  }
</script>

{#snippet credit()}
  <p class="muted small credit">
    {#each tParts('foods.credit.short') as part, i (i)}
      {#if part.slot === 'source'}
        <a href={FOODS_SOURCE.doiUrl} target="_blank" rel="noopener noreferrer">{FOODS_SOURCE.short}</a>
      {:else if part.slot === 'license'}
        <a href={FOODS_SOURCE.licenseUrl} target="_blank" rel="noopener noreferrer">{FOODS_SOURCE.license}</a>
      {:else}
        {part.text}
      {/if}
    {/each}
  </p>
{/snippet}

{#snippet offCredit()}
  <p class="muted small credit">
    {#each tParts('lookup.credit') as part, i (i)}
      {#if part.slot === 'source'}
        <a href={OFF_SITE} target="_blank" rel="noopener noreferrer">{OFF_NAME}</a>
      {:else}
        {part.text}
      {/if}
    {/each}
  </p>
{/snippet}

{#snippet lookupError(reason: LookupError | 'unavailable', product?: OnlineFood)}
  <div class="lookup-error" role="status" tabindex="-1" bind:this={lookupLineEl}>
    {#if product}<b class="name">{product.name}</b>{/if}
    <p class="small">{lookupLine(reason, product)}</p>
    <div class="row wrap">
      <button type="button" class="btn btn-ghost small-btn" onclick={typeGrams}>{t('lookup.typeGrams')}</button>
      {#if product || reason === 'offline' || reason === 'notFound'}
        <button type="button" class="btn btn-ghost small-btn" onclick={() => (product ? addAsOwn(product) : (newFood = true))}>{t('lookup.addOwn')}</button>
      {/if}
    </div>
  </div>
{/snippet}

<Sheet bind:open title={entry ? t('nutrition.add.edit') : newFood ? t('nutrition.food.new') : t('nutrition.add.title')} tall={!entry && !newFood}>
  {#if newFood}
    <FoodForm food={copyOf ?? ownFrom} copy={!!copyOf || !!ownFrom} name={query.trim()} onsaved={saved} />
    <button class="btn btn-ghost btn-block back" type="button" onclick={back}>{t('common.back')}</button>
  {:else}
    <div class="stack">
      <div class="when">
        <button type="button" class="chip" aria-expanded={editingWhen} onclick={() => (editingWhen = !editingWhen)}>
          <Icon name="calendar" size={16} />
          {whenLabel(day, time)}
        </button>
        {#if editingWhen}
          <div class="when-fields">
            <div class="field">
              <label class="label" for="{uid}-day">{t('nutrition.add.when')}</label>
              <input id="{uid}-day" class="input" type="date" max={toISODate()} bind:value={day} />
            </div>
            <div class="field">
              <label class="label" for="{uid}-time">{t('nutrition.add.time')}</label>
              <input id="{uid}-time" class="input" type="time" bind:value={time} />
            </div>
          </div>
        {/if}
      </div>

      {#if entry?.food}
        <p class="muted small from">{entryLabel(entry)}</p>
      {/if}

      {#if picked}
        <div class="card picked">
          <div class="row">
            <b class="grow name" tabindex="-1" bind:this={pickedName}>{picked.name}</b>
            <button type="button" class="btn btn-ghost small-btn" onclick={() => (picked = null)}>{t('nutrition.add.another')}</button>
          </div>
          {#if hasPortion(picked) && hasGrams(picked)}
            <div class="segmented" role="radiogroup" aria-label={t('nutrition.add.amountG')}>
              <button type="button" role="radio" aria-checked={unit === 'grams'} class:active={unit === 'grams'} onclick={() => setUnit('grams')}>{t('nutrition.add.grams')}</button>
              <button type="button" role="radio" aria-checked={unit === 'portions'} class:active={unit === 'portions'} onclick={() => setUnit('portions')}>{t('nutrition.add.portions')}</button>
            </div>
          {/if}
          <div class="stepper">
            <button type="button" class="icon-btn" aria-label={unit === 'portions' ? t('nutrition.step.fewerPortions') : t('nutrition.step.fewerGrams')} onclick={() => step(-1)}><Icon name="minus" /></button>
            <input
              class="input amount"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              aria-label={unit === 'portions' ? t('nutrition.add.amountPortions') : t('nutrition.add.amountG')}
              bind:value={amount}
            />
            <button type="button" class="icon-btn" aria-label={unit === 'portions' ? t('nutrition.step.morePortions') : t('nutrition.step.moreGrams')} onclick={() => step(1)}><Icon name="plus" /></button>
          </div>
          <p class="makes">
            {#if foodProtein !== null}
              {t('nutrition.add.makes', { g: fmtG(foodProtein) })}
            {:else}
              <span class="muted small">{t('nutrition.add.cantWork')}</span>
            {/if}
          </p>
          <button type="button" class="btn btn-primary btn-block" disabled={foodProtein === null || !canSaveWhen || saving} onclick={addFood}>{t('common.add')}</button>
          {#if canCopy}
            <button type="button" class="btn btn-ghost btn-block" onclick={saveCopy}>{t('nutrition.add.saveFood')}</button>
            {@render credit()}
          {/if}
          {#if picked.source === 'online' && picked.credit}
            {@render offCredit()}
          {/if}
        </div>
      {:else}
        <form class="grams" onsubmit={addGrams}>
          <div class="field grow">
            <label class="label" for="{uid}-grams">{t('nutrition.add.justGrams')}</label>
            <input id="{uid}-grams" class="input" type="text" inputmode="decimal" autocomplete="off" placeholder={t('nutrition.g', { n: 0 })} bind:this={gramsField} bind:value={justGrams} />
          </div>
          <button class="btn btn-primary" type="submit" disabled={grams === null || !canSaveWhen || saving}>{entry ? t('common.save') : t('common.add')}</button>
        </form>
        {#if entry}
          <button class="btn btn-danger btn-block" type="button" disabled={saving} onclick={remove}>{t('common.delete')}</button>
        {/if}
      {/if}

      {#if !entry && !picked}
        <form class="search-row" onsubmit={searchOnline}>
          <div class="search">
            <Icon name="search" size={18} />
            <input class="input" type="search" autocomplete="off" enterkeyhint="search" aria-label={t('foods.search')} placeholder={t('foods.search')} bind:value={query} />
          </div>
          {#if lookupOn}
            <button type="button" class="icon-btn scan" aria-label={t('lookup.barcode')} onclick={() => (scanning = true)}><Icon name="barcode" /></button>
          {/if}
        </form>

        {#if lookupOn && online.status !== 'idle' && !online.query}
          {#if online.status === 'busy'}
            <p class="muted small note" role="status">{t('lookup.scan.looking')}</p>
          {:else if online.status === 'error'}
            {@render lookupError(online.reason, online.product)}
          {/if}
        {/if}

        {#if !searching && recent.length}
          <div>
            <div class="label">{t('nutrition.add.recent')}</div>
            <div class="list">
              {#each recent as food (food.id)}
                <button type="button" class="list-item" onclick={() => pick(food)}>
                  <span class="grow title">{food.name}</span>
                  <Icon name="plus" size={18} />
                </button>
              {/each}
            </div>
          </div>
        {/if}

        {#if showOwn}
          <div>
            <div class="label">{t('nutrition.add.foods')}</div>
            <div class="list">
              {#each matches as food (food.id)}
                <button type="button" class="list-item" onclick={() => pick(food)}>
                  <span class="grow title">{food.name}</span>
                  <Icon name="plus" size={18} />
                </button>
              {/each}
            </div>
          </div>
        {:else if searching && !builtIn.length}
          <p class="muted small note">{t('foods.noMatch')}</p>
        {:else if !searching && !visible.length}
          <p class="muted small note">{t('nutrition.add.noFoods')}</p>
        {/if}

        {#if builtIn.length}
          <div>
            <div class="label">{t('foods.builtIn')}</div>
            <div class="list">
              {#each builtIn as food (food.id)}
                <button type="button" class="list-item" onclick={() => pick(food)}>
                  <span class="grow body">
                    <span class="title">{food.name}</span>
                    <span class="sub">{foodFacts(food)}</span>
                  </span>
                  <Icon name="plus" size={18} />
                </button>
              {/each}
            </div>
            {@render credit()}
          </div>
        {/if}

        {#if lookupOn && searching}
          {@const here = online.status !== 'idle' && online.query === query.trim() ? online : null}
          <div>
            <div class="label">{t('lookup.online')}</div>
            {#if here?.status === 'found'}
              <div class="list">
                {#each here.foods as food, i (food.barcode ?? i)}
                  <button type="button" class="list-item" onclick={() => pickOnline(food)}>
                    <span class="grow body">
                      <span class="title">{food.name}</span>
                      <span class="sub">{food.brand ? `${food.brand} · ` : ''}{t('lookup.per100', { g: fmtG(food.proteinPer100) })}</span>
                    </span>
                    <Icon name="plus" size={18} />
                  </button>
                {/each}
              </div>
              {@render offCredit()}
            {:else if here?.status === 'error'}
              {@render lookupError(here.reason)}
            {:else}
              <div class="list">
                <button type="button" class="list-item" disabled={offline || here?.status === 'busy'} onclick={() => searchOnline()}>
                  <Icon name="search" size={18} />
                  <span class="grow title">
                    {offline ? t('lookup.offlineRow') : here?.status === 'busy' ? t('lookup.searching') : t('lookup.searchOnline', { q: query.trim() })}
                  </span>
                </button>
              </div>
            {/if}
          </div>
        {/if}

        <button type="button" class="btn btn-ghost btn-block" onclick={() => (newFood = true)}>
          <Icon name="plus" size={18} />
          {t('nutrition.add.saveFood')}
        </button>
      {/if}
    </div>
  {/if}
</Sheet>

{#if lookupOn}
  <BarcodeScanner bind:open={scanning} onfound={lookUpBarcode} />
{/if}

<style>
  .when {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .when-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    width: 100%;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .from {
    margin: 0 4px;
  }
  .picked {
    display: flex;
    flex-direction: column;
    gap: 12px;
    background: var(--surface);
  }
  .name {
    overflow-wrap: anywhere;
  }
  .small-btn {
    min-height: 36px;
    padding: 4px 10px;
  }
  .stepper {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .amount {
    flex: 1;
    min-width: 0;
    text-align: center;
    font-size: 20px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .makes {
    margin: 0;
    text-align: center;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 18px;
  }
  .grams {
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }
  .search-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .search {
    flex: 1;
    min-width: 0;
    position: relative;
    display: flex;
    align-items: center;
    color: var(--muted);
  }
  .search :global(svg) {
    position: absolute;
    left: 14px;
    pointer-events: none;
  }
  .search .input {
    padding-left: 40px;
  }
  .note {
    margin: 4px 4px 0;
  }
  .back {
    margin-top: 8px;
  }
  .body {
    display: flex;
    flex-direction: column;
  }
  /* Focus lands on these after a barcode lookup, for the screen reader; it isn't a tap target. */
  .lookup-error:focus,
  .name:focus {
    outline: none;
  }
  .lookup-error {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0 4px;
  }
  .lookup-error p {
    margin: 0;
  }
  .wrap {
    flex-wrap: wrap;
  }
  .credit {
    margin: 6px 4px 0;
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .credit a {
    color: inherit;
    text-decoration: underline;
  }
</style>
