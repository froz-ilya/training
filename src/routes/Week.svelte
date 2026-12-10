<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import WeekNutritionRows from '../components/nutrition/WeekNutritionRows.svelte';
  import WeekStrip from '../components/coach/WeekStrip.svelte';
  import { nextWorkoutDraft } from '../components/coach/NextWorkoutCard.svelte';
  import { loadFirstWeek, loadNextWorkout, loadPastWeek, loadSlotDraft, loadWeek, loadWeekPlan } from '../lib/coach/data';
  import { isEmptyWeek } from '../lib/coach/planView';
  import { regionList } from '../lib/coach/planText';
  import { weekStart } from '../lib/coach/summary';
  import { fmtDate, fromISODate, isDay, toISODate } from '../lib/dates';
  import { activeWorkout, createFromPlan } from '../lib/db/repo';
  import { fmtNumber, t, tn } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { go, replace, route } from '../lib/router.svelte';
  import { settings } from '../lib/settings.svelte';
  import { today } from '../lib/today.svelte';
  import { typeTitle } from '../lib/workout/title';
  import type { BodyRegion } from '../lib/types';

  /*
   * Неделя: this calendar week, Monday to Sunday (src/lib/coach/week.ts). Nothing on it is stored.
   * The header's gear opens Настройка плана, the only place the coach's mode shows. Plan mode adds the
   * week's slots (План недели). The full next-workout card is Today's; here one row names the
   * next workout and starts it as the card would, so «Затем на этой неделе» still has its anchor.
   */
  // The page is re-mounted when the query changes, so these are constants. A past week shows only what
  // was done: the plan, the next workout and what's still short belong to this one.
  const current = weekStart(toISODate());
  const asked = route.query.get('from');
  const monday = isDay(asked) && weekStart(asked) < current ? weekStart(asked) : current;
  const past = monday !== current;
  const data = live(async () => (past ? { past: await loadPastWeek(monday) } : { now: await loadWeek() }));
  const first = live(loadFirstWeek);
  function shift(weeks: number) {
    const date = fromISODate(monday);
    date.setDate(date.getDate() + weeks * 7);
    const next = toISODate(date);
    replace(next >= current ? '/week' : `/week?from=${next}`);
  }
  // Null in History mode. Settings aren't in the tables the query follows, so they're its input.
  const weekPlan = live(() => loadWeekPlan(), () => [settings.plan, settings.regionGoals, settings.planMode]);
  const plan = $derived(weekPlan.value);
  /** Null with no workout open; undefined while loading, so the next-workout card doesn't flash first. */
  const active = live(async () => (await activeWorkout()) ?? null);
  const view = $derived(data.value?.now);
  const shownWeek = $derived(data.value?.past ?? view);

  const mode = $derived(settings.planMode);
  /** The count Today's week strip and the next-workout card go by: Plan mode against the plan's core slots. */
  const progress = $derived(mode === 'plan' && weekPlan.value === undefined ? undefined : view && (plan ? { done: view.progress.done, total: plan.state.slots.filter((slot) => slot.core).length } : view.progress));
  /** The next workout's name, as the row shows it; none with nothing to start. */
  const nextTitle = $derived(mode === 'plan' ? (plan?.upNext && typeTitle(plan.upNext.groups, [])) : view?.next && typeTitle(view.next.groups, view.next.partners));
  /** A week of another year names it. */
  const day = (date: string) => fmtDate(date, { day: 'numeric', month: 'short', ...(date.slice(0, 4) !== current.slice(0, 4) && { year: 'numeric' }) });
  const range = $derived(shownWeek ? t('week.range', { from: day(shownWeek.strip[0].date), to: day(shownWeek.strip[6].date) }) : '');
  /**
   * Regions short this week. History mode: Focus regions, which Focus no longer fills. Plan mode: what
   * the week stays short of after what's done and the workouts still planned (weekState()), so a
   * line never promises work the plan doesn't have. `short` is this week's own part, `carry` what last
   * week left short (`WeekState.short`'s `carry`), so the range on the region's row and its line agree.
   */
  const short = $derived<{ region: BodyRegion; short: number; carry: number }[]>(
    mode === 'history'
      ? (view?.regions ?? []).filter((row) => row.goal === 'focus' && row.state === 'short').map((row) => ({ region: row.region, short: row.short, carry: 0 }))
      : (plan?.state.short ?? []).map((s) => ({ region: s.region, short: Math.max(0, Math.round(s.sets) - (s.carry ?? 0)), carry: s.carry ?? 0 })),
  );
  /** One full sentence per region: this week's own, own plus last week's, or last week's alone. */
  function shortLine(row: { region: BodyRegion; short: number; carry: number }): string {
    const region = t(`exercises.region.${row.region}`);
    if (!row.carry) return tn('week.short', row.short, { region });
    if (!row.short) return tn('week.short.lastWeek', row.carry, { region });
    return tn('week.short.withCarry', row.short, { region, carry: fmtNumber(row.carry) });
  }

  /** Regions with a range to reach this week, and how many are there already. */
  const ranged = $derived((shownWeek?.regions ?? []).filter((row) => row.state !== 'paused' && row.state !== 'rare'));
  const reached = $derived(ranged.filter((row) => row.state !== 'short').length);
  /** Along a bar that ends at the top of the range; past it the bar is simply full. */
  const along = (sets: number, high: number) => `${Math.min(100, (sets / high) * 100)}%`;

  let starting = $state(false);

  /** Starts what the next-workout card would: the plan's next slot, or the rotation's next workout. */
  async function startNext() {
    if (starting) return;
    starting = true;
    try {
      if (mode === 'plan') {
        const draft = plan?.upNext && (await loadSlotDraft(plan.upNext.letter));
        if (draft) go(`/workout/${await createFromPlan(draft, 'active')}`);
      } else {
        const next = await loadNextWorkout();
        if (next) go(`/workout/${await createFromPlan(nextWorkoutDraft(next), 'active')}`);
      }
    } finally {
      starting = false;
    }
  }
