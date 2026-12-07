<script lang="ts">
  import Icon from '../Icon.svelte';
  import { fmtDate } from '../../lib/dates';
  import { t } from '../../lib/i18n.svelte';
  import type { StripDay } from '../../lib/coach/week';

  /** Monday to Sunday of this week (`weekStrip()`): a tick on the days trained, today ringed. Today's week strip and Неделя share it. */
  let { days }: { days: StripDay[] } = $props();

  function dayLabel(day: StripDay): string {
    const name = fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' });
    if (day.today) return t(day.trained ? 'week.day.todayTrained' : 'week.day.today', { day: name });
    return day.trained ? t('week.day.trained', { day: name }) : name;
  }
</script>

<ol class="strip" aria-label={t('week.strip')}>
  {#each days as day (day.date)}
    <li class="day" class:trained={day.trained} class:today={day.today} class:ahead={day.ahead} aria-label={dayLabel(day)}>
      <span class="weekday" aria-hidden="true">{fmtDate(day.date, { weekday: 'short' })}</span>
      <span class="num" aria-hidden="true">
        {#if day.trained}<Icon name="check" size={16} />{:else}{fmtDate(day.date, { day: 'numeric' })}{/if}
      </span>
    </li>
  {/each}
</ol>

<style>
  .strip {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .day {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .weekday {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
    text-transform: capitalize;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  .num {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .ahead .num {
    color: var(--muted);
  }
  .trained .num {
    background: var(--accent);
    color: var(--on-tone);
  }
  .today .num {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .today .weekday {
    color: var(--accent);
  }
  .today.trained .num {
    box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--accent);
  }
</style>
