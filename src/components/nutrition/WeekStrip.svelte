<script lang="ts">
  import { fmtDate } from '../../lib/dates';
  import { t } from '../../lib/i18n.svelte';
  import type { DayProtein } from '../../lib/nutrition/protein';

  /**
   * Monday to Sunday, a dot a day: filled when the target was reached, half when close, a ring when
   * logged under it or with no target, and an empty dot when nothing was logged. Never red: a day
   * without entries is a day not logged, not a day without protein.
   */
  let { days, selected, today, onpick }: { days: DayProtein[]; selected: string; today: string; onpick: (date: string) => void } = $props();

  const stateText = (day: DayProtein) => t(`nutrition.state.${day.state}`);
</script>

<div class="strip">
  {#each days as day (day.date)}
    {@const name = fmtDate(day.date, { weekday: 'short' })}
    <button
      type="button"
      class="day"
      class:selected={day.date === selected}
      aria-pressed={day.date === selected}
      disabled={day.date > today}
      aria-label={t('nutrition.week.day', { day: fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' }), state: stateText(day) })}
      onclick={() => onpick(day.date)}
    >
      <span class="dot {day.state}" aria-hidden="true"></span>
      <span class="name" aria-hidden="true">{name}</span>
    </button>
  {/each}
</div>

<style>
  .strip {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 2px;
  }
  .day {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-height: 54px;
    padding: 8px 0 6px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
  }
  .day:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .day.selected {
    background: var(--surface-2);
    color: var(--text);
  }
  .name {
    font-size: 12px;
    font-weight: 700;
    text-transform: capitalize;
  }
  .dot {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 2px var(--surface-3);
  }
  .dot.reached {
    background: var(--accent-bar);
    box-shadow: none;
  }
  .dot.close {
    background: linear-gradient(to top, var(--accent-bar) 50%, transparent 50%);
    box-shadow: inset 0 0 0 2px var(--accent-bar);
  }
  .dot.under,
  .dot.logged {
    box-shadow: inset 0 0 0 2px var(--accent-bar);
  }
</style>
