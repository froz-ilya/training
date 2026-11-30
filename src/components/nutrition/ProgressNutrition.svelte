<script lang="ts">
  import NutritionBars from './NutritionBars.svelte';
  import type { ExerciseView } from '../../lib/coach/data';
  import { weekStart } from '../../lib/coach/summary';
  import { fmtDate, fromISODate, toISODate } from '../../lib/dates';
  import { db } from '../../lib/db/schema';
  import { nameOf } from '../../lib/exercises.svelte';
  import { fmtNumber, locale, t, tn } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import {
    creatineWeeks,
    DIP_DAYS,
    dipDismissed,
    dismissDip,
    mainLiftStatuses,
    NUTRITION_WEEKS,
    proteinDipNote,
    proteinWeeks,
  } from '../../lib/nutrition/context';
  import { targetOn } from '../../lib/nutrition/protein';
  import { settings } from '../../lib/settings.svelte';
  import { today as clock } from '../../lib/today.svelte';

  /**
   * Progress's Nutrition section (docs/plan-nutrition.md, N4): protein a day by week against the
   * target (average of logged days, last 8 weeks) and creatine days a week, each only while its part
   * is on and something is logged in those weeks. Above it, the careful note, when its rules hold.
   * Shown next to training only: nothing here is read by the coach.
   */
  let { views }: { views: ExerciseView[] } = $props();

  const nutrition = $derived(settings.nutrition);
  const today = $derived(clock.date);

  function addDays(date: string, days: number): string {
    const day = fromISODate(date);
    day.setDate(day.getDate() + days);
    return toISODate(day);
  }

  /**
   * Comments in the note's days. exerciseNotes has no index on the date alone, so they're found by
   * workout through the workouts' date index; a comment is dated as its workout.
   */
  async function notesBetween(from: string, to: string) {
    const ids = await db.workouts.where('date').between(from, to, true, true).primaryKeys();
    return ids.length ? db.exerciseNotes.where('workoutId').anyOf(ids).toArray() : [];
  }

  const data = live(
    async ({ protein, creatine, date }) => {
      if (!protein && !creatine) return null;
      // The chart's 8 weeks reach further back than the note's 14 days.
      const from = addDays(weekStart(date), -7 * (NUTRITION_WEEKS - 1));
      const noteFrom = addDays(date, -DIP_DAYS);
      const [entries, doses, weights, notes] = await Promise.all([
        protein ? db.proteinEntries.where('date').between(from, date, true, true).toArray() : [],
        creatine ? db.creatineDoses.where('date').between(from, date, true, true).toArray() : [],
        protein ? db.bodyWeights.orderBy('date').toArray() : [],
        protein ? notesBetween(noteFrom, date) : [],
      ]);
      return { date, entries, doses, weights, notes };
    },
    () => ({ protein: nutrition.protein, creatine: nutrition.creatine, date: today }),
  );

  const targetFor = (date: string) => targetOn(nutrition.target, data.value?.weights ?? [], date);
  const protein = $derived(nutrition.protein && data.value ? proteinWeeks(data.value.entries, targetFor, data.value.date) : []);
  const creatine = $derived(nutrition.creatine && data.value ? creatineWeeks(data.value.doses, data.value.date) : []);
  // Shown once anything is logged in these weeks, today included, though the weeks read finished days only.
  const showProtein = $derived(nutrition.protein && !!data.value?.entries.length);
  const showCreatine = $derived(creatine.some((week) => week.days > 0));

  /** Set by Hide; otherwise localStorage is read only while protein is on. */
  let hidden = $state(false);
  const dismissed = $derived(hidden || (nutrition.protein && dipDismissed(clock.date)));
  const note = $derived(
    nutrition.protein && data.value && !dismissed
      ? proteinDipNote({
          statuses: mainLiftStatuses(views, data.value.date),
          entries: data.value.entries,
          target: targetFor,
          notes: data.value.notes,
          today: data.value.date,
        })
      : null,
  );
  const names = $derived.by(() => {
    if (!note) return '';
    const byId = new Map(views.map((view) => [view.exercise.id, view.exercise]));
    const list = note.exerciseIds.flatMap((id) => {
      const exercise = byId.get(id);
      return exercise ? [nameOf(exercise)] : [];
    });
    return new Intl.ListFormat(locale(), { type: 'conjunction' }).format(list);
  });
  const tags = $derived(note?.tags.length ? new Intl.ListFormat(locale(), { type: 'unit' }).format(note.tags.map((tag) => t(`notes.tag.${tag}`))) : '');

  function hide() {
    dismissDip(clock.date);
    hidden = true;
  }

  const short = (date: string) => fmtDate(date, { day: 'numeric', month: 'short' });
  const grams = (value: number) => fmtNumber(Math.round(value));

  /** This week reads as "so far": today isn't counted until it's over. */
  function proteinLine(i: number): string {
    const week = protein[i];
    if (!week) return '';
    const latest = week.soFar;
    if (week.average === null) return latest ? t('nutritionContext.protein.latestNone') : t('nutritionContext.protein.weekNone', { date: short(week.week) });
    const days = tn('nutritionContext.loggedDays', week.logged);
    if (latest) {
      return week.target === null
        ? t('nutritionContext.protein.latest', { grams: grams(week.average), days })
        : t('nutritionContext.protein.latestTarget', { grams: grams(week.average), target: grams(week.target), days });
    }
    return week.target === null
      ? t('nutritionContext.protein.week', { date: short(week.week), grams: grams(week.average), days })
      : t('nutritionContext.protein.weekTarget', { date: short(week.week), grams: grams(week.average), target: grams(week.target), days });
  }

  function creatineLine(i: number, latest = false): string {
    const week = creatine[i];
    if (!week) return '';
    const days = tn('nutritionContext.creatineDays', week.days);
    return latest ? t('nutritionContext.creatine.latest', { days }) : t('nutritionContext.creatine.week', { date: short(week.week), days });
  }
