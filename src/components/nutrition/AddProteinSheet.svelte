<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from '../Icon.svelte';
  import Sheet from '../Sheet.svelte';
  import FoodForm from './FoodForm.svelte';
  import { toISODate } from '../../lib/dates';
  import { db } from '../../lib/db/schema';
  import { locale, t } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import {
    addProteinEntry,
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
    saveProteinEntry,
    searchFoods,
    timeOf,
  } from '../../lib/nutrition/store';
  import { entryLabel, fmtG, whenLabel } from '../../lib/nutrition/text';
  import { confirmAction, showToast } from '../../lib/ui/dialogs.svelte';
  import { writeFailed } from '../../lib/nutrition/failed';
  import type { Food, ProteinEntry } from '../../lib/types';

  /**
   * The add sheet (docs/plan-nutrition.md, N1): recent foods, a search over the user's foods, an
   * amount in grams of food or portions with the protein it comes to, and "Just grams". The day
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
    });
  });

  const visible = $derived((foods.value ?? []).filter((food) => !food.hidden));
  const recent = $derived(recentFoods(entries.value ?? [], visible));
  const collator = $derived(new Intl.Collator(locale()));
  const matches = $derived(searchFoods(visible, query, collator));
  const searching = $derived(query.trim().length > 0);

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

  function saved(food: Food) {
    newFood = false;
    query = '';
    pick(food);
  }
</script>

<Sheet bind:open title={entry ? t('nutrition.add.edit') : newFood ? t('nutrition.food.new') : t('nutrition.add.title')} tall={!entry && !newFood}>
  {#if newFood}
    <FoodForm name={query.trim()} onsaved={saved} />
    <button class="btn btn-ghost btn-block back" type="button" onclick={() => (newFood = false)}>{t('common.back')}</button>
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
            <b class="grow name">{picked.name}</b>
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
        </div>
      {:else}
        <form class="grams" onsubmit={addGrams}>
          <div class="field grow">
            <label class="label" for="{uid}-grams">{t('nutrition.add.justGrams')}</label>
            <input id="{uid}-grams" class="input" type="text" inputmode="decimal" autocomplete="off" placeholder={t('nutrition.g', { n: 0 })} bind:value={justGrams} />
          </div>
          <button class="btn btn-primary" type="submit" disabled={grams === null || !canSaveWhen || saving}>{entry ? t('common.save') : t('common.add')}</button>
        </form>
        {#if entry}
          <button class="btn btn-danger btn-block" type="button" disabled={saving} onclick={remove}>{t('common.delete')}</button>
        {/if}
      {/if}

      {#if !entry && !picked}
        <div class="search">
          <Icon name="search" size={18} />
          <input class="input" type="search" autocomplete="off" aria-label={t('nutrition.add.search')} placeholder={t('nutrition.add.search')} bind:value={query} />
        </div>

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

        {#if searching || visible.length > recent.length}
          <div>
            <div class="label">{t('nutrition.add.foods')}</div>
            {#if matches.length}
              <div class="list">
                {#each matches as food (food.id)}
                  <button type="button" class="list-item" onclick={() => pick(food)}>
                    <span class="grow title">{food.name}</span>
                    <Icon name="plus" size={18} />
                  </button>
                {/each}
              </div>
            {:else}
              <p class="muted small note">{t('nutrition.add.noMatch')}</p>
            {/if}
          </div>
        {:else if !visible.length}
          <p class="muted small note">{t('nutrition.add.noFoods')}</p>
        {/if}

        <button type="button" class="btn btn-ghost btn-block" onclick={() => (newFood = true)}>
          <Icon name="plus" size={18} />
          {t('nutrition.add.saveFood')}
        </button>
      {/if}
    </div>
  {/if}
</Sheet>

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
  .search {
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
</style>
