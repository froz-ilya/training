<script lang="ts">
  import Header from '../components/Header.svelte';
  import Sheet from '../components/Sheet.svelte';
  import { loadWeekPlan } from '../lib/coach/data';
  import { coverBars, fitLevers, isEmptyWeek, optionNeeds } from '../lib/coach/planView';
  import { labelText, regionList, regionName } from '../lib/coach/planText';
  import { choosePlanOption } from '../lib/db/repo';
  import { fmtNumber, t } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { go } from '../lib/router.svelte';
  import { normalizePlan, saveSettings, settings } from '../lib/settings.svelte';
  import type { PlanOption } from '../lib/coach/planner';
  import type { BodyRegion, PlanSettings, RegionGoal } from '../lib/types';

  /*
   * Сколько ходить: the planner's options for this week (planner.ts, step 4). With a range, one per
   * day count; with a pinned count, lengths at that count. Each shows its length, what it covers and
   * a bar per region. When the goals don't fit, the three ways out are offered, and nothing changes
   * until the user picks one: the app never adds a day, lengthens workouts or trims a goal itself.
   * Picking stores the week's option (`PlanWeek`) and opens План недели.
   */
  const GOALS = ['usual', 'focus', 'maintain', 'rare', 'ignore'] as const;

  // The plan is rebuilt from settings, which aren't in the database's tables the query follows.
  const data = live(() => loadWeekPlan(), () => [settings.plan, settings.regionGoals, settings.planMode]);
  const view = $derived(data.value);
  const planned = $derived(view?.planned);
  const empty = $derived(planned ? isEmptyWeek(planned) : false);

  const keyOf = (option: PlanOption) => `${option.slots}-${option.minutes}`;
  let picked = $state<string | null>(null);
  const current = $derived(view ? view.planned.options[view.state.option] : undefined);
  const selected = $derived(planned?.options.find((o) => keyOf(o) === picked) ?? current);

  const plan = $derived(settings.plan);
  const levers = $derived(
    planned?.doesntFit ? fitLevers(planned.doesntFit, plan, Math.min(...planned.options.map((o) => o.slots))) : undefined,
  );
  const intro = $derived.by(() => {
    if (!planned?.options.length) return '';
    if (planned.pinned) return t('freq.intro.pinned', { n: planned.options[0].slots, minutes: plan.maxMinutes });
    const counts = planned.options.map((o) => o.slots);
    return t('freq.intro.range', { min: Math.min(...counts), max: Math.max(...counts), minutes: plan.maxMinutes });
  });

  let goalsOpen = $state(false);

  function savePlan(patch: Partial<PlanSettings>) {
    settings.plan = normalizePlan({ ...$state.snapshot(settings.plan), ...patch });
    void saveSettings();
  }

  function setGoal(region: BodyRegion, goal: RegionGoal | 'usual') {
    const { [region]: _, ...others } = settings.regionGoals;
    settings.regionGoals = goal === 'usual' ? others : { ...others, [region]: goal };
    void saveSettings();
  }

  async function use() {
    if (!view || !selected) return;
    await choosePlanOption(view.choices.week, view.planned.pinned ? { slots: selected.slots, minutes: selected.minutes } : { slots: selected.slots });
    go('/week-plan');
  }

  function usePlanMode() {
    settings.planMode = 'plan';
    void saveSettings();
  }
</script>

