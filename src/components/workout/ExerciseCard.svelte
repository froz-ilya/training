<script lang="ts">
  import { liveQuery } from 'dexie';
  import { untrack } from 'svelte';
  import Icon from '../Icon.svelte';
  import SetRow from './SetRow.svelte';
  import MachinePicker, { type MachineInfo } from './MachinePicker.svelte';
  import NoteChips from '../notes/NoteChips.svelte';
  import SetSuggestion from '../coach/SetSuggestion.svelte';
  import { familyOf } from '../../lib/catalog/families';
  import { compareExercise, compareSet, pairSets } from '../../lib/coach/compare';
  import { loadPriorWork, type PriorWorkPair } from '../../lib/coach/data';
  import { earlierWorkText } from '../../lib/coach/text';
  import { fmtDate, toISODate } from '../../lib/dates';
  import { collapse, reducedMotion } from '../../lib/motion';
  import { nameOf } from '../../lib/exercises.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { fmtCompact, percentValue, weightHeading } from './display';
  import type { Performance, Snapshot } from '../../lib/db/repo';
  import type { Suggestion } from '../../lib/coach/suggest';
  import type { ExerciseView } from '../../lib/coach/data';
  import type { Entry } from '../../lib/workout/entries';
  import type { Exercise, ExerciseNote, ExerciseSettings, WorkoutSet } from '../../lib/types';

  let {
    entry,
    exercise,
    settings,
    last,
    position,
    previousName,
    cost,
    body,
    checkable,
    openSetId,
    onselect,
    oncheck,
    onaddset,
    onmenu,
    onmachine,
    machine,
    machineKey,
    onpickmachine,
    onaddmachine,
    onrenamemachine,
    onsuggest,
    onundo,
    onready,
    notes,
    offDay,
    onnote,
    ongrip,
    gripsHidden,
  }: {
    entry: Entry;
    exercise: Exercise | undefined;
    settings: ExerciseSettings | undefined;
    /** Undefined until loaded, null when there's no earlier workout with this exercise. */
    last: Performance | null | undefined;
    /** Where this exercise comes in the workout, from 1. */
    position: number;
    /** The exercise done just before this one. */
    previousName: string | null;
    /** How much strength each position later usually costs. */
    cost: number;
    /** Body weight used to compare bodyweight exercises. */
    body: number;
    checkable: boolean;
    openSetId: string | null;
    onselect: (set: WorkoutSet) => void;
    oncheck: (set: WorkoutSet) => void;
    onaddset: () => void;
    onmenu: () => void;
    /** Edits the setting of the machine in use. */
    onmachine: () => void;
    /** The machine chip and its picker; none for an exercise that isn't on a machine. */
    machine?: MachineInfo;
    /** The machine the numbers below are read for (src/lib/machines.ts). */
    machineKey?: string;
    onpickmachine?: (key: string) => void;
    onaddmachine?: () => void;
    onrenamemachine?: () => void;
    /** Given while the workout can still change: applying fills in the unfinished sets. */
    onsuggest?: (suggestion: Suggestion, view: ExerciseView) => Promise<Snapshot | undefined>;
    /** Puts back what using a suggestion changed. */
    onundo?: (snapshot: Snapshot) => void;
    /** The suggestion line has loaded; called only where there is one (`onsuggest`). */
    onready?: () => void;
    /** Comments on this exercise in this workout. */
    notes: ExerciseNote[];
    /** A tag says today doesn't reflect the exercise, so a dip isn't shown as a loss. */
    offDay: boolean;
    /** Opens the comment sheet, for one set when given. */
    onnote: (set?: WorkoutSet) => void;
    /** Swaps the exercise for another grip of its family, in the same place; given while that's still possible. */
    ongrip?: (exerciseId: string) => void;
    /** Grips not offered: avoided, paused, missing at the gym, or already in the workout. */
    gripsHidden?: ReadonlySet<string>;
  } = $props();

  /**
   * Other grips of the movement (src/lib/catalog/families.ts). The current one always shows; with no
   * other grip to offer, there are no chips. Once a set is done the others can't be picked, but they
   * keep their place, so the sets under a thumb don't move.
   */
  const gripsLocked = $derived(entry.sets.some((s) => s.done));
  const gripMembers = $derived.by(() => {
    const family = ongrip ? familyOf(entry.exerciseId) : undefined;
    const members = family?.members.filter((m) => m.exerciseId === entry.exerciseId || !gripsHidden?.has(m.exerciseId)) ?? [];
    return members.length > 1 ? members : [];
  });

  /** Scrolls the grips row, and only it, to the current one. */
  function showCurrent(chip: HTMLElement) {
    const row = chip.parentElement;
    if (!row) return;
    // A chip just tapped is in view already: the row stays under the thumb.
    const left = chip.offsetLeft - row.offsetLeft;
    if (left >= row.scrollLeft && left + chip.offsetWidth <= row.scrollLeft + row.clientWidth) return;
    row.scrollLeft = left - (row.clientWidth - chip.offsetWidth) / 2;
  }

  /** Set for a moment after a suggestion is used, to show which numbers it put in. */
  let filled = $state(false);
  let filledTimer: ReturnType<typeof setTimeout> | undefined;

  /** What the last "Use" changed, and the sets done then: checking one off since keeps it for good. */
  let used = $state.raw<{ snapshot: Snapshot; done: string } | null>(null);
  const doneIds = $derived(entry.sets.filter((s) => s.done).map((s) => s.id).join());
  const canUndo = $derived(!!used && used.done === doneIds);

  function undo() {
    if (!used) return;
    onundo?.(used.snapshot);
    used = null;
  }

  // Another exercise here has its own numbers, and a moved card's sets have new places: neither takes
  // an old "Use" back.
  $effect.pre(() => {
    void entry.exerciseId;
    void entry.entry;
    untrack(() => (used = null));
  });

  function use(suggestion: Suggestion, view: ExerciseView) {
    const done = doneIds;
    void onsuggest?.(suggestion, view).then((snapshot) => (used = snapshot ? { snapshot, done } : null));
    filled = true;
    clearTimeout(filledTimer);
    filledTimer = setTimeout(() => (filled = false), 900);
  }

  /**
   * An exercise with every set done folds to a line of what was done, which opens it again. It stays
   * open while one of its sets is selected, and opens by itself with a set to do (added, unchecked).
   */
  const finished = $derived(checkable && entry.sets.length > 0 && entry.sets.every((s) => s.done));
  const selectedHere = $derived(entry.sets.some((s) => s.id === openSetId));
  let reopened = $state(false);
  $effect.pre(() => {
    if (!finished) reopened = false;
  });
  const folded = $derived(finished && !reopened && !selectedHere);

  const load = $derived(exercise?.load ?? 'weight');
  const levels = $derived(!!exercise?.levels);
  const paired = $derived(pairSets(entry.sets, last?.sets ?? []));
  const previousOf = (set: WorkoutSet) => paired[entry.sets.indexOf(set)];

  const warmups = $derived(entry.sets.filter((s) => s.kind === 'warmup'));
  const workSets = $derived(entry.sets.filter((s) => s.kind === 'work'));

  /** Earlier work for this exercise's muscles, which follows today's sets as they're ticked. */
  let prior = $state<PriorWorkPair | null>(null);
  const workoutId = $derived(entry.sets[0]?.workoutId);
  const entryNumber = $derived(entry.entry);
  const exerciseId = $derived(entry.exerciseId);
  const lastWorkoutId = $derived(last?.workoutId);

  $effect(() => {
    const [today, card, id, previous] = [workoutId, entryNumber, exerciseId, lastWorkoutId];
    prior = null;
    if (!today || !previous) return;
    const sub = liveQuery(() => loadPriorWork(id, today, card, previous)).subscribe({
      next: (value) => (prior = value),
      error: (e) => console.error(e),
    });
    return () => sub.unsubscribe();
  });

  /** Done work sets against the same sets last time; nothing until the first one is done. */
  const trend = $derived.by(() => {
    if (!last) return null;
    const done = workSets.filter((s) => s.done);
    const before = done.map(previousOf).filter((s) => s !== undefined);
    if (!done.length || !before.length) return null;
    return compareExercise(done, before, {
      position,
      previousPosition: last.position,
      cost,
      load,
      bodyKg: body,
      offDay,
      priorWork: prior?.today,
      previousPriorWork: prior?.previous,
    });
  });
  const calm = $derived(trend?.trend === 'expected');

  /** A comment whose set is gone stays with the exercise. */
  const onSet = (note: ExerciseNote) => entry.sets.some((s) => s.id === note.setId);
  const cardNotes = $derived(notes.filter((n) => !onSet(n)));

  const moved = $derived(!!last && last.position !== position);
  const later = $derived(!!last && position > last.position);

  /** The heading shows what's being read during a workout; warm-ups stay one tap away. */
  let warmupsChoice = $state<boolean | null>(null);
  /** Open with warm-ups to do, and not folded away under the user once they're done. */
  let warmupsOpened = $state(false);
  $effect.pre(() => {
    if (checkable && warmups.some((s) => !s.done)) warmupsOpened = true;
  });
  const warmupsShown = $derived(
    warmups.some((s) => s.id === openSetId) || (warmupsChoice ?? warmupsOpened),
  );

  /** A new row opens from no height, so it needs scrolling into view again once it's full size. */
  function keepSelectedInView(e: Event) {
    if (!openSetId) return;
    (e.currentTarget as HTMLElement)
      .querySelector(`[data-set="${CSS.escape(openSetId)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  function toggleWarmups() {
    const shown = warmupsShown;
    untrack(() => (warmupsChoice = !shown));
  }

  /** Work sets are numbered 1, 2, 3; warm-ups sit outside the count. */
  const workNumber = (set: WorkoutSet) => workSets.indexOf(set) + 1;

  /** Without its year, a session from last year reads like a date still to come. */
  const lastDate = (date: string) =>
    date.startsWith(toISODate().slice(0, 4)) ? fmtDate(date, { day: 'numeric', month: 'short' }) : fmtDate(date);
</script>

{#snippet row(set: WorkoutSet)}
  {@const previous = previousOf(set)}
  {@const own = notes.filter((n) => n.setId === set.id)}
  <div class="set-slot" transition:collapse onintroend={keepSelectedInView}>
    <SetRow
      {set}
      number={workNumber(set)}
      {previous}
      change={compareSet(set, previous, { load, bodyKg: body })}
      {calm}
      {load}
      {checkable}
      selected={openSetId === set.id}
      onselect={() => onselect(set)}
      oncheck={() => oncheck(set)}
    />
    {#if own.length}
      <div class="set-notes" transition:collapse><NoteChips notes={own} onedit={() => onnote(set)} /></div>
    {/if}
  </div>
{/snippet}

<section class="card exercise">
  <header class="head">
    <span class="position">{position}</span>
    <h2>
      {#if exercise}
        <a href="#/exercise/{encodeURIComponent(entry.exerciseId)}">{nameOf(exercise)}</a>
      {:else}
        {t('workout.unknownExercise')}
      {/if}
    </h2>
    {#if trend}
      {@const percent = percentValue(trend.percent)}
      {#if trend.trend === 'up'}
        <span class="trend up" aria-label={t('workout.trendUp', { percent })}><span aria-hidden="true">▲</span> +{percent}%</span>
      {:else if trend.trend === 'down'}
        <span class="trend down" aria-label={t('workout.trendDown', { percent })}><span aria-hidden="true">▼</span> −{percent}%</span>
      {:else if trend.trend === 'expected'}
        <span class="trend expected" aria-label={t('workout.trendExpected', { percent })}>
          <span aria-hidden="true">≈</span> {t('workout.expectedShort', { percent: `−${percent}` })}
        </span>
      {:else}
        <span class="trend same" aria-label={t('workout.trendSame')}><span aria-hidden="true">=</span></span>
      {/if}
    {/if}
    <button type="button" class="icon-btn menu" aria-label={t('workout.more')} onclick={onmenu}><Icon name="more" size={20} /></button>
  </header>

  {#if finished}
    <button type="button" class="done-line" aria-expanded={!folded} onclick={() => (reopened = folded)}>
      <span class="chevron" class:open={!folded}><Icon name="chevron" size={14} /></span>
      <span class="done-text">
        <b>{t('workout.exerciseDone')}</b>
        {#if folded}· {(workSets.length ? workSets : entry.sets).map((s) => fmtCompact(s, load)).join(', ')}{/if}
      </span>
      <span class="sr">{folded ? t('workout.showSets') : t('workout.hideSets')}</span>
    </button>
  {/if}

  {#if !folded}
  <div class="body" transition:collapse>
  <p class="context history">
    {#if last}
      {t('workout.lastDate', { date: lastDate(last.date) })}
    {:else if last === null}
      {t(machine && machine.choices.length > 1 ? 'gym.machine.firstTime' : 'workout.firstTime')}
    {/if}
    {#if previousName}<span class="sep">·</span> {t('workout.afterExercise', { name: previousName })}{/if}
    {#if settings?.machineSetting && !machine}
      <span class="sep">·</span>
      <button type="button" class="machine" onclick={onmachine}>{settings.machineSetting}</button>
    {/if}
  </p>
  {#if gripMembers.length}
    <div class="grips" role="group" aria-label={t('workout.grips')}>
      {#each gripMembers as member (member.exerciseId)}
        {#if member.exerciseId === entry.exerciseId}
          <span class="chip grip current" aria-current="true" {@attach showCurrent}>{t(`exercises.grip.${member.grip}`)}</span>
        {:else}
          <button type="button" class="chip grip" disabled={gripsLocked} onclick={() => ongrip?.(member.exerciseId)}>{t(`exercises.grip.${member.grip}`)}</button>
        {/if}
      {/each}
    </div>
  {/if}
  {#if machine && onpickmachine && onaddmachine && onrenamemachine}
    <MachinePicker {machine} onpick={onpickmachine} onadd={onaddmachine} onrename={onrenamemachine} onsetting={onmachine} />
  {/if}
  {#if cardNotes.length}
    <div class="card-notes" transition:collapse><NoteChips notes={cardNotes} onedit={() => onnote()} /></div>
  {/if}
  {#if moved && last}
    <p class="context order">
      {t('workout.orderChanged', { now: String(position), then: String(last.position) })}{#if later}. {t('workout.laterNote')}{/if}
    </p>
  {/if}

  {#if onsuggest}
    <SetSuggestion exerciseId={entry.exerciseId} {position} machine={machineKey} sets={entry.sets} onapply={use} onundo={canUndo ? undo : undefined} {onready} />
  {/if}

  <div class="sets" class:filled class:time={load === 'time'} class:checkable class:levels>
    <div class="columns" aria-hidden="true">
      <span>{t('workout.col.set')}</span>
      <span>{t('workout.col.last')}</span>
      {#if load === 'time'}
        <span class="num">{t('workout.col.time')}</span>
      {:else}
        <span class="num">{weightHeading(entry.sets, load, levels)}</span>
        <span class="num">{t('workout.col.reps')}</span>
      {/if}
    </div>

    {#if warmups.length}
      <!-- The block grows in as one, at the pace a row leaving the card shrinks, so the card never overshoots. -->
      <div class="warmups" transition:collapse>
        <button type="button" class="warmups-toggle" aria-expanded={warmupsShown} onclick={toggleWarmups}>
          <span class="chevron" class:open={warmupsShown}><Icon name="chevron" size={14} /></span>
          <span class="warmups-text">
            <b>{t('workout.warmups')}</b>
            {#if !warmupsShown}· {warmups.map((s) => fmtCompact(s, load)).join(', ')}{/if}
          </span>
          <span class="sr">{warmupsShown ? t('workout.hideWarmups') : t('workout.showWarmups')}</span>
        </button>
        {#if warmupsShown}
          <div transition:collapse onintroend={keepSelectedInView}>
            {#each warmups as set (set.id)}
              {@render row(set)}
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    {#each workSets as set (set.id)}
      {@render row(set)}
    {/each}
  </div>
  {#if trend?.fatigued}
    <p class="context">{earlierWorkText(trend.fatigued)}</p>
  {/if}
  {#if entry.sets.some((s) => s.failure)}<p class="context legend">{t('exercise.failureLegend')}</p>{/if}

  <div class="foot">
    <button type="button" class="add" onclick={onaddset}>
      <Icon name="plus" size={16} />
      {t('workout.addSet')}
    </button>
    <button type="button" class="add comment" aria-label={t('notes.title.exercise')} onclick={() => onnote()}>
      <Icon name="comment" size={16} />
      {t('notes.add')}
    </button>
  </div>
  </div>
  {/if}
</section>

<style>
  /* One chip per grip, each a full 44px target, in one row that scrolls sideways: the card is no taller for more grips. */
  .grips {
    display: flex;
    flex-shrink: 0;
    gap: 8px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    margin-bottom: 4px;
  }
  .chip.grip:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .chip.grip {
    flex-shrink: 0;
    min-height: 44px;
    border: 0;
    color: var(--text);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .chip.grip.current {
    background: var(--accent-soft);
    color: var(--accent-strong);
    box-shadow: inset 0 0 0 1px var(--accent-strong);
    cursor: default;
  }
  @media (prefers-reduced-motion: no-preference) {
    .sets.filled :global(.row:has(.check:not(.checked)) .value) {
      animation: filled 900ms var(--ease);
    }
  }
  @keyframes filled {
    25% {
      color: var(--accent);
      transform: scale(1.12);
    }
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .done-line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: 14px;
    text-align: left;
    cursor: pointer;
  }
  .done-line b {
    color: var(--good-strong);
  }
  .done-text {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .exercise {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px 4px;
  }
  .head {
    /* As tall as with the trend badge, which comes with the first set done. */
    min-height: 42px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .position {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 7px;
    background: var(--accent-soft);
    color: var(--accent);
    font-family: var(--font-display);
    font-size: 13px;
    font-weight: 800;
  }
  h2 {
    flex: 1;
    min-width: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 800;
    line-height: 1.2;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  h2 a {
    color: inherit;
    text-decoration: none;
  }
  .trend {
    flex-shrink: 0;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--surface-2);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
  }
  .trend.up {
    color: var(--good-strong);
  }
  .trend.down {
    color: var(--bad-strong);
  }
  .trend.expected {
    color: var(--text-2);
  }
  .menu {
    margin: -4px -8px -4px -4px;
  }
  .context {
    font-size: 12.5px;
    line-height: 1.3;
    color: var(--muted);
  }
  /* Keeps its line while another exercise's last time loads. */
  .history {
    min-height: 1.3em;
  }
  .sep {
    margin: 0 2px;
  }
  .machine {
    padding: 12px 4px;
    margin: -12px -4px;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .legend {
    margin: 2px 4px 0;
  }
  .sets {
    --set-gap: 6px;
    --set-columns: 22px minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, 0.85fr);
    margin-top: 4px;
  }
  .sets.time {
    --set-columns: 22px minmax(0, 1.5fr) minmax(0, 1.7fr);
  }
  /* The dock has a second row of steppers here. */
  .sets.levels {
    --dock-clear: 266px;
  }
  .columns {
    display: grid;
    grid-template-columns: var(--set-columns);
    gap: var(--set-gap);
    padding: 0 4px 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
  }
  .sets.checkable .columns {
    padding-right: 50px;
  }
  .num {
    text-align: center;
  }
  .warmups {
    margin-bottom: 3px;
    padding-bottom: 3px;
    border-bottom: 1px solid var(--hairline);
  }
  .warmups-toggle {
    position: relative;
    width: 100%;
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
  }
  .warmups-text {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .warmups-text b {
    font-weight: 600;
  }
  .chevron {
    flex-shrink: 0;
    display: grid;
    transition: transform var(--dur) var(--ease);
  }
  .chevron.open {
    transform: rotate(90deg);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .foot {
    display: flex;
    justify-content: space-between;
  }
  /* Padding rather than a margin, so the gap between rows opens with the row. */
  .set-slot + .set-slot {
    padding-top: 1px;
  }
  .set-notes {
    padding: 0 4px 4px 32px;
  }
  .add.comment {
    color: var(--muted);
    font-weight: 500;
  }
  .add {
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--accent);
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }
</style>
