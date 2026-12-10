<script lang="ts" module>
  import type { ExerciseView as Seen } from '../../lib/coach/data';

  /** The last view per exercise, place and machine: a card shown again has its line at once, so nothing below it moves. */
  const seen = new Map<string, Seen | null>();
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { liveQuery } from 'dexie';
  import CapSheet from './CapSheet.svelte';
  import VolumeHint from './VolumeHint.svelte';
  import { loadExerciseView, suggestionInputs, type ExerciseView } from '../../lib/coach/data';
  import type { Suggestion } from '../../lib/coach/suggest';
  import { isApplied } from '../../lib/workout/applied';
  import type { WorkoutSet } from '../../lib/types';
  import Icon from '../Icon.svelte';
  import { collapse, MOTION } from '../../lib/motion';
  import { reasonText } from '../../lib/coach/text';
  import { t } from '../../lib/i18n.svelte';
  import { fmtPlanned } from '../workout/display';

  /**
   * The weight and reps for today on one line, and why on a second that opens on tap. `position`
   * is the exercise's place in today's workout, `machine` the machine it's on (by default the one
   * last used here). Shows nothing with no history to go on, so a new machine gets no guess; an
   * exercise never done anywhere shows its start from a family sibling of the same equipment, if any.
   * While it asks for more weight than the machine has done, it offers "No more weight on this
   * machine", which sets the machine's cap. In the logger it also shows a hint on the number of work
   * sets, when the stored sets give one (VolumeHint).
   */
  let {
    exerciseId,
    position,
    machine,
    sets,
    onapply,
    onundo,
    onready,
  }: {
    exerciseId: string;
    position?: number;
    machine?: string;
    /** The card's sets, which tell whether the suggestion is already in them. */
    sets?: WorkoutSet[];
    onapply?: (suggestion: Suggestion, view: ExerciseView) => void;
    /** Given while the last use can be taken back. */
    onundo?: () => void;
    /** The line is as it will be (or there's none): the screen can show without it moving things later. */
    onready?: () => void;
  } = $props();

  const keyOf = () => `${exerciseId}\n${position ?? ''}\n${machine ?? ''}`;
  let expanded = $state(false);
  let capOpen = $state(false);
  let view = $state<ExerciseView | null>(untrack(() => seen.get(keyOf()) ?? null));
  /** What `view` was read for. Until another exercise's is in, the old line holds its place. */
  let viewKey = $state(untrack(keyOf));
  const stale = $derived(viewKey !== keyOf());
  /** The line animates only once the card has changed exercise: on opening it's simply there. */
  let swapped = $state(false);
  const first = untrack(() => exerciseId);
  $effect.pre(() => {
    if (exerciseId !== first) swapped = true;
    void exerciseId;
    untrack(() => {
      expanded = capOpen = false;
      const known = seen.get(keyOf());
      if (known !== undefined) [view, viewKey] = [known, keyOf()];
    });
  });
  if (untrack(() => seen.has(keyOf()))) untrack(() => onready?.());

  /** Changes only when something the view is read from does (suggestionInputs()). */
  let inputs = $state<string>();
  $effect(() => {
    const id = exerciseId;
    const sub = liveQuery(() => suggestionInputs(id)).subscribe({
      next: (v) => (inputs = v),
      error: (e) => console.error(e),
    });
    return () => sub.unsubscribe();
  });

  $effect(() => {
    if (inputs === undefined) return;
    const id = exerciseId;
    const place = position;
    const on = machine;
    // A newer load wins, whichever finishes first.
    let current = true;
    const key = untrack(keyOf);
    loadExerciseView(id, place, on).then(
      (v) => {
        if (!current) return;
        seen.set(key, v);
        view = v;
        viewKey = key;
        onready?.();
      },
      (e) => (console.error(e), onready?.()),
    );
    return () => (current = false);
  });

  /** Beside the logger the reason stays short; on its own there's room to read it. */
  const open = $derived(expanded || !onapply);
  // Something new shows its start from a family sibling, when one fits.
  const suggestion = $derived(view?.suggestion ?? view?.firstTime ?? null);
  const load = $derived(view?.exercise.load ?? 'weight');
  const applied = $derived(!!sets && !!suggestion && isApplied(sets, suggestion.sets));
  /** The level sits on the sets, not on the suggestion. */
  const level = $derived(suggestion?.sets.find((s) => s.kind === 'work')?.level);
  const offer = $derived(view?.cap.offer);
</script>

{#if suggestion}
  <div class="suggestion" transition:collapse={{ duration: swapped ? MOTION.base : 0 }}>
    <div class="line">
      <b>{t('coach.suggest.today')} <span class="set">{fmtPlanned({ ...suggestion, level }, load)}</span></b>
      {#if onapply && applied && onundo}
        <button class="apply" disabled={stale} onclick={onundo}>{t('common.undo')}</button>
      {:else if onapply}
        <button class="apply" class:applied disabled={applied || stale} onclick={() => suggestion && view && onapply?.(suggestion, view)}>
          {#if applied}<Icon name="check" size={16} />{/if}
          {t(applied ? 'coach.suggest.applied' : 'coach.suggest.apply')}
        </button>
      {/if}
    </div>
    <button class="reason muted small" class:expanded={open} aria-expanded={open} onclick={() => (expanded = !expanded)}>
      {reasonText(suggestion)}
    </button>
    {#if view && offer !== undefined}
      <button type="button" class="cap" onclick={() => (capOpen = true)}>{t('gym.cap.offer')}</button>
      <CapSheet bind:open={capOpen} exerciseId={view.exercise.id} machine={view.machine} value={offer} date={view.sessions.at(-1)?.date} />
    {/if}
    <!-- In the logger only: that's where the next sets get planned. -->
    {#if view && onapply}<VolumeHint {view} />{/if}
  </div>
{/if}

<style>
  .suggestion {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 44px;
  }
  .line b {
    min-width: 0;
    font-weight: 700;
    line-height: 1.25;
    overflow-wrap: break-word;
  }
  /* The numbers keep together on their own line when they don't fit beside the button. */
  .set {
    display: inline-block;
    max-width: 100%;
  }
  .apply.applied {
    background: none;
    color: var(--good-strong);
  }
  .apply {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    /* The same room before and after, so the numbers beside it don't re-wrap. */
    min-width: 8.5em;
    transition:
      background-color var(--dur) var(--ease),
      color var(--dur) var(--ease);
    flex-shrink: 0;
    min-height: 44px;
    padding: 4px 12px;
    border: 0;
    border-radius: var(--radius-xs);
    background: var(--surface-3);
    color: var(--text);
    font: inherit;
    font-size: 14px;
    font-weight: 700;
  }
  /* The text is one line, the tap target a full 44px; the last few px sit in the space below. */
  .reason {
    width: 100%;
    min-height: 44px;
    margin-bottom: -8px;
    padding: 12px 0;
    border: 0;
    background: none;
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .reason.expanded {
    white-space: normal;
  }
  /* A link-like action under the reason; the full row is the tap target. */
  .cap {
    align-self: flex-start;
    min-height: 44px;
    margin-bottom: -8px;
    padding: 8px 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
</style>
