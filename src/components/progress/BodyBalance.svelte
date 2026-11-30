<script lang="ts">
  import Sheet from '../Sheet.svelte';
  import BodyMap from './BodyMap.svelte';
  import { hasEnoughHistory, regionRange, regionStatus, type BodyLoad, type RegionStatus } from '../../lib/coach/balance';
  import { MANY_FOCUS } from '../../lib/coach/focus';
  import { RARE_DAYS } from '../../lib/coach/planner';
  import { SMALL } from '../../lib/coach/budget';
  import { MUSCLE_OF } from '../../lib/catalog/regions';
  import { go } from '../../lib/router.svelte';
  import { nameOf } from '../../lib/exercises.svelte';
  import { fmtNumber, t, tn } from '../../lib/i18n.svelte';
  import { saveSettings, settings } from '../../lib/settings.svelte';
  import type { BodyRegion, RegionGoal } from '../../lib/types';

  /** Where the sets go: the map, a short summary, and a sheet with the reason for a region's colour. */
  let { load }: { load: BodyLoad } = $props();

  /** Rows of the summary, in the order they read. */
  const STATUSES: RegionStatus[] = ['less', 'normal', 'more', 'rare', 'paused'];
  /** Choices in the sheet; the first means no goal is stored. */
  const GOALS = ['usual', 'focus', 'maintain', 'rare', 'ignore'] as const;
  const SHARES_SHOWN = 6;
  /** Rows of other exercises before "Show all": a big muscle has twenty. */
  const OTHERS_SHOWN = 6;

  let picked = $state<BodyRegion | null>(null);
  let open = $state(false);
  let allOthers = $state(false);

  const enough = $derived(hasEnoughHistory(load));
  const rows = $derived(
    load.regions.map((row) => {
      const goal = settings.regionGoals[row.region];
      const status = enough ? regionStatus(row, goal) : null;
      const name = t(`exercises.region.${row.region}`);
      const sets = t('progress.body.perWeek', { sets: tn('common.sets', row.perWeek) });
      return { ...row, goal, status, name, sets, label: status ? `${name}: ${sets}, ${t(`progress.body.status.${status}`)}` : name };
    }),
  );
  const row = $derived(rows.find((r) => r.region === picked));
  const focusCount = $derived(Object.values(settings.regionGoals).filter((goal) => goal === 'focus').length);
  const range = $derived(row && regionRange(row.region, row.goal));

  function pick(region: BodyRegion) {
    picked = region;
    allOthers = false;
    open = true;
  }

  /**
   * History mode freezes Focus on a muscle outside `SMALL` (src/lib/coach/mode.ts), so a goal set there
   * would do nothing: the sheet says so and offers the switch, which the user makes, never the app.
   */
  const frozen = $derived(row?.goal === 'focus' && settings.planMode === 'history' && !SMALL.includes(MUSCLE_OF[row.region]));
  /** History mode keeps Focus on a small muscle to a set more, with no new exercise. */
  const setOnly = $derived(row?.goal === 'focus' && settings.planMode === 'history' && SMALL.includes(MUSCLE_OF[row.region]));
  /** Plan mode: Focus doesn't run there (mode.ts); the week plan fills towards the goal's range instead. */
  const planHint = $derived(settings.planMode === 'plan' && (row?.goal === 'focus' || row?.goal === 'maintain') ? row.goal : null);

  function usePlanMode() {
    settings.planMode = 'plan';
    void saveSettings();
  }

  function openSetup() {
    open = false;
    go('/plan-setup');
  }

  function setGoal(region: BodyRegion, goal: RegionGoal | 'usual') {
    const { [region]: _, ...others } = settings.regionGoals;
    settings.regionGoals = goal === 'usual' ? others : { ...others, [region]: goal };
    void saveSettings();
  }
</script>

