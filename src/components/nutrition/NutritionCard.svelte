<script lang="ts">
  import { recall, remember } from '../../lib/screenCache';
  import Icon from '../Icon.svelte';
  import AddProteinSheet from './AddProteinSheet.svelte';
  import CreatineChecks from './CreatineChecks.svelte';
  import { db } from '../../lib/db/schema';
  import { t } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import { CREATINE_WINDOW_DAYS, creatineRun } from '../../lib/nutrition/creatine';
  import { dayProtein, targetGrams } from '../../lib/nutrition/protein';
  import { deleteProteinEntry, quickAdd, workoutOn } from '../../lib/nutrition/store';
  import { cycleText } from '../../lib/nutrition/text';
  import { settings } from '../../lib/settings.svelte';
  import { today } from '../../lib/today.svelte';
  import { writeFailed } from '../../lib/nutrition/failed';
  import { showToast } from '../../lib/ui/dialogs.svelte';

  /** The card has what it will show (nothing, when both are off). */
  let { onready }: { onready?: () => void } = $props();

  /**
   * Today's protein and creatine, under the next-workout card. Only shown once the user turns one of
   * them on in Body's settings (`/nutrition-settings`). A quick chip adds at once, with Undo in the toast.
   */
  const nutrition = $derived(settings.nutrition);
  /** Nothing is read while both are off. */
  const on = $derived(nutrition.protein || nutrition.creatine);

  // The day follows the clock (today.svelte.ts), so a card left open past midnight moves on, as quickAdd() does.
  const data = live(
    async ({ on, date }) => {
      if (!on) return null;
      const [entries, doses, workoutToday] = await Promise.all([
        db.proteinEntries.where('date').equals(date).toArray(),
        db.creatineDoses.toArray(),
        workoutOn(date),
      ]);
      return { date, entries, doses, workoutToday };
    },
    () => ({ on, date: today.date }),
  );

  const kept = recall<NonNullable<typeof data.value>>('nutrition');
  const shown = $derived(data.value ?? kept);
  $effect(() => {
    if (data.value) remember('nutrition', data.value);
    if (!on || data.value !== undefined || kept) onready?.();
  });

  const target = $derived(targetGrams(nutrition.target, settings.bodyWeightKg));
  const date = $derived(shown?.date ?? today.date);
  const day = $derived(dayProtein(shown?.entries ?? [], date, target));
  const share = $derived(target ? Math.min(1, day.grams / target) : 0);
  const run = $derived(shown ? creatineRun(shown.doses, nutrition.creatineRoutine, date, shown.workoutToday) : null);

  let adding = $state(false);

  async function quick(grams: number) {
    try {
      const id = await quickAdd(grams);
      showToast(t('nutrition.added', { n: grams }), { actionLabel: t('common.undo'), onAction: () => void deleteProteinEntry(id).catch(writeFailed) });
    } catch (err) {
      writeFailed(err);
    }
  }
</script>

{#if on && shown}
  <section class="card nutrition">
    {#if nutrition.protein}
      <a class="top" href="#/nutrition">
        <span class="kicker">{t('nutrition.protein')}</span>
        <!-- A day with nothing logged is "nothing yet", never 0 g. -->
        <b class="amount" class:quiet={day.state === 'none'}>
          {#if day.state === 'none'}
            {target === null ? t('nutrition.card.nothing') : t('nutrition.card.nothingYet', { target })}
          {:else if target === null}
            {t('nutrition.card.eaten', { eaten: Math.round(day.grams) })}
          {:else}
            {t('nutrition.card.of', { eaten: Math.round(day.grams), target })}
          {/if}
        </b>
        <span class="muted"><Icon name="chevron" size={18} /></span>
      </a>
      {#if target !== null}
        <div class="bar" aria-hidden="true"><span style:width="{share * 100}%"></span></div>
      {:else if nutrition.target.kind === 'perKg'}
        <p class="small no-weight">
          <a href="#/body/weight">{t('nutrition.card.noWeight')}</a>
          <a class="muted" href="#/nutrition-settings">{t('nutrition.card.orFixed')}</a>
        </p>
      {/if}
      <div class="chips">
        {#each nutrition.quick as grams, i (i)}
          <button type="button" class="chip quick" aria-label={t('nutrition.chip.label', { n: grams })} onclick={() => quick(grams)}>{t('nutrition.chip', { n: grams })}</button>
        {/each}
        <button type="button" class="chip quick" aria-label={t('nutrition.chip.more')} onclick={() => (adding = true)}>…</button>
      </div>
    {:else}
      <a class="top" href="#/nutrition">
        <span class="kicker">{t('nutrition.creatine')}</span>
        <span class="muted"><Icon name="chevron" size={18} /></span>
      </a>
    {/if}

    {#if nutrition.creatine && run}
      <div class="creatine" class:split={nutrition.protein}>
        <CreatineChecks {run} {date} />
        <p class="muted small line">
          {#if run.cycle}{cycleText(run.cycle)} · {/if}{t('nutrition.last', { n: run.lastDays, days: CREATINE_WINDOW_DAYS })}
        </p>
      </div>
    {/if}
  </section>

  {#if nutrition.protein}
    <AddProteinSheet bind:open={adding} {date} />
  {/if}
{/if}

<style>
  .nutrition {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    color: inherit;
    text-decoration: none;
  }
  .kicker {
    flex: 1;
    min-width: 0;
    font-family: var(--font-display);
    font-size: 13px;
    font-weight: 800;
    color: var(--accent);
  }
  .amount {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .amount.quiet {
    font-size: 15px;
    font-weight: 700;
    color: var(--muted);
    white-space: normal;
    text-align: right;
  }
  .bar {
    height: 6px;
    border-radius: 3px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent-bar);
    transition: width var(--dur) var(--ease);
  }
  .no-weight {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    margin: 0;
  }
  .no-weight a:first-child {
    color: var(--accent);
    font-weight: 600;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .quick {
    min-width: 56px;
    justify-content: center;
    border: 0;
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .creatine.split {
    border-top: 1px solid var(--border);
    padding-top: 4px;
  }
  .line {
    margin: 0;
  }
</style>