<div class="page">
  <Header title={t('freq.title')} backTo="/week" />

  {#if view === null}
    <div class="card stack content-in">
      <p>{t('freq.off')}</p>
      <button class="btn btn-primary" onclick={usePlanMode}>{t('week.goalSwitch')}</button>
    </div>
  {:else if view && planned}
    <div class="content-in stack">
      {#if empty}
        <div class="card stack">
          <h2 class="empty-title">{t('freq.empty.title')}</h2>
          <p class="muted small">{t('freq.empty.text')}</p>
          <a class="btn" href="#/plan-setup">{t('week.setup')}</a>
        </div>
      {:else}
        <p class="muted small note">
          {intro}
          {#if !planned.pinned && plan.days.more}{t('freq.intro.extra')}{/if}
        </p>

        {#if planned.doesntFit && levers}
          {@const fit = planned.doesntFit}
          <div class="card stack fit" role="status">
            {#if levers.moreDays || levers.longer}
              <p class="fit-needs">{t('planner.fit.needs', { slots: fit.needs.slots, minutes: fit.needs.minutes, max: plan.maxMinutes })}</p>
            {:else}
              <p class="small">{t('planner.fit.onlyTrim', { regions: regionList(fit.trim) })}</p>
            {/if}
            <div class="levers">
              {#if levers.moreDays}
                {@const lever = levers.moreDays}
                <button class="btn" onclick={() => savePlan(lever.patch)}>{t('planner.fit.moreDays', { n: lever.days })}</button>
              {/if}
              {#if levers.longer}
                {@const lever = levers.longer}
                <button class="btn" onclick={() => savePlan(lever.patch)}>
                  {lever.short.length
                    ? t('planner.fit.longerShort', { minutes: lever.minutes, regions: regionList(lever.short) })
                    : t('planner.fit.longer', { minutes: lever.minutes })}
                </button>
              {/if}
              {#if levers.trim.length}
                <button class="btn" onclick={() => (goalsOpen = true)}>{t('planner.fit.trim')}</button>
              {/if}
            </div>
            <p class="muted small">{t('planner.fit.nothingChanges')}</p>
          </div>
        {/if}

        <div class="options" role="radiogroup" aria-label={t('freq.title')}>
          {#each planned.options as option, i (keyOf(option))}
            {@const on = selected === option}
            <button class="card option pressable" class:on role="radio" aria-checked={on} onclick={() => (picked = keyOf(option))}>
              <span class="head">
                <span class="length">{t('planner.option.length', { slots: option.slots, minutes: option.minutes })}</span>
                {#if i === planned.recommended}<span class="tag accent">{t('planner.option.recommended')}</span>{/if}
                {#if i === view.state.option}<span class="tag">{t('freq.thisWeek')}</span>{/if}
              </span>
              {#if optionNeeds(option) !== undefined}
                <span class="muted small">{t('planner.option.needs', { minutes: optionNeeds(option)! })}</span>
              {/if}
              <span class="covers small">{labelText(option.label)}</span>
              <span class="bars">
                {#each coverBars(option, planned.paused) as bar (bar.region)}
                  {@const value =
                    bar.state === 'paused'
                      ? t('freq.cover.paused')
                      : bar.state === 'short'
                        ? t('freq.cover.short', { planned: Math.round(bar.planned), need: Math.round(bar.need), short: bar.short })
                        : t('freq.cover.met', { planned: Math.round(bar.planned), need: Math.round(bar.need) })}
                  <span class="bar-row {bar.state}" aria-label={t('freq.cover.aria', { region: regionName(bar.region), value })}>
                    <span class="bar-name" aria-hidden="true">{regionName(bar.region)}</span>
                    <span class="track" aria-hidden="true">
                      {#if bar.state !== 'paused'}<span class="fill" style:width="{Math.round(bar.fill * 100)}%"></span>{/if}
                    </span>
                    <span class="bar-value" aria-hidden="true">{bar.state === 'paused' ? value : `${fmtNumber(Math.round(bar.planned))}/${fmtNumber(Math.round(bar.need))}`}</span>
                  </span>
                {/each}
              </span>
            </button>
          {/each}
        </div>

        <button class="btn btn-primary btn-lg btn-block" disabled={!selected} onclick={use}>{t('freq.use')}</button>
      {/if}
    </div>
  {/if}
</div>

<Sheet bind:open={goalsOpen} title={t('freq.goals.title')}>
  <div class="stack">
    {#each planned?.doesntFit?.trim ?? [] as region (region)}
      {@const goal = settings.regionGoals[region] ?? 'usual'}
      <div class="goal">
        <span class="goal-name" id="goal-{region}">{regionName(region)}</span>
        <div class="segmented" role="radiogroup" aria-labelledby="goal-{region}">
          {#each GOALS as choice (choice)}
            <button role="radio" aria-checked={goal === choice} class:active={goal === choice} onclick={() => setGoal(region, choice)}>
              {t(`progress.body.goal.${choice}`)}
            </button>
          {/each}
        </div>
      </div>
    {/each}
    <p class="muted small">{t('freq.goals.hint')}</p>
    <button class="btn btn-block" onclick={() => (goalsOpen = false)}>{t('common.done')}</button>
  </div>
</Sheet>

<style>
  .note {
    margin: 0 4px;
  }
  .empty-title {
    font-size: 19px;
  }
  .fit {
    box-shadow: inset 0 0 0 1.5px var(--warn), var(--shadow);
  }
  .fit-needs {
    font-weight: 700;
  }
  .levers {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .levers .btn {
    flex: 1 1 auto;
  }
  .options {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .option {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    border: 0;
    color: inherit;
    text-align: left;
    font: inherit;
  }
  .option.on {
    box-shadow: inset 0 0 0 2px var(--accent), var(--shadow);
    background: var(--surface-raised);
  }
  .head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
  }
  .length {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 800;
    margin-right: auto;
    font-variant-numeric: tabular-nums;
  }
  .tag {
    font-size: 12px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface-2);
    white-space: nowrap;
  }
  .tag.accent {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .covers {
    color: var(--text-2);
  }
  .bars {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 4px;
  }
  .bar-row {
    display: grid;
    grid-template-columns: minmax(0, 7.5em) minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    font-size: 13px;
  }
  .bar-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .track {
    height: 6px;
    border-radius: 3px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--good);
  }
  .short .fill {
    background: var(--warn);
  }
  .bar-value {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    white-space: nowrap;
  }
  .short .bar-value {
    color: var(--warn);
  }
  .paused {
    color: var(--muted);
  }
  .goal {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .goal-name {
    font-weight: 700;
  }
  .goal .segmented button {
    font-size: 13px;
    padding-inline: 4px;
  }
</style>
