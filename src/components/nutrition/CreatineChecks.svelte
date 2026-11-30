<script lang="ts">
  import Icon from '../Icon.svelte';
  import { toISODate } from '../../lib/dates';
  import { t } from '../../lib/i18n.svelte';
  import { tapSlot, type CreatineRun } from '../../lib/nutrition/creatine';
  import { applyCreatineTap, timeOf } from '../../lib/nutrition/store';
  import { writeFailed } from '../../lib/nutrition/failed';
  import { slotLabel } from '../../lib/nutrition/text';
  import { showToast } from '../../lib/ui/dialogs.svelte';
  import type { CreatineSlot } from '../../lib/types';

  /**
   * One row per creatine dose due on `date`, with a check: a tap logs the dose for its slot, another
   * removes it (tapSlot()). Today's taps store the time of the tap; a past day's store none.
   */
  let { run, date }: { run: CreatineRun; date: string } = $props();

  /** A tap being stored: further taps wait until the stored change comes back in `run`. */
  let busy = $state(false);
  $effect(() => {
    void run;
    busy = false;
  });

  async function tap(slot: CreatineSlot) {
    if (busy) return;
    busy = true;
    try {
      const action = tapSlot(slot, run, date, timeOf());
      if (action.kind === 'add' && date !== toISODate()) delete action.dose.time;
      const removed = await applyCreatineTap(action);
      if (removed) {
        showToast(t('nutrition.dose.removed'), {
          actionLabel: t('common.undo'),
          onAction: () => void applyCreatineTap({ kind: 'add', dose: removed }).catch(writeFailed),
        });
      }
    } catch (err) {
      busy = false;
      writeFailed(err);
    }
  }
</script>

{#each run.due as slot (slot.id)}
  {@const filled = !!run.filled[slot.id]}
  <button type="button" class="dose" role="checkbox" aria-checked={filled} aria-label={slotLabel(slot)} disabled={busy} onclick={() => tap(slot)}>
    <span class="label">{slotLabel(slot)}</span>
    <span class="check" class:filled aria-hidden="true">
      {#if filled}<Icon name="check" size={18} />{/if}
    </span>
  </button>
{/each}

<style>
  .dose {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 4px 0;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .dose:disabled {
    cursor: default;
  }
  .label {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .check {
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 2px var(--surface-3);
    color: var(--accent-text);
    transition:
      background-color var(--dur-fast) var(--ease),
      box-shadow var(--dur-fast) var(--ease);
  }
  .check.filled {
    background: var(--accent-fill);
    box-shadow: none;
  }
</style>
