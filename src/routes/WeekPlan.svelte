<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import ExercisePicker from '../components/workout/ExercisePicker.svelte';
  import { loadSlotDraft, loadWeekPlan } from '../lib/coach/data';
  import { canStart, isEmptyWeek, isLocked, toggleLock } from '../lib/coach/planView';
  import { heldText, jointName, reasonText, regionList, regionName, setsText } from '../lib/coach/planText';
  import { activeWorkout, addPlanEdit, createFromPlan, restorePlanEdits } from '../lib/db/repo';
  import { allExercises, nameOf } from '../lib/exercises.svelte';
  import { t, tn } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { go } from '../lib/router.svelte';
  import { normalizePlan, saveSettings, settings } from '../lib/settings.svelte';
  import { showToast } from '../lib/ui/dialogs.svelte';
  import type { PlanItem } from '../lib/coach/planner';
  import { carriedRegions, splitShort, type SlotState } from '../lib/coach/weekPlan';
  import type { Exercise, PlanEdit, PlanLock } from '../lib/types';

  /*
   * План недели: this week's workouts (weekPlan.ts), each with its exercises, sets and why each is
   * there. Per exercise: lock (every week, `settings.plan.locks`), swap or remove (this week only,
   * `PlanWeek.edits`), each with Undo. The plan is rebuilt around the choices. «Начать» starts a
   * workout from the slot, which stores its letter.
   */
  const data = live(() => loadWeekPlan(), () => [settings.plan, settings.regionGoals, settings.planMode]);
  const view = $derived(data.value);
  const active = live(async () => (await activeWorkout()) ?? null);
  const all = live(() => allExercises());
  const exercises = $derived(new Map((all.value ?? []).map((e) => [e.id, e])));

  const option = $derived(view ? view.planned.options[view.state.option] : undefined);
  const empty = $derived(view ? isEmptyWeek(view.planned) : false);
  /**
   * Regions the plan actually added work for last week's carry (`PlanItem.carried`), never just ones
   * whose target has a carry: a carry the plan found no room for shows in the short lines instead.
   */
  const carried = $derived(view ? carriedRegions(view.state) : []);
  /** What the week stays short of: of its own target, and only of last week's carry (`splitShort()`). */
  const shortOf = $derived(view ? splitShort(view.state.short) : { own: [], lastWeek: [] });
  /** Why a reserve closed while the week is still short (`SlotState.closedWhy`). */
  const CLOSED_WHY = { noDay: 'planner.slot.closedNoDay', later: 'planner.slot.closedLater', nothingFits: 'planner.slot.closedNothingFits' } as const;

  /** The item whose reason and actions are open, as "letter:exerciseId". */
  let expanded = $state<string | null>(null);
  let starting = $state(false);
  let pickerOpen = $state(false);
  let swapping = $state<{ slot: string; exercise: Exercise; inSlot: string[] } | null>(null);

  const keyOf = (slot: SlotState, item: PlanItem) => `${slot.letter}:${item.exerciseId}`;

  function savePlan(locks: PlanLock[]) {
    settings.plan = normalizePlan({ ...$state.snapshot(settings.plan), locks });
    void saveSettings();
  }

  async function edit(change: PlanEdit, message: string) {
    if (!view) return;
    const { week } = view.choices;
    const before = $state.snapshot(view.choices.edits) as PlanEdit[];
    expanded = null;
    await addPlanEdit(week, change);
    showToast(message, { actionLabel: t('common.undo'), onAction: () => void restorePlanEdits(week, before) });
  }

  function lock(slot: SlotState, item: PlanItem) {
    const before = $state.snapshot(settings.plan.locks) as PlanLock[];
    const locked = isLocked(before, slot.letter, item.exerciseId);
    savePlan(toggleLock(before, slot.letter, item.exerciseId));
    showToast(locked ? t('weekPlan.toast.unlocked') : t('weekPlan.toast.locked', { letter: slot.letter }), {
      actionLabel: t('common.undo'),
      onAction: () => savePlan(before),
    });
  }

  function swap(slot: SlotState, exercise: Exercise) {
    swapping = { slot: slot.letter, exercise, inSlot: slot.items.map((i) => i.exerciseId) };
    pickerOpen = true;
  }

  function picked(id: string) {
    const target = swapping;
    if (!target || id === target.exercise.id) return;
    void edit({ kind: 'swap', slot: target.slot, exerciseId: target.exercise.id, with: id }, t('weekPlan.toast.swapped'));
  }

  async function start(letter: string) {
    if (starting) return;
    starting = true;
    try {
      const draft = await loadSlotDraft(letter);
      if (draft) go(`/workout/${await createFromPlan(draft, 'active')}`);
    } finally {
      starting = false;
    }
  }
