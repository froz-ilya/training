<script lang="ts">
  import Icon from '../Icon.svelte';
  import { chooseStallAction, undoStallAction, type ExerciseView } from '../../lib/coach/data';
  import { capRange, MAX_WORK_SETS } from '../../lib/coach/plateau';
  import { repRange } from '../../lib/coach/strength';
  import { usualWorkSets } from '../../lib/coach/suggest';
  import { actionLabel, actionText, machineName, type PlainAction } from '../../lib/coach/text';
  import { fmtDate } from '../../lib/dates';
  import { catalogExercise } from '../../lib/catalog/exercises';
  import { nameOf } from '../../lib/exercises.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { collapse } from '../../lib/motion';
  import type { StallAction } from '../../lib/types';

  /**
   * Ways forward at a machine's cap, in the fixed order of `capOptions()`: the first is the
   * suggestion, the others one tap away. Picking one records it like a plateau choice, so the
   * outcome is checked the same way; a second tap takes it back.
   */
  let { view }: { view: ExerciseView } = $props();

  const CAP_ACTIONS: StallAction[] = ['repRange', 'oneSide', 'otherMachine', 'moreSets'];

  const latest = (action: StallAction) =>
    view.records.filter((r) => r.action === action).sort((a, b) => b.date.localeCompare(a.date))[0];
  /** A choice still waiting for its outcome stays listed, so it can be undone after it changed the numbers. */
  const pending = (action: StallAction) => {
    const record = latest(action);
    return !!record && record.helped === undefined;
  };
  const options = $derived([...view.cap.options, ...CAP_ACTIONS.filter((a) => !view.cap.options.includes(a) && pending(a))]);
  const first = $derived(options[0]);
  const rest = $derived(options.slice(1));
  let showRest = $state(false);

  const sets = $derived(view.setting?.workSets ?? usualWorkSets(view.compared));
  const sibling = $derived(view.cap.singleLimb ? catalogExercise(view.cap.singleLimb) : undefined);

  function text(action: StallAction): string {
    if (action === 'repRange') return t('coach.action.repRange.cap', capRange(repRange(view.exercise, view.setting, view.compared)));
    if (action === 'moreSets') return t('coach.action.moreSets.text', { n: Math.min(sets + 1, MAX_WORK_SETS), usual: sets });
    if (action === 'otherMachine') return t('coach.action.otherMachine.text', { names: view.cap.room.map(machineName).join(', ') });
    return actionText(action as PlainAction);
  }
</script>

{#snippet option(action: StallAction, suggested: boolean)}
  {@const record = latest(action)}
  {@const chosen = !!record && !record.helped}
  <button
    class="list-item"
    aria-pressed={chosen}
    onclick={() => (record && !record.helped ? undoStallAction(view, record) : chooseStallAction(view, action))}
  >
    <span class="body">
      {#if suggested}<span class="sub tag">{t('coach.cap.first')}</span>{/if}
      <span class="title">{actionLabel(action)}</span>
      {#if chosen}
        <span class="sub tag">{t('coach.options.chosen', { date: fmtDate(record.date) })}</span>
      {:else}
        <span class="sub">{text(action)}</span>
        {#if record?.helped}<span class="sub tag">{t('coach.options.helped')}</span>{/if}
      {/if}
    </span>
    {#if chosen}<Icon name="check" size={18} />{/if}
  </button>
  {#if action === 'oneSide' && chosen && sibling}
    <a class="list-item" href="#/exercise/{sibling.id}">
      <span class="body"><span class="title">{t('coach.cap.open', { name: nameOf(sibling) })}</span></span>
      <Icon name="chevron" size={18} />
    </a>
  {/if}
{/snippet}

{#if first}
  <div class="section">
    <div class="section-title">{t('coach.cap.title')}</div>
    <p class="muted small note">{t('coach.cap.why')}</p>
    <div class="list">
      {@render option(first, true)}
    </div>
    {#if rest.length}
      <button type="button" class="btn btn-ghost btn-block others" aria-expanded={showRest} onclick={() => (showRest = !showRest)}>
        {t('coach.cap.others', { n: rest.length })}
      </button>
      {#if showRest}
        <div class="list" transition:collapse>
          {#each rest as action (action)}
            {@render option(action, false)}
          {/each}
        </div>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .note {
    margin: 0 0 10px;
  }
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .tag {
    color: var(--text-2);
  }
  .others {
    margin: 6px 0;
  }
</style>
