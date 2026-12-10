<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import NextWorkoutCard, { type WorkoutDraft } from '../components/coach/NextWorkoutCard.svelte';
  import WeekGlanceCard from '../components/coach/WeekGlance.svelte';
  import LimitsToday from '../components/limits/LimitsToday.svelte';
  import NutritionCard from '../components/nutrition/NutritionCard.svelte';
  import { fmtDate, toISODate } from '../lib/dates';
  import { activeWorkout, createFromPlan, createWorkout, finishedWorkouts, planForEditing, summarize } from '../lib/db/repo';
  import { db } from '../lib/db/schema';
  import { t } from '../lib/i18n.svelte';
  import { loadWeekStrip } from '../lib/coach/data';
  import type { WeekGlance } from '../lib/coach/week';
  import { live } from '../lib/live.svelte';
  import { go } from '../lib/router.svelte';
  import { recall, remember } from '../lib/screenCache';
  import Skeleton from '../components/Skeleton.svelte';
  import { settings } from '../lib/settings.svelte';
  import { workoutTitle } from '../lib/workout/title';
  import type { Workout } from '../lib/types';

  const loaded = live(async () => {
    const active = await activeWorkout();
    const activeSets = active ? await db.sets.where('workoutId').equals(active.id).toArray() : [];
    const [planned, latest] = await Promise.all([db.workouts.where('status').equals('planned').toArray(), finishedWorkouts(1)]);
    const shown = [...(active ? [active] : []), ...planned];
    return { active, activeSets, planned, hasHistory: latest.length > 0, summaries: await summarize(shown.map((w) => w.id)) };
  });

  /** Coming back to an unchanged screen shows it as it was at once (src/lib/screenCache.ts). */
  const keptData = recall<NonNullable<typeof loaded.value>>('today');
  const keptGlance = recall<WeekGlance>('week-strip');
  const data = {
    get value() {
      return loaded.value ?? keptData;
    },
  };

  /**
   * This week's strip. In Plan mode the next-workout card already builds the week's plan, so the strip
   * waits for the card's (`onglance`) rather than building it again; with a workout open there's no
   * card, and it loads its own. Undefined until the card has answered; null in History mode.
   */
  let cardGlance = $state.raw<WeekGlance | null | undefined>(undefined);
  const loadedGlance = live(
    ({ wait, plan }) => (wait ? null : loadWeekStrip(plan)),
    () => {
      const fromCard = settings.planMode === 'plan' && !data.value?.active;
      return { wait: fromCard && (!data.value || cardGlance === undefined), plan: (fromCard && cardGlance) || undefined };
    },
  );

  const glance = {
    get value() {
      return loadedGlance.value ?? keptGlance;
    },
  };
  $effect(() => {
    if (loaded.value) remember('today', loaded.value);
    if (loadedGlance.value) remember('week-strip', loadedGlance.value);
  });
  const active = $derived(data.value?.active);
  /*
   * The cards are read one by one and each would push the others as it came, so the screen shows once
   * all are in. The first time that can take a moment on a phone with years of history; after
   * SETTLE_MS something is wrong, and what there is shows.
   */
  const SETTLE_MS = 8000;
  let cardReady = $state(false);
  let nutritionReady = $state(false);
  let limitsReady = $state(false);
  let late = $state(false);
  $effect(() => {
    const timer = setTimeout(() => (late = true), SETTLE_MS);
    return () => clearTimeout(timer);
  });
  const settled = $derived(late || (!!data.value && nutritionReady && limitsReady && (!!active || cardReady) && glance.value !== undefined));
  const doneSets = $derived(data.value?.activeSets.filter((s) => s.done).length ?? 0);
  const allSets = $derived(data.value?.activeSets.length ?? 0);

  const titleOf = (workout: Workout) => workoutTitle(data.value?.summaries.get(workout.id)?.groups ?? []);

  async function startEmpty() {
    go(`/workout/${await createWorkout()}`);
  }

  async function startDraft(draft: WorkoutDraft) {
    go(`/workout/${await createFromPlan(draft, 'active')}`);
  }

  async function editDraft(draft: WorkoutDraft) {
    go(`/workout/${await planForEditing(draft)}`);
  }
</script>

{#snippet weekGlance()}
  <!-- Someone with no workouts yet gets the import prompt below instead. -->
  {#if glance.value && data.value?.hasHistory}<WeekGlanceCard glance={glance.value} />{/if}
{/snippet}

<div class="page">
  <Header title={t('shell.tab.today')} subtitle={fmtDate(toISODate(), { weekday: 'long', day: 'numeric', month: 'long' })} />

  {#if data.value}
    {#if !settled}<Skeleton lines={5} />{/if}
    <div class="screen" class:unseen={!settled}>
      <!-- Where the week stands comes first, above whatever today holds. -->
      <div class="week">{@render weekGlance()}</div>
      <div class="stack limits"><LimitsToday onready={() => (limitsReady = true)} /></div>
      {#if active}
        <a class="hero pressable" href="#/workout/{active.id}">
          <span class="kicker">{t('workout.inProgress')}</span>
          <span class="hero-title">{titleOf(active)}</span>
          <span class="muted">{t('workout.progressLine', { done: doneSets, total: allSets })}</span>
          <span class="btn btn-primary btn-block btn-lg">{t('workout.resume')}</span>
        </a>
      {:else}
        <div class="stack">
          <NextWorkoutCard onstart={startDraft} onedit={editDraft} onglance={(week) => (cardGlance = week)} onready={() => (cardReady = true)} />
          <button class="btn btn-block btn-lg" onclick={startEmpty}>
            <Icon name="plus" size={22} />
            {t('workout.new')}
          </button>
        </div>
      {/if}

      <div class="nutrition"><NutritionCard onready={() => (nutritionReady = true)} /></div>

      {#if data.value.planned.length}
        <section class="section">
          <h2 class="section-title">{t('workout.planned')}</h2>
          <div class="list">
            {#each data.value.planned as workout (workout.id)}
              <a class="list-item" href="#/workout/{workout.id}">
                <span class="grow title">{titleOf(workout)}</span>
                <Icon name="chevron" size={18} />
              </a>
            {/each}
          </div>
        </section>
      {/if}

      {#if !data.value.hasHistory && !active}
        <div class="empty">
          <p>{t('workout.none')}</p>
          <p class="small">{t('workout.noneHint')}</p>
          <a class="btn btn-ghost" href="#/import">{t('workout.importHistory')}</a>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* Takes its room unseen while it fills in, then fades in as one. */
  .screen {
    transition: opacity var(--dur) var(--ease);
  }
  .screen.unseen {
    opacity: 0;
    pointer-events: none;
    transition: none;
  }
  /* Only takes room when there's a limitation or a hint to show. */
  .limits:not(:empty) {
    margin-bottom: 12px;
  }
  /* Only takes room when protein or creatine is on. */
  .nutrition:not(:empty) {
    margin-top: 12px;
  }
  .hero {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 20px;
    border-radius: var(--radius-lg);
    background: var(--grad-feature);
    box-shadow: var(--shadow-feature);
    color: inherit;
    text-decoration: none;
  }
  .kicker {
    font-family: var(--font-display);
    font-size: 13px;
    font-weight: 800;
    color: var(--accent);
  }
  .hero-title {
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 900;
    overflow-wrap: anywhere;
  }
  .hero .btn {
    margin-top: 12px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .week:not(:empty) {
    margin-bottom: 12px;
  }
</style>
