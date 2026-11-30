<script lang="ts">
  import NutritionBars from './NutritionBars.svelte';
  import { weekStart } from '../../lib/coach/summary';
  import { fmtDate, fromISODate, toISODate } from '../../lib/dates';
  import { db } from '../../lib/db/schema';
  import { fmtNumber, t, tn } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import { creatineWeeks, NUTRITION_WEEKS, proteinWeeks } from '../../lib/nutrition/context';
  import { targetOn } from '../../lib/nutrition/protein';
  import { settings } from '../../lib/settings.svelte';
  import { today as clock } from '../../lib/today.svelte';

  /**
   * Body's weekly charts (docs/plan-nutrition.md, N4): protein a day by week against the target
   * (average of logged days, last 8 weeks) and creatine days a week, each only while its part is on
   * and something is logged in those weeks. Nothing here is read by the coach.
   */

  const nutrition = $derived(settings.nutrition);
  const today = $derived(clock.date);

  function addDays(date: string, days: number): string {
    const day = fromISODate(date);
    day.setDate(day.getDate() + days);
    return toISODate(day);
  }

  const data = live(
    async ({ protein, creatine, date }) => {
      if (!protein && !creatine) return null;
      const from = addDays(weekStart(date), -7 * (NUTRITION_WEEKS - 1));
      const [entries, doses, weights] = await Promise.all([
        protein ? db.proteinEntries.where('date').between(from, date, true, true).toArray() : [],
        creatine ? db.creatineDoses.where('date').between(from, date, true, true).toArray() : [],
        protein ? db.bodyWeights.orderBy('date').toArray() : [],
      ]);
      return { date, entries, doses, weights };
    },
    () => ({ protein: nutrition.protein, creatine: nutrition.creatine, date: today }),
  );

  const targetFor = (date: string) => targetOn(nutrition.target, data.value?.weights ?? [], date);
  const protein = $derived(nutrition.protein && data.value ? proteinWeeks(data.value.entries, targetFor, data.value.date) : []);
  const creatine = $derived(nutrition.creatine && data.value ? creatineWeeks(data.value.doses, data.value.date) : []);
  // Shown once anything is logged in these weeks, today included, though the weeks read finished days only.
  const showProtein = $derived(nutrition.protein && !!data.value?.entries.length);
  const showCreatine = $derived(creatine.some((week) => week.days > 0));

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

{#if showProtein || showCreatine}
  <div class="section">
    <div class="section-title">{t('body.nutrition.weeks')}</div>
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
