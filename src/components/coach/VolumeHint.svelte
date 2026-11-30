<script lang="ts">
  import { chooseStallAction, undoStallAction, type ExerciseView } from '../../lib/coach/data';
  import { actionLabel } from '../../lib/coach/text';
  import { dismissHint, hintQuiet, readHintDismissals } from '../../lib/coach/volume';
  import { toISODate } from '../../lib/dates';
  import { t } from '../../lib/i18n.svelte';
  import { showToast } from '../../lib/ui/dialogs.svelte';

  /**
   * What the stored sets say about the number of work sets (src/lib/coach/volume.ts), with its reason.
   * Taking it stores the user's choice as their own count, which a toast can undo; "Not now" keeps it
   * away for HINT_QUIET_DAYS.
   */
  let { view }: { view: ExerciseView } = $props();

  let dismissed = $state(readHintDismissals());
  let busy = $state(false);
  const today = toISODate();
  const hint = $derived.by(() => {
    const own = view.volume.hint;
    return own && !hintQuiet(dismissed, view.exercise.id, own.code, today) ? own : null;
  });

  function notNow() {
    if (!hint) return;
    dismissHint(view.exercise.id, hint.code, today);
    dismissed = readHintDismissals();
    // Storage may be off: the hint still goes for now.
    if (!hintQuiet(dismissed, view.exercise.id, hint.code, today)) dismissed = { ...dismissed, [view.exercise.id]: { code: hint.code, date: today } };
  }

  async function take() {
    if (!hint?.action || busy) return;
    busy = true;
    const current = view;
    try {
      const record = await chooseStallAction(current, hint.action);
      if (record) {
        showToast(t('coach.volume.saved', { n: hint.to ?? hint.sets }), {
          actionLabel: t('common.undo'),
          onAction: () => void undoStallAction(current, record),
        });
      }
    } finally {
      busy = false;
    }
  }
</script>

{#if hint}
  <div class="hint" role="note">
    <p class="small">{t(`coach.volume.${hint.code}`)}</p>
    {#if hint.action && hint.to !== undefined}
      <p class="muted small">{t('coach.volume.change', { n: hint.to, usual: hint.sets })}</p>
    {/if}
    <div class="buttons">
      {#if hint.action}
        <button type="button" class="btn take" disabled={busy} onclick={take}>{actionLabel(hint.action)}</button>
        <button type="button" class="btn btn-ghost" onclick={notNow}>{t('coach.volume.notNow')}</button>
      {:else}
        <button type="button" class="btn btn-ghost" onclick={notNow}>{t('coach.volume.ok')}</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .hint {
    margin-top: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-xs);
    background: var(--accent-soft);
  }
  p {
    margin: 0 0 6px;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .btn {
    min-height: 44px;
    padding: 8px 14px;
    font-size: 14px;
  }
  .take {
    background: var(--surface);
  }
</style>
