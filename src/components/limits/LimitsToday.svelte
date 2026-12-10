<script lang="ts">
  import Icon from '../Icon.svelte';
  import { loadLimitations } from '../../lib/coach/data';
  import { limitationCounts, limitationTitle } from '../../lib/coach/text';
  import { t } from '../../lib/i18n.svelte';
  import { dismissPainHint } from '../../lib/limitations';
  import { live } from '../../lib/live.svelte';
  import { recall, remember } from '../../lib/screenCache';
  import { openLimitation } from '../../lib/ui/limitSheet.svelte';
  import type { Joint } from '../../lib/types';

  /**
   * The start screen's part of limitations: a card for each active one, which opens it, and the hint
   * after pain on one joint's exercises, which offers to add one.
   */
  /** The card has what it will show (nothing, with no limitation or hint). */
  let { onready }: { onready?: () => void } = $props();

  const data = live(() => loadLimitations());
  const kept = recall<NonNullable<typeof data.value>>('limits');
  const shown = $derived(data.value ?? kept);
  $effect(() => {
    if (data.value) remember('limits', data.value);
    if (shown) onready?.();
  });
  /** Hidden here at once; the dismissal itself is kept in localStorage. */
  let dismissed = $state<Joint | null>(null);
  const hint = $derived(shown?.hint && shown.hint !== dismissed ? shown.hint : null);

  function dismiss(joint: Joint) {
    dismissPainHint(joint);
    dismissed = joint;
  }
</script>

{#if shown}
  {#each shown.active as limitation (limitation.id)}
    <button type="button" class="card pressable banner" onclick={() => openLimitation({ id: limitation.id })}>
      <span class="badge {limitation.level}" aria-hidden="true"><Icon name={limitation.level === 'pause' ? 'minus' : 'flame'} size={18} /></span>
      <span class="text">
        <span class="title">{limitationTitle(limitation)}</span>
        <span class="muted small">{limitationCounts(limitation, shown.done)}</span>
      </span>
      <span class="muted"><Icon name="chevron" size={18} /></span>
    </button>
  {/each}
  {#if hint}
    <section class="card hint">
      <p class="small">{t('limits.hint.text', { joint: t(`limits.joint.${hint}`) })}</p>
      <div class="hint-actions">
        <button type="button" class="btn btn-primary" onclick={() => openLimitation({ joint: hint })}>{t('limits.hint.add')}</button>
        <button type="button" class="btn btn-ghost" onclick={() => dismiss(hint)}>{t('limits.hint.dismiss')}</button>
      </div>
    </section>
  {/if}
{/if}

<style>
  .banner {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 12px 14px;
    border: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .badge {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--surface-2);
  }
  .badge.pause {
    color: var(--bad);
  }
  .badge.careful {
    color: var(--warn);
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .title {
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .hint {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .hint p {
    margin: 0;
    color: var(--text-2);
  }
  .hint-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .hint-actions .btn-primary {
    flex: 1 1 auto;
  }
</style>