<div class="card balance">
  <BodyMap regions={rows} selected={open ? picked : null} onpick={pick} />
  {#if enough}
    <div class="summary">
      {#each STATUSES as status (status)}
        {@const list = rows.filter((r) => r.status === status)}
        {#if (status !== 'paused' && status !== 'rare') || list.length}
        <div class="line">
          <span class="status"><i class="dot {status}"></i>{t(`progress.body.status.${status}`)} <span class="muted">{fmtNumber(list.length)}</span></span>
          {#if status !== 'normal' && list.length}
            <div class="chips">
              {#each list as item (item.region)}
                <button class="chip" aria-label={item.label} onclick={() => pick(item.region)}>
                  {item.name}<span class="muted">{fmtNumber(item.perWeek)}</span>
                </button>
              {/each}
            </div>
          {/if}
        </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>
<p class="muted small note">{enough ? t('progress.body.note') : t('progress.body.notEnough')}</p>

<Sheet bind:open title={row?.name}>
  {#if row && range}
    <div class="stack">
      {#if row.status}
        <div>
          <div class="verdict"><i class="dot {row.status}"></i>{row.status === 'ignored' || row.status === 'paused' || row.status === 'rare' ? t(`progress.body.status.${row.status}`) : row.sets}</div>
          {#if row.status === 'rare'}
            <p class="muted small reason">{t('progress.body.reason.rare', { sets: row.sets })}</p>
          {:else if row.status !== 'ignored'}
            <p class="muted small reason">{t(`progress.body.reason.${row.status}`, { low: fmtNumber(range.low), high: fmtNumber(range.high) })}</p>
          {/if}
        </div>
      {/if}

      <div class="field">
        <span class="label" id="region-goal">{t('progress.body.goal')}</span>
        <div class="segmented goals" role="radiogroup" aria-labelledby="region-goal">
          {#each GOALS as goal (goal)}
            {@const active = (row.goal ?? 'usual') === goal}
            <button role="radio" aria-checked={active} class:active onclick={() => setGoal(row.region, goal)}>{t(`progress.body.goal.${goal}`)}</button>
          {/each}
        </div>
        {#if frozen}
          <p class="muted small reason">{t('week.goalHistory')}</p>
          <div class="setup">
            <button class="btn btn-primary" onclick={usePlanMode}>{t('week.goalSwitch')}</button>
            <button class="btn btn-ghost" onclick={openSetup}>{t('week.setup')}</button>
          </div>
        {:else}
          <p class="muted small reason">
            {setOnly
              ? t('week.goalHintSmall')
              : planHint
                ? t(`week.goalHintPlan.${planHint}`)
                : row.goal === 'rare'
                  ? t('progress.body.goalHint.rare', { days: fmtNumber(RARE_DAYS) })
                  : t(`progress.body.goalHint.${row.goal ?? 'usual'}`)}
          </p>
        {/if}
        {#if row.goal === 'focus' && focusCount > MANY_FOCUS && settings.planMode === 'history'}
          <p class="muted small reason">{t('progress.body.goalShared')}</p>
        {/if}
      </div>

      <div>
        <div class="section-title">{t('progress.overview')}</div>
        {#if row.shares.length}
          <div class="list">
            {#each row.shares.slice(0, SHARES_SHOWN) as share (share.exercise.id)}
              <a class="list-item" href="#/exercise/{share.exercise.id}">
                <span class="share">
                  <span class="title">{nameOf(share.exercise)}</span>
                  <span class="sub">{tn('common.sets', share.sets)}{share.weight === 0.5 ? ` · ${t('progress.body.helper')}` : share.weight === 0.25 ? ` · ${t('progress.body.quarter')}` : ''}</span>
                </span>
              </a>
            {/each}
          </div>
        {:else}
          <p class="muted small reason">{t('progress.body.noSets')}</p>
        {/if}
      </div>

      {#if row.others.length}
        <div>
          <div class="section-title">{t('progress.body.others')}</div>
          <div class="list">
            {#each allOthers ? row.others : row.others.slice(0, OTHERS_SHOWN) as exercise (exercise.id)}
              <a class="list-item" href="#/exercise/{exercise.id}">
                <span class="share">
                  <span class="title">{nameOf(exercise)}</span>
                  <span class="sub">{t(`exercises.equipment.${exercise.equipment}`)}</span>
                </span>
              </a>
            {/each}
          </div>
          {#if !allOthers && row.others.length > OTHERS_SHOWN}
            <button class="btn btn-ghost btn-block more" onclick={() => (allOthers = true)}>{t('exercise.all', { n: fmtNumber(row.others.length) })}</button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</Sheet>

<style>
  .balance {
    /* Grey, and not the grey of a region with nothing to say yet. */
    --paused: color-mix(in srgb, var(--muted) 55%, var(--surface-3));
    --rare: color-mix(in srgb, var(--muted) 30%, var(--surface-3));
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .note {
    margin: 8px 4px 0;
  }
  .summary {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .line {
    display: flex;
    flex-direction: column;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 15px;
    font-weight: 600;
  }
  .dot {
    flex-shrink: 0;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--surface-3);
  }
  .dot.less {
    background: var(--cool);
  }
  .dot.normal {
    background: var(--good);
  }
  .dot.more {
    background: var(--warn);
  }
  .dot.paused {
    background: var(--paused);
  }
  /* Rare on purpose: neutral, never the colour for short. */
  .dot.rare {
    background: var(--rare);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0 6px;
  }
  .chip {
    border: 0;
    margin-block: 3px;
    padding: 3px 9px;
    color: var(--text);
    font-size: 13px;
    cursor: pointer;
    gap: 5px;
  }
  .verdict {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 800;
  }
  .reason {
    margin: 4px 0 0;
  }
  /* Five choices share a phone's width, and German and Russian run long: each takes what its word needs. */
  .goals button {
    flex: 1 1 auto;
    padding: 0 2px;
    font-size: 13px;
  }
  .setup {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }
  .share {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .more {
    margin-top: 8px;
  }
</style>
