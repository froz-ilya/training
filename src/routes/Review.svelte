<script lang="ts">
  import Header from '../components/Header.svelte';
  import BodyMap from '../components/progress/BodyMap.svelte';
  import Icon from '../components/Icon.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import { loadReview } from '../lib/coach/data';
  import type { Count } from '../lib/coach/overview';
  import { isPeriodKey, latestKey, periodKey, shiftKey, YEAR_OPENS, type ReviewKind } from '../lib/coach/review';
  import { fmtSet } from '../lib/coach/text';
  import { regionLevels } from '../lib/catalog/regions';
  import { fmtDate, fromISODate, toISODate } from '../lib/dates';
  import { nameOf } from '../lib/exercises.svelte';
  import { fmtNumber, t, tn } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { replace, route } from '../lib/router.svelte';
  import { fmtMinutes } from '../lib/workout/format';

  /** Rows of a list before "Show all". */
  const SHORT_LIST = 5;

  // The page is re-mounted when the query changes, so these are constants.
  const kind: ReviewKind = route.query.get('kind') === 'year' ? 'year' : 'month';
  const today = toISODate();
  const latest = latestKey(kind, today);
  const asked = route.query.get('at');
  const key = isPeriodKey(kind, asked) && asked <= latest ? asked : latest;
  const data = live(() => loadReview(kind, key));

  let allGrown = $state(false);
  let allStill = $state(false);

  const title = $derived(
    kind === 'year' ? key : fmtDate(`${key}-01`, { month: 'long', year: 'numeric' }),
  );
  const show = (nextKind: ReviewKind, at: string) => replace(`/review?kind=${nextKind}&at=${at}`);
  /** The same time in the other length: a year opens at its latest month, a month at its year. */
  function switchKind(next: ReviewKind) {
    if (next === kind) return;
    if (next === 'year') {
      const year = key.slice(0, 4);
      const open = latestKey('year', today);
      show(next, year < open ? year : open);
    } else show(next, key === today.slice(0, 4) ? latestKey('month', today) : `${key}-12`);
  }

  /** Nothing to compare with when the period before reaches back past the first workout. */
  const compared = $derived(!!data.value?.since && data.value.since <= data.value.period.previous.from);

  function change({ current, previous }: Count): string {
    if (!compared) return '';
    const delta = current - previous;
    if (!delta) return '±0';
    return delta > 0 ? `+${fmtNumber(delta)}` : `−${fmtNumber(-delta)}`;
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  /** The months the calendar shows: the one asked for, or all of a year's. */
  const months = kind === 'month' ? [key] : Array.from({ length: 12 }, (_, i) => `${key}-${pad(i + 1)}`);
  function monthDays(month: string) {
    const [y, m] = month.split('-').map(Number);
    return {
      blank: (fromISODate(`${month}-01`).getDay() + 6) % 7,
      days: Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${pad(i + 1)}`),
    };
  }
  /** 5 January 2026 is a Monday. */
  const weekday = (i: number) => fmtDate(`2026-01-${pad(5 + i)}`, { weekday: 'short' });
  const trained = $derived(new Set(data.value?.days));
  const mostWeekday = $derived(Math.max(1, ...(data.value?.weekdays ?? [])));
  const volume = (kg: number) =>
    kg >= 10000 ? t('review.tonnes', { n: fmtNumber(Math.round(kg / 100) / 10) }) : t('common.kg', { n: fmtNumber(Math.round(kg)) });
  const stats = $derived.by((): { label: string; value: string; delta?: string }[] => {
    const review = data.value;
    if (!review) return [];
    return [
      { label: t('progress.tile.sets'), value: fmtNumber(review.sets.current), delta: change(review.sets) },
      { label: t('progress.tile.bests'), value: fmtNumber(review.bests.current), delta: change(review.bests) },
      ...(review.volumeKg ? [{ label: t('review.volume'), value: volume(review.volumeKg) }] : []),
      ...(review.reps ? [{ label: t('review.reps'), value: fmtNumber(review.reps) }] : []),
      ...(review.minutes ? [{ label: t('review.time'), value: fmtMinutes(review.minutes) }] : []),
      ...(review.average ? [{ label: t('review.average'), value: fmtMinutes(review.average) }] : []),
      { label: t('review.streak'), value: tn('review.weeks', review.weekStreak) },
      ...(review.weight ? [{ label: t('review.weight'), value: t('review.weightLine', { from: fmtNumber(review.weight.from), to: t('common.kg', { n: fmtNumber(review.weight.to) }) }) }] : []),
    ];
  });
  const mostSets = $derived(Math.max(1, ...(data.value?.groups ?? []).map((g) => g.current)));
</script>

<div class="page">
  <Header title={t('review.title')} backTo="/progress" />

  <div class="segmented" role="group">
    {#each ['month', 'year'] as const as option (option)}
      <button class:active={kind === option} aria-pressed={kind === option} onclick={() => switchKind(option)}>{t(`review.${option}`)}</button>
    {/each}
  </div>

  <div class="pager">
    <button class="icon-btn" aria-label={t('review.prev')} disabled={!data.value?.first || key <= data.value.first} onclick={() => show(kind, shiftKey(kind, key, -1))}><Icon name="back" /></button>
    <h2>{title}</h2>
    <button class="icon-btn next" aria-label={t('review.next')} disabled={key >= latest} onclick={() => show(kind, shiftKey(kind, key, 1))}><Icon name="chevron" /></button>
  </div>

  {#if !data.value}
    <Skeleton />
  {:else if kind === 'year' && data.value.first && data.value.first > key}
    <!-- Nothing before this year, and its own summary isn't open yet. -->
    <p class="empty">{t('review.opens', { year: data.value.first, date: fmtDate(`${data.value.first}-${YEAR_OPENS}`, { day: 'numeric', month: 'long' }) })}</p>
  {:else if !data.value.workouts.current}
    <p class="empty">{t('review.empty')}</p>
  {:else}
    {@const review = data.value}
    <div class="content-in">
      <div class="card hero">
        <b>{fmtNumber(review.workouts.current)}</b>
        <span class="label">{t('progress.tile.workouts')}</span>
        {#if compared}
          <span class="pill">{change(review.workouts)}</span>
          <p class="small">{review.period.running ? t('review.running') : t('review.full')}</p>
        {/if}
      </div>

      <div class="stats">
        {#each stats as stat (stat.label)}
          <div class="card stat">
            <span class="name">{stat.label}</span>
            <b>{stat.value}</b>
            {#if stat.delta}<span class="delta">{stat.delta}</span>{/if}
          </div>
        {/each}
      </div>

      <div class="section">
        <h2 class="section-title">{t('progress.calendar')}</h2>
        <div class="card calendar" class:year={kind === 'year'}>
          {#each months as month (month)}
            {@const grid = monthDays(month)}
            <div>
              {#if kind === 'year'}<span class="month-name">{fmtDate(`${month}-01`, { month: 'short' })}</span>{/if}
              <div class="days" role="img" aria-label="{fmtDate(`${month}-01`, { month: 'long' })}: {tn('common.workouts', grid.days.filter((d) => trained.has(d)).length)}">
                {#if kind === 'month'}
                  {#each { length: 7 } as _, i (i)}<span class="head-day">{weekday(i)}</span>{/each}
                {/if}
                {#each { length: grid.blank } as _, i (i)}<span></span>{/each}
                {#each grid.days as day (day)}
                  <span class="day" class:on={trained.has(day)}>{kind === 'month' ? Number(day.slice(8)) : ''}</span>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>

      <div class="section">
        <h2 class="section-title">{t('review.weekdays')}</h2>
        <div class="card columns">
          {#each review.weekdays as count, i (i)}
            <div class="col">
              <span class="value">{count ? fmtNumber(count) : ''}</span>
              <span class="track"><i style:height="{(count / mostWeekday) * 100}%"></i></span>
              <span class="muted small">{weekday(i)}</span>
            </div>
          {/each}
        </div>
      </div>

      {#if review.grown.length}
        {@const [best] = review.grown}
        <div class="section">
          <h2 class="section-title">{t('review.grown')}</h2>
          <a class="card pressable leap" href="#/exercise/{encodeURIComponent(best.exercise.id)}">
            <span class="badge-icon"><Icon name="trophy" /></span>
            <span class="body">
              <span class="muted small">{t('review.leap')}</span>
              <span class="title">{nameOf(best.exercise)}</span>
              <span class="muted small">{fmtSet(best.before, best.exercise.load)} → {fmtSet(best.after, best.exercise.load)}</span>
            </span>
            <b>{t('progress.recordGain', { percent: fmtNumber(Math.round(best.gain * 100)) })}</b>
          </a>
          {#if review.grown.length > 1}
            <div class="list rest">
              {#each allGrown ? review.grown.slice(1) : review.grown.slice(1, SHORT_LIST) as row (row.exercise.id)}
                <a class="list-item" href="#/exercise/{encodeURIComponent(row.exercise.id)}">
                  <span class="body">
                    <span class="head">
                      <span class="title">{nameOf(row.exercise)}</span>
                      <span class="muted small">{t('progress.recordGain', { percent: fmtNumber(Math.round(row.gain * 100)) })}</span>
                    </span>
                    <span class="bar" aria-hidden="true"><i style:width="{(row.gain / best.gain) * 100}%"></i></span>
                    <span class="muted small">{fmtSet(row.before, row.exercise.load)} → {fmtSet(row.after, row.exercise.load)}</span>
                  </span>
                </a>
              {/each}
            </div>
          {/if}
          {#if !allGrown && review.grown.length > SHORT_LIST}
            <button class="btn btn-ghost btn-block more" onclick={() => (allGrown = true)}>{t('exercise.all', { n: review.grown.length })}</button>
          {/if}
          <p class="muted small note">{t('review.grownNote')}</p>
        </div>
      {/if}

      {#if review.top.length}
        <div class="section">
          <h2 class="section-title">{t('review.top')}</h2>
          <div class="list">
            {#each review.top as row, i (row.exercise.id)}
              <a class="list-item" href="#/exercise/{encodeURIComponent(row.exercise.id)}">
                <span class="rank">{i + 1}</span>
                <span class="body"><span class="title">{nameOf(row.exercise)}</span></span>
                <span class="muted small">{tn('common.sets', row.sets)}</span>
              </a>
            {/each}
          </div>
        </div>
      {/if}

      {#if review.still.length}
        <div class="section">
          <h2 class="section-title">{t('review.still')}</h2>
          <div class="list">
            {#each allStill ? review.still : review.still.slice(0, SHORT_LIST) as row (row.exercise.id)}
              <a class="list-item" href="#/exercise/{encodeURIComponent(row.exercise.id)}">
                <span class="body"><span class="title">{nameOf(row.exercise)}</span></span>
                <span class="muted small">{tn('review.stillSessions', row.sessions)}</span>
              </a>
            {/each}
          </div>
          {#if !allStill && review.still.length > SHORT_LIST}
            <button class="btn btn-ghost btn-block more" onclick={() => (allStill = true)}>{t('exercise.all', { n: review.still.length })}</button>
          {/if}
        </div>
      {/if}

      {#if review.regions.main.length}
        <div class="section">
          <h2 class="section-title">{t('workout.summary.muscles')}</h2>
          <div class="card">
            <div class="map"><BodyMap levels={regionLevels(review.regions)} label={t('workout.summary.muscles')} /></div>
            <p class="muted small legend">{t('review.mapNote')}</p>
          </div>
        </div>
      {/if}

      {#if review.groups.length}
        <div class="section">
          <h2 class="section-title">{t('review.groups')}</h2>
          <div class="list">
            {#each review.groups as row (row.group)}
              <div class="list-item static">
                <span class="body">
                  <span class="head">
                    <span class="title">{t(`exercises.group.${row.group}`)}</span>
                    <span class="muted small">{fmtNumber(row.current)}{compared ? ` (${change(row)})` : ''}</span>
                  </span>
                  <span class="bar" aria-hidden="true"><i style:width="{(row.current / mostSets) * 100}%"></i></span>
                </span>
              </div>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .pager {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 12px 0;
  }
  .pager h2 {
    flex: 1;
    margin: 0;
    text-align: center;
    font-size: 18px;
  }
  .pager h2::first-letter {
    text-transform: uppercase;
  }
  .pager button:disabled {
    opacity: 0.3;
  }
  .hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 24px 16px 16px;
    text-align: center;
    background: radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, var(--accent-bar) 24%, transparent), transparent), var(--surface);
  }
  .hero b {
    font-family: var(--font-display);
    font-size: 72px;
    font-weight: 900;
    line-height: 1;
    color: var(--accent);
  }
  .hero .label {
    font-weight: 700;
  }
  .hero p {
    margin: 4px 0 0;
    color: var(--muted);
  }
  .pill {
    padding: 2px 10px;
    border-radius: 999px;
    background: var(--surface-2);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    margin-top: 8px;
  }
  .stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px;
  }
  .stat b {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 800;
  }
  .stat .name,
  .delta {
    font-size: 13px;
    color: var(--muted);
    overflow-wrap: break-word;
  }
  .calendar.year {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px 12px;
  }
  .month-name {
    display: block;
    margin-bottom: 4px;
    font-size: 12px;
    color: var(--muted);
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
  }
  .year .days {
    gap: 2px;
  }
  .head-day {
    text-align: center;
    font-size: 11px;
    color: var(--muted);
  }
  .day {
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    background: var(--surface-2);
    font-size: 13px;
    color: var(--muted);
  }
  .day.on {
    background: var(--accent-fill);
    color: var(--accent-text);
    font-weight: 800;
  }
  .year .day {
    border-radius: 2px;
  }
  .columns {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 8px;
    text-align: center;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .value {
    min-height: 16px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .track {
    display: flex;
    align-items: flex-end;
    height: 72px;
  }
  .track i {
    display: block;
    width: 100%;
    border-radius: 4px 4px 0 0;
    background: var(--accent-bar);
  }
  .leap {
    display: flex;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;
  }
  .leap b {
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 900;
    color: var(--accent);
  }
  .leap .title {
    font-weight: 700;
  }
  .rest {
    margin-top: 8px;
  }
  .rank {
    width: 20px;
    font-family: var(--font-display);
    font-weight: 900;
    color: var(--accent);
  }
  .note {
    margin: 8px 4px 0;
  }
  .more {
    margin-top: 8px;
  }
  .static {
    cursor: default;
  }
  .static:active {
    background: none;
  }
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .head {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .bar {
    display: block;
    height: 6px;
    margin: 6px 0 4px;
    border-radius: 3px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent-bar);
  }
  .map {
    max-width: 280px;
    margin: 0 auto;
  }
  .legend {
    margin: 10px 0 0;
    text-align: center;
  }
</style>
