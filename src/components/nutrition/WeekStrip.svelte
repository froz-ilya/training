<script lang="ts">
  import { fmtDate } from '../../lib/dates';
  import { fmtNumber, t } from '../../lib/i18n.svelte';
  import { dotState } from '../../lib/nutrition/context';
  import type { DayProtein } from '../../lib/nutrition/protein';
  import ProteinDot from './ProteinDot.svelte';

  /**
   * Monday to Sunday, a dot a day (ProteinDot.svelte, the same as the Week screen's row). Today reads
   * as so far until it reaches the target. Never red: a day without entries is a day not logged, not a
   * day without protein.
   */
  let { days, selected, today, onpick }: { days: DayProtein[]; selected: string; today: string; onpick: (date: string) => void } = $props();

  function stateText(day: DayProtein): string {
    const state = dotState(day, today);
    return state === 'soFar' ? t('nutritionContext.state.soFar', { grams: fmtNumber(Math.round(day.grams)) }) : t(`nutrition.state.${state}`);
  }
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
      <!-- A day still to come has no dot, only its name. -->
      {#if day.date <= today}<ProteinDot state={dotState(day, today)} />{:else}<span class="spacer" aria-hidden="true"></span>{/if}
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
  .spacer {
    width: 16px;
    height: 16px;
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
</style>