</script>

<div class="page">
  <Header title={t('weekPlan.title')} subtitle={option ? t('planner.option.length', { slots: option.slots, minutes: option.minutes }) : ''} backTo="/week" />

  {#if view === null}
    <div class="card stack content-in">
      <p>{t('freq.off')}</p>
      <a class="btn" href="#/plan-setup">{t('week.setup')}</a>
    </div>
  {:else if view}
    <div class="content-in stack">
      {#if empty}
        <div class="card stack">
          <h2 class="empty-title">{t('freq.empty.title')}</h2>
          <p class="muted small">{t('freq.empty.text')}</p>
          <a class="btn" href="#/plan-setup">{t('week.setup')}</a>
        </div>
      {:else}
        <a class="list-item card-link" href="#/frequency">
          <span class="grow">
            <span class="title">{t('week.freq.link')}</span>
            {#if option}<span class="sub">{t('planner.option.length', { slots: option.slots, minutes: option.minutes })}</span>{/if}
          </span>
          <span class="change">{t('weekPlan.change')}</span>
          <Icon name="chevron" size={18} />
        </a>

        {#if active.value}
          <a class="card pressable resume" href="#/workout/{active.value.id}">
            <span class="grow">{t('workout.inProgress')}</span>
            <span class="btn btn-primary">{t('workout.resume')}</span>
          </a>
        {/if}

        {#each view.state.slots as slot (slot.letter)}
          {@const editable = slot.status !== 'done' && slot.status !== 'missed'}
          <section class="card slot" class:next={slot.status === 'next'} class:dim={slot.status === 'done' || slot.status === 'missed' || slot.status === 'closed'}>
            <div class="slot-head">
              <h2 class="slot-title">{t(slot.core ? 'planner.slot.core' : 'planner.slot.reserve', { letter: slot.letter })}</h2>
              {#if slot.status === 'done'}
                <span class="tag good"><Icon name="check" size={13} />{t('planner.slot.done')}</span>
              {:else if slot.status === 'next'}
                <span class="tag accent">{t('planner.slot.next')}</span>
              {/if}
            </div>
            <p class="muted small meta">{t('weekPlan.minutes', { n: slot.minutes })} · {tn('common.sets', slot.sets)}</p>
            {#if slot.status === 'closed' && slot.closedWhy}
              <p class="muted small">{t(CLOSED_WHY[slot.closedWhy])}</p>
            {:else if slot.status === 'missed' || slot.status === 'closed'}
              <p class="muted small">{t(`planner.slot.${slot.status}`)}</p>
            {:else if slot.refilled && slot.status !== 'done'}
              <p class="small light">{t('weekPlan.refilled')}</p>
            {:else if slot.light && slot.core && slot.status !== 'done'}
              <p class="small light">{t(slot.rebuilt ? 'weekPlan.lightRebuilt' : 'weekPlan.light')}</p>
            {/if}

            <ul class="items">
              {#each slot.items as item (item.exerciseId)}
                {@const exercise = exercises.get(item.exerciseId)}
                {@const key = keyOf(slot, item)}
                {@const open = expanded === key}
                {@const locked = isLocked(settings.plan.locks, slot.letter, item.exerciseId)}
                <li class="item" class:open>
                  <button class="item-row" aria-expanded={open} onclick={() => (expanded = open ? null : key)}>
                    <span class="item-name">
                      {exercise ? nameOf(exercise) : item.exerciseId}
                      {#if locked}<span class="mark" title={t('weekPlan.locked')}><Icon name="lock" size={13} /><span class="sr">{t('weekPlan.locked')}</span></span>{/if}
                      {#if item.careful}<span class="tag warn">{t('planner.reason.careful', { joint: jointName(item.careful) })}</span>{/if}
                    </span>
                    <span class="item-sets">{setsText(item, exercise, view.reps.get(item.exerciseId))}</span>
                  </button>
                  {#if open}
                    <div class="detail">
                      <p class="small">{reasonText(item.reason, exercises)}</p>
                      {#if item.carried}<p class="muted small">{t('planner.reason.carried', { region: regionName(item.carried) })}</p>{/if}
                      {#if item.extraSets && item.extraFor}
                        <p class="muted small">{t('planner.reason.setMore', { region: regionName(item.extraFor) })}</p>
                      {/if}
                      {#if item.maybe}<p class="muted small">{t('planner.reason.maybe')}</p>{/if}
                      <p class="muted small">{t(`planner.sets.${item.setSource}`)}</p>
                      {#if editable}
                        <div class="actions">
                          <button class="btn btn-ghost" onclick={() => lock(slot, item)}><Icon name="lock" size={16} />{locked ? t('weekPlan.unlock') : t('weekPlan.lock')}</button>
                          {#if exercise}
                            <button class="btn btn-ghost" onclick={() => swap(slot, exercise)}><Icon name="swap" size={16} />{t('weekPlan.swap')}</button>
                          {/if}
                          <button class="btn btn-ghost danger" onclick={() => edit({ kind: 'remove', slot: slot.letter, exerciseId: item.exerciseId }, t('weekPlan.toast.removed'))}>
                            <Icon name="x" size={16} />{t('weekPlan.remove')}
                          </button>
                        </div>
                      {/if}
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>

            {#if slot.held.length}
              <div class="held">
                <p class="muted small held-title">{t('weekPlan.held')}</p>
                {#each slot.held as held (held.exerciseId)}
                  {@const exercise = exercises.get(held.exerciseId)}
                  <p class="small">{exercise ? nameOf(exercise) : held.exerciseId} · <span class="muted">{heldText(held.why)}</span></p>
                {/each}
              </div>
            {/if}

            {#if canStart(slot) && active.value === null && slot.items.length}
              <button class="btn btn-block" class:btn-primary={slot.status === 'next'} disabled={starting} onclick={() => start(slot.letter)}>
                <Icon name="play" size={16} />{t('weekPlan.start', { letter: slot.letter })}
              </button>
            {/if}
          </section>
        {/each}

        {#if view.state.replanned}
          <p class="muted small note">{t('planner.replanned')}</p>
        {/if}
        {#if shortOf.own.length}
          <p class="muted small note">{t('weekPlan.short', { regions: regionList(shortOf.own) })}</p>
        {/if}
        {#if shortOf.lastWeek.length}
          <p class="muted small note">{t('weekPlan.shortLastWeek', { regions: regionList(shortOf.lastWeek) })}</p>
        {/if}
        {#if view.state.short.some((s) => s.none)}
          <p class="muted small note">{t('weekPlan.shortNone', { regions: regionList(view.state.short.filter((s) => s.none).map((s) => s.region)) })}</p>
        {/if}
        {#if carried.length}
          <p class="muted small note">{t('weekPlan.carried', { regions: regionList(carried) })}</p>
        {/if}
        {#if view.state.extra.length}
          <p class="muted small note">{t('weekPlan.extra', { n: view.state.extra.length })}</p>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<ExercisePicker bind:open={pickerOpen} onpick={picked} replacing={swapping?.exercise} inWorkout={swapping?.inSlot ?? []} slot={swapping?.slot} />

<style>
  .grow {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .card-link {
    background: var(--surface);
    border-radius: var(--radius);
    box-shadow: var(--shadow);
  }
  .change {
    color: var(--accent);
    font-weight: 700;
    font-size: 14px;
  }
  .resume {
    display: flex;
    align-items: center;
    gap: 12px;
    color: inherit;
    text-decoration: none;
    font-weight: 700;
  }
  .empty-title {
    font-size: 19px;
  }
  .slot {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .slot.next {
    box-shadow: inset 0 0 0 2px var(--accent), var(--shadow);
  }
  .slot.dim .items {
    opacity: 0.75;
  }
  .slot-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .slot-title {
    font-size: 18px;
    min-width: 0;
  }
  .meta {
    margin: 0;
  }
  .light {
    margin: 0;
    color: var(--warn);
  }
  .tag {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 12px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface-2);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .tag.accent {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .tag.good {
    color: var(--good);
  }
  .tag.warn {
    color: var(--warn);
    white-space: normal;
  }
  .items {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
  }
  .item + .item {
    border-top: 1px solid var(--border);
  }
  .item-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 10px 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .item-name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
  }
  .mark {
    color: var(--accent);
    vertical-align: -1px;
    margin-left: 4px;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .item-sets {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    white-space: nowrap;
  }
  .detail {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0 0 10px;
  }
  .detail p {
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0 4px;
    margin: 2px -12px 0;
  }
  .actions .btn {
    min-height: 44px;
    padding: 8px 12px;
    font-size: 14px;
  }
  .danger {
    color: var(--bad);
  }
  .held {
    padding-top: 4px;
  }
  .held p {
    margin: 0;
  }
  .held-title {
    font-weight: 600;
  }
  .note {
    margin: 0 4px;
  }
</style>
