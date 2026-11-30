<script lang="ts">
  import Sheet from '../Sheet.svelte';
  import { saveMachineMax, undoMachineMax, type CapChange } from '../../lib/db/repo';
  import { fmtNumber, t } from '../../lib/i18n.svelte';
  import { showToast } from '../../lib/ui/dialogs.svelte';

  /**
   * Потолок тренажёра: the heaviest weight a machine has. It opens with `value`, the heaviest weight
   * done on the machine, which the user can change. `date` is a day of the machine's own history,
   * which a primary machine of the implicit gym needs for its gym's row. Saving can be undone.
   */
  let {
    open = $bindable(false),
    exerciseId,
    machine,
    value,
    date,
    onsaved,
  }: {
    open?: boolean;
    exerciseId: string;
    machine: string;
    value: number;
    date?: string;
    /** The machine's key after saving, which changes for a primary machine that just got its gym. */
    onsaved?: (change: CapChange) => void;
  } = $props();

  let text = $state('');
  $effect(() => {
    if (open) text = fmtNumber(value);
  });

  const parsed = $derived.by(() => {
    const n = Number(text.replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
  });

  async function save() {
    if (parsed === null) return;
    const change = await saveMachineMax(exerciseId, machine, parsed, date);
    open = false;
    if (!change) return;
    onsaved?.(change);
    showToast(t('gym.cap.saved'), { actionLabel: t('common.undo'), onAction: () => void undoMachineMax(change) });
  }
</script>

<Sheet bind:open title={t('gym.cap.title')}>
  <div class="form">
    <p class="muted small flat">{t('gym.cap.text')}</p>
    <div class="field">
      <label for="cap-weight">{t('gym.cap.label')}</label>
      <input id="cap-weight" class="input" inputmode="decimal" bind:value={text} />
    </div>
    <button type="button" class="btn btn-primary btn-block btn-lg" disabled={parsed === null} onclick={save}>{t('common.save')}</button>
  </div>
</Sheet>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 12px;
  }
  .flat {
    margin: 0;
  }
  input {
    font-size: 16px;
  }
</style>
