<script lang="ts">
  import { fmtDate } from '../../lib/dates';
  import { db } from '../../lib/db/schema';
  import { fmtNumber, t } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import { dotState } from '../../lib/nutrition/context';
  import { dayProtein, targetOn } from '../../lib/nutrition/protein';
  import { settings } from '../../lib/settings.svelte';
  import ProteinDot from './ProteinDot.svelte';

  /**
   * Under the Week screen's Mon–Sun strip: a protein dot a day (ProteinDot.svelte, as on the Nutrition
   * screen; today reads as so far until the day is over) and a creatine dot a day. A day opens Nutrition on that day. Shown next to training only:
   * nothing here feeds the plan. With both parts off there are no rows and nothing is read.
   */
  let { dates, today }: { dates: string[]; today: string } = $props();

  const nutrition = $derived(settings.nutrition);
  const on = $derived(nutrition.protein || nutrition.creatine);

  // Only what an enabled part needs is read.
  const data = live(
    async ({ protein, creatine, from, to }) => {
      if ((!protein && !creatine) || !from || !to) return null;
      const [entries, doses, weights] = await Promise.all([
        protein ? db.proteinEntries.where('date').between(from, to, true, true).toArray() : [],
        creatine ? db.creatineDoses.where('date').between(from, to, true, true).toArray() : [],
        protein ? db.bodyWeights.orderBy('date').toArray() : [],
      ]);
      return { entries, doses, weights };
    },
    () => ({ protein: nutrition.protein, creatine: nutrition.creatine, from: dates[0], to: dates[dates.length - 1] }),
  );

  const protein = $derived(
    data.value ? dates.map((date) => dayProtein(data.value!.entries, date, targetOn(nutrition.target, data.value!.weights, date))) : [],
  );
  const creatine = $derived(new Set(data.value?.doses.map((dose) => dose.date) ?? []));
  const long = (date: string) => fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
  function stateText(day: (typeof protein)[number]): string {
    const state = dotState(day, today);
    return state === 'soFar' ? t('nutritionContext.state.soFar', { grams: fmtNumber(Math.round(day.grams)) }) : t(`nutrition.state.${state}`);
  }
</script>

{#if on && data.value}
  <div class="rows">
    {#if nutrition.protein}
      <div class="row">
        <span class="label" aria-hidden="true">{t('nutritionContext.week.protein')}</span>
        <ol class="dots" aria-label={t('nutritionContext.week.protein')}>
          {#each protein as day (day.date)}
            <li>
              <!-- A day still to come has no dot: the empty cell keeps the grid. -->
              {#if day.date <= today}
                <a
                  class="hit"
                  href="#/nutrition?day={day.date}"
                  aria-label={t('nutritionContext.week.proteinDay', { day: long(day.date), state: stateText(day) })}
                >
                  <ProteinDot state={dotState(day, today)} size={14} />
                </a>
              {/if}
            </li>
          {/each}
        </ol>
      </div>
    {/if}
    {#if nutrition.creatine}
      <div class="row">
        <span class="label" aria-hidden="true">{t('nutritionContext.week.creatine')}</span>
        <ol class="dots" aria-label={t('nutritionContext.week.creatine')}>
          {#each dates as date (date)}
            <li>
              {#if date <= today}
                {@const taken = creatine.has(date)}
                <a
                  class="hit"
                  href="#/nutrition?day={date}"
                  aria-label={t(taken ? 'nutritionContext.week.creatineTaken' : 'nutritionContext.week.creatineNone', { day: long(date) })}
                >
                  <ProteinDot state={taken ? 'reached' : 'none'} size={14} />
                </a>
              {/if}
            </li>
          {/each}
        </ol>
      </div>
    {/if}
  </div>
{/if}

<style>
  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 8px;
    padding-top: 6px;
    border-top: 1px solid var(--border);
  }
  .label {
    display: block;
    margin: 0 0 0 2px;
    font-size: 11px;
    font-weight: 700;
    color: var(--muted);
  }
  .dots {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .dots li {
    display: grid;
    min-height: 32px;
    place-items: center;
  }
  .hit {
    display: grid;
    place-items: center;
    width: 100%;
    min-height: 32px;
    border-radius: var(--radius-sm);
  }
  .hit:active {
    background: var(--surface-2);
  }
</style>
