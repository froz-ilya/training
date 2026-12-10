<script lang="ts" module>
  import type { NextWorkout } from '../../lib/coach/data';
  import type { SetPlan } from '../../lib/coach/suggest';
  import type { BodyRegion, Exercise, Joint } from '../../lib/types';

  export interface WorkoutDraft {
    /** `machineId`: the machine the numbers are for, when it isn't the primary one. */
    exercises: { exerciseId: string; sets: SetPlan[]; machineId?: string }[];
    /** Plan mode: the week plan's slot it comes from, stored on the workout. */
    slot?: string;
  }

  /**
   * An exercise lives in a workout through its sets, so one with no history starts with empty sets:
   * as many as worked out from the week (`startSets`, src/lib/coach/volume.ts), else one. A family
   * sibling's numbers fill them in when one fits (`first`).
   */
  const FIRST_SET: SetPlan = { kind: 'work', weightKg: 0, reps: 0 };

  /** History mode's next workout as it starts: what the card's Start creates. */
  export function nextWorkoutDraft(plan: NextWorkout): WorkoutDraft {
    return {
      exercises: plan.exercises.map((e) => ({
        exerciseId: e.exercise.id,
        sets: e.sets.length ? e.sets : (e.first ?? Array.from({ length: e.startSets ?? 1 }, () => FIRST_SET)),
        ...(e.machineId && { machineId: e.machineId }),
      })),
    };
  }
</script>

