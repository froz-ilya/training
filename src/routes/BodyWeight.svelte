<script lang="ts">
  import Header from '../components/Header.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import TrendChart, { type TrendPoint } from '../components/progress/TrendChart.svelte';
  import WeighInSheet from '../components/body/WeighInSheet.svelte';
  import { weightChangeText } from '../lib/bodyWeight';
  import { fmtKg } from '../lib/coach/text';
  import { daysBetween, fmtDate, toISODate } from '../lib/dates';
  import { db } from '../lib/db/schema';
  import { fmtNumber, t } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { creatineSince } from '../lib/nutrition/since.svelte';
  import type { BodyWeight } from '../lib/types';

  const log = live(() => db.bodyWeights.orderBy('date').toArray());
  const entries = $derived(log.value ?? []);
  const newestFirst = $derived([...entries].reverse());
  const latest = $derived(entries[entries.length - 1]);
  const points = $derived(entries.map((e): TrendPoint => ({ date: e.date, value: e.kg, label: '' })));

  const today = toISODate();
  /** About the first weeks of a creatine run, when the water it brings shows on the scales. */
  const WATER_NOTE_DAYS = 56;
  /** The start of the current creatine run, marked on the chart: the one place creatine meets a number here. */
  const since = creatineSince();
  const marks = $derived(since.value ? [{ date: since.value, label: t('nutritionContext.since', { date: fmtDate(since.value, { day: 'numeric', month: 'short' }) }) }] : []);
  /** Dates of the marks drawn in the chart's current range. */
  let shownMarks = $state<string[]>([]);
  /**
   * The water note belongs with the first weeks of a run: only while the mark is on the chart's range
   * shown and the run started at most `WATER_NOTE_DAYS` ago.
   */
  const marked = $derived(!!since.value && shownMarks.includes(since.value) && daysBetween(since.value, today) <= WATER_NOTE_DAYS);
  let open = $state(false);
  /** The weigh-in being changed; null when adding one. */
  let editing = $state<BodyWeight | null>(null);

  function add() {
    editing = null;
    open = true;
  }

  function edit(entry: BodyWeight) {
    editing = entry;
    open = true;
  }
</script>

<div class="page">
  <Header title={t('progress.weight')} backTo="/body" />

  {#if !log.value}
    <Skeleton />
  {:else if !latest}
    <div class="empty">
      <p>{t('progress.weight.empty')}</p>
      <button class="btn btn-primary" onclick={add}>{t('progress.weight.log')}</button>
    </div>
  {:else}
    <div class="content-in">
      <div class="card now">
        <b>{fmtKg(latest.kg)}</b>
        <span class="muted small">{fmtDate(latest.date)}</span>
        {#if entries.length >= 2}<span class="small">{weightChangeText(entries)}</span>{/if}
      </div>

      <button class="btn btn-primary btn-block log" onclick={add}>{t('progress.weight.log')}</button>

      {#if points.length >= 2}
        <div class="section">
          <div class="card">
            <TrendChart
              {points}
              {marks}
              bind:shownMarks
              lineLabel={t('progress.weight')}
              format={(value) => fmtNumber(value)}
              unit={t('common.unit.kg')}
              neutral
              summary={t('progress.weight.chartSummary', { value: fmtKg(latest.kg) })}
            />
            {#if marked}<p class="muted small water">{t('nutritionContext.water')}</p>{/if}
          </div>
        </div>
      {/if}

      <div class="section">
        <div class="section-title">{t('progress.weight.history')}</div>
        <div class="list">
          {#each newestFirst as entry (entry.date)}
            <button class="list-item" onclick={() => edit(entry)}>
              <span class="grow">{fmtDate(entry.date)}</span>
              <b>{fmtKg(entry.kg)}</b>
            </button>
          {/each}
        </div>
        <p class="muted small note">{t('progress.weight.note')}</p>
      </div>
    </div>
  {/if}
</div>

<WeighInSheet bind:open {editing} latestKg={latest?.kg} />

<style>
  .now {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 8px;
  }
  .now b {
    font-family: var(--font-display);
    font-size: 32px;
    font-weight: 800;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }
  .log {
    margin-top: 12px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .list-item b {
    font-variant-numeric: tabular-nums;
  }
  .water {
    margin: 10px 0 0;
  }
  .note {
    margin: 8px 4px 0;
  }
</style>
