<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import NextWorkoutCard, { type WorkoutDraft } from '../components/coach/NextWorkoutCard.svelte';
  import { loadWeek } from '../lib/coach/data';
  import { fmtDate } from '../lib/dates';
  import { activeWorkout, createFromPlan, planForEditing } from '../lib/db/repo';
  import { fmtNumber, t, tn } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { go } from '../lib/router.svelte';
  import { settings } from '../lib/settings.svelte';
  import { typeTitle } from '../lib/workout/title';
  import type { StripDay } from '../lib/coach/week';

  /*
   * Неделя: this calendar week, Monday to Sunday (src/lib/coach/week.ts). Nothing on it is stored.
   * The mode chip is the only place the coach's mode shows; it opens Настройка плана. Plan mode's
   * slots come with the planner, so until then both modes show the rotation's next workout.
   */
  const data = live(() => loadWeek());
  /** Null with no workout open; undefined while loading, so the next-workout card doesn't flash first. */
  const active = live(async () => (await activeWorkout()) ?? null);
  const view = $derived(data.value);

  const mode = $derived(settings.planMode);
  const range = $derived(
    view ? t('week.range', { from: fmtDate(view.strip[0].date, { day: 'numeric', month: 'short' }), to: fmtDate(view.strip[6].date, { day: 'numeric', month: 'short' }) }) : '',
  );
  /** Focus regions still short, in History mode, where Focus no longer fills them. */
  const short = $derived(mode === 'history' ? (view?.regions ?? []).filter((row) => row.goal === 'focus' && row.state === 'short') : []);

  function dayLabel(day: StripDay): string {
    const name = fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' });
    if (day.today) return t(day.trained ? 'week.day.todayTrained' : 'week.day.today', { day: name });
    return day.trained ? t('week.day.trained', { day: name }) : name;
  }

  async function startDraft(draft: WorkoutDraft) {
    go(`/workout/${await createFromPlan(draft, 'active')}`);
  }

  async function editDraft(draft: WorkoutDraft) {
    go(`/workout/${await planForEditing(draft)}`);
  }
</script>

<div class="page">
  <Header title={t('week.title')} subtitle={range} backTo="/" />

  {#if view}
    <div class="content-in stack">
      <div class="top">
        <span class="progress">
          {view.progress.done < view.progress.total
            ? t('coach.week.progress', { done: view.progress.done, total: view.progress.total })
            : tn('coach.week.count', view.progress.done)}
        </span>
        <button class="chip mode" aria-label={t('week.mode.chip', { mode: t(`week.mode.${mode}`) })} onclick={() => go('/plan-setup')}>
          {t(`week.mode.${mode}`)}<Icon name="chevron" size={14} />
        </button>
      </div>

      <ol class="card strip" aria-label={t('week.strip')}>
        {#each view.strip as day (day.date)}
          <li class="day" class:trained={day.trained} class:today={day.today} class:ahead={day.ahead} aria-label={dayLabel(day)}>
            <span class="weekday" aria-hidden="true">{fmtDate(day.date, { weekday: 'short' })}</span>
            <span class="num" aria-hidden="true">
              {#if day.trained}<Icon name="check" size={16} />{:else}{fmtDate(day.date, { day: 'numeric' })}{/if}
            </span>
          </li>
        {/each}
      </ol>

      {#if active.value}
        <a class="card pressable resume" href="#/workout/{active.value.id}">
          <span class="grow">{t('workout.inProgress')}</span>
          <span class="btn btn-primary">{t('workout.resume')}</span>
        </a>
      {:else if active.value === null}
        {#if mode === 'plan'}<p class="muted small note">{t('week.planPending')}</p>{/if}
        <NextWorkoutCard onstart={startDraft} onedit={editDraft} weekLink={false} />
      {/if}
      {#if view.ahead.length}
        <p class="muted small note">{t('week.then', { types: view.ahead.map((type) => typeTitle(type.groups, type.partners)).join(' → ') })}</p>
      {/if}
    </div>

    <section class="section">
      <h2 class="section-title">{t('week.regions.title')}<span class="caption">{t('week.regions.caption')}</span></h2>
      <div class="card regions">
        {#each view.regions as row (row.region)}
          <div class="region" class:paused={row.state === 'paused'}>
            <span class="name">
              {#if row.goal === 'focus'}<span class="focus" aria-hidden="true"><Icon name="target" size={13} /></span>{/if}
              {t(`exercises.region.${row.region}`)}
            </span>
            {#if row.state === 'paused'}
              <span class="value">{t('week.regions.paused')}</span>
            {:else}
              <span class="value">{fmtNumber(Math.round(row.sets))}<span class="muted"> / {fmtNumber(row.range.low)}–{fmtNumber(row.range.high)}</span></span>
            {/if}
          </div>
        {/each}
      </div>
      {#if view.regions.some((row) => row.state === 'paused')}
        <p class="muted small note">{t('week.regions.pausedHint')}</p>
      {/if}
      {#if short.length}
        <ul class="short">
          {#each short as row (row.region)}
            <li class="small">{tn('week.short', row.short, { region: t(`exercises.region.${row.region}`) })}</li>
          {/each}
        </ul>
        <p class="muted small note">{t('week.short.hint')}</p>
      {/if}
    </section>

    <section class="section">
      <div class="list">
        <a class="list-item" href="#/plan-setup">
          <span class="grow title">{t('week.setup')}</span>
          <Icon name="chevron" size={18} />
        </a>
        <a class="list-item" href="#/gym">
          <span class="grow title">{t('week.gym')}</span>
          <Icon name="chevron" size={18} />
        </a>
      </div>
    </section>
  {/if}
</div>

<style>
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0 8px;
  }
  .progress {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 800;
  }
  .mode {
    border: 0;
    color: var(--text);
    cursor: pointer;
  }
  .strip {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
    margin: 0;
    padding: 10px 8px;
    list-style: none;
  }
  .day {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .weekday {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
    text-transform: capitalize;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  .num {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .ahead .num {
    color: var(--muted);
  }
  .trained .num {
    background: var(--accent);
    color: var(--on-tone);
  }
  .today .num {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .today .weekday {
    color: var(--accent);
  }
  .today.trained .num {
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--accent);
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
  .caption {
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }
  .regions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2px 16px;
    padding: 8px 16px;
  }
  .region {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    min-height: 32px;
    padding: 6px 0;
    font-size: 14px;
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
  @media (max-width: 360px) {
    .regions {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
