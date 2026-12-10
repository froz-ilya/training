<script lang="ts">
  import { route, go, isKnownRoute, isTabRoot } from './lib/router.svelte';
  import { db } from './lib/db/schema';
  import { lastWorkoutId, savePath } from './lib/workout/resume';
  import { online } from './lib/online.svelte';
  import { checkBackupReminder } from './lib/backupReminder';
  import { t } from './lib/i18n.svelte';
  import { onMount } from 'svelte';
  import Header from './components/Header.svelte';
  import TabBar from './components/TabBar.svelte';
  import DialogHost from './components/DialogHost.svelte';
  import ToastHost from './components/ToastHost.svelte';
  import LimitationSheet from './components/limits/LimitationSheet.svelte';
  import Today from './routes/Today.svelte';
  import History from './routes/History.svelte';
  import Progress from './routes/Progress.svelte';
  import ProgressGroup from './routes/ProgressGroup.svelte';
  import Exercises from './routes/Exercises.svelte';
  import Settings from './routes/Settings.svelte';
  import Workout from './routes/Workout.svelte';
  import ExercisePage from './routes/ExercisePage.svelte';
  import Import from './routes/Import.svelte';
  import Body from './routes/Body.svelte';
  import BodyWeight from './routes/BodyWeight.svelte';
  import Summary from './routes/Summary.svelte';
  import Review from './routes/Review.svelte';
  import Gym from './routes/Gym.svelte';
  import Week from './routes/Week.svelte';
  import PlanSetup from './routes/PlanSetup.svelte';
  import Frequency from './routes/Frequency.svelte';
  import WeekPlan from './routes/WeekPlan.svelte';
  import Nutrition from './routes/Nutrition.svelte';
  import NutritionSettings from './routes/NutritionSettings.svelte';

  /*
   * Routes (hash based). Tab roots (show the bottom tab bar): /, /history, /progress, /body,
   * /settings.
   *   /                 Today: next workout, active workout
   *   /history          Past workouts
   *   /progress         Summary, muscle groups, what needs a look, records, calendar
   *   /body             Тело: weight, protein and creatine today, their weeks
   *   /settings         Languages, theme, import, backup
   *   /exercises        Catalogue and own exercises (from Progress)
   *   /workout/:id      Logger for an active workout, editor for a past one
   *   /summary/:id      What a finished workout came to: time, sets, new bests, change per exercise
   *   /review           Итоги: a month or a year (?kind=&at=), from Progress
   *   /group/:id        One muscle group: trend, weekly sets, its exercises by status
   *   /exercise/:id     One exercise: chart, records, sessions, settings
   *   /import           Import history from a JSON file
   *   /body/weight      Body weight: log, chart, past weigh-ins
   *   /gym              Gym and equipment: the gym trained at now, what it has
   *   /week             Неделя: this calendar week, the next workout, sets per region, the mode chip
   *   /plan-setup       Настройка плана: the mode, days a week, workout length, region goals
   *   /frequency        Сколько ходить: the planner's options for the week, what each covers
   *   /week-plan        План недели: this week's workouts, their exercises, edits, start one
   *   /nutrition        Питание: a day's protein and creatine, the week, the user's foods
   *   /nutrition-settings  Body's gear: switches, protein target, quick chips, creatine routine
   * Any other path shows a not-found page with the tab bar, so a bad link is never a dead end.
   * Route components read route.parts / route.query themselves.
   */
  const ROUTES = {
    history: History,
    progress: Progress,
    exercises: Exercises,
    settings: Settings,
    workout: Workout,
    summary: Summary,
    review: Review,
    group: ProgressGroup,
    exercise: ExercisePage,
    import: Import,
    body: Body,
    gym: Gym,
    week: Week,
    'plan-setup': PlanSetup,
    frequency: Frequency,
    'week-plan': WeekPlan,
    nutrition: Nutrition,
    'nutrition-settings': NutritionSettings,
  } as const;

  // A restart while the app was hidden goes back to the workout being logged. Read before the effect
  // below records this launch's screen.
  const resumeId = lastWorkoutId();
  onMount(async () => {
    if (!resumeId || route.path !== '/') return;
    const workout = await db.workouts.get(resumeId);
    // Not if the user has moved on while this was being read.
    if (workout?.status === 'active' && route.path === '/') go(`/workout/${resumeId}`);
  });
  $effect(() => savePath(route.path));

  // Backup reminder pop-up (waits for the first screen and any workout; once per launch).
  onMount(checkBackupReminder);

  const Page = $derived(route.path === '/body/weight' ? BodyWeight : (ROUTES[route.parts[0] as keyof typeof ROUTES] ?? Today));
  const known = $derived(isKnownRoute(route.path));
  const showTabs = $derived(isTabRoot(route.path) || !known);
</script>

{#if !online.value}
  <div class="offline">{t('shell.offline')}</div>
{/if}

<div class="route-view">
  {#key route.path + '?' + route.query.toString()}
    {#if known}
      <Page />
    {:else}
      <div class="page">
        <Header title={t('workout.pageNotFound')} />
        <p class="empty">{t('workout.pageNotFoundHint')}</p>
      </div>
    {/if}
  {/key}
</div>

{#if showTabs}
  <TabBar />
{/if}

<LimitationSheet />
<ToastHost />
<DialogHost />

<style>
  .offline {
    position: sticky;
    top: 0;
    z-index: 26;
    padding: calc(var(--safe-top) + 4px) 16px 4px;
    background: var(--warn);
    color: var(--on-tone);
    font-size: 13px;
    font-weight: 600;
    text-align: center;
    view-transition-name: offline-banner;
  }
  .route-view {
    min-height: 100vh;
    min-height: 100dvh;
  }
</style>