<script lang="ts">
  import Icon, { type IconName } from '../Icon.svelte';
  import { loadAllowOffers, loadNextWorkout, loadPlanNext, loadSkippedRotation, type AllowOffer, type NextSlot, type PlanNext, type TypeName } from '../../lib/coach/data';
  import type { WeekGlance } from '../../lib/coach/week';
  import { heldText, reasonText, regionList } from '../../lib/coach/planText';
  import { settings } from '../../lib/settings.svelte';
  import type { NextPick } from '../../lib/coach/next';
  import { daysBetween, fmtDate, toISODate } from '../../lib/dates';
  import { db } from '../../lib/db/schema';
  import { recall, remember } from '../../lib/screenCache';
  import { untrack } from 'svelte';
  import { nameOf } from '../../lib/exercises.svelte';
  import { allowOnLimitation, restoreLimitation } from '../../lib/limitations';
  import { showToast } from '../../lib/ui/dialogs.svelte';
  import { t, tn } from '../../lib/i18n.svelte';
  import { live } from '../../lib/live.svelte';
  import { typeTitle } from '../../lib/workout/title';
  import { fmtPlanned } from '../workout/display';

  /**
   * The workout the user's rotation points to; in Plan mode, the week plan's next slot, with the
   * other open slots to switch to and each exercise's reason from the planner. `onstart` starts it as it is; `onedit`, when given,
   * opens the same draft for changes first. Shows nothing for someone with no history. Where the week
   * stands is Today's week strip; in Plan mode `onglance` hands it the week the card loaded, null in
   * History mode, so the plan isn't built twice.
   */
  let {
    onstart,
    onedit,
    onglance,
    onready,
  }: {
    onstart: (draft: WorkoutDraft) => void;
    onedit?: (draft: WorkoutDraft) => void;
    onglance?: (glance: WeekGlance | null) => void;
    /** The card has taken its first shape (or has nothing to show). */
    onready?: () => void;
  } = $props();

  let next = $state<NextWorkout | null>(null);
  /** With nothing planned: the types a limitation skips, all of them, to pick one by hand. */
  let allPaused = $state.raw<(TypeName & { joint: Joint; plannable: boolean })[]>([]);
  /** Muscles nothing allowed trains, with gentler exercises the user can switch on. */
  let offers = $state.raw<AllowOffer[]>([]);
  /** The type or variant tapped on the card. Only for now: the rotation decides next time. */
  let picked = $state.raw<NextPick>({});
  let shown = $state.raw<NextPick | null>(null);
  /** Plan mode: the next slot, or where the week stands; null in History mode. */
  let planNext = $state.raw<PlanNext | null>(null);
  /** Plan mode: the open slot tapped on the card. Only for now: the plan decides next time. */
  let pickedSlot = $state<string | undefined>(undefined);
  let shownSlot = $state<string | undefined | null>(null);
  // Coming back to an unchanged screen: the card is there as it was, while it's worked out again.
  type Shown = { next: NextWorkout | null; planNext: PlanNext | null; allPaused: typeof allPaused; offers: AllowOffer[] };
  const before = recall<Shown>('next-workout');
  if (before) {
    untrack(() => {
      ({ next, planNext, allPaused, offers } = before);
      // Nothing is picked yet, so Start is ready too.
      shown = picked;
      shownSlot = pickedSlot;
      onglance?.(before.planNext?.glance ?? null);
      onready?.();
    });
  }
  /** Start and Edit wait for the switched plan, so a quick tap never takes the old one. */
  const switching = $derived(shown !== picked || (planNext !== null && shownSlot !== pickedSlot));

  /** Saving, ending or deleting a limitation from the sheet over this screen plans again. */
  const limitRows = live(() => db.limitations.toArray());
  /** So does a change to this week's plan (Plan mode). */
  const weekRows = live(() => db.planWeeks.toArray());

  $effect(() => {
    if (!limitRows.value || !weekRows.value) return;
    let stale = false;
    const pick = picked;
    const slot = pickedSlot;
    // Settings aren't in the tables the queries follow: reading them here plans again when they change.
    const mode = settings.planMode;
    void [settings.plan, settings.regionGoals];
    void (async () => {
      const ahead = mode === 'plan' ? await loadPlanNext(slot) : null;
      const plan = ahead ? null : await loadNextWorkout(pick);
      const [paused, allow] = await Promise.all([plan || ahead ? [] : loadSkippedRotation(), loadAllowOffers()]);
      if (stale) return;
      planNext = ahead;
      onglance?.(ahead?.glance ?? null);
      next = plan;
      allPaused = paused;
      offers = allow;
      shown = pick;
      shownSlot = slot;
      if (!pick.type && !pick.lead && slot === undefined) remember<Shown>('next-workout', { next: plan, planNext: ahead, allPaused: paused, offers: allow });
      onready?.();
    })();
    return () => {
      stale = true;
    };
  });

  function slotDraft(slot: NextSlot): WorkoutDraft {
    return {
      slot: slot.letter,
      exercises: slot.exercises.map((e) => ({ exerciseId: e.exercise.id, sets: e.sets, ...(e.machineId && { machineId: e.machineId }) })),
    };
  }

  const workSets = (sets: SetPlan[]) => sets.filter((set) => set.kind === 'work').length;

  const TYPE_REASON_KEYS = {
    usual: 'coach.next.type.usual',
    before: 'coach.next.type.before',
    longest: 'coach.next.type.longest',
  } as const;

  const HELD_KEYS = {
    week: 'coach.next.focus.heldWeek',
    turn: 'coach.next.focus.heldTurn',
    ownDay: 'coach.next.focus.heldOwnDay',
    time: 'coach.next.focus.heldTime',
  } as const;

  const REASON_KEYS = {
    alternate: 'coach.next.variant.alternate',
    afterOneOff: 'coach.next.variant.afterOneOff',
    again: 'coach.next.variant.again',
  } as const;

  function focusReason({ exercise, region, fresh, replaced, overlap, otherDay }: NextWorkout['focus'][number]): string {
    const names = { region: t(`exercises.region.${region}`), name: nameOf(exercise) };
    if (otherDay && replaced) return t(fresh ? 'coach.next.focus.otherDaySwappedNew' : 'coach.next.focus.otherDaySwapped', { ...names, old: nameOf(replaced) });
    if (otherDay) return t(fresh ? 'coach.next.focus.otherDayNew' : 'coach.next.focus.otherDay', names);
    if (replaced && overlap) return t(fresh ? 'coach.next.focus.sameMuscleNew' : 'coach.next.focus.sameMuscle', { ...names, old: nameOf(replaced), other: t(`exercises.region.${overlap}`) });
    if (replaced) return t(fresh ? 'coach.next.focus.swappedNew' : 'coach.next.focus.swapped', { ...names, old: nameOf(replaced) });
    return t(fresh ? 'coach.next.focus.addedNew' : 'coach.next.focus.added', names);
  }

  /** One note per Focus muscle, in plan order. */
  function extraByRegion(list: NextWorkout['extraSets']): [BodyRegion, Exercise[]][] {
    const byRegion = new Map<BodyRegion, Exercise[]>();
    for (const { exercise, region } of list) byRegion.set(region, [...(byRegion.get(region) ?? []), exercise]);
    return [...byRegion];
  }

  function sometimesReason({ exercise, last, replaced }: NonNullable<NextWorkout['sometimes']>): string {
    const name = nameOf(exercise);
    if (replaced) {
      const old = nameOf(replaced);
      return last ? t('coach.next.sometimes.swapped', { name, old, date: fmtDate(last) }) : t('coach.next.sometimes.swappedNew', { name, old });
    }
    return last ? t('coach.next.sometimes.added', { name, date: fmtDate(last) }) : t('coach.next.sometimes.addedNew', { name });
  }

  const joint = (j: Joint) => t(`limits.joint.${j}`);

  /** Why a stand-in is there, when a limitation took out what it stands in for. */
  function standInReason(swap: NextWorkout['standIns'][number]): string {
    const names = { name: nameOf(swap.exercise), old: nameOf(swap.instead) };
    if (swap.waits) return t('coach.next.limit.standInWaits', names);
    if (swap.joint) return t(swap.fresh ? 'coach.next.limit.standInNew' : 'coach.next.limit.standIn', { ...names, joint: joint(swap.joint) });
    if (swap.missing) return t(swap.fresh ? 'gym.standInNew' : 'gym.standIn', names);
    return t(swap.fresh ? 'coach.next.standInNew' : 'coach.next.standIn', names);
  }

  /** One line per joint for what a limitation took out with nothing in its place, and one for what waits. */
  function limitedLines(list: NextWorkout['limited']): string[] {
    const waits = list.filter((item) => item.waits).map((item) => nameOf(item.exercise));
    const byJoint = new Map<Joint, string[]>();
    for (const item of list) if (!item.waits) byJoint.set(item.joint, [...(byJoint.get(item.joint) ?? []), nameOf(item.exercise)]);
    return [
      ...[...byJoint].map(([j, names]) => t('coach.next.limit.out', { joint: joint(j), names: names.join(', ') })),
      ...(waits.length ? [t('coach.next.limit.waits', { names: waits.join(', ') })] : []),
    ];
  }

  /** One line per joint for the careful exercises in the plan. */
  function carefulLines(list: { exercise: Exercise; careful?: Joint }[]): string[] {
    const byJoint = new Map<Joint, string[]>();
    for (const item of list) if (item.careful) byJoint.set(item.careful, [...(byJoint.get(item.careful) ?? []), nameOf(item.exercise)]);
    return [...byJoint].map(([j, names]) => t('coach.next.limit.careful', { joint: joint(j), names: names.join(', ') }));
  }

  /** Moved work, one line per skipped type it comes from. */
  function movedLines(list: NextWorkout['moved']): string[] {
    const byType = new Map<string, { from: TypeName; names: string[] }>();
    for (const { exercise, from } of list) {
      const line = byType.get(from.key) ?? { from, names: [] };
      line.names.push(nameOf(exercise));
      byType.set(from.key, line);
    }
    return [...byType.values()].map(({ from, names }) => t('coach.next.limit.moved', { names: names.join(', '), type: typeTitle(from.groups, from.partners) }));
  }

  /** Switches an offer's exercises on in its limitation, careful; the toast undoes it. The sheet's live rows plan again. */
  async function allow(offer: AllowOffer) {
    const before = await allowOnLimitation(offer.limitationId, offer.exercises);
    if (!before) return;
    showToast(t('coach.next.limit.allowed', { names: offer.exercises.map(nameOf).join(', ') }), {
      actionLabel: t('common.undo'),
      onAction: () => void restoreLimitation(before),
    });
  }

  /** Why some of the plan may come out weaker: a muscle worked hard yesterday, the lower back, or the order. */
  function pairingLine(item: NextWorkout['pairing'][number]): string {
    const names = item.exercises.map(nameOf).join(', ');
    const from = item.from.map(nameOf).join(', ');
    const yesterday = item.date === undefined || daysBetween(item.date, toISODate()) <= 1;
    const date = item.date ? fmtDate(item.date, { day: 'numeric', month: 'short' }) : '';
    switch (item.kind) {
      case 'recovering': {
        const region = t(`exercises.region.${item.region!}`);
        return yesterday ? t('coach.next.pair.recovering', { region, from, names }) : t('coach.next.pair.recoveringDate', { region, from, names, date });
      }
      case 'spineAfter':
        return yesterday ? t('coach.next.pair.spineAfter', { from, names }) : t('coach.next.pair.spineAfterDate', { from, names, date });
      case 'spineStack':
        return t('coach.next.pair.spineStack', { names });
      case 'isolationFirst':
        return t('coach.next.pair.isolationFirst', { name: names, other: from });
      case 'pressAfterSquat':
        return t('coach.next.pair.pressAfterSquat', { name: names, other: from });
    }
  }

  /** The heaviest work set: what the suggestion is really about. */
  const topOf = (sets: SetPlan[]) =>
    sets.filter((s) => s.kind === 'work').reduce<SetPlan | undefined>((top, s) => (!top || s.weightKg > top.weightKg ? s : top), undefined);
