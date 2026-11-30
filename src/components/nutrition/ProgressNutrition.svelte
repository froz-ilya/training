<script lang="ts">
  import type { ExerciseView } from '../../lib/coach/data';
  import { fromISODate, toISODate } from '../../lib/dates';
  import { db } from '../../lib/db/schema';
  import { nameOf } from '../../lib/exercises.svelte';
  import { locale, t, tn } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import { DIP_DAYS, dipDismissed, dismissDip, mainLiftStatuses, proteinDipNote } from '../../lib/nutrition/context';
  import { targetOn } from '../../lib/nutrition/protein';
  import { settings } from '../../lib/settings.svelte';
  import { today as clock } from '../../lib/today.svelte';

  /**
   * The careful note on Progress (docs/plan-nutrition.md, N4): main lifts dipping while protein was
   * under the target most logged days, when its rules hold. It's about lifts, so it stays on Progress;
   * the weekly protein and creatine charts are on Body (NutritionWeeks.svelte). Nothing here is read
   * by the coach.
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
    async ({ protein, date }) => {
      if (!protein) return null;
      const from = addDays(date, -DIP_DAYS);
      const [entries, weights, notes] = await Promise.all([
        db.proteinEntries.where('date').between(from, date, true, true).toArray(),
        db.bodyWeights.orderBy('date').toArray(),
        notesBetween(from, date),
      ]);
      return { date, entries, weights, notes };
    },
    () => ({ protein: nutrition.protein, date: today }),
  );

  const targetFor = (date: string) => targetOn(nutrition.target, data.value?.weights ?? [], date);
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
</style>