</script>

<div class="page">
  <Header title={t('week.title')} backTo="/">
    {#snippet actions()}
      <button class="icon-btn" aria-label={t('week.setup')} onclick={() => go('/plan-setup')}><Icon name="gear" /></button>
    {/snippet}
  </Header>

  <div class="pager">
    <button class="icon-btn" aria-label={t('week.prev')} disabled={!first.value || monday <= first.value} onclick={() => shift(-1)}><Icon name="back" /></button>
    <h2>{range}</h2>
    <button class="icon-btn" aria-label={t('week.next')} disabled={!past} onclick={() => shift(1)}><Icon name="chevron" /></button>
  </div>

  {#if shownWeek}
    <div class="content-in stack">
      {#if data.value?.past}
        <span class="progress">{tn('common.workouts', data.value.past.workouts)}</span>
        <div class="card strip-card">
          <WeekStrip days={shownWeek.strip} />
          <WeekNutritionRows dates={shownWeek.strip.map((day) => day.date)} today={today.date} />
        </div>
      {:else if view}
      {#if progress}
        <span class="progress">
          {progress.done < progress.total ? t('coach.week.progress', { done: progress.done, total: progress.total }) : tn('coach.week.count', progress.done)}
        </span>
      {/if}

      <div class="card strip-card">
        <WeekStrip days={view.strip} />
        <!-- Protein and creatine next to the week, never feeding it (docs/plan-nutrition.md, N4). -->
        <WeekNutritionRows dates={view.strip.map((day) => day.date)} today={today.date} />
      </div>

      {#if active.value}
        <a class="card pressable resume" href="#/workout/{active.value.id}">
          <span class="grow">{t('workout.inProgress')}</span>
          <span class="btn btn-primary">{t('workout.resume')}</span>
        </a>
      {/if}
      {#if mode === 'plan' && plan}
        {#if isEmptyWeek(plan.planned)}
          <a class="card pressable plan-empty" href="#/week-plan">
            <span class="grow">{t('freq.empty.title')}</span>
            <Icon name="chevron" size={18} />
          </a>
        {:else}
          <div class="card plan">
            <a class="plan-head" href="#/week-plan">
              <span class="grow plan-title">{t('week.plan.link')}</span>
              <Icon name="chevron" size={18} />
            </a>
            <ol class="slots">
              {#each plan.state.slots as slot (slot.letter)}
                <li class="slot {slot.status}" class:reserve={!slot.core}>
                  <span class="letter">{#if slot.status === 'done'}<Icon name="check" size={14} />{:else}{slot.letter}{/if}</span>
                  <span class="slot-text">
                    <span class="slot-name">{t(slot.core ? 'planner.slot.core' : 'planner.slot.reserve', { letter: slot.letter })}</span>
                    <span class="muted small">
                      {#if slot.status === 'done'}{t('planner.slot.done')}{:else if slot.status === 'next'}{t('planner.slot.next')} · {t('week.plan.minutes', { n: slot.minutes })}{:else if slot.status === 'open'}{t('week.plan.minutes', { n: slot.minutes })}{:else}{t(`planner.slot.${slot.status}`)}{/if}
                    </span>
                  </span>
                </li>
              {/each}
            </ol>
          </div>
        {/if}
      {/if}
      {#if active.value === null && nextTitle}
        <div class="card next">
          <span class="grow">
            <span class="muted small">{t('coach.next.title')}</span>
            <span class="next-title">{nextTitle}</span>
          </span>
          <button class="btn btn-primary" disabled={starting} onclick={startNext}><Icon name="play" size={18} />{t('common.start')}</button>
        </div>
      {/if}
      {#if mode === 'history' && view.ahead.length}
        <p class="muted small note">{t('week.then', { types: view.ahead.map((type) => typeTitle(type.groups, type.partners)).join(' → ') })}</p>
      {/if}
      {/if}
    </div>

    <section class="section">
      <h2 class="section-title">{t('week.regions.title')}<span class="caption">{t('week.regions.caption')}</span></h2>
      <div class="card regions">
        {#if ranged.length}
          <p class="reached">{t('week.regions.reached', { done: reached, total: ranged.length })}</p>
        {/if}
        {#each shownWeek.regions as row (row.region)}
          {@const done = row.state === 'within' || row.state === 'over'}
          <div class="region" class:paused={row.state === 'paused'}>
            <span class="line">
              <span class="name">
                {#if row.goal === 'focus'}<span class="focus" aria-hidden="true"><Icon name="target" size={13} /></span>{/if}
                {t(`exercises.region.${row.region}`)}
              </span>
              {#if row.state === 'paused'}
                <span class="value">{t('week.regions.paused')}</span>
              {:else if row.state === 'rare'}
                <span class="value">{fmtNumber(Math.round(row.sets))}<span class="muted"> · {t('week.regions.rare')}</span></span>
              {:else}
                <span class="value">
                  {#if done}<span class="tick" aria-hidden="true"><Icon name="check" size={13} /></span>{/if}
                  {fmtNumber(Math.round(row.sets))}<span class="muted">{' / '}{fmtNumber(row.range.low)}–{fmtNumber(row.range.high)}</span>
                </span>
              {/if}
            </span>
            {#if row.state !== 'paused' && row.state !== 'rare'}
              <!-- The numbers above say the same, so the bar is decoration to a screen reader. -->
              <span class="bar" class:done aria-hidden="true">
                <i style:width={along(row.sets, row.range.high)}></i>
                <b style:left={along(row.range.low, row.range.high)}></b>
              </span>
            {/if}
          </div>
        {/each}
        {#if ranged.length}
          <p class="muted small key">{t('week.regions.key')}</p>
        {/if}
      </div>
      {#if shownWeek.regions.some((row) => row.state === 'paused')}
        <p class="muted small note">{t('week.regions.pausedHint')}</p>
      {/if}
      {#if !past && short.length}
        <ul class="short">
          {#each short as row (row.region)}
            <li class="small">{shortLine(row)}</li>
          {/each}
        </ul>
        <p class="muted small note">{t(mode === 'history' ? 'week.short.hint' : plan?.state.short.every((s) => s.lastWeek) ? 'week.short.lastWeekHint' : 'week.short.planHint')}</p>
        {#if mode === 'plan' && plan?.state.short.some((s) => s.none)}
          <p class="muted small note">{t('weekPlan.shortNone', { regions: regionList((plan?.state.short ?? []).filter((s) => s.none).map((s) => s.region)) })}</p>
        {/if}
      {/if}
    </section>

    {#if !past && mode === 'plan'}
      <section class="section">
        <div class="list">
          <a class="list-item" href="#/frequency">
            <span class="grow title">{t('week.freq.link')}</span>
            <Icon name="chevron" size={18} />
          </a>
        </div>
      </section>
    {/if}
  {/if}
</div>

<style>
  .pager {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
  }
  .pager h2 {
    flex: 1;
    margin: 0;
    text-align: center;
    font-size: 17px;
  }
  .pager button:disabled {
    opacity: 0.3;
  }
  .progress {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 800;
  }
  .strip-card {
    padding: 10px 8px;
  }
  .next {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .next .grow {
    display: flex;
    flex-direction: column;
  }
  .next-title {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 800;
    overflow-wrap: anywhere;
  }
  .resume {
    display: flex;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;
    font-weight: 700;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .note {
    margin: 0 4px;
  }
  .note + .note {
    margin-top: 8px;
  }
  .plan-empty {
    display: flex;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;
    font-weight: 600;
  }
  .plan {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .plan-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    margin: -12px 0 -6px;
    color: inherit;
    text-decoration: none;
  }
  .plan-title {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 17px;
  }
  .slots {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .slot {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .letter {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--surface-2);
    font-weight: 800;
  }
  .slot.next .letter {
    background: var(--accent);
    color: var(--on-tone);
  }
  .slot.done .letter {
    color: var(--good);
  }
  .slot.missed,
  .slot.closed {
    color: var(--muted);
  }
  .slot-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .slot-name {
    font-weight: 600;
  }
  .caption {
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }
  .regions {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .reached {
    margin: 0;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 17px;
  }
  .region {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 14px;
  }
  .line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .bar {
    position: relative;
    height: 8px;
    border-radius: 4px;
    background: var(--surface-2);
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 4px;
    background: var(--accent-bar);
  }
  .bar.done i {
    background: var(--good);
  }
  /* Where the range starts: the bar has to get here. */
  .bar b {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--text-2);
  }
  .tick {
    color: var(--good);
    vertical-align: -1px;
  }
  .key {
    margin: 0;
  }
  .name {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .focus {
    color: var(--accent);
    vertical-align: -1px;
  }
  .value {
    flex-shrink: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .value .muted {
    font-weight: 500;
  }
  .paused {
    color: var(--muted);
  }
  .paused .value {
    font-weight: 600;
  }
  .short {
    margin: 12px 4px 4px;
    padding-left: 18px;
  }
</style>