</script>

{#snippet note(icon: IconName, text: string)}
  <li class="note">
    <span class="icon"><Icon name={icon} size={14} /></span>
    {text}
  </li>
{/snippet}

{#snippet offerLines()}
  {#each offers as offer (offer.region)}
    <li class="note">
      <span class="icon"><Icon name="flame" size={14} /></span>
      <span>{t('coach.next.limit.offer', { region: t(`exercises.region.${offer.region}`), joint: joint(offer.joint), names: offer.exercises.map(nameOf).join(', ') })}</span>
      <button class="tap allow" onclick={() => allow(offer)}><span class="chip">{t('coach.next.limit.allow')}</span></button>
    </li>
  {/each}
{/snippet}

{#if planNext?.slot}
  {@const slot = planNext.slot}
  {@const careful = carefulLines(slot.exercises)}
  <section class="card next">
    <div class="plan">
      <div class="head">
        <span class="muted small">{t(slot.core ? 'coach.next.slot' : 'coach.next.slotReserve', { letter: slot.letter })}</span>
        {#if slot.groups.length}<h2>{typeTitle(slot.groups, [])}</h2>{/if}
      </div>
      <ul class="exercises">
        {#each slot.exercises as item (item.exercise.id)}
          {@const top = item.fresh ? undefined : topOf(item.sets)}
          <li>
            <a class="name" href="#/exercise/{encodeURIComponent(item.exercise.id)}">
              <span>{nameOf(item.exercise)}</span>
              {#if item.careful}<span class="mark"><Icon name="flame" size={12} />{t('limits.mark', { joint: joint(item.careful) })}</span>{/if}
              {#if item.maybe}<span class="mark maybe">{t('gym.maybe')}</span>{/if}
              <span class="why">{tn('common.sets', workSets(item.sets))} · {reasonText(item.item.reason, planNext.known)}</span>
            </a>
            <span class="top {top ? 'numbers' : 'muted small'}">{top ? fmtPlanned(top, item.exercise.load) : t('coach.next.first')}</span>
          </li>
        {/each}
      </ul>
      <div class="actions">
        <button class="btn btn-primary" disabled={switching} onclick={() => onstart(slotDraft(slot))}><Icon name="play" size={18} />{t('common.start')}</button>
        {#if onedit}
          <button class="btn" disabled={switching} onclick={() => onedit?.(slotDraft(slot))}>{t('coach.next.edit')}</button>
        {/if}
      </div>
    </div>
    {#if slot.held.length || offers.length || careful.length || slot.others.length || planNext.replanned}
      <div class="tray" class:inline={!slot.held.length && !offers.length && !careful.length && !planNext.replanned}>
        {#if slot.held.length || offers.length || careful.length || planNext.replanned}
          <ul class="notes">
            {#if planNext.replanned}
              {@render note('refresh', t('planner.replanned'))}
              {#if planNext.short.length}
                {@render note('target', t('planner.replannedShort', { regions: regionList(planNext.short) }))}
              {/if}
              {#if planNext.shortLastWeek.length}
                {@render note('target', t('planner.replannedShortLastWeek', { regions: regionList(planNext.shortLastWeek) }))}
              {/if}
            {/if}
            {#each slot.held as held (held.exercise.id)}
              {@render note('minus', t('coach.next.slot.held', { name: nameOf(held.exercise), why: heldText(held.why) }))}
            {/each}
            {@render offerLines()}
            {#each careful as line (line)}
              {@render note('flame', line)}
            {/each}
          </ul>
        {/if}
        {#if slot.others.length}
          <div class="switches">
            <div class="switch" role="group" aria-label={t('coach.next.type.switch')}>
              <span>{t('coach.next.type.switch')}</span>
              {#each slot.others as other (other.letter)}
                <button class="tap" onclick={() => (pickedSlot = other.letter)}><span class="chip">{t('coach.next.slot.other', { letter: other.letter, type: typeTitle(other.groups, []) })}</span></button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </section>
{:else if planNext}
  <section class="card next">
    <div class="plan">
      <span class="muted small">{t('coach.next.title')}</span>
      <p class="paused-text">{planNext.empty ? t('freq.empty.title') : t('coach.next.slot.weekDone')}</p>
      {#if planNext.short.length}
        <p class="muted small">{t('planner.replannedShort', { regions: regionList(planNext.short) })}</p>
      {/if}
      {#if planNext.shortLastWeek.length}
        <p class="muted small">{t('planner.replannedShortLastWeek', { regions: regionList(planNext.shortLastWeek) })}</p>
      {/if}
    </div>
    <div class="tray inline">
      <a class="tap" href="#/week-plan"><span class="chip">{t('coach.next.slot.plan')}</span></a>
      {#if offers.length}
        <ul class="notes">{@render offerLines()}</ul>
      {/if}
    </div>
  </section>
{:else if next}
  {@const plan = next}
  {@const reasons = [plan.week.behind, plan.typeReason, plan.reason].filter(Boolean).length}
  {@const careful = carefulLines(plan.exercises)}
  {@const limited = limitedLines(plan.limited)}
  {@const moved = movedLines(plan.moved)}
  {@const notes = plan.sometimes || plan.leftOut.length || plan.added.length || plan.focus.length || plan.extraSets.length || plan.focusHeld || plan.standIns.length || plan.skippedTypes.length || plan.lightDay || moved.length || offers.length || careful.length || limited.length || plan.pairing.length}
  {@const switches = [plan.otherTypes, plan.otherVariants].filter((options) => options.length).length}
  <section class="card next">
    <div class="plan">
      <div class="head">
        <span class="muted small">{t('coach.next.title')}</span>
        {#if plan.groups.length}<h2>{typeTitle(plan.groups, plan.partners)}</h2>{/if}
      </div>
      <ul class="exercises">
        {#each plan.exercises as item (item.exercise.id)}
          {@const top = topOf(item.sets)}
          <li>
            <a class="name" href="#/exercise/{encodeURIComponent(item.exercise.id)}">
              <span>{nameOf(item.exercise)}</span>
              {#if item.careful}<span class="mark"><Icon name="flame" size={12} />{t('limits.mark', { joint: joint(item.careful) })}</span>{/if}
              {#if item.maybe}<span class="mark maybe">{t('gym.maybe')}</span>{/if}
            </a>
            <span class="top {top ? 'numbers' : 'muted small'}">{top ? fmtPlanned(top, item.exercise.load) : t('coach.next.first')}</span>
          </li>
        {/each}
      </ul>
      <div class="actions">
        <button class="btn btn-primary" disabled={switching} onclick={() => onstart(nextWorkoutDraft(plan))}><Icon name="play" size={18} />{t('common.start')}</button>
        {#if onedit}
          <button class="btn" disabled={switching} onclick={() => onedit?.(nextWorkoutDraft(plan))}>{t('coach.next.edit')}</button>
        {/if}
      </div>
    </div>
    {#if reasons || notes || switches}
      <div class="tray" class:inline={reasons <= 1 && !notes && switches <= 1}>
        {#if reasons}
          <div class="reasons">
            {#if plan.week.behind}<p>{t('coach.week.behind')}</p>{/if}
            {#if plan.typeReason}
              <p>{t(TYPE_REASON_KEYS[plan.typeReason.kind], { types: plan.typeReason.types.map((type) => typeTitle(type.groups, type.partners)).join(' → ') })}</p>
            {/if}
            {#if plan.reason}
              <p>{t(REASON_KEYS[plan.reason.kind], { last: nameOf(plan.reason.after), next: nameOf(plan.reason.lead) })}</p>
            {/if}
          </div>
        {/if}
        {#if notes}
          <ul class="notes">
            {#if plan.sometimes}
              {@render note('refresh', sometimesReason(plan.sometimes))}
            {/if}
            {#each plan.focus as pick (pick.exercise.id)}
              {@render note('target', focusReason(pick))}
            {/each}
            {#each extraByRegion(plan.extraSets) as [region, list] (region)}
              {@render note('target', t('coach.next.focus.extraSets', { region: t(`exercises.region.${region}`), names: list.map(nameOf).join(', ') }))}
            {/each}
            {#if plan.focusHeld}
              {@render note('target', t(HELD_KEYS[plan.focusHeld]))}
            {/if}
            {#if plan.lightDay}
              {@render note('flame', t('coach.next.limit.light', { joint: joint(plan.lightDay), type: typeTitle(plan.groups, plan.partners) }))}
            {/if}
            {#each plan.skippedTypes as type (type.key)}
              {@render note('minus', t('coach.next.limit.skipped', { joint: joint(type.joint), type: typeTitle(type.groups, type.partners) }))}
            {/each}
            {#each moved as line (line)}
              {@render note('swap', line)}
            {/each}
            {@render offerLines()}
            {#each plan.standIns as swap (swap.instead.id)}
              {@render note('swap', standInReason(swap))}
            {/each}
            {#each limited as line (line)}
              {@render note('minus', line)}
            {/each}
            {#each careful as line (line)}
              {@render note('flame', line)}
            {/each}
            {#each plan.pairing as item, i (i)}
              {@render note(item.kind === 'isolationFirst' || item.kind === 'pressAfterSquat' ? 'list' : 'calendar', pairingLine(item))}
            {/each}
            {#if plan.leftOut.length}
              {@render note('minus', t('coach.next.budget.leftOut', { names: plan.leftOut.map(nameOf).join(', ') }))}
            {/if}
            {#if plan.added.length}
              {@render note('plus', t('coach.next.budget.added', { names: plan.added.map((muscle) => t(`exercises.muscle.${muscle}`)).join(', ') }))}
            {/if}
          </ul>
        {/if}
        {#if switches}
          <div class="switches">
            {#if plan.otherTypes.length}
              <div class="switch" role="group" aria-label={t('coach.next.type.switch')}>
                <span>{t('coach.next.type.switch')}</span>
                {#each plan.otherTypes as type (type.key)}
                  <button class="tap" onclick={() => (picked = { type: type.key })}><span class="chip">{typeTitle(type.groups, type.partners)}</span></button>
                {/each}
              </div>
            {/if}
            {#if plan.otherVariants.length}
              <div class="switch" role="group" aria-label={t('coach.next.variant.switch')}>
                <span>{t('coach.next.variant.switch')}</span>
                {#each plan.otherVariants as other (other.id)}
                  <button class="tap" onclick={() => (picked = { ...picked, lead: other.id })}><span class="chip">{nameOf(other)}</span></button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </section>
{:else if allPaused.length}
  <section class="card next">
    <div class="plan">
      <span class="muted small">{t('coach.next.title')}</span>
      <p class="paused-text">{t(allPaused.some((type) => type.plannable) ? 'coach.next.allPaused' : 'coach.next.allPaused.none')}</p>
    </div>
    <div class="tray">
      <ul class="notes">
        {#each allPaused as type (type.key)}
          {@render note('minus', t('coach.next.limit.skipped', { joint: joint(type.joint), type: typeTitle(type.groups, type.partners) }))}
        {/each}
        {@render offerLines()}
      </ul>
      {#if allPaused.some((type) => type.plannable)}
        <div class="switch" role="group" aria-label={t('coach.next.allPaused.pick')}>
          <span>{t('coach.next.allPaused.pick')}</span>
          {#each allPaused.filter((type) => type.plannable) as type (type.key)}
            <button class="tap" onclick={() => (picked = { type: type.key })}><span class="chip">{typeTitle(type.groups, type.partners)}</span></button>
          {/each}
        </div>
      {/if}
    </div>
  </section>
{/if}

<style>
  .next {
    padding: 0;
    overflow: hidden;
  }
  .plan {
    padding: 12px 16px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 8px;
  }
  h2 {
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 900;
    line-height: 30px;
    overflow-wrap: anywhere;
  }
  .exercises {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .exercises li {
    display: flex;
    align-items: center;
    gap: 12px;
    border-top: 1px solid var(--hairline);
  }
  .name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    min-height: 43px;
    padding: 2px 0;
    color: inherit;
    font-size: 16px;
    font-weight: 600;
    line-height: 21px;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .name {
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
  }
  .why {
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }
  .mark.maybe {
    color: var(--muted);
  }
  .mark {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--warn);
    font-size: 12px;
    font-weight: 700;
    line-height: 16px;
  }
  .paused-text {
    margin: 6px 0 0;
    color: var(--text-2);
    font-size: 15px;
  }
  .top {
    flex-shrink: 0;
    max-width: 60%;
    line-height: 21px;
    text-align: right;
  }
  .numbers {
    font-size: 16px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 6px;
  }
  .actions .btn-primary {
    flex: 1;
  }
  .tray {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px 16px;
    background: var(--inset-bg);
    box-shadow: inset 0 1px 0 var(--hairline);
    color: var(--muted);
    font-size: 13px;
    line-height: 18px;
  }
  /* One reason and one row of chips share a line, and wrap when they don't fit. */
  .tray.inline {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding-block: 9px;
  }
  .reasons,
  .notes {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .inline .reasons {
    flex: 1 1 200px;
    min-width: 0;
  }
  .reasons p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .notes {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .note {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr);
    gap: 8px;
    overflow-wrap: anywhere;
  }
  .allow {
    grid-column: 2;
    justify-self: start;
  }
  .icon {
    display: flex;
    align-items: center;
    height: 18px;
  }
  .switches {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
    padding-bottom: 2px;
  }
  .inline .switches {
    padding-bottom: 0;
  }
  .switch {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px 8px;
  }
  /* A 44px target round a 30px pill. The negative margin keeps rows spaced by the pill, and the 14px
     row gap makes the targets of neighbouring rows meet. */
  .tap {
    display: inline-flex;
    align-items: center;
    min-width: 44px;
    max-width: 100%;
    margin-block: -7px;
    padding: 7px 0;
    border: 0;
    background: none;
    cursor: pointer;
    text-align: left;
  }
  .tap .chip {
    min-width: 0;
    min-height: 30px;
    margin-block: 0;
    color: var(--text);
    line-height: 20px;
    overflow-wrap: anywhere;
  }
  .tap:focus-visible {
    outline: none;
  }
  .tap:focus-visible .chip {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
