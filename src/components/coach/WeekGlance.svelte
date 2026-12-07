<script lang="ts">
  import Icon from '../Icon.svelte';
  import WeekStrip from './WeekStrip.svelte';
  import { regionList } from '../../lib/coach/planText';
  import { t, tn } from '../../lib/i18n.svelte';
  import type { GlanceSlot, WeekGlance } from '../../lib/coach/week';

  /**
   * This week on Today (`loadWeekStrip()`): the days, the count the next-workout card goes by, in Plan
   * mode the slots, and one line of what's short. One tap target: it opens Неделя, the detail.
   */
  let { glance }: { glance: WeekGlance } = $props();

  const progress = $derived(
    glance.progress.done < glance.progress.total
      ? t('coach.week.progress', { done: glance.progress.done, total: glance.progress.total })
      : tn('coach.week.count', glance.progress.done),
  );

  const SLOT_KEYS = {
    done: 'week.glance.slot.done',
    next: 'week.glance.slot.next',
    open: 'week.glance.slot.open',
    missed: 'week.glance.slot.missed',
  } as const;

  const slotLabel = (slot: GlanceSlot) => t(SLOT_KEYS[slot.status], { letter: slot.letter });
</script>

<a class="card pressable glance" href="#/week">
  <span class="head">
    <span class="grow progress">{progress}</span>
    {#if glance.slots.length}
      <ol class="slots">
        {#each glance.slots as slot (slot.letter)}
          <li class="slot {slot.status}" class:reserve={!slot.core} aria-label={slotLabel(slot)}>
            {#if slot.status === 'done'}<Icon name="check" size={13} />{:else}<span aria-hidden="true">{slot.letter}</span>{/if}
          </li>
        {/each}
      </ol>
    {/if}
    <Icon name="chevron" size={18} />
  </span>
  <WeekStrip days={glance.strip} />
  {#if glance.short.length}
    <span class="short">{t('week.glance.short', { regions: regionList(glance.short) })}</span>
  {/if}
  {#if glance.lastWeek.length}
    <span class="short">{t('week.glance.lastWeek', { regions: regionList(glance.lastWeek) })}</span>
  {/if}
  <span class="sr-only">{t('week.open')}</span>
</a>

<style>
  .glance {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px 8px 12px;
    color: inherit;
    text-decoration: none;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 26px;
    padding: 0 4px 0 8px;
    color: var(--muted);
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .progress {
    color: var(--text);
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 800;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .slots {
    display: flex;
    flex-shrink: 0;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .slot {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--text);
    font-size: 12px;
    font-weight: 800;
  }
  .slot.done {
    color: var(--good);
  }
  .slot.next {
    background: var(--accent);
    color: var(--on-tone);
  }
  .slot.missed {
    color: var(--muted);
    text-decoration: line-through;
  }
  /* A reserve slot is only if there's time: outlined rather than filled. */
  .slot.reserve:not(.next) {
    background: none;
    box-shadow: inset 0 0 0 1.5px var(--surface-3);
  }
  .short {
    padding: 0 8px;
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
