<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import Sheet from '../components/Sheet.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import ExerciseCard from '../components/workout/ExerciseCard.svelte';
  import ExercisePicker from '../components/workout/ExercisePicker.svelte';
  import NoteSheet, { type NoteTarget } from '../components/notes/NoteSheet.svelte';
  import SetDock from '../components/workout/SetDock.svelte';
  import RestTimer from '../components/workout/RestTimer.svelte';
  import { stepFor } from '../components/workout/display';
  import type { MachineInfo } from '../components/workout/MachinePicker.svelte';
  import { pairSets } from '../lib/coach/compare';
  import { applySuggestion, loadMinutesPerSet, loadPositionCost, replaceAsPlanned, unsuggestedAt, type ExerciseView } from '../lib/coach/data';
  import type { Suggestion } from '../lib/coach/suggest';
  import { shorten } from '../lib/coach/shorten';
  import { bodyKg } from '../lib/coach/strength';
  import { fmtDate } from '../lib/dates';
  import { today as clock } from '../lib/today.svelte';
  import {
    activeWorkout,
    addExercise,
    addMachineToEntry,
    addSet,
    deleteWorkout,
    effectiveHistory,
    finishWorkout,
    isStorageFull,
    lastPerformance,
    markMissing,
    moveExercise,
    removeExercise,
    removeSet,
    removeSets,
    renameMachine,
    repeatWorkout,
    restoreSnapshot,
    saveMachineSetting,
    setEntryMachine,
    startWorkout,
    unmarkMissing,
    updateSet,
    updateWorkout,
    workoutGymRow,
    type Performance,
  } from '../lib/db/repo';
  import { gymOf } from '../lib/gyms';
  import { machineIndex, machineOf, machinesAt, settingOf, splitsByGym, type MachineChoice } from '../lib/machines';
  import { mainGroups, namingSets } from '../lib/catalog/groups';
  import { db } from '../lib/db/schema';
  import { isOffDay } from '../lib/notes/tags';
  import { getExercise, nameOf } from '../lib/exercises.svelte';
  import { t, tn } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { collapse, dur, easeOut, MOTION, reducedMotion, shift } from '../lib/motion';
  import { go, replace, route } from '../lib/router.svelte';
  import { settings as appSettings } from '../lib/settings.svelte';
  import type { ActionItem } from '../lib/ui/dialogs.svelte';
  import { chooseAction, confirmAction, promptText, showToast, ui, undoToast } from '../lib/ui/dialogs.svelte';
  import { cardKeeper, groupEntries, nextOpenSet, type Entry } from '../lib/workout/entries';
  import { workoutTitle } from '../lib/workout/title';
  import { fmtMinutes, workoutMinutes } from '../lib/workout/format';
  import { stillPending, withPending, type PendingSets } from '../lib/workout/pending';
  import { readRest, writeRest, type Rest } from '../lib/workout/rest';
  import { clockTime, timeChanges } from '../lib/workout/times';
  import { creatineRun, slotToLog, tapSlot } from '../lib/nutrition/creatine';
  import { applyCreatineTap, timeOf } from '../lib/nutrition/store';
  import { slotLabel } from '../lib/nutrition/text';
  import type { CreatineDose, Exercise, ExerciseSettings, WorkoutSet } from '../lib/types';

  const id = route.parts[1];

  const data = live(async () => {
    const workout = await db.workouts.get(id);
    if (!workout) return null;
    const rows = await db.sets.where('workoutId').equals(id).toArray();
    const entries = groupEntries(workout.status === 'done' ? await effectiveHistory(rows) : rows);
    const notes = await db.exerciseNotes.where('workoutId').equals(id).toArray();
    const [gyms, machines] = await Promise.all([db.gyms.toArray(), db.machines.toArray()]);
    const index = machineIndex(gyms, machines);
    const gymId = gymOf(workout, gyms)?.id;
    const details = await Promise.all(
      entries.map(async (entry) => {
        const exercise = await getExercise(entry.exerciseId);
        const settings = await db.exerciseSettings.get(entry.exerciseId);
        // Each machine has its own numbers, so last time and the suggestion follow the one in use.
        const machine = exercise && machineOf(entry.sets[0] ?? {}, workout, exercise, index);
        const here = exercise ? machinesAt(exercise, gymId, machines) : [];
        // A machine from another gym, in an older workout, is still the one it was done on.
        const row = machine === undefined ? undefined : index.machines.get(machine);
        const choices = row && !row.primary && !here.some((c) => c.key === machine) ? [...here, { key: row.id, row, primary: false, number: here.length + 1 }] : here;
        return {
          entry,
          exercise,
          settings,
          notes: notes.filter((n) => n.exerciseId === entry.exerciseId),
          machine,
          choices,
          current: choices.find((c) => c.key === machine),
        };
      }),
    );
    return { workout, details };
  });

  // ---------- Creatine before training ----------

  /** Today's doses, only read while creatine is on. */
  const doses = live(
    async ({ on, date }): Promise<{ date: string; rows: CreatineDose[] } | null> =>
      on ? { date, rows: await db.creatineDoses.where('date').equals(date).toArray() } : null,
    () => ({ on: appSettings.nutrition.creatine, date: clock.date }),
  );
  /** The slot a tap is storing: its chip stays away until the stored dose comes back, so a second tap logs nothing more. */
  let pendingSlot = $state<string | null>(null);
  $effect(() => {
    void doses.value;
    pendingSlot = null;
  });
  /** The open pre-workout dose for the chip at the top of a workout being logged: one tap logs it. */
  const preWorkout = $derived.by(() => {
    if (!appSettings.nutrition.creatine || workout?.status !== 'active' || !doses.value) return undefined;
    const { date, rows } = doses.value;
    // A workout being logged is a workout started today, whatever day it's filed under.
    const run = creatineRun(rows, appSettings.nutrition.creatineRoutine, date, true);
    const slot = slotToLog(run, 'preWorkout');
    return slot && slot.id !== pendingSlot ? { slot, run, date } : undefined;
  });

  async function logPreWorkout() {
    if (!preWorkout) return;
    const { slot, run, date } = preWorkout;
    pendingSlot = slot.id;
    try {
      await applyCreatineTap(tapSlot(slot, run, date, timeOf()));
      showToast(t('nutrition.dose.logged'));
    } catch (err) {
      pendingSlot = null;
      saveFailed(err);
    }
  }

  type Detail = { exercise?: Exercise; settings?: ExerciseSettings; choices: MachineChoice[]; current?: MachineChoice };

  const machineName = (choice: MachineChoice) => choice.row?.name || t('gym.machine.n', { n: choice.number });

  /** The chip for an exercise on a machine, or one with more than one; none for the rest. */
  function machineInfo({ exercise, settings, choices, current }: Detail, key: string | undefined): MachineInfo | undefined {
    if (!exercise || !key || !current) return undefined;
    if (!splitsByGym(exercise) && choices.length < 2 && !current.row?.name) return undefined;
    const setting = settingOf(current, settings?.machineSetting);
    const alone = choices.length < 2 && !current.row?.name;
    const name = machineName(current);
    const label = alone ? (setting ?? t('gym.machine.chip')) : setting ? t('gym.machine.withSetting', { name, setting }) : name;
    return { key, label, choices: choices.map((c) => ({ key: c.key, name: machineName(c) })) };
  }

  const workout = $derived(data.value?.workout);
  /** Taps on sets not yet back from the database (src/lib/workout/pending.ts). */
  let pending = $state.raw<PendingSets>({});
  const details = $derived(withPending(data.value?.details ?? [], pending));
  const entries = $derived(details.map((d) => d.entry));
  const keysOf = cardKeeper();
  const cardKeys = $derived(keysOf(entries));
  const logging = $derived(workout?.status === 'active');
  const backTo = $derived(workout?.status === 'done' ? '/history' : '/');
  const title = $derived(
    workoutTitle(
      mainGroups(
        details.flatMap(({ entry, exercise }) =>
          exercise ? [{ exercise, sets: namingSets(entry.sets) }] : [],
        ),
      ),
    ),
  );

  $effect(() => {
    const stored = data.value?.details.flatMap((d) => d.entry.sets) ?? [];
    untrack(() => (pending = stillPending(pending, stored)));
  });

  /** A change to a set: on screen now, stored right after. */
  function changeSet(set: WorkoutSet, changes: PendingSets[string]) {
    // A past workout's numbers are shown as worked out from the stored ones, so it waits for them.
    if (logging) pending = { ...pending, [set.id]: { ...pending[set.id], ...changes } };
    return updateSet(set.id, changes).catch((error) => {
      const { [set.id]: _failed, ...rest } = pending;
      pending = rest;
      throw error;
    });
  }

  /*
   * Opening: the cards fill in from several reads (last time, each suggestion line, the grips). They're
   * laid out unseen and shown once those are in, so nothing moves under the eye or a thumb. After
   * SETTLE_MS they show whatever has arrived.
   */
  const SETTLE_MS = 1500;
  let lastLoaded = $state(false);
  let gripsLoaded = $state(false);
  let linesReady = $state.raw<ReadonlySet<number>>(new Set());
  let settled = $state(false);
  const lineReady = (entry: number) => {
    if (!settled && !linesReady.has(entry)) linesReady = new Set([...linesReady, entry]);
  };
  $effect(() => {
    if (settled || !workout || !lastLoaded) return;
    // A past workout has no suggestion lines and no grip chips to wait for.
    if (workout.status === 'done' || (gripsLoaded || !logging) && details.every((d) => linesReady.has(d.entry.entry) || d.entry.sets.every((s) => s.done))) settled = true;
  });
  $effect(() => {
    const timer = setTimeout(() => (settled = true), SETTLE_MS);
    return () => clearTimeout(timer);
  });

  /** Last time per exercise and machine; only reloaded when those change, not on every set. */
  let last = $state<Record<string, Performance | null>>({});
  const lastKey = (detail: { entry: Entry; machine?: string }) => `${detail.entry.exerciseId}\n${detail.machine ?? ''}`;
  const exerciseKey = $derived([...new Set(details.map(lastKey))].join('\t'));
  const workoutDate = $derived(workout?.date);
  $effect(() => {
    const keys = exerciseKey ? exerciseKey.split('\t') : [];
    const before = workoutDate;
    if (!before) return;
    void Promise.all(
      keys.map(async (key) => {
        const [ex, machine] = key.split('\n');
        return [key, await lastPerformance(ex, { before, excludeWorkoutId: id, machine: machine || undefined })] as const;
      }),
    ).then((rows) => {
      last = Object.fromEntries(rows);
      lastLoaded = true;
    });
  });

  /** Grips the chips leave out: what the coach doesn't suggest at this workout's gym today. */
  let unsuggested = $state<Set<string>>(new Set());
  $effect(() => {
    if (logging) {
      void unsuggestedAt(id).then((found) => {
        unsuggested = found;
        gripsLoaded = true;
      });
    }
  });
  /** Grips the chips leave out for one exercise: those and what's already in the workout. */
  const gripsHidden = $derived(new Set([...unsuggested, ...entries.map((e) => e.exerciseId)]));

  /** How much strength each position later usually costs, from this user's own history. */
  let cost = $state(0);
  void loadPositionCost().then((value) => (cost = value));
  const body = $derived(bodyKg(appSettings.bodyWeightKg));

  let openSetId = $state<string | null>(null);
  let opened = false;

  /** What the comment sheet is open for. */
  let noteTarget = $state<NoteTarget | null>(null);
  let noteOpen = $state(false);

  function openNote(detail: (typeof details)[number], set?: WorkoutSet) {
    if (!workout) return;
    const note = detail.notes.find((n) => (set ? n.setId === set.id : !detail.entry.sets.some((s) => s.id === n.setId)));
    noteTarget = { workoutId: id, exerciseId: detail.entry.exerciseId, date: workout.date, setId: set?.id, note };
    noteOpen = true;
  }

  /** The selected set, for the dock. */
  const selected = $derived.by(() => {
    for (const detail of details) {
      const set = detail.entry.sets.find((s) => s.id === openSetId);
      if (set) return { set, detail };
    }
    return null;
  });

  function dockProps(set: WorkoutSet, detail: (typeof details)[number]) {
    const performance = last[lastKey(detail)];
    const work = detail.entry.sets.filter((s) => s.kind === 'work');
    return {
      title: detail.exercise ? nameOf(detail.exercise) : t('workout.unknownExercise'),
      number: work.indexOf(set) + 1,
      previous: pairSets(detail.entry.sets, performance?.sets ?? [])[detail.entry.sets.indexOf(set)],
      load: detail.exercise?.load ?? 'weight',
      levels: !!detail.exercise?.levels,
      step: stepFor(detail.exercise, detail.settings, performance?.sets.map((s) => s.weightKg) ?? []),
    };
  }

  let scrolled = false;
  /** The set last selected, to know when the page moves on from a card just finished. */
  let selectedBefore: string | undefined;
  /** Where the next card comes to rest under the one that folded, which stays in sight above it. */
  const NEXT_CARD_TOP = 84;

  /**
   * Moves the page so `card` goes from where it is to NEXT_CARD_TOP, a frame at a time. The card above
   * is folding meanwhile, so the two read as one motion and nothing jumps.
   */
  function glide(card: HTMLElement) {
    const from = card.getBoundingClientRect().top;
    const length = dur(MOTION.slow);
    const started = performance.now();
    const step = (now: number) => {
      const done = length ? Math.min(1, (now - started) / length) : 1;
      window.scrollBy(0, card.getBoundingClientRect().top - (from + (NEXT_CARD_TOP - from) * easeOut(done)));
      if (done < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /**
   * The selected row stays in view above the dock. A row already in view leaves the page where it is;
   * one that isn't takes its whole card to the top when both fit, so the next sets of that exercise
   * need no further scrolling.
   */
  $effect(() => {
    const setId = openSetId;
    // The first scroll waits for the cards to take their size, and goes straight there.
    if (!setId || !settled) return;
    const instant = reducedMotion() || !scrolled;
    scrolled = true;
    const [left, entry] = untrack(() => {
      const of = (id: string | undefined) => entries.find((e) => e.sets.some((s) => s.id === id));
      const previous = of(selectedBefore);
      const next = of(setId)?.entry;
      selectedBefore = setId;
      return [previous && previous.entry !== next && previous.sets.every((s) => s.done), next] as const;
    });
    void tick().then(() => {
      const row = document.querySelector<HTMLElement>(`[data-set="${CSS.escape(setId)}"]`);
      const card = row?.closest('section');
      if (!row || !card) return;
      if (left && logging && entry !== undefined) return glide(card);
      const clear = parseFloat(getComputedStyle(row).scrollMarginBottom) || 0;
      const { top, bottom } = row.getBoundingClientRect();
      if (top >= 0 && bottom <= window.innerHeight - clear) return;
      const fits = bottom - card.getBoundingClientRect().top <= window.innerHeight - clear;
      (fits ? card : row).scrollIntoView({ block: fits ? 'start' : 'nearest', behavior: instant ? 'auto' : 'smooth' });
    });
  });

  /** While logging, the next set to do is already open when the screen appears. */
  $effect(() => {
    if (opened || !data.value || !logging) return;
    opened = true;
    openSetId = untrack(() => nextOpenSet(entries)?.id ?? null);
  });

  let pickerOpen = $state(false);
  /** The exercise the picker is choosing a replacement for; none when it adds one. */
  let replacing = $state<(typeof details)[number] | null>(null);

  function openPicker(target: (typeof details)[number] | null) {
    replacing = target;
    pickerOpen = true;
  }
  let detailsOpen = $state(false);
  // Held here while typing: a save coming back from the database must not rewrite the field.
  let draftNote = $state('');

  $effect(() => {
    if (!detailsOpen) return;
    untrack(() => {
      draftNote = workout?.note ?? '';
    });
  });

  /** Bumped when a write fails: fields showing what didn't reach the database start over. */
  let failedSaves = $state(0);

  function saveFailed(error: unknown) {
    console.error(error);
    const message = t(isStorageFull(error) ? 'workout.storageFull' : 'workout.saveFailed');
    if (!ui.toasts.some((toast) => toast.message === message)) showToast(message, { timeout: 8000 });
    draftNote = workout?.note ?? '';
    failedSaves += 1;
  }

  /** Every write on this screen goes through here: `then` runs once it's stored, and a failure is shown. */
  function save<T>(write: Promise<T>, then?: (result: T) => void): Promise<void> {
    return write.then((result) => then?.(result), saveFailed);
  }

  function pickExercise(exerciseId: string) {
    const target = replacing;
    if (target) {
      const entry = target.entry.entry;
      return save(replaceAsPlanned(id, entry, exerciseId), async (snapshot) => {
        undoToast(t('workout.exerciseReplaced'), snapshot);
        const sets = await db.sets.where('workoutId').equals(id).toArray();
        if (logging) openSetId = groupEntries(sets).find((e) => e.entry === entry)?.sets.find((s) => !s.done)?.id ?? null;
      });
    }
    return save(addExercise(id, exerciseId), async (entry) => {
      const sets = await db.sets.where('workoutId').equals(id).toArray();
      if (logging) openSetId = groupEntries(sets).find((e) => e.entry === entry)?.sets.find((s) => !s.done)?.id ?? null;
    });
  }

  /** Another grip of the same movement in the exercise's place: its own numbers, in as many sets as before. */
  function swapGrip(detail: (typeof details)[number], nextId: string) {
    const entry = detail.entry.entry;
    // A tap on these rows still on screen belongs to the grip being left.
    const here = new Set(detail.entry.sets.map((s) => s.id));
    pending = Object.fromEntries(Object.entries(pending).filter(([setId]) => !here.has(setId)));
    return save(replaceAsPlanned(id, entry, nextId, { keepCount: true }), async (snapshot) => {
      const next = await getExercise(nextId);
      // The rows keep their ids and their number, so the selected set stays selected and the page stays put.
      undoToast(t('workout.gripSwapped', { name: next ? nameOf(next) : '' }), snapshot);
    });
  }

  /** "This gym doesn't have it": the exercise is marked missing at the workout's gym, and the coach's next pick takes its place. */
  function notInGym(nextId: string | undefined) {
    const target = replacing;
    if (!target) return;
    const { entry, exerciseId } = target.entry;
    const old = target.exercise ? nameOf(target.exercise) : t('workout.unknownExercise');
    return save(markMissing(exerciseId, id), ({ gymId, added }) => {
      const unmark = async () => (added ? unmarkMissing(gymId, exerciseId) : undefined);
      if (!nextId) {
        showToast(t('gym.missing.marked', { name: old }), { actionLabel: t('common.undo'), onAction: () => void unmark() });
        return openPicker(target);
      }
      return save(replaceAsPlanned(id, entry, nextId), async (snapshot) => {
        const next = await getExercise(nextId);
        showToast(t('gym.missing.replaced', { old, name: next ? nameOf(next) : '' }), {
          actionLabel: t('common.undo'),
          onAction: () => void restoreSnapshot(snapshot).then(unmark),
        });
        const sets = await db.sets.where('workoutId').equals(id).toArray();
        if (logging) openSetId = groupEntries(sets).find((e) => e.entry === entry)?.sets.find((s) => !s.done)?.id ?? null;
      });
    });
  }

  /**
   * Runs a change to a card's sets as a whole: a suggestion used, or taken back. The set being logged
   * there moves to the card's first one to do, which can be a warm-up just added; without this the
   * dock closes when its set is one taken out.
   */
  function rewrite<T>(entry: Entry, write: Promise<T>): Promise<T | undefined> {
    const here = entry.sets.some((s) => s.id === openSetId);
    return write.then(
      async (result) => {
        if (logging && here) {
          const sets = await db.sets.where('workoutId').equals(id).toArray();
          openSetId = groupEntries(sets).find((e) => e.entry === entry.entry)?.sets.find((s) => !s.done)?.id ?? openSetId;
        }
        return result;
      },
      (error) => (saveFailed(error), undefined),
    );
  }

  function newSet(entry: Entry) {
    return save(addSet(id, entry.entry), (setId) => (openSetId = setId));
  }

  let lastRest = $state.raw<Rest | null>(readRest(id));
  const rest = $derived(logging ? lastRest : null);

  /** The rest starts over at each set checked off; unchecking that set takes it back. */
  function restAfter(set: WorkoutSet, done: boolean) {
    if (!done && lastRest?.setId !== set.id) return;
    lastRest = done ? { workoutId: id, setId: set.id, at: Date.now() } : null;
    writeRest(lastRest);
  }

  function toggleCheck(set: WorkoutSet) {
    const done = !set.done;
    const written = changeSet(set, { done });
    if (logging) restAfter(set, done);
    if (done) openSetId = nextOpenSet(entries, set.id)?.id ?? null;
    return save(written);
  }

  /** The dock's check only ever marks a set done; on one already done it just moves on. Rows do both. */
  function checkFromDock(set: WorkoutSet) {
    if (!set.done) return toggleCheck(set);
    openSetId = nextOpenSet(entries, set.id)?.id ?? null;
  }

  function dropSet(set: WorkoutSet, entry: Entry) {
    const message = entry.sets.length === 1 ? t('workout.exerciseRemoved') : t('workout.setRemoved');
    return save(removeSet(set.id), (snapshot) => undoToast(message, snapshot));
  }

  const TIME_CHOICES = [20, 30, 45, 60];

  /** «Мало времени»: trims what's still to do to fit (src/lib/coach/shorten.ts), with undo. */
  function shortOfTime() {
    void chooseAction(
      t('workout.short.title'),
      TIME_CHOICES.map((minutes) => ({ label: t('workout.summary.minutes', { minutes }), run: () => fit(minutes) })),
    );
  }

  async function fit(minutes: number) {
    const perSet = await loadMinutesPerSet();
    const { remove, dropped, fits, minutes: takes } = shorten(
      details.map(({ entry, exercise }) => ({ compound: !!exercise?.compound, sets: entry.sets })),
      minutes,
      perSet,
    );
    const over = t('workout.short.over', { minutes: takes });
    if (!remove.length) return showToast(fits ? t('workout.short.fits') : over);
    await save(removeSets(id, remove), async (snapshot) => {
      undoToast(!fits ? over : dropped ? tn('workout.short.dropped', dropped) : t('workout.short.trimmed'), snapshot);
      if (logging && openSetId && remove.includes(openSetId)) {
        openSetId = nextOpenSet(groupEntries(await db.sets.where('workoutId').equals(id).toArray()))?.id ?? null;
      }
    });
  }

  /** The setting of the machine an exercise is on. */
  function editMachine(detail: (typeof details)[number]) {
    const { entry, settings, current } = detail;
    void promptText({
      title: t('workout.machineSetting'),
      value: (current ? settingOf(current, settings?.machineSetting) : settings?.machineSetting) ?? '',
      placeholder: t('workout.machinePlaceholder'),
      confirmLabel: t('common.save'),
    }).then(async (value) => {
      if (value === null) return;
      const gymId = current?.primary ? await workoutGymRow(id) : current?.row?.gymId;
      void save(saveMachineSetting(entry.exerciseId, gymId, current?.row?.id, value));
    });
  }

  function renameEntryMachine(detail: (typeof details)[number]) {
    const { entry, current } = detail;
    if (!current) return;
    void promptText({
      title: t('gym.machine.renameTitle'),
      value: current.row?.name ?? '',
      placeholder: t('gym.machine.renamePlaceholder'),
      confirmLabel: t('common.save'),
    }).then(async (value) => {
      if (value === null) return;
      const gymId = current.row?.gymId ?? (await workoutGymRow(id));
      void save(renameMachine(entry.exerciseId, gymId, current.primary ? undefined : current.key, value));
    });
  }

  function pickMachine(detail: (typeof details)[number], key: string) {
    const choice = detail.choices.find((c) => c.key === key);
    if (choice) void save(setEntryMachine(id, detail.entry.entry, choice.primary ? undefined : choice.key));
  }

  /** The card being moved, and where it and the others were on screen before. */
  let moving = $state.raw<{ key: number; node: HTMLElement; top: number; tops: [HTMLElement, number][] } | null>(null);
  const order = $derived(cardKeys.join());
  let movedFrom = '';

  function move(index: number, direction: -1 | 1) {
    const cards = [...document.querySelectorAll<HTMLElement>('.exercises > div')];
    const tops = cards.map((card): [HTMLElement, number] => [card, card.getBoundingClientRect().top]);
    if (tops[index]) moving = { key: cardKeys[index]!, node: tops[index][0], top: tops[index][1], tops };
    return save(moveExercise(id, details[index]!.entry.entry, direction));
  }

  /*
   * Once the cards are in their new places the page jumps once to keep the moved one where it was,
   * before anything is painted, and then they all slide from where they were: its neighbour is what's
   * seen going past. At the top or bottom of the page, where it can't follow, the card slides too.
   * Only transforms move after that: scrolling frame by frame to chase a slide stutters in Safari,
   * which paints the two apart. The extra frames take in lines that reload for the new places.
   * animate: stays out of a move: it loses the old places when the list updates more than once in one
   * go, as a move does, and would then work against this.
   */
  $effect(() => {
    const now = order;
    untrack(() => {
      const held = moving;
      if (!held || now === movedFrom) return void (movedFrom = now);
      movedFrom = now;
      window.scrollBy(0, held.node.getBoundingClientRect().top - held.top);
      for (const [card, was] of held.tops) {
        const by = was - card.getBoundingClientRect().top;
        if (by && dur(MOTION.slow)) card.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: MOTION.slow, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      }
      const until = performance.now() + dur(MOTION.slow) + 150;
      // The layout place, which the slide doesn't touch.
      let place = held.node.offsetTop;
      const step = () => {
        if (!held.node.isConnected) return;
        const by = held.node.offsetTop - place;
        if (by) {
          place += by;
          window.scrollBy(0, by);
        }
        if (performance.now() < until) requestAnimationFrame(step);
        else if (moving === held) moving = null;
      };
      requestAnimationFrame(step);
    });
  });

  function exerciseMenu(detail: (typeof details)[number], index: number) {
    const { entry, exercise, settings } = detail;
    const items: ActionItem[] = [];
    if (index > 0) items.push({ label: t('workout.moveUp'), run: () => move(index, -1) });
    if (index < details.length - 1) items.push({ label: t('workout.moveDown'), run: () => move(index, 1) });
    if (settings?.machineSetting || detail.current?.row?.setting || (exercise && splitsByGym(exercise))) {
      items.push({ label: t('workout.machineSetting'), icon: 'edit', run: () => editMachine(detail) });
    }
    // Swapping is for what's still to do: logged work stays as it was.
    if (workout?.status !== 'done' && !entry.sets.some((s) => s.done)) {
      items.push({ label: t('workout.replaceExercise'), icon: 'refresh', run: () => openPicker(detail) });
    }
    if (exercise) {
      items.push({ label: t('workout.openExercise'), icon: 'chart', run: () => go(`/exercise/${encodeURIComponent(entry.exerciseId)}`) });
    }
    items.push({
      label: t('workout.removeExercise'),
      icon: 'trash',
      destructive: true,
      run: () => save(removeExercise(id, entry.entry), (snapshot) => undoToast(t('workout.exerciseRemoved'), snapshot)),
    });
    void chooseAction(exercise ? nameOf(exercise) : t('workout.unknownExercise'), items);
  }

  function nameBefore(index: number): string {
    const exercise = details[index - 1]?.exercise;
    return exercise ? nameOf(exercise) : t('workout.unknownExercise');
  }

  async function start() {
    const active = await activeWorkout();
    if (active && active.id !== id) {
      showToast(t('workout.finishOtherFirst'));
      go(`/workout/${active.id}`);
      return;
    }
    await save(startWorkout(id), () => {
      openSetId = nextOpenSet(entries)?.id ?? null;
    });
  }

  function leave() {
    replace('/');
  }

  function discard() {
    return save(deleteWorkout(id), (snapshot) => {
      undoToast(t('workout.discarded'), snapshot);
      leave();
    });
  }

  function finish(unchecked: 'done' | 'discard') {
    return save(finishWorkout(id, unchecked), (kept) => (kept ? replace(`/summary/${id}?finished=1`) : leave()));
  }

  async function askFinish() {
    const sets = entries.flatMap((e) => e.sets);
    if (!sets.length) {
      const ok = await confirmAction({
        title: t('workout.nothingLogged'),
        message: t('workout.nothingLoggedBody'),
        confirmLabel: t('workout.discard'),
        destructive: true,
      });
      if (ok) await discard();
      return;
    }
    const unchecked = sets.filter((s) => !s.done).length;
    if (!unchecked) return finish('done');
    void chooseAction(tn('workout.unchecked', unchecked), [
      { label: t('workout.markDone'), icon: 'check', run: () => finish('done') },
      { label: t('workout.discardUnchecked'), icon: 'trash', destructive: true, run: () => finish('discard') },
    ]);
  }

  function workoutMenu() {
    if (!workout) return;
    const items: ActionItem[] = [{ label: t('workout.details'), icon: 'edit', run: () => void (detailsOpen = true) }];
    if (workout.status === 'done') {
      items.push({ label: t('workout.summary'), icon: 'chart', run: () => go(`/summary/${id}`) });
      items.push({
        label: t('workout.repeat'),
        icon: 'refresh',
        run: async () => {
          const active = await activeWorkout();
          if (active) {
            showToast(t('workout.finishOtherFirst'));
            go(`/workout/${active.id}`);
          } else {
            await save(repeatWorkout(id), (copy) => go(`/workout/${copy}`));
          }
        },
      });
    }
    items.push({
      label: logging ? t('workout.discard') : t('workout.delete'),
      icon: 'trash',
      destructive: true,
      run: () => {
        if (logging) return discard();
        return save(deleteWorkout(id), (snapshot) => {
          undoToast(t('workout.deleted'), snapshot);
          replace(backTo);
        });
      },
    });
    void chooseAction(title, items);
  }
</script>

<div class="page">
  {#if data.value === undefined}
    <Header title={t('workout.untitled')} backTo="/" />
    <Skeleton lines={5} />
  {:else if workout}
    <Header {title} subtitle={fmtDate(workout.date)} {backTo}>
      {#snippet actions()}
        <button class="icon-btn" aria-label={t('workout.more')} onclick={workoutMenu}><Icon name="more" /></button>
      {/snippet}
    </Header>

    {#if workout.note}<p class="note muted">{workout.note}</p>{/if}

    {#if preWorkout}
      <button type="button" class="chip creatine" transition:fade={{ duration: dur(MOTION.fast), easing: easeOut }} onclick={logPreWorkout}>
        <Icon name="plus" size={16} />
        {slotLabel(preWorkout.slot)}
      </button>
    {/if}

    <!-- Always there until the workout is finished, so nothing moves as sets are checked off. -->
    {#if workout.status !== 'done' && entries.length}
      <button type="button" class="chip short-time" onclick={shortOfTime}>{t('workout.short.button')}</button>
    {/if}

    <div class="exercises" class:unseen={!settled}>
      {#each details as detail, index (cardKeys[index])}
        <div
          class:moving={moving?.key === cardKeys[index]}
          animate:shift={{ duration: moving ? 0 : MOTION.slow }}
          transition:fade={{ duration: dur(MOTION.fast), easing: easeOut }}
        >
          <ExerciseCard
            entry={detail.entry}
            exercise={detail.exercise}
            settings={detail.settings}
            last={last[lastKey(detail)]}
            position={index + 1}
            previousName={index > 0 ? nameBefore(index) : null}
            {cost}
            {body}
            checkable={logging}
            {openSetId}
            onselect={(set) => (openSetId = openSetId === set.id ? null : set.id)}
            oncheck={toggleCheck}
            onaddset={() => newSet(detail.entry)}
            onmenu={() => exerciseMenu(detail, index)}
            onmachine={() => editMachine(detail)}
            machine={machineInfo(detail, detail.machine)}
            machineKey={detail.machine}
            onpickmachine={(key) => pickMachine(detail, key)}
            onaddmachine={() => void save(addMachineToEntry(id, detail.entry.entry))}
            onrenamemachine={() => renameEntryMachine(detail)}
            onsuggest={workout.status === 'done' ? undefined : (suggestion, view) => rewrite(detail.entry, applySuggestion(workout.id, detail.entry.entry, suggestion, view))}
            onundo={(snapshot) => void rewrite(detail.entry, restoreSnapshot(snapshot))}
            notes={detail.notes}
            offDay={isOffDay(detail.notes, appSettings.customTags)}
            onnote={(set) => openNote(detail, set)}
            ongrip={workout.status === 'done' ? undefined : (nextId) => swapGrip(detail, nextId)}
            {gripsHidden}
            onready={() => lineReady(detail.entry.entry)}
          />
        </div>
      {:else}
        <p class="empty">{t('workout.noExercises')}</p>
      {/each}
    </div>

    {#if !selected && rest}
      <div class="resting"><RestTimer {rest} /></div>
    {/if}

    <div class="bar" class:unseen={!settled} class:sticky={workout.status !== 'done' && !selected}>
      <button class="btn add" aria-label={t('workout.addExercise')} onclick={() => openPicker(null)}>
        <Icon name="plus" size={24} />
      </button>
      {#if logging}
        <button class="btn btn-primary" onclick={askFinish}>{t('workout.finish')}</button>
      {:else if workout.status === 'planned'}
        <button class="btn btn-primary" onclick={start}>{t('workout.startPlanned')}</button>
      {/if}
    </div>

    {#key failedSaves}
      {#if selected}
        {@const { set, detail } = selected}
        <!-- Full height at once, so the selected row can scroll clear of the dock. It only shrinks going away. -->
        <div class="dock-space" class:tall={detail.exercise?.levels} out:collapse></div>
        <SetDock
          {set}
          {...dockProps(set, detail)}
          checkable={logging}
          {rest}
          onchange={(changes) => void save(changeSet(set, changes))}
          oncheck={() => checkFromDock(set)}
          onremove={() => dropSet(set, detail.entry)}
          oncomment={() => openNote(detail, set)}
          onclose={() => (openSetId = null)}
        />
      {/if}
    {/key}

    <ExercisePicker
      bind:open={pickerOpen}
      onpick={pickExercise}
      replacing={replacing?.exercise}
      inWorkout={entries.map((e) => e.exerciseId)}
      workoutId={id}
      onmissing={notInGym}
    />
    {#if noteTarget}
      {#key noteTarget}
        <NoteSheet bind:open={noteOpen} target={noteTarget} />
      {/key}
    {/if}

    <Sheet bind:open={detailsOpen} title={t('workout.details')}>
      <div class="details">
        <div class="field">
          <label for="workout-date">{t('workout.date')}</label>
          {#key failedSaves}
            <input
              id="workout-date"
              class="input"
              type="date"
              value={workout.date}
              onchange={(e) => {
                if (e.currentTarget.value) void save(updateWorkout(id, { date: e.currentTarget.value }));
              }}
            />
          {/key}
        </div>
        {#if workout.status !== 'planned'}
          {@const minutes = workoutMinutes(workout)}
          <div>
            <div class="times">
              {#key failedSaves}
                <div class="field">
                  <label for="workout-start">{t('workout.start')}</label>
                  <input
                    id="workout-start"
                    class="input"
                    type="time"
                    value={clockTime(workout.startedAt)}
                    onchange={(e) => void save(updateWorkout(id, timeChanges(workout, 'start', e.currentTarget.value)))}
                  />
                </div>
                {#if workout.status === 'done'}
                  <div class="field">
                    <label for="workout-end">{t('workout.end')}</label>
                    <input
                      id="workout-end"
                      class="input"
                      type="time"
                      value={clockTime(workout.finishedAt)}
                      onchange={(e) => void save(updateWorkout(id, timeChanges(workout, 'end', e.currentTarget.value)))}
                    />
                  </div>
                {/if}
              {/key}
            </div>
            {#if minutes !== null}
              <p class="muted small">{t('workout.duration', { time: fmtMinutes(minutes) })}</p>
            {:else if workout.startedAt !== undefined && workout.finishedAt !== undefined}
              <p class="muted small">{t('workout.durationIgnored')}</p>
            {/if}
          </div>
        {/if}
        <div class="field">
          <label for="workout-note">{t('workout.note')}</label>
          <textarea
            id="workout-note"
            class="input"
            placeholder={t('workout.notePlaceholder')}
            bind:value={draftNote}
            oninput={(e) => save(updateWorkout(id, { note: e.currentTarget.value }))}
          ></textarea>
        </div>
        {#if workout.rawText}
          <details>
            <summary class="muted">{t('workout.originalText')}</summary>
            <pre>{workout.rawText}</pre>
          </details>
        {/if}
      </div>
    </Sheet>
  {:else}
    <Header title={t('workout.untitled')} backTo="/" />
    <p class="empty">{t('workout.notFound')}</p>
  {/if}
</div>

<style>
  .short-time {
    border: 0;
    color: var(--text);
    cursor: pointer;
    margin-bottom: 8px;
  }
  .creatine {
    margin: 0 4px 12px;
    border: 0;
    color: var(--text);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .note {
    margin: 0 4px 12px;
    white-space: pre-wrap;
  }
  /* Where a card stops when the page scrolls to it. */
  .exercises :global(section.exercise) {
    scroll-margin-top: calc(var(--safe-top) + 8px);
  }
  /* The card being moved passes over the one it trades places with. */
  .exercises > .moving {
    position: relative;
    z-index: 1;
  }
  /* Takes its room but isn't seen while the screen is still filling in; then fades in. */
  .exercises,
  .bar {
    transition: opacity var(--dur-fast) var(--ease);
  }
  .exercises.unseen,
  .bar.unseen {
    opacity: 0;
    pointer-events: none;
    transition: none;
  }
  .exercises {
    /* The page is moved by hand as cards fold (glide()); the browser mustn't move it too. */
    overflow-anchor: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  /* Room under the last row: the dock is fixed over the bottom of the screen. */
  .dock-space {
    height: 190px;
  }
  .dock-space.tall {
    height: 246px;
  }
  /* Stays within thumb reach however long the workout gets. With the dock open it ends the list instead, above the dock's space. */
  .bar.sticky {
    position: sticky;
    bottom: calc(var(--safe-bottom) + 10px);
    z-index: 5;
  }
  .bar {
    display: flex;
    gap: 8px;
    margin-top: 14px;
  }
  .bar .btn {
    flex: 1;
    min-height: 56px;
    box-shadow: var(--shadow-sm);
  }
  .bar .add {
    flex: 0 0 56px;
    padding: 0;
    background: var(--surface-3);
  }
  .details {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-bottom: 12px;
  }
  .times {
    display: flex;
    gap: 10px;
  }
  .times > .field {
    flex: 1;
    min-width: 0;
  }
  .times .input {
    width: 100%;
  }
  .times + p {
    margin: 6px 0 0;
  }
  .resting {
    display: flex;
    justify-content: center;
    margin-top: 12px;
  }
  .details .input {
    font-size: 16px;
  }
  pre {
    margin-top: 8px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: inherit;
    font-size: 14px;
    color: var(--text-2);
  }
</style>