</script>

{#if note}
  <div class="section">
    <div class="card dip">
      <b class="dip-title">{t('nutritionContext.dip.title')}</b>
      {#if tags}<p class="small">{t('nutritionContext.dip.tags', { tags })}</p>{/if}
      <p class="small">{tn('nutritionContext.dip.text', note.logged, { under: note.under, lifts: names })}</p>
      <button type="button" class="btn btn-ghost hide" onclick={hide}>{t('nutritionContext.dip.hide')}</button>
    </div>
  </div>
{/if}

{#if showProtein || showCreatine}
  <div class="section">
    <a class="section-title head" href="#/nutrition">{t('nutritionContext.title')}</a>
    <div class="card stack-parts">
      {#if showProtein}
        <div class="part">
          <div class="part-title">{t('nutritionContext.protein.title')} <span class="muted caption">{t('nutritionContext.protein.caption')}</span></div>
          <NutritionBars
            weeks={protein.map((week) => ({ week: week.week, value: week.average, target: week.target }))}
            label={t('nutritionContext.protein.chart')}
            latest={proteinLine(protein.length - 1)}
            describe={(i) => proteinLine(i)}
            targetLabel={t('nutritionContext.protein.target')}
          />
        </div>
      {/if}
      {#if showCreatine}
        <div class="part" class:split={showProtein}>
          <div class="part-title">{t('nutritionContext.creatine.title')} <span class="muted caption">{t('nutritionContext.creatine.caption')}</span></div>
          <NutritionBars
            weeks={creatine.map((week) => ({ week: week.week, value: week.days || null }))}
            max={7}
            label={t('nutritionContext.creatine.chart')}
            latest={creatineLine(creatine.length - 1, true)}
            describe={(i) => creatineLine(i)}
          />
        </div>
      {/if}
    </div>
    {#if showProtein}<p class="muted small note">{t('nutritionContext.protein.note')}</p>{/if}
  </div>
{/if}

<style>
  .dip {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .dip p {
    margin: 0;
  }
  .dip-title {
    font-family: var(--font-display);
    font-weight: 800;
  }
  .hide {
    align-self: flex-start;
    margin: 2px -8px -6px;
  }
  .head {
    display: block;
    color: inherit;
    text-decoration: none;
  }
  .stack-parts {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .part.split {
    border-top: 1px solid var(--border);
    padding-top: 12px;
  }
  .part-title {
    margin-bottom: 4px;
    font-weight: 700;
  }
  .caption {
    font-weight: 500;
    font-size: 13px;
  }
  .note {
    margin: 8px 4px 0;
  }
</style>
