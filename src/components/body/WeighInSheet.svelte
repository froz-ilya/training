<script lang="ts">
  import Sheet from '../Sheet.svelte';
  import { parseBodyKg, removeBodyWeight, saveBodyWeight } from '../../lib/bodyWeight';
  import { toISODate } from '../../lib/dates';
  import { fmtNumber, t } from '../../lib/i18n.svelte';
  import { showToast } from '../../lib/ui/dialogs.svelte';
  import type { BodyWeight } from '../../lib/types';
  import { untrack } from 'svelte';

  /**
   * Logs a weigh-in, or changes or deletes one (`editing`). Used on the weight page and on Body.
   * The fields start afresh each time the sheet opens.
   */
  let {
    open = $bindable(false),
    editing = null,
    latestKg,
  }: {
    open?: boolean;
    /** The weigh-in being changed; null when adding one. */
    editing?: BodyWeight | null;
    /** Shown as the placeholder when adding. */
    latestKg?: number;
  } = $props();

  const today = toISODate();
  let weight = $state('');
  let date = $state(today);

  $effect.pre(() => {
    if (!open) return;
    untrack(() => {
      weight = editing ? fmtNumber(editing.kg) : '';
      date = editing?.date ?? today;
    });
  });

  const kg = $derived(parseBodyKg(weight));
  const canSave = $derived(kg !== null && !!date && date <= today);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (kg === null || !canSave) return;
    try {
      await saveBodyWeight({ date, kg }, editing?.date);
      open = false;
    } catch (err) {
      console.error(err);
      showToast(t('workout.saveFailed'));
    }
  }

  async function remove() {
    if (!editing) return;
    const entry = $state.snapshot(editing);
    open = false;
    await removeBodyWeight(entry.date);
    showToast(t('progress.weight.removed'), { actionLabel: t('common.undo'), onAction: () => void saveBodyWeight(entry) });
  }
</script>

<Sheet bind:open title={editing ? t('progress.weight.edit') : t('progress.weight.log')}>
  <form class="stack" onsubmit={save}>
    <label class="field">
      <span class="label">{t('progress.weight.label')}</span>
      <input class="input" type="text" inputmode="decimal" autocomplete="off" placeholder={latestKg ? fmtNumber(latestKg) : ''} bind:value={weight} {@attach (el) => el.focus()} />
    </label>
    <label class="field">
      <span class="label">{t('workout.date')}</span>
      <input class="input" type="date" max={today} bind:value={date} />
    </label>
    <button class="btn btn-primary btn-block" type="submit" disabled={!canSave}>{t('common.save')}</button>
    {#if editing}
      <button class="btn btn-ghost btn-block" type="button" onclick={remove}>{t('common.delete')}</button>
    {/if}
  </form>
</Sheet>
