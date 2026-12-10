<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import NextWorkoutCard, { type WorkoutDraft } from '../components/coach/NextWorkoutCard.svelte';
  import WeekGlanceCard from '../components/coach/WeekGlance.svelte';
  import LimitsToday from '../components/limits/LimitsToday.svelte';
  import NutritionCard from '../components/nutrition/NutritionCard.svelte';
  import { fmtDate, toISODate } from '../lib/dates';
  import { activeWorkout, createFromPlan, createWorkout, finishedWorkouts, planForEditing, repeatWorkout, summarize } from '../lib/db/repo';
  import { db } from '../lib/db/schema';
  import { t } from '../lib/i18n.svelte';
  import { loadWeekStrip } from '../lib/coach/data';
  import type { WeekGlance } from '../lib/coach/week';
  import { live } from '../lib/live.svelte';
  import { go } from '../lib/router.svelte';
  import { settings } from '../lib/settings.svelte';
  import { workoutTitle } from '../lib/workout/title';
  import type { Workout } from '../lib/types';

  const RECENT = 5;

  const data = live(async () => {
    const active = await activeWorkout();
    const activeSets = active ? await db.sets.where('workoutId').equals(active.id).toArray() : [];
    const [planned, recent] = await Promise.all([db.workouts.where('status').equals('planned').toArray(), finishedWorkouts(RECENT)]);
    const shown = [...(active ? [active] : []), ...planned, ...recent];
    return { active, activeSets, planned, recent, summaries: await summarize(shown.map((w) => w.id)) };
  });

  /**
   * This week's strip. In Plan mode the next-workout card already builds the week's plan, so the strip
   * waits for the card's (`onglance`) rather than building it again; with a workout open there's no
   * card, and it loads its own. Undefined until the card has answered; null in History mode.
   */
  let cardGlance = $state.raw<WeekGlance | null | undefined>(undefined);
  const glance = live(
    ({ wait, plan }) => (wait ? null : loadWeekStrip(plan)),
    () => {
      const fromCard = settings.planMode === 'plan' && !data.value?.active;
      return { wait: fromCard && (!data.value || cardGlance === undefined), plan: (fromCard && cardGlance) || undefined };
    },
  );

  const active = $derived(data.value?.active);
  /*
   * The next-workout card is worked out after the rest is read, and would push everything under it
   * down as it came. So the screen shows once it's there, with the week strip; after SETTLE_MS, as is.
   */
  const SETTLE_MS = 1500;
  let cardReady = $state(false);
  let late = $state(false);
  $effect(() => {
    const timer = setTimeout(() => (late = true), SETTLE_MS);
    return () => clearTimeout(timer);
  });
  const settled = $derived(late || (!!data.value && (!!active || cardReady) && glance.value !== undefined));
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

  async function repeat(workout: Workout) {
    go(`/workout/${await repeatWorkout(workout.id)}`);
  }
</script>

{#snippet weekGlance()}
  <!-- Someone with no workouts yet gets the import prompt below instead. -->
  {#if glance.value && data.value?.recent.length}<WeekGlanceCard glance={glance.value} />{/if}
{/snippet}

<div class="page">
  <Header title={t('shell.tab.today')} subtitle={fmtDate(toISODate(), { weekday: 'long', day: 'numeric', month: 'long' })} />

  {#if data.value}
    <div class="screen" class:unseen={!settled}>
      <div class="stack limits"><LimitsToday /></div>
      {#if active}
        <a class="hero pressable" href="#/workout/{active.id}">
          <span class="kicker">{t('workout.inProgress')}</span>
          <span class="hero-title">{titleOf(active)}</span>
          <span class="muted">{t('workout.progressLine', { done: doneSets, total: allSets })}</span>
          <span class="btn btn-primary btn-block btn-lg">{t('workout.resume')}</span>
        </a>
        {#if glance.value && data.value.recent.length}<div class="after-hero">{@render weekGlance()}</div>{/if}
      {:else}
        <div class="stack">
          <NextWorkoutCard onstart={startDraft} onedit={editDraft} onglance={(week) => (cardGlance = week)} onready={() => (cardReady = true)} />
          {@render weekGlance()}
          <button class="btn btn-block btn-lg" onclick={startEmpty}>
            <Icon name="plus" size={22} />
            {t('workout.new')}
          </button>
        </div>
      {/if}

      <div class="nutrition"><NutritionCard /></div>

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

      {#if data.value.recent.length}
        <section class="section">
          <h2 class="section-title">{t('workout.recent')}</h2>
          <div class="list">
            {#each data.value.recent as workout (workout.id)}
              <div class="list-item recent">
                <a class="grow open" href="#/workout/{workout.id}">
                  <span class="title">{titleOf(workout)}</span>
                  <span class="sub">{fmtDate(workout.date)}</span>
                </a>
                {#if !active}
                  <button class="icon-btn" aria-label={t('workout.repeatNamed', { name: titleOf(workout) })} onclick={() => repeat(workout)}>
                    <Icon name="refresh" />
                  </button>
                {/if}
              </div>
            {/each}
          </div>
        </section>
      {:else if !active}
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
  .after-hero {
    margin-top: 12px;
  }
  .recent {
    padding-top: 0;
    padding-bottom: 0;
  }
  .open {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 54px;
    padding: 9px 0;
    color: inherit;
    text-decoration: none;
  }
</style>
