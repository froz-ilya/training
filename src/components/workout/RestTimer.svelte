<script lang="ts">
  import { t } from '../../lib/i18n.svelte';
  import { fmtDuration } from '../../lib/workout/format';
  import { restSeconds, type Rest } from '../../lib/workout/rest';

  /** How long since the last set was checked off. Silent, and nothing shows when there's no rest to count. */
  let { rest }: { rest: Rest | null } = $props();

  let now = $state(Date.now());
  $effect(() => {
    if (!rest) return;
    const update = () => (now = Date.now());
    update();
    const timer = setInterval(update, 1000);
    // Timers stop while the app is in the background.
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  });
  const seconds = $derived(restSeconds(rest, Math.max(now, rest?.at ?? 0)));
</script>

{#if seconds !== null}
  <span class="rest" role="timer">{t('workout.rest', { time: fmtDuration(seconds) })}</span>
{/if}

<style>
  .rest {
    flex-shrink: 0;
    padding: 3px 8px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent);
    font-family: var(--font-display);
    font-size: 13px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
