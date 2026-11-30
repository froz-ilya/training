# Week plan: limitations, gyms, machines, grips and the planner

The coach learns to plan a week, to work around a sore joint, and to know the gym and its machines.
The rules in [CLAUDE.md](../CLAUDE.md) apply to every phase: no personal data anywhere, user data
stays compatible, only raw facts are stored, and all text is in English, German and Russian. Every
number in this file is an invented example or a starting value that suits any user.

## Goal

Today the coach repeats the user's own rotation and nudges it with Focus. This adds a second way:
the user says what they want and how often they're willing to go, and the coach builds the week.

| Mode | `settings.planMode` | What the coach does |
|---|---|---|
| History | `'history'` | Repeats the user's types and variants, progression as now (src/lib/coach/next.ts) |
| Plan | `'plan'` | Builds the week from region goals, days and minutes (phase 5) |

The default comes from the user's goals: with at least one Focus goal in `settings.regionGoals` the
app starts in Plan mode, with none in History mode. There's no card asking and no notice; the Week
screen's mode chip shows it. The plan's own settings
live in `settings.plan` and stay when the user switches modes, so they're set once (phase 4).

Both modes share progression (rep ranges as today), limitations, gyms and machines, and the
avoided and Sometimes rules. In History mode Focus is frozen: no new exercises, at most a set
more on small muscles and a hint on the Week screen; Maintain and Ignore work as now. In Plan mode
Focus's goals feed the planner instead of `applyFocus()`.

A week is the calendar week, Monday to Sunday, everywhere: the Week screen, the planner, and Focus's
and the rotation's budgets, which today count back 7 days (phase 4, "One week for the whole app").

## Schema versions

`SCHEMA_VERSION` was 2 before this plan, 3 since step 1.2, 4 since step 2.1 and 5 since step 5.2 (src/lib/db/schema.ts). Each phase that stores something new adds one
`this.version()` block, a step in `normalizeTables()` (src/lib/db/safety.ts), its tables in
`USER_TABLES` (src/lib/db/schema.ts), the merge in `importHistory()` (src/lib/db/backup.ts) and
cases in src/lib/db/migration.test.ts. Old schema snapshots there (`V1` to `V5`) are never edited.

| Phase | Version | Stores |
|---|---|---|
| 1 Limitations | 3 | `limitations: 'id, joint'` |
| 2 Gyms, machines, cap | 4 | `gyms: 'id, since'`, `machines: 'id, exerciseId, gymId'`; optional `sets.machineId`, `workouts.gymId`, `exerciseSettings.workSets` |
| 3 Weights, joints, grips, sets, pairing | — | Static tables and calculations only |
| 4 Week screen, mode | — | Settings fields only, through `normalizeSettings()` |
| 5 Planner | 5 | `planWeeks: 'week'`; optional `workouts.slot` |

Backup files carry their schema version as now (`BackupFile.version`), so a v2 backup restores
into v5 through the same `normalizeTables()`: a table it doesn't have comes back empty.

---

## Phase 1. Limitations

### What the user gets

- An Ограничение screen (Limitation): pick a joint, a level and a start date, optionally an end
  date and a note. The screen lists the exercises it affects, grouped "Paused", "Careful" and
  "Allowed", each with its reason ("high stress on the shoulder"). The user can move any single
  exercise between the groups. The app never says what's safe: it shows what follows from the
  user's choice.
- Paused exercises leave the plan; a stand-in takes their place. Careful ones stay, never get a
  heavier weight, and carry a joint mark in the plan and the logger.
- A limitation acts only on exercises; muscles and days follow from that, worked out each time and
  never stored (see "Days" under Rules). A day it touches stays as a lighter day when enough is left;
  otherwise it's skipped for now and its leftover work moves into the other days.
- Region goals for regions nothing allowed trains pause; the body map shows those regions grey,
  "on pause", never "short".
- When the limitation ends, the usual break ramp brings the weights back.
- After `pain` on exercises that stress the same joint on 2 days within 28, Today offers to add a
  limitation for that joint.

### Data model (version 3)

```ts
type Joint = 'shoulder' | 'elbow' | 'wrist' | 'knee' | 'lowerBack' | 'hip' | 'neck';
type LimitLevel = 'pause' | 'careful';
type LimitChoice = 'pause' | 'careful' | 'allowed';

interface Limitation {
  id: string;
  joint: Joint;
  level: LimitLevel;
  /** Local date, inclusive. */
  from: string;
  /** Local date, inclusive; none = open-ended. */
  until?: string;
  note?: string;
  /** The user's own choice for single exercises; wins over the rule. */
  exercises?: Record<string, LimitChoice>;
}
```

- `this.version(3).stores({ limitations: 'id, joint' })`, no upgrade step: the table starts empty.
- `USER_TABLES` gains `'limitations'`.
- `normalizeTables()`: rows need `id`, a known `joint`, a known `level` and `isDay(from)`; anything
  else drops the row. `until` goes when it isn't a day or is before `from`; `note` goes when it
  isn't text; `exercises` keeps only text keys with a known choice. A file with no `limitations`
  gives `[]`.
- `importHistory()`: adds `limitations` rows whose id isn't stored (`newRows()`), so importing the
  same backup twice adds nothing.
- Active on day `d`: `from <= d && (until === undefined || d <= until)`. Ending one sets `until`
  to yesterday; one that starts today or later never applied, so ending it removes it. Deleting one
  asks first (src/lib/ui/dialogs.svelte.ts).
- Data access in src/lib/limitations.ts: `isActiveOn()`, `activeLimitations(date)`,
  `saveLimitation()`, `endLimitation()`, `deleteLimitation()`. No rules there; those are limits.ts.

### Static table: src/lib/catalog/joints.ts

Like regions.ts: lives apart from the catalogue and from stored data, so it changes freely.

```ts
// `Joint` lives in src/lib/types.ts, since limitations store it.
export const JOINTS: Joint[];
export type Stress = 'high' | 'medium' | 'low';
export type JointStress = Partial<Record<Joint, Stress>>;
export const STRESS_RANK: Record<Stress, number>; // low 0, medium 1, high 2
const EXERCISES: [JointStress, string[]][] = [
  [{ shoulder: 'high', elbow: 'medium' }, ['dumbbell-bench-press', ...]],
  [{ shoulder: 'medium', elbow: 'low' }, ['lat-pulldown', ...]],
  ...
];
export const CATALOG_JOINTS: Map<string, JointStress>;
export function jointStress(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>): JointStress;
export function stressOn(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>, joint: Joint): Stress;
export function atLeast(stress: Stress, min: Stress): boolean;
export function stressedJoints(exercise: Pick<Exercise, 'id' | 'muscle' | 'compound'>, min: Stress): Joint[];
export function stressing<E>(exercises: E[], joint: Joint, min: Stress): E[]; // what a limitation touches
```

A joint not listed is `low` (`stressOn()` reads it so). A user's own exercise goes by a `BY_MUSCLE`
fallback with a compound and an isolation entry per muscle, as `regionsOf()` does (compound
shoulders work: shoulder medium; legs compound: knee medium; and so on). It rates one high only for
chest work on the shoulder: all chest work is pressing or flying.
**Chest work is never low on the shoulder:** every full-range chest press whatever the kit (barbell,
dumbbell, machine, plate-loaded, incline, decline), every push-up, dips and the dip machine,
close-grip presses, burpees and every fly, crossover and pec deck are high. A machine guides the path
but the upper arm goes back under load the same way. Only presses that stop short of the end of the
range, the neutral-grip dumbbell press and the dumbbell and barbell floor presses, are medium. Since a
pause never brings in medium stress the user didn't switch on (below), a shoulder pause still stops
chest training: the chest region pauses and a chest day pauses in the rotation, rather than turning
into a day of machine presses. Switched on, the gentle presses stand in, careful, their family first.
src/lib/catalog/joints.test.ts: every catalogue id appears exactly once and nothing else is listed;
every compound has at least one entry; each joint has exercises above low; anything that works the
chest, as its main muscle or as a helper, is at least medium on the shoulder, and high unless it's one
of the short-range presses, so a new press can't come in lower by accident. Phase 3 refines the grips in it.

### Rules (src/lib/coach/limits.ts, new)

```ts
type LimitEffect = { state: 'pause' | 'careful'; joint: Joint; why: 'rule' | 'user' } | null;
export function limitEffect(exercise: Exercise, active: Limitation[]): LimitEffect;
```

| Limitation level | Stress high | Stress medium | Stress low |
|---|---|---|---|
| `pause` | pause | careful | — |
| `careful` | careful | careful | — |

A user choice in `exercises` wins (`'allowed'` gives null).

**Medium under a pause isn't offered.** It stays careful where it already is in the plan, but nothing
brings it in, as a stand-in, a Replace option, a Focus pick, a due Sometimes exercise or a grip chip,
unless the user chose careful or allowed for it on that limitation (`offeredUnder()`; the state's
`unoffered`, `notOffered()` = unsuggested plus those). `withChoice()` keeps an explicit careful on
medium under a pause for that reason. A region whose only work left is paused or unoffered medium the
user doesn't do reads as paused. The sheet lists, for each paused exercise the user does, the medium
ones that could stand in (`offerPreview()`), family first, each off until switched on. With several active limitations the
strongest effect wins, pause over careful; the reason names its joint.

- **One day's state.** `limitState(limitations, exercises, today, work, notes)` gives `paused` and
  `careful` (exercise id → joint), `waiting` (the shoulder return below) and the paused `regions`.
  `unsuggested(avoid, state)` is `avoid ∪ paused ∪ waiting`. data.ts builds it once per load
  (`limitsToday()`); `isActiveOn()` lives in limits.ts and src/lib/limitations.ts re-exports it.
- **Pause → avoid.** `loadNextWorkout()` passes the state to `planNextType()` as its last argument,
  which plans with `unsuggested()` as `avoid`. Everything that reads `avoid` already handles it:
  `replaceAvoided()`/`findStandIn()` (src/lib/coach/standIn.ts) pick a stand-in or drop the
  exercise; Sometimes and Focus leave it out. `loadReplacements()`, the body map's `others` and
  `similarExercises()` (through `unsuggestedIds()`) leave it out too. History, the rotation's reading
  and Progress keep reading it, as with `avoid`. `PlannedType.limited`/`NextWorkout.limited` list
  what a limitation took out of the base workout with nothing to stand in, with the joint.
- **Stand-ins** take one more tie-break after shared regions: lower stress on the paused joint
  first. `StandIn` gains `joint?: Joint` (and `waits?: true` for the shoulder return), so the card
  says "instead of dips: shoulder paused". A stand-in for the user's own avoided exercise has none.
- **Careful → hold.** `SuggestOptions` gains `careful?: Joint`. In `suggestSets()` it comes after
  `latest.pain` and the position rules: a reason that asks for more (`asksForMore()`, or
  `'earlierInWorkout'`) becomes the new `ReasonCode` `'careful'`, which keeps last time's weight and
  lets reps rise by one up to the top of the range, never past it and never below last time. Timed
  exercises keep their time. `params.joint` names the joint. `buildView()` passes the joint for a
  careful exercise and for a paused one added by hand, and `ExerciseView.limit` carries the effect.
  `'careful'` joins `HOLDS_BACK` (src/lib/coach/data.ts), and a careful exercise never gets a Focus
  set more whatever its reason; `NextWorkout.exercises[].careful` gives the joint mark.
- **The model.** A limitation is about a joint and acts only on exercises; muscles and days are
  consequences, computed each time, never stored.
  1. *Exercise.* High stress under a pause («Не нагружать», stored `pause`) is out of plans: a
     stand-in or dropped. Medium («Осторожно») stays where the user already does it, or anything the
     user allowed, with no weight increase; new medium work comes in only once allowed. Low stress is
     normal. Per-exercise choices win. Stored values keep their meaning.
  2. *Muscle.* A region is paused only when nothing allowed trains it at all. One the joint doesn't
     load (triceps under a shoulder pause) never is.
  3. *Day.* There's no paused day. The rotation keeps its order, and a day a limitation touches
     (its latest full workout has paused work) is rebuilt by `limitedDays()` (next.ts): paused
     exercises give way to stand-ins or go, everything else stays (a rope pushdown, abs). If the
     rebuilt day keeps at least `MIN_LIGHT_EXERCISES = 3` exercises (or all it had, if fewer) and
     `LIGHT_DAY_SHARE = 0.6` of the type's usual work sets (the median of its recent workouts; a
     stand-in counts the sets of what it replaces), it stays as a light day (`lightDay`, with the
     joint). Otherwise the rotation skips it (`skippedTypes`): `nextKey()`, `keyChoices()`,
     `overdueKey()`, `typeReason()` and the upcoming types pass it by, it's never overdue and
     `otherTypes` leaves it out; a type picked by hand is still planned. Its leftover moves into the
     next other days (`moved`, plain planned work that counts as usual): at most
     `MOVED_PER_WORKOUT = 2` a workout, on top, within the workout's usual length as Focus's limit
     reads it (`maxWorkoutSets()`), each exercise once in the rotation's usual wait for a type
     (`expectedGapDays()`), never the day after its muscle's last main work (`PAIR_REST_DAYS`). Small
     muscles go anywhere, as long as the rotation still reads the day as its own type (a calf
     raise never makes a shoulders day a legs day), and Focus's share never counts it; chest, back and legs work only when it's light (so it never makes the day's
     type) and its muscle isn't recovering (pairing.ts) or due the next day. Nothing moves once the
     day comes back. What only waits after a shoulder pause touches no day. With every type skipped,
     `planNextType()` returns null and the card says so (`skippedRotation()`).
  4. *Focus.* A goal waits only while its region is paused (rule 2).
  5. *End.* Unchanged: the break ramp, and on the shoulder chest presses before delt work.
- **Card.** It says what changed: what's out (with its joint), stand-ins, "Chest is lighter today",
  "Pushdowns moved here from the chest day", "Chest day skipped: too little left without what loads
  the joint". A region nothing trains, with gentle medium options on its limitation's sheet
  (`loadAllowOffers()`), gets one line naming them and an «Разрешить» button: `allowOnLimitation()`
  stores them as careful choices, and the toast's Undo puts the row back as it was
  (`restoreLimitation()`).
- **Paused regions.** A region is paused when no exercise that has it as a main region (catalogue
  and own exercises) is allowed or careful. `regionStatus()` (src/lib/coach/balance.ts) gets the
  new status `'paused'` from `RegionLoad.paused`, which `loadProgress()` sets and which wins over
  every goal. `planNextType()` reads a paused region's goal as `'ignore'` (`goalsWithPauses()`), so
  Focus adds nothing for it and holds nothing back for it. The stored goal is untouched.
- **After it ends.** Nothing special: a paused exercise simply wasn't done, so `BREAKS` in
  src/lib/coach/suggest.ts reads the gap as a break, and `keptTrainingUntil()` halves the cut when
  stand-ins kept the region trained. Careful exercises were done all along and carry on.
- **Shoulder: pressing before delt work.** After a shoulder limitation ends, chest presses come back
  first. Overhead presses and front-delt isolation aren't suggested again until a chest press has
  been done `SHOULDER_RETURN_SESSIONS = 2` times since `until` with no `pain` tag on it
  (`shoulderWaiting()`). This is a starting value. It reads the latest ended shoulder `pause`; only
  what that pause paused waits (`isFrontDeltWork()`: shoulders with front delts as a main region;
  `isChestPress()`: any compound chest exercise, on separate workouts). Someone with no chest
  pressing in their history has nothing to wait for, so nothing waits. Chest pressing already works the front delts as a helper (phase 3 weights), so
  this costs them little. The user can still add the exercises by hand, or mark them "Allowed" on the
  limitation. The card gives the reason ("Shoulder press waits: chest pressing comes back first").
- **Pain hint.** `painHint(notes, exercises, active, today, dismissed)`: a joint where `pain` was
  tagged on 2 distinct days within 28 on exercises with high or medium stress on it, and with no
  active limitation on it. Notes carry their date, so no sets are needed. Tags carry no joint, so the
  joint is read from the exercise; when an exercise stresses two joints, both count, and the joint
  with the most days wins. Dismissing it saves `{ joint: date }` under the localStorage key
  `limits.painHint` (`dismissPainHint()`, `readPainHintDismissed()` in src/lib/limitations.ts, read
  in try/catch and validated); it comes back after another 28 days.

### Screens and text

- Ограничение (Limitation): from Settings → Limitations, the Week screen and the pain hint.
- Exercise page: a line "Shoulder: paused / careful" with the reason and a link to the limitation;
  the user's choice for this exercise can be changed there too.
- Logger and next-workout card: the joint mark on careful exercises; stand-in reasons.
- i18n area: new src/lib/i18n/messages/limits.ts (joint names, levels, reasons, hint). Suggestion
  reason `'careful'` and stand-in text go in coach.ts; `'paused'` status in progress.ts. Step 1.3
  already added the joint names, `coach.reason.careful`/`carefulTime` and
  `progress.body.status.paused`/`progress.body.reason.paused`, which the rules' output needs.

### Tests

- migration.test.ts, with `V3 = { ...V2, limitations: 'id, joint' }`:
  - opens v2 data with an empty `limitations` table and everything else as stored;
  - restores a v2 backup with no `limitations` key as `[]`;
  - keeps a v3 limitation through backup and restore unchanged;
  - drops a row with an unknown joint or level, or no `from`; drops a bad `until` or choice, keeps
    the row;
  - importing the same backup twice adds the limitation once;
  - a v2 tab overtaken by v3 data stops (existing pattern).
- limits.test.ts: the table above; user choice wins; strongest of several; inclusive dates.
- In limits.test.ts too (step 1.3), standIn, suggest, next, balance, focus and Sometimes cases: pause acts as avoid; lower-stress stand-in first;
  careful never raises the weight; a day with too little left is skipped, never overdue, and its
  leftover moves within the limits, while one with enough left stays light; a paused region
  reads `'paused'` and Focus adds nothing for it; after `until`, the break ramp applies; after a
  shoulder limitation, overhead presses and front raises wait for `SHOULDER_RETURN_SESSIONS` chest
  presses without `pain`, and an "Allowed" choice skips the wait.

---

## Phase 2. Gyms, equipment, machines and the weight cap

### What the user gets

- Зал и оборудование (Gym and equipment): name the gym, the date it started, and a short checklist
  by equipment type with drawings: Yes / No / Don't know. "Don't know" is fine.
- Switching gyms from Today. Exercises the gym doesn't have get stand-ins; ones it may have are
  offered marked "if available".
- In Replace: "This gym doesn't have it" marks the exercise unavailable here and swaps it.
- In the logger (Тренировка: хват и тренажёр): a machine chip on each exercise. Several machines of
  the same exercise can live in one gym ("Machine 2", or the user's own name), each with its own
  setting, records, comparisons and suggestions.
- Потолок тренажёра (Machine max): when the suggestion asks for more than last time, the card
  offers "No more weight on this machine". At the cap the status says "At the machine's max", not
  "Plateau", and offers other ways to progress.

### Data model (version 4)

```ts
type GearAnswer = 'yes' | 'no';           // missing = don't know

interface Gym {
  id: string;
  name: string;
  /** Local date the user started training there. */
  since: string;
  gear?: Partial<Record<GearId, GearAnswer>>;
  /** Heaviest dumbbells, when the user said. */
  dumbbellMaxKg?: number;
  /** Exercises marked "This gym doesn't have it". */
  missing?: string[];
}

interface Machine {
  id: string;
  gymId: string;
  exerciseId: string;
  /** The user's words; none = "Machine N" from the message files. */
  name?: string;
  /** Sets with no machineId at this gym belong to this one. At most one per gym and exercise. */
  primary?: true;
  maxKg?: number;
  setting?: string;
  createdAt: number;
}
```

- New optional fields: `WorkoutSet.machineId?: string`, `Workout.gymId?: string`,
  `ExerciseSettings.workSets?: number` (the "one more set" choice below), `Settings.gymId: string`
  (default `''`: the latest gym by `since`, or none). None is indexed.
- `this.version(4).stores({ gyms: 'id, since', machines: 'id, exerciseId, gymId' })`. Old sets have
  no `machineId` and read as the primary machine, old workouts have no `gymId` and read by date. A
  device with no gyms has one implicit gym covering all history and everything before its first
  gym; the first edit on Зал и оборудование creates its row with `since` = the first workout's date.
- Gym-change baselines become gyms (`gymsFromBaselines()`, src/lib/gyms.ts). A gym-change baseline
  is one the history importer made for `gymChanges`: its id is `gym-<date>-<exerciseId>`
  (historyFile.ts, `gymBaselines()`); ones the user adds on an exercise page have a random id and
  stay a change of that machine. Each such day gives one gym `{ id: 'gym-<date>', name: <its note,
  trimmed, or ''>, since: <date> }`. The v4 upgrade step writes them; `normalizeTables()` does the
  same for any file with no `gyms` table (backups and safety copies before v4, history files), so
  an import adds them by id once and a gym on the device keeps its edits. A gym that is only what a move already on the device made (`unseenGyms()`, src/lib/db/backup.ts) isn't added again, so one the user deleted stays deleted. The baselines stay as
  they are, so comparisons don't change. A v4 file's own `gyms` are never added to.
- Gym of a workout (`gymOf()`, src/lib/gyms.ts): `gymId` when that gym exists, else the gym with
  the latest `since` on or before its date, else the implicit gym (`undefined`). A new workout
  stores `gymId` only when gyms exist.
- `exerciseSettings.machineSetting` stays where it is and keeps its meaning: it's the setting of the
  primary machine while that machine has no row or its row has no `setting`. Saving a setting on a
  primary machine writes `machineSetting`, so older backups and the field never part. Other
  machines keep theirs in `machines.setting`.
- A machine of a free-weight exercise (barbell, dumbbell, bodyweight, other) isn't tied to the gym:
  sets with no `machineId` share one history across gyms. Machine, cable and Smith exercises split
  by gym.
- `normalizeTables()`: gyms need `id` and `isDay(since)`; `name` defaults to `''`; `gear` keeps any
  id with a known answer, since a newer build may know more gear; `dumbbellMaxKg` positive or dropped; `missing` filtered to text. Machines
  need `id`, `gymId`, `exerciseId`; `name`, `setting` text or dropped; `primary` `isTrue`; `maxKg`
  positive or dropped; `createdAt` defaults to 0. Sets: `machineId` text or dropped. Workouts: `gymId` text or dropped.
  Exercise settings: `workSets` a whole count from 1 to 10 or dropped. A `machineId` or `gymId`
  that points at no row stays and reads as primary / by date.
- `importHistory()`: adds `gyms` and `machines` rows by id with `newRows()`; a machine of a custom
  exercise only comes along with it, as exercise settings do. History files keep turning
  `gymChanges` into baselines as now (src/lib/db/historyFile.ts:378), and those make gyms as above.
- `Settings.gymId`: text or `''` in `normalizeSettings()`.
- Step 2.3 (they need labels and rules, not storage): `StallAction` (src/lib/types.ts) gains `'moreSets' | 'fewerSets' | 'oneSide' | 'otherMachine'`.
  `'moreSets'` and `'fewerSets'` are also the plateau options of phase 3 ("Sets per exercise"). Code
  reading records ignores an action it doesn't know. `normalizeTables()` keeps any text `action`
  (src/lib/db/safety.ts:285), so an older build restores these records without losing them.
  `StallRecord.before` gains an optional `workSets`, so undoing a set choice puts the old value back.
  When `before` has no `workSets`, undo clears the field.

### Static table: src/lib/catalog/gear.ts

`GEAR_IDS` (29, stored as the keys of `gym.gear`, so they never change): dumbbells, barbell and
plates, kettlebells, squat rack, flat, adjustable, decline and preacher benches, back extension
bench, cable station, lat pulldown, seated cable row, Smith machine, leg press, hack squat, leg
extension, leg curl, hip machine, calf machine, chest press, pec deck, shoulder machines, back
machines, arm machines, ab machine, pull-up bar, dip bars, TRX, cardio machines. `GEAR_SECTIONS`
groups them for the checklist. Each catalogue exercise lists the gear it needs (all of it);
bodyweight floor work needs none (`NEEDS_NOTHING`), and a user's own exercise needs nothing the
checklist can tell. Drawings (`GEAR_ICONS`) are 24 × 24 line paths made for the app, drawn inline by
src/components/gym/GearIcon.svelte, never manufacturer images (rule in CLAUDE.md). gear.test.ts:
every catalogue exercise is listed once; only bodyweight work needs nothing; every GearId has a
drawing, names in three languages and one section, and is used.

### Availability (src/lib/coach/gym.ts, new)

`available(exercise, gym, history): 'yes' | 'maybe' | 'no'`, first match wins:

1. In `gym.missing` → `'no'`: the mark is newer than any history it contradicts.
2. Done at this gym since its `since` date → `'yes'` (history is inventory: `doneAt()`, by
   `gymOf()` of each finished workout; what's marked missing adds no gear from history).
3. Its gear (`gearAnswers()`): the user's answer, else `'yes'` when history shows it
   (`gearFromHistory()`: the gear of what was done there), else don't know. Any `'no'` → `'no'`;
   all `'yes'` → `'yes'`; else `'maybe'`. A gym with no checklist answer at all reads the rest as
   `'yes'`, so with nothing said nothing is marked and the coach plans as before
   (`gymGear()` returns `NO_GEAR`). Dumbbell exercises past `dumbbellMaxKg` are fine: the weight is
   for the suggestion, and `dumbbellMaxKg` is only stored and shown for now.

- The gym asked about is the current gym for plans, Progress and similar exercises, and the
  workout's own gym in Replace.
- History mode: `'no'` exercises join `avoid` for today (data.ts, `notWanted()`), so stand-ins,
  Focus, Sometimes, other variants and the body map's offers leave them out as for avoided ones.
  A stand-in for one says the gym doesn't have it (`standIns[].missing`, `gym.standIn`), unless the
  user also avoids it. `'maybe'` ones stay; a stand-in, a Replace option or a new Focus pick prefers
  `'yes'` over `'maybe'` (`maybe` in `planNextType()`, `replaceAvoided()`, `replacementOptions()`
  and the Focus plan), and the next-workout card and the picker mark `'maybe'` "if available".
- Replace (`replacementOptions()`): `'no'` left out, `'maybe'` marked. "This gym doesn't have it"
  (`markMissing()`, src/lib/db/repo.ts) adds the id to the workout's gym's `missing` (creating the
  implicit gym's row if needed) and runs `replaceExercise()` with the first option, with Undo for
  both; with no option the picker stays open. If it then turns out missing too, Replace again
  offers the next. Finishing a workout there with the exercise done clears the mark
  (`finishWorkout()`), so it's `'yes'` again. Undo leaves a mark that was already there.

### Machines in comparisons

`machineOf(set, workout, exercise, index)` (src/lib/machines.ts) = the set's `machineId` when that
row exists for the exercise, else the primary machine of (gym of workout, exercise). The primary
machine's key is fixed (`primaryKey()`: `primary:<gymId>` for machine, cable and Smith exercises,
`primary` for free weights), so it exists before any machine row does; a set on a primary row reads
as that key too. A device with no machines reads every set as one machine, as before.
`buildView()` and everything it feeds (status, suggestion, records, chart, logger marks, summary's
`compareExercise()` and `newBests()`) read only the sessions of one machine. Muscles, the rotation,
Focus, the body map and region goals keep reading by exercise. Baselines keep restarting
comparisons inside a machine's history (they stay per exercise).

- **Which machine.** `loadExerciseView(id, position, machine)` reads `machine` when given (the
  logger passes the card's machine); otherwise `defaultMachine()`: the machine of the latest session
  at the current gym, else that gym's primary. The next-workout plan uses the same default and
  carries its `machineId` (none for a primary machine), which `createFromPlan()` stores on the sets.
  Progress shows each exercise at its default machine; its new bests come from every machine.
- **Current gym** (until step 2.4 adds a way to pick one): `currentGym()` = `settings.gymId` when it
  names a gym, else the latest gym by `since` on or before today, else the implicit gym. A new
  workout stores `gymId` only when `settings.gymId` is set; otherwise it reads by date, which gives
  the same gym.
- **A machine needs a gym row.** Adding one where the workout's gym is the implicit gym first
  creates that gym (`name: ''`, `since` = the first workout's date), so all history the implicit gym
  covered stays together (`gymFor()`, src/lib/db/repo.ts).
- **Logger.** Last time is read per card and machine (`lastPerformance(id, { machine })`). A new card
  (`addExercise()`, `replaceExercise()`) starts on the machine of the latest session at the
  workout's gym, with that session's numbers; a machine, cable or Smith exercise never done at this
  gym starts with one empty set. `addSet()` and `applyPlan()` keep the card's `machineId`.
  `setEntryMachine()` switches a card: with nothing done, its open sets (same ids) take last time on
  that machine, or keep their reps with no weight on a machine never used, since there's no guess;
  with sets done, they only move. `addMachineToEntry()` adds "Machine N" at the workout's gym and
  switches to it.
- **Summary.** A card on a machine with no earlier session, while the exercise has one on another
  machine, is `restarted`, as across a baseline; `first` only when the exercise has none at all.
- **Setting.** The primary machine's setting is `row.setting ?? exerciseSettings.machineSetting`
  (`settingOf()`); `saveMachineSetting()` writes `machineSetting` for it and clears the row's own.
  Renaming the primary machine creates its row (`primary: true`); an empty name goes back to
  "Machine N" (`gym.machine.n`: the primary is 1, the others follow by `createdAt`).
- **"Yes, another machine"**: `ExerciseStatus.fallDate` is the first session after the fall;
  `moveToNewMachine()` creates a machine at the gym of that session and sets `machineId` on every
  set of the exercise on the shown machine from that date on, after the user confirms. Nothing is
  deleted, and Undo on the toast (`undoMachineMove()`) puts each set back on its machine.
- **Restarted, not new.** `restartedOn` reads the history on every machine: sessions on another
  machine before the latest change still make it a restart.
- With gyms made from gym-change baselines, a machine exercise's history now splits at those dates.
  Comparisons already restarted there, so status, suggestions and records don't change; the exercise
  page lists the old gym's machine with its own sessions, and its session table still shows all.

### Weight cap

- Offer: when the suggestion's top weight is above the heaviest weight done on this machine and
  the machine has no cap, the suggestion (src/components/coach/SetSuggestion.svelte, so the logger
  card and the exercise page) shows "No more weight on this machine". Only a machine can hold a
  cap (`canCap()`, src/lib/machines.ts): a free weight's shared primary and timed exercises can't.
  Its sheet (Потолок тренажёра, src/components/coach/CapSheet.svelte) sets `maxKg` to that
  heaviest weight, or a number the user types, with Undo on the toast. `saveMachineMax()`
  (src/lib/db/repo.ts) creates a row for the primary machine if it has none, and the implicit
  gym's row first (`gymFor()`, from a day of the machine's history); no set moves. The exercise
  page's settings have a "Machine max" field to change it, and emptying it removes the cap.
  Everything else is worked out in `ExerciseView.cap` (src/lib/coach/data.ts).
- `suggestSets()`: never plans a weight over `maxKg`. Where the rules asked for more and the cap is
  at or below the last weight, the reason is the new `'atMax'`, which plans a rep more at `maxKg`
  up to the top of the range (the same reps when already there). A cap between the last weight and
  the next step is an `'up'` to the cap. At the cap no reps are planned past `MAX_CAP_REPS`
  (src/lib/coach/suggest.ts) unless the user's own `repHigh` goes higher. `workSets`, when set,
  is the number of work sets planned.
- `exerciseStatus()` (src/lib/coach/status.ts): when the latest lead set is at `maxKg`
  (`atMax` option), a state that would be `'stalled'`, or `'holding'` for a goal other than
  maintain, is the new `'atMax'`, unless the trend is falling (`isFalling()`): fewer reps at the
  same weight is a real decline, so it reads as it would without a cap. More reps at the cap raise
  the estimate, so they still read as `'progressing'`. `needsOptions()` (src/lib/coach/plateau.ts) is false for it; `statusLists()`
  puts it under "steady".
- Cap options, `capOptions(view)`, chosen by the user and recorded in `stallRecords` like plateau
  options, outcome checked the same way. Their order is fixed for everyone: higher rep range (only
  up to `MAX_CAP_REPS`), then one leg or arm, then another machine, then one more set. The first
  that applies is shown as the suggestion with its reason; the others stay one tap away. There's no
  global training goal: a user who wants heavier work sets a lower `repLow`/`repHigh` on that
  exercise, and default rep ranges stay as today (`repRange()`, src/lib/coach/strength.ts:329).
  - **Higher rep range** (`'repRange'`): `{ low: high, high: min(high + 8, MAX_CAP_REPS) }`, e.g.
    8–12 → 12–20, saved in `repLow`/`repHigh`. `MAX_CAP_REPS = 20` is a starting value: past about
    20 reps a set gets long and tiring for little extra, so the option isn't offered once the range
    already reaches it, and nothing plans reps past it at the cap. This is not `alternateRange()`,
    which stays for plateaus.
  - **One leg or arm** (`'oneSide'`): the single-limb version from `SINGLE_LIMB`
    (src/lib/catalog/singleLimb.ts), which step 2.5 fills; shown only when the catalogue has it and
    it isn't avoided. Choosing it records the choice and links to that exercise.
  - **Another machine** (`'otherMachine'`): a machine of the same exercise at the same gym without
    a cap or with a higher one (`machinesWithRoom()`, src/lib/machines.ts). A family sibling that
    only changes the numbers (phase 3), plate-loaded first, joins it then.
  - **One more set** (`'moreSets'`): `exerciseSettings.workSets = planned + 1` (planned =
    `workSets`, else the usual count); the suggestion plans that many work sets. It isn't offered
    at `MAX_WORK_SETS` (src/lib/coach/plateau.ts). Step 3.3 adds the `HIGH_IN_RANGE` rule.
  - `'fewerSets'` writes `workSets = planned − 1` (at least 1); it has its label and undo now, and
    joins the plateau options in phase 3. Undo of either puts `before.workSets` back, or clears it.
  - Choices waiting for their outcome stay listed (src/components/coach/CapOptions.svelte), so one
    that took itself out of the list (a range now at 20) can still be undone.
- Goal `'progress'`: `capOptions()` puts another machine with room first, ahead of the fixed order.
  In Plan mode the planner also prefers a machine with headroom (phase 5).

### Screens and text

- Зал и оборудование, route `/gym` (src/routes/Gym.svelte, `loadGymPage()`), from Settings (a gym
  chip on Today is still to come): gym chips to switch (`settings.gymId`), "New gym" (`addGym()`,
  from today, which first gives the history before it a gym row of its own), the name (rename) and
  the date it started; "Known from your history": the gear of what was done there, with the heaviest
  dumbbells used; then the checklist by section, one row per gear type with its drawing and a
  three-way answer (Yes / No / Don't know; Don't know removes the stored answer), gear history
  already shows reads "Yes, from your history" with no question, and dumbbells take a heaviest
  weight. List of exercises marked missing, each removable (`unmarkMissing()`). The implicit gym gets
  its row on the first edit (`currentGymRow()`).
- Тренировка: хват и тренажёр: machine chip on the exercise card, which opens in place (step 2.2,
  src/components/workout/MachinePicker.svelte): the machines of the exercise at the workout's gym,
  "Another machine", then rename and setting for the one in use. The chip shows on machine, cable
  and Smith exercises, and on any exercise with more than one machine; the others keep the plain
  setting link. Grip chips join in phase 3.
- Exercise page: "Machines" lists, per gym where the exercise was done (the current gym first, then
  newest first), its machines with name, setting, sessions and heaviest set (`machineList()`,
  src/lib/machines.ts; src/components/exercises/MachineList.svelte). Sets with no `machineId` count
  for the primary machine of the gym their date falls in, and a machine's best restarts only at a
  change inside its own sessions. `machineSetting` shows only on the current gym's primary machine;
  a new machine with no sessions shows only at the current gym. Tapping one shows its numbers on
  the page. Shown only with more than one machine. The question after a fall gains
  "Yes, another machine".
- Потолок тренажёра: the sheet above, then the cap options.
- i18n area: new src/lib/i18n/messages/gym.ts (gyms, gear names, machines, "Machine {n}", cap);
  step 2.2 adds the machine keys, and `coach.machine.other*` in coach.ts. New
  reasons `'atMax'` and status `'atMax'` in coach.ts.

### Tests

- migration.test.ts, with `V4 = { ...V3, gyms: 'id, since', machines: 'id, exerciseId, gymId' }`:
  - opens v3 data: no gyms, sets without `machineId`, workouts without `gymId`, all as stored;
  - a v1 `machineSetting` still reads as the primary machine's setting after the upgrade;
  - restores a v3 backup with no `gyms`/`machines` as `[]`;
  - keeps a v4 gym, machine, `machineId`, `gymId` and `workSets` through backup and restore;
  - v3 gym-change baselines become one gym a day, from a device upgrade, a safety copy, a v3
    backup restored or imported (twice adds each once), with the baselines unchanged; a v4 file's
    own `gyms` aren't added to;
  - (step 2.3) keeps a `'fewerSets'` stall record through backup and restore; a record with an action the
    build doesn't know is kept and ignored;
  - drops bad `maxKg`, `machineId`, `workSets`; keeps a `machineId` pointing at no machine;
  - importing twice adds each gym and machine once.
- gyms.test.ts (step 2.1): `gymOf()` by date and by `gymId`; `gymsFromBaselines()`.
- machines.test.ts and db/machines.test.ts (step 2.2): one machine for a device with none; machine
  exercises split by gym, free weights don't; last time, status, suggestion and summary per machine;
  a new machine has no suggestion; a card starts on the machine last used and switches with no
  guessed weight; the primary setting stays in `machineSetting`; "Yes, another machine" moves the
  sets from the fall on.
- gym.test.ts: the availability order; free weights share history across gyms; machine exercises
  don't.
- suggest/status tests: never above `maxKg`; `'atMax'` instead of `'stalled'`; reps at the cap count
  as progress; each cap option saves what it says; the fixed order; no higher range past
  `MAX_CAP_REPS`.

---

## Phase 3. Region weights, joint stress, grip families, set counts and pairing (nothing stored)

Nothing new is stored, so there's no version. Everything here is calculated, so changing it later
needs no migration. The two places a user's choice is saved use fields that phase 2 already added:
`exerciseSettings.workSets` and `stallRecords`.

### Region weights

- `RegionWork` (src/lib/catalog/regions.ts) gains `weights: Partial<Record<BodyRegion, 1 | 0.5 | 0.25>>`.
  `main` stays as the regions at 1 and `helpers` as the rest, derived from `weights`, so callers
  that read `main` (stand-ins, Focus, titles) don't change.
- Counting sets per region reads the weight: `bodyLoad()` and `keptTrainingUntil()` in
  src/lib/coach/balance.ts, `priorWork` and fatigue in src/lib/coach/fatigue.ts (`HELPER_WEIGHT`
  goes), `weekSets()` in src/lib/coach/focus.ts, and the planner.
- Example: a pulldown is lats 1, biceps 0.5, upper back 0.5; a barbell row is lats 1, upper back
  1, biceps 0.5, rear delts 0.5, lower back 0.25. A barbell or front squat gains lower back 0.25.
  Today `HIP_SQUAT` and `SQUAT` (src/lib/catalog/regions.ts:43–45) list no lower back, so the lower-back
  rule under "Which muscles share a day" could not see squats without this.
- Built (3.1): `weightOf()` reads a region's weight, and `combinedWork()` keeps the most any exercise
  gives. Helpers default to 0.5; 0.25 is for a region that only steadies the lift or grips: the lower
  back in bent-over rows and in barbell and front squats, the forearms in pull-ups, chin-ups and the
  hanging leg raise. A user's own exercise has its muscle at 1 and its helpers at 0.5. `MUSCLE_OF`
  moved from focus.ts to regions.ts.
- Fatigue reads regions too: a set of an earlier exercise counts at the lesser of the two weights in
  the region both work hardest, and names that region's muscle (on a tie, the one the earlier exercise
  worked harder). A user's own exercise has only its muscle, so the same muscle still counts in full. So a lateral raise no longer tires a
  face pull, nor a leg curl a leg extension. The rotation's reading of a day (`workoutGroups()` in
  src/lib/coach/next.ts) stays on `Exercise.helpers` by muscle at half a set, so weights never move a
  day's type or its title.
- The body map's list of what a region's sets came from says "counts as half" or "counts as a
  quarter".
- regions.test.ts: every weight is 1, 0.5 or 0.25; every exercise has a region at 1 except cardio,
  full-body exercises (burpee, clean and press) and the hip adductor, which have none today;
  `main`/`helpers` are the regions at 1 and the rest.

### Joint stress for grips

joints.ts (from phase 1) gets an entry per grip: neutral and close grips usually lower shoulder
stress than wide; underhand raises elbow and wrist stress. Values are starting values.

### Families and grips: src/lib/catalog/families.ts

Grips stay separate exercise ids. A family links them:

```ts
type Grip = 'wide' | 'close' | 'neutral' | 'underhand' | 'overhand' | 'rope' | 'single' | ...;
interface Family { id: string; members: { exerciseId: string; grip: Grip }[] }
// e.g. pulldown: lat-pulldown (wide), close-grip-pulldown (close),
//      neutral-grip-pulldown (neutral), underhand-pulldown (underhand)
export function familyOf(id: string): Family | undefined;
export function siblings(id: string): string[];
```

- The rule: what changes the muscles is a family member (its own exercise id); what only changes
  the numbers is a machine (phase 2). Catalogue ids that only differ in the numbers (a selectorized
  and a plate-loaded chest press) stay separate ids, since ids never change; they join one family
  with grips `'machine'` and `'plateLoaded'` (grips stay unique within a family), which "Another
  machine" and headroom search read.
- Built (3.2): families for pull-ups, pulldowns, cable rows, machine rows, barbell rows, the machine
  chest press, the leg press, curls (bar, EZ, dumbbells, hammer, cable) and pushdowns (bar, rope).
  Single-limb versions aren't members: they never stand in for their two-limb exercise. Joint stress
  already differed by grip from phase 1; families.test.ts now holds every family to it (neutral,
  close or V grip ≤ wide or overhand on the shoulder; underhand ≥ the others on elbow and wrist;
  hammer, EZ or rope ≤ a straight bar on the wrist; machine = plate-loaded).
- Progression, records and suggestions stay per exercise id, so per grip.
- `rankStandIns()` (src/lib/coach/standIn.ts): a sibling comes before anything else at the same
  likeness, after what the user has done and, for a limitation, after less stress on its joint.
  `replacementOptions()` lists the stand-ins `findStandIn()` picks from (siblings first among them),
  then the rest of the family, then the wider tiers; among siblings the grip that loads a joint under
  an active limitation least comes first. A sibling that's avoided, paused or missing at the gym is
  skipped like anything else. `planType()`'s pool swap (src/lib/coach/next.ts) prefers a sibling
  over another exercise of the same muscle.
- Exercise page: grip chips for the family ("Variations"), each a link that opens its sibling, the
  current one marked; no numbers on them, since each keeps its own. Logger (built in 3.3): grip chips on an
  exercise with nothing done, in a workout that isn't finished, swap it through `replaceExercise()` in
  the same place, with the sets it would get if added, and an undo toast. With sets done there are no
  chips.
- Single-limb exercises: the catalogue has few (`single-leg-press`, `single-leg-calf-raise`,
  `concentration-curl`, `dumbbell-row`). New ones (one-arm cable row, single-leg extension, single-leg
  curl, one-arm pulldown...) are new ids, each with regions, difficulty, joints, gear and, where a
  free picture exists, a photo, as CLAUDE.md requires.
- families.test.ts: every member exists, belongs to one family, shares `muscle` and its first main
  region with the others; grips within a family are unique.
- i18n: grip names in exercises.ts.

### Sets per exercise (src/lib/coach/volume.ts, new)

The app works out set counts by itself, and there's no setting for them. They're worked out from the
top down. The weekly range sets the per-workout share, and the per-workout share sets the per-exercise
count. Personal signals from the stored sets then adjust the count. Nothing new is stored.

**Top-down targets.** These are all hard sets counted by region weight, so a row's biceps sets count
at 0.5.

| Level | Range | From |
|---|---|---|
| A week, per region | `regionRange(region, goal)` | `RANGES` (src/lib/coach/balance.ts:29), about 8–20 for big regions; above `high` more adds little, so nothing is added past it |
| A workout, per region | `SESSION_REGION_SETS = { low: 6, high: 8 }` | about where one session stops adding much; `high` is phase 5's per-slot cap |
| An exercise | `MIN_EXERCISE_SETS = 2` to `MAX_EXERCISE_SETS = 4`, at most `MAX_WORK_SETS = 5` | derived, not a rule of its own |

`derivedSets(region, weekNeed, sessions, exercisesForRegion)` =
`clamp(round(min(weekNeed / sessions, SESSION_REGION_SETS.high) / exercisesForRegion), MIN_EXERCISE_SETS,
MAX_EXERCISE_SETS)`. Work that other exercises in the session do for the region, through the region
weights above, comes off first, so a back day's rows leave less to do for biceps curls. For example
(invented), lats normal `8` a week over 2 sessions with 2 lat exercises gives 2 sets each. The same
over 1 session gives 4 sets each.

**Which count is used.** The first one that applies:

1. `exerciseSettings.workSets` (phase 2): the user's own count. It's never required, and the exercise
   page has "Automatic" to clear it.
2. `usualWorkSets()` (src/lib/coach/suggest.ts:181): the median of the last `USUAL_SETS_SESSIONS`
   (6) sessions, with Focus's `extra` sets left out. The user's habit is a personal fact, so it beats
   the general rule.
3. `derivedSets()`: for an exercise the user hasn't done yet, in place of `DEFAULT_WORK_SETS = 3`
   (suggest.ts:144). Both modes use it: History mode when Focus or a stand-in brings in something
   new, and the planner (phase 5) for every new exercise.

**Personal signals** come from stored sets only: weight, reps, `failure` and done. They're read over
the last `SIGNAL_SESSIONS = 3` comparable sessions of the exercise, and a signal counts only when it
holds in at least `SIGNAL_MIN = 2` of them, including the latest. One session never decides. Only
done work sets count, with Focus's `extra` sets included, because they're work. Sessions with an
off-day tag or `pain` are left out. "Comparable" means the same machine (`machineOf()`, phase 2),
after the latest baseline (a gym change), not inside a break or the climb back after one (`BREAKS`,
`CLIMB_SESSIONS` in suggest.ts), and at one `level`. A machine change, a gym change or a break starts
the count again.

| Signal | Read from | Hint | Never |
|---|---|---|---|
| `'lastSetDrop'` | 3 or more work sets at one weight, last set's reps under `DROP_SHARE = 0.6` of the first (12 → 9 → 6) | "The last set adds little: one fewer set, or a longer rest before it" | below `MIN_EXERCISE_SETS` |
| `'easySets'` | all work sets at one weight with equal reps, none marked `failure`, from a user who has marked failure on some set in the last `FAILURE_USER_SESSIONS = 20` sessions | "Sets look easy: more weight or reps, not more sets" | more sets |
| stall, region short | `needsOptions()` (src/lib/coach/plateau.ts:97) and the main region under `low` for the week (`regionStatus()`) | plateau option `'moreSets'` first | past `MAX_WORK_SETS` |
| stall, region high | `needsOptions()` and the main region at or above `HIGH_IN_RANGE = 0.75` of the way from `low` to `high` | plateau option `'fewerSets'` first: more sets may be adding fatigue | below `MIN_EXERCISE_SETS` |

These are all starting values. `'easySets'` needs the failure mark to be in use: someone who never
taps it says nothing about effort, so no hint is shown. A later set with fewer reps on its own isn't a
signal, because "a later set's low reps are just what failure looks like" (suggest.ts:295). Only a
drop below `DROP_SHARE` counts. Increases still go by the lead set as now, and no signal changes a
weight.

**How this fits with what's there.**

- **Plateau options.** `plateauOptions()` (plateau.ts:62) gains `'moreSets'` and `'fewerSets'`.
  Only the one the region's place in its range calls for is offered, and it goes first. In the middle
  of the range neither is offered. The user's own record still re-sorts the options as now. Choosing
  one writes `workSets = usual ± 1` and a `stallRecord`, so the outcome is checked like any other
  (`stallOutcome()`, `OUTCOME_SESSIONS`). Undo puts `workSets` back through `before`, which gains
  `'workSets'`.
- **Focus's extra sets** stay on top of the count, stored as `extra: true`, and `usualWorkSets()`
  still leaves them out. While `'lastSetDrop'` holds on an exercise, Focus adds no set more there:
  the check beside `HOLDS_BACK` (src/lib/coach/data.ts:550) also skips those exercises. `HOLDS_BACK`
  is a list of suggestion `ReasonCode`s, and the signal isn't one of them. A region high in its
  range already gets nothing more from Focus. The count from this section is what Focus adds to, never
  a replacement for it.
- **Cap option "One more set"** (phase 2) follows the same `HIGH_IN_RANGE` rule.

**Surfaces.** The logger gets a dismissible hint on the exercise card that says its reason and has
two buttons. "One fewer set" or "One more set" writes `workSets`, and "Not now" dismisses it.
Dismissing saves `{ exerciseId: { code, date } }` under the localStorage key `volume.hint`, which is
read in try/catch and validated. The same hint comes back after `HINT_QUIET_DAYS = 28` if it still
holds. The exercise page shows the count and where it came from ("3 sets: your usual",
"2 sets: worked out from the week"). The planner uses the same numbers. Hints describe what the sets
show and never promise a result. i18n: hint and source text in src/lib/i18n/messages/coach.ts.

**Tests (volume.test.ts, plateau and suggest tests).** `derivedSets()` stays within its bounds and
subtracts helper work by weight. The count order is `workSets`, then usual, then derived. A signal in
one session alone gives no hint. 12 → 9 → 6 gives `'lastSetDrop'` and 12 → 11 → 10 doesn't. Equal
sets with no failure from a user who never marks failure give nothing. A stall with the region short
gives `'moreSets'`, high gives `'fewerSets'`, and the middle gives neither. Counting starts again after a
machine change, a gym baseline and a break. Focus adds no set while `'lastSetDrop'` holds. A dismissed
hint stays away for 28 days. A broken `volume.hint` value reads as none.

**Built (3.3).** Where the code settles what's above:

- `readSignals()` reads `ExerciseView.compared` (this machine, since the latest baseline, at the latest
  level), then `settledSessions()` (suggest.ts): any break, the shortest tier (`BREAK_MIN_DAYS`)
  included, starts the reading again, and so does the climb back, up to the first session back at the
  lead weight from before the break (at most `CLIMB_SESSIONS`). Nothing while today itself follows a
  break. Off days are the user's own tags only, not a session `markHeldBack()` reads as held back,
  since that's what `'easySets'` looks at. An off day or pain in the latest session gives nothing.
  `'lastSetDrop'` reads the sets at the lead weight; `'easySets'` needs 2 or more equal sets. A timed
  exercise gives no signal. The reading also starts again after the latest set-count choice (a
  `stallRecord` `moreSets`/`fewerSets`), so a hint that was taken doesn't come straight back.
- The region's place: `rangePlace()` per main region from the body map's weekly average (with
  `hasEnoughHistory()`; a region with goal `ignore` is left out), and `mainPlace()` is short or high only
  when no main region says the other. A stall a set-count choice has answered since the latest session
  offers nothing more.
- The hint (`volumeHint()`): `'stallHigh'` (one fewer), then `'lastSetDrop'` (one fewer), then
  `'stallShort'` (one more), then `'easySets'`, which only explains and has "OK" in place of a choice.
  Shown in the logger only, under the suggestion (VolumeHint.svelte). Taking it goes through
  `chooseStallAction()`, so it writes `workSets` and a `stallRecord`, and its toast undoes it through
  `undoStallAction()`.
- Focus (`takesMore()` in data.ts) adds no set while `'lastSetDrop'` holds, and none while the user's own
  count stands for fewer (`choseFewer()`: `workSets` set and the latest set-count choice is
  `fewerSets`). A user's own lower count isn't `params.fewerSets`, which stays the break's set.
- `derivedSets(weekNeed, sessions, exercisesForRegion, helperWork)`: `weekNeed` is the range's `low`
  for the goal; `sessions` is the workouts a week with main work for the region over the last 4 weeks,
  at least 1; helper work is the other planned exercises' work sets at their weight below 1. Used for
  an exercise new to the next workout (`startSets`, the number of empty sets the plan starts it with).
  Focus's own reckoning still counts a new exercise at `PLANNED_SETS`.
- Exercise page: "Work sets: 3, your usual" under the suggestion, and "Automatic" with an undo toast when
  the count is the user's own.

### Which muscles share a day (src/lib/catalog/groups.ts, src/lib/coach/pairing.ts new)

Muscles that work together are trained on the same day or at least `PAIR_REST_DAYS = 2` days apart.
That's 48 hours counted by local date, as `lastMainWork()` and `REST_DAYS` do (src/lib/coach/focus.ts:70,
118). Workouts store a date, not a time. Muscles that don't overlap can share any day. The rule only
limits overlap, and every reason it gives can be read on the card.

**Static table in groups.ts**, beside `ROTATION_GROUPS` (line 29). It's made of regions, because
`Muscle` puts all three delts under `'shoulders'`:

```ts
/** Regions that work together in pressing or pulling: trained the same day or PAIR_REST_DAYS apart. */
export const CHAINS: Record<'push' | 'pull' | 'spine', readonly BodyRegion[]> = {
  push: ['chest', 'frontDelts', 'triceps'],
  pull: ['lats', 'upperBack', 'biceps', 'rearDelts'],
  spine: ['lowerBack'],
};
/** Regions that can join any day: little overlap with the big lifts, and quick to recover. */
export const ANY_DAY_REGIONS: readonly BodyRegion[] = ['sideDelts', 'rearDelts', 'calves', 'abs', 'forearms'];
```

Rear delts are in both lists. They sit best with back, but they can round off any day.

**Rules (pairing.ts),** all calculated from `RotationWorkout[]` with phase 3 weights:

1. **No helper the day before the target.** `chainLoad(workouts, exercises, today)` gives, for each
   region, the weighted hard sets of the last `PAIR_REST_DAYS` days, main and helper alike. The
   cross-day reading is new. `priorWork()` (src/lib/coach/fatigue.ts:39) only reads earlier cards in
   one workout, so it isn't reused here. A region counts as worked once it has at least
   `HEAVY_HELPER_SETS = 3` weighted sets, for example 6 sets of rows at 0.5 for biceps. Today's
   exercises mainly for that region then get the reason `'recovering' { region, days }`. This catches
   back and then biceps the next day, and chest and then shoulders. Work done the same day doesn't
   count against itself, so a back and biceps day stays one day.
2. **Lower back.** At most `MAX_SPINE_LIFTS = 1` exercise a day with `lowerBack: 'high'` stress
   (joints.ts, phase 1). Deadlift, bent rows and back squats aren't stacked. The day before a day
   that leads on legs gets no such exercise, because the spine chain has the same `PAIR_REST_DAYS`.
3. **Small muscles join any day.** `ANY_DAY_REGIONS` can join any slot or day. Front delts aren't in
   that list. Separate front-delt work is left out while chest pressing covers their range, because a
   chest press already gives them 0.5 a set and `RANGES.frontDelts.low` is 2. It's added only for a
   real shortfall, and only on a day where the push chain is allowed.
4. **Order within a day.** The day's main group goes first, then bigger before smaller. Isolation
   for a region comes after every compound that day that has the region as a helper, so triceps come
   after the bench press and biceps after rows. Heavy legs first leaves less in the tank, so a hard
   standing overhead press (`overhead-press`) never comes directly after a hard squat or deadlift.
   Another exercise goes between them, or a seated or machine sibling (families above) is used when
   the user has done one.
5. **No overlap, no limit.** Legs and shoulders is a good, common pairing. The shoulders come in
   fresh, because leg work doesn't use them. A shoulder press on legs day is fine as long as it's
   `PAIR_REST_DAYS` from the chest-pressing day. The only cost is the energy the legs use, and
   rule 4 handles that.

**Where it applies.**

- **Plan mode (phase 5):** split templates, fill and workout time all use it, as described there.
  This is the only place it reorders or moves anything.
- **History mode:** the rotation's next workout keeps its type, its exercises and the user's order.
  Rules 1, 2 and 4 show only as a line on the next-workout card with their reason ("Biceps worked
  hard as a helper yesterday", "Triceps before the bench press: the press may come out weaker"),
  and the card can be dismissed for that workout. What Focus adds already waits on `REST_DAYS` (focus.ts:70).
  That check now also reads `chainLoad()`, so Focus doesn't bring biceps in the day after a heavy back
  day. This changes what gets added, not the order. `partnerMuscles()` (src/lib/coach/next.ts:365)
  stays habit-based ("shoulders with legs"), and pairing never makes or removes a partner.
- i18n: reasons and hint lines in src/lib/i18n/messages/coach.ts.

**Tests (pairing.test.ts):** 6 sets of rows yesterday gives biceps `'recovering'` today, and the same
day doesn't. Bench yesterday gives a shoulder press `'recovering'`. Squat with deadlift on one plan
day is refused when a split allows otherwise. A heavy-lower-back day before legs is avoided. Front-delt
isolation is left out while chest pressing meets its range. Order puts triceps after the bench and
never an overhead press straight after a hard squat. Legs and shoulders share a day freely when chest
pressing was 2 or more days earlier. History mode keeps the rotation's order and only adds the hint.
groups.test.ts checks that every region in `CHAINS` and `ANY_DAY_REGIONS` exists.

**Built (3.4).** Where the code settles what's above:

- Rule 1 watches `PAIRED_REGIONS`: the push and pull chains less `ANY_DAY_REGIONS` (chest, front delts,
  triceps, lats, upper back, biceps). `chainLoad()` reads the days 1 to `PAIR_REST_DAYS - 1` before
  today, so with 2 only yesterday. One `'recovering'` reason a region, in that order, naming at most two
  of the earlier day's exercises (`from`, the most first), and an exercise only once.
- The lower back is read by stress, not by rule 1: `isSpineLift()` is `lowerBack: 'high'` stress on an
  exercise that works the region (so not the dragon flag). `'spineStack'` is more than
  `MAX_SPINE_LIFTS` in today's plan. History mode can't know which day comes tomorrow, so "no heavy
  lower-back work the day before legs" is read from today's side: `'spineAfter'` when today has a spine
  lift and one was done under `PAIR_REST_DAYS` ago. A leg day with only a leg press gets nothing.
- Rule 4 in a day (`dayIssues()`): `'isolationFirst'` when an isolation exercise comes before a compound
  that has one of its main regions at 0.5, so a leg extension before squats (quads at 1) is fine.
  `'pressAfterSquat'` when a hard compound shoulders exercise comes straight after a hard compound with
  a leg region at 1 and high knee or lower-back stress.
- `planNextType()` returns `pairing` (absent when empty, and without a date); the card shows each as a
  note line. There's no separate dismiss: like the other notes, they go when the plan changes.
- Focus (`recovering` in `FocusPlan`): no new exercise and no set more for a region in
  `recoveringRegions()` unless today's type trains it as a chest, back or legs muscle (tier 1).
- For the planner: `orderForDay()` puts each isolation after the compounds it helps and puts something
  between a hard squat and a hard overhead press, otherwise keeping the order. Rule 3's front-delt
  isolation, refusing a split, and moving work between slots are phase 5's, with their tests. The region
  check lives in pairing.test.ts.

---

## Phase 4. Week screen, the two modes and the calendar week

### Settings (no schema version)

Two new fields. The plan's settings sit in one object of their own, so switching to History and
back never loses them, and nothing in History mode reads or clears them.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `planMode` | `'history' \| 'plan'` | from `regionGoals`, see below | Which coach builds the next workout |
| `plan` | `PlanSettings` | `DEFAULT_PLAN` | The plan's settings, kept across mode switches |

```ts
type PlanSplit = 'auto' | 'fullBody' | 'pushPullLegs';

interface PlanSettings {
  /** Days a week the user is willing to go; 0 = from history. Never above 6. */
  days: { min: number; max: number; more: boolean };
  /** A fixed number of workouts a week; none = the range above, which stays stored. */
  pinned?: number;
  /** The longest a workout may be, in minutes: 30–150 in steps of 15. */
  maxMinutes: number;
  /** Only read for 3 slots. */
  split: PlanSplit;
  /** Items the user locked: they stay in their slot every week until unlocked. */
  locks: { slot: string; exerciseId: string }[];
}

const DEFAULT_PLAN: PlanSettings = {
  days: { min: 0, max: 0, more: false },
  maxMinutes: 60,
  split: 'auto',
  locks: [],
};
```

`normalizeSettings()` (src/lib/settings.svelte.ts) gets `normalizePlan()`, because its merge is
shallow (`{ ...defaultSettings, ...saved }`): a stored `plan` would replace the default
object whole, so a plan saved by an older build without, say, `split` would come back
without it. `normalizePlan()` merges the saved object over `DEFAULT_PLAN` field by field:

- `days.min`/`days.max` whole, 0–6, `max >= min`, else the default range; `more` `isTrue`.
- `pinned` whole 1–6, else dropped (back to the range).
- `maxMinutes` a number, clamped to 30–150 and rounded to the nearest 15; anything else 60.
- `split` a known value, else the default.
- `locks` keep items with a slot letter (one capital, A–Z) and a non-empty text id; anything else in
  `locks`, or `locks` that isn't a list, is dropped.
- Unknown fields inside `plan` stay, as they do on the row.

`saveSettings()` writes only the fields that changed, and `plan` counts as one field, so
a change writes the whole normalized object: no half-written plan. Two tabs editing the plan at once
keep the later one, as with `regionGoals` today.

With `days` at 0, `min = max = weeklyFrequency()` (src/lib/coach/frequency.ts), at most 6. In Plan
mode `perWeek` for pace and breaks is the chosen slot count (`pinned` when set);
`workoutsPerWeek` keeps its meaning (0–7) in History mode.

### Mode default and compatibility

- `defaultMode(regionGoals)`: `'plan'` when any value is `'focus'`, else `'history'`.
- A settings row with no `planMode` (every row saved before this update, and every older backup)
  gets `defaultMode()` of its own stored `regionGoals`. Loading only reads: nothing is written at
  startup, so a failed write can't stop the app opening. The first `saveSettings()` writes the whole
  normalized row, with the mode derived from the goals the row had before that change, so the mode
  is fixed by what the user had before changing anything; adding or removing a Focus goal later
  never flips the mode by itself. A
  backup restored without `planMode` gets the same derivation from the backup's goals. A device
  with no row starts in History mode, as a new user has no goals.
- A stored `planMode` is never re-derived; an unknown value reads as `defaultMode()` and stays in the
  row as it is, for the newer build that wrote it. `defaultMode()` lives in
  src/lib/settings.svelte.ts, read by `normalizeSettings()`.
- A row with no `plan` gets `DEFAULT_PLAN`; every field in it has a default, so older builds' rows
  and backups read in full, and a newer field added to `plan` later only needs a default here.
- No existing value changes meaning. `regionGoals` keeps its meaning in both modes: `'focus'` still
  means "the coach adds work for this region until it reaches `regionRange(region, 'focus')` each
  week"; `'maintain'` and `'ignore'` act as now. That's why the default follows the goals: a user
  who set a Focus goal before the update expects the coach to add work for it. In History mode
  Focus is frozen, so that goal would shrink to a hint, which is a change of meaning (CLAUDE.md:
  "never change the meaning of an existing value"). Starting those users in Plan mode keeps the
  goal doing what it did: the planner fills towards the same ranges, through the same
  `regionRange()`. Users with no Focus goal start in History mode, which is today's coach unchanged
  apart from the calendar week below. What does change for a Focus user is which coach picks the
  week's workouts; stored history, goals and exercise settings are untouched, and Настройка плана
  switches back to History at any time with nothing lost.
- History mode with a Focus goal the user sets later: the Progress goal picker says in one line that
  Focus on chest, back or legs works in Plan mode, with a link to Настройка плана. It never switches
  by itself. As built, the line shows for every Focus region outside `SMALL` (delts and glutes too),
  since those are what History mode freezes. It stands in for the Focus hint (which would promise an
  exercise), with a «Перейти на «План недели»» button that switches in place and a link to Настройка
  плана: a goal set while the stored mode is History (any row saved before its first Focus goal) would
  otherwise do nothing. A small muscle on Focus in History mode gets a hint that promises a set only.
- `'rare'` (Редко) is a goal added later, for a muscle trained now and then on purpose (calves every
  month or two, say). Older saved settings never contain it, so nothing changes meaning. An older
  cached build reading it drops it as an unknown value (`normalizeRegionGoals()` keeps only goals it
  knows), so there the region reads as having no goal, and nothing else in the row is lost (tested
  in src/lib/settings.test.ts). The body map shows it neutral with its label («Редко»), never
  «Меньше»; the Week screen shows its sets with the label instead of a range; the goal pickers (Progress,
  the trim sheet on Сколько ходить) and Настройка плана's summary list it.

### Mode gating

- History: `planNextType()` runs as now with the Focus goals narrowed to regions of small muscles
  (`SMALL` in src/lib/coach/budget.ts); Maintain and Ignore goals pass through unchanged.
  `applyFocus()` allows extra sets only, no picks.
- Both: `coachGoals()` drops a `'rare'` goal, so the rotation and Focus read the region as having no
  goal. Rare is the planner's alone (Step 3, 4b).
- Plan: the next workout comes from the planner (phase 5); `applyFocus()` doesn't run.
- Both: limitations, gym availability, avoided and Sometimes rules, progression, set counts and
  their hints (phase 3, "Sets per exercise").
- Pairing (phase 3, "Which muscles share a day"): Plan mode builds and orders by it. History mode
  only shows its reasons on the card, and Focus's additions wait on `chainLoad()`.

The gate is `coachGoals(mode, goals)` in src/lib/coach/mode.ts: the goals `planNextType()` reads and
whether Focus may pick (`FocusPlan.picks`, threaded through `planNextType()`'s last argument; false
means `applyFocus()` adds extra sets only). In Plan mode it drops the Focus goals, so `applyFocus()`
has nothing to add until the planner replaces the rotation there. It's switched off per mode by
`MODE_GATING`. In step 4.1 it was `{ history: false, plan: false }`: both modes ran today's coach,
Focus and all, because there was no way to switch modes and no planner, so freezing Focus would have
left a goal doing nothing. Step 4.3 turned History's gate on (`{ history: true, plan: false }`) with the
mode chip and the goal picker's line. Plan mode's (`applyFocus()` not running) waited for the planner:
step 5.4 turned it on (`{ history: true, plan: true }`), so Focus applies to History mode only, frozen
as above, and in Plan mode the next workout is the week plan's next slot. The rotation still runs in
Plan mode for the Week screen's reading only, with no Focus goals and no picks. Plan mode's `perWeek` from the slot
count and `days` 0 from `weeklyFrequency()` are read by the planner, so they come with phase 5.

### One week for the whole app

A week is Monday to Sunday (`weekStart()` in src/lib/coach/summary.ts:73), one definition for the
Week screen, the planner, `weekProgress()`/`weeklyFrequency()` (already calendar weeks) and now
also the rotation's muscle budgets and Focus's share, which today count back 7 days on purpose
(src/lib/coach/budget.ts:33–37). Nothing is stored by week except `planWeeks` (phase 5), so this is
a change of calculation only, with no migration. It changes History-mode plans for every user a
little, since `muscleBudgets()` runs for everyone.

What changes:

- **src/lib/coach/budget.ts, `muscleBudgets()`.** Weeks are indexed by `weeksBack(workout.date, today)`
  (src/lib/coach/summary.ts, from `weekStart()`) rather than `floor(daysAgo / 7)`. `done` is this week, Monday to today; `usual` is the median of
  the last `TRAINED_WEEKS` calendar weeks with workouts, this week left out. The comment at lines
  33–37 is rewritten to say why.
- **src/lib/coach/focus.ts.** `weekSets()` counts Monday to today. `focusWeek()`: `given` is this
  week, `earlier` the calendar week before, `usualWeek` the median of the last `USUAL_WEEKS`
  calendar weeks with workouts, this week left out; "new to its type" reads the
  `USUAL_FOR_TYPE_WEEKS` calendar weeks before the counted week. `byDaysAgo` and `roomLater()` go:
  everything given this week counts until Sunday, so a later day this week has the share minus
  all of it, and a day next week starts with a fresh share, so nothing is kept for it.
  `daysToOwnDay()` becomes `ownDayThisWeek()`: work is kept for the muscle's own day only when that
  day is at most `daysLeftInWeek(today)` days on (before next Monday); `upcoming` itself is passed
  whole. With `upcoming` known and the day next week, nothing is kept for the muscle first in line.
  `waiting()` reads "got nothing from Focus this week"; `FOCUS_HISTORY_DAYS` becomes the days from
  the Monday `1 + USUAL_FOR_TYPE_WEEKS` weeks before this week's, as `focusHistoryDays(today)`, used
  in `workoutTypes()` (src/lib/coach/next.ts).
- **Order within a tier.** Early in a calendar week every muscle reads as short, and the one whose own
  exercise is in today's plan reads as least short, so a small muscle trained later in the week took
  the share first and the weekly totals moved (the small-muscle simulation lost a set of side delts).
  `FocusPlan.laterThisWeek`: the region sets of the last workout of each type still expected this
  week (next.ts). Only `byPriority` reads it, as "furthest short by Sunday"; whether a muscle is short,
  and every limit, still go by this week so far.
- **Kept in days, not weeks**, because they're about recovery or recency, not "the week": `REST_DAYS`
  and `lastMainWork()` (light work on another day), the pairing rest (`recoveringRegions()`), the day
  before a muscle's own day, `BREAKS`, Sometimes' 21 days, the rotation's `waited()` and its usual gap
  per type (`expectedGapDays()`), and the body map's weekly average (`bodyLoad()` in balance.ts), which
  averages whole 7-day blocks back from today so its latest week is never a partial one, and
  `keptTrainingUntil()`, a rate per 7 days.
- **CLAUDE.md**'s Focus section says "7 days" throughout; it's reworded with the code.

Edge effects and how they're handled:

- **Start of the week.** On Monday `done`, `weekSets()` and `given` are empty, so the budgets allow
  everything and every big Focus muscle is waiting its turn. The tie between waiting muscles goes by
  `earlier` (last week), least first, so the order still rotates. A share that resets on Monday could
  let a Sunday and a Monday workout both use a full share; the per-workout limits stay (four sets
  more a workout, the type's usual length plus 15 minutes), so the most that adds is one workout's
  Focus work, and recovery below keeps it off the same muscle.
- **Two days running across Monday.** The reason for rolling days was abs on Sunday and again on
  Monday. That moves into recovery: `fitWeek()` doesn't borrow a small muscle into a workout the day
  after it was last trained (by date, a day's rest), and light work on another day
  keeps `REST_DAYS` from the muscle's last main work. `MuscleBudget.sinceLast` carries the days since
  the muscle's last work, and `BORROW_REST_DAYS` is 2. A Maintain region whose range was met on Sunday
  gets its fillers back on Monday, as a new week's range starts; its main lifts follow recovery.
- **A workout on Sunday night.** A workout belongs to the week of its stored `date`, the local day it
  started (src/lib/dates.ts), so a session that runs past midnight stays in Sunday's week whole, and
  a workout started after midnight is Monday's. Nothing is split by the time of a set.
- **A week with no workouts** stays out of every median, as today, so a holiday doesn't lower the
  usual week.

Tests that change (their wording and what they check):

- src/lib/coach/budget.test.ts:147 "counts the last 7 days across a Monday" is turned round: a
  Sunday workout no longer counts on Monday, and a new case checks that the small muscle isn't
  borrowed the day after. :195 "median of the trained weeks, without the last 7 days" reads "without
  this week". The `weeks()` helper (:43, "week 0 is the last 7 days") builds calendar weeks.
- src/lib/coach/focus.test.ts:53 "counts the last 7 days and nothing else" becomes Monday to today;
  :580–620 (`byDaysAgo`, kept share) become "kept only for an own day this week, a fresh share next
  week"; :794 "same type twice in 7 days" and :1201 read "in one week"; :925 "got nothing … over
  the last 7 days" reads "this week", with the tie broken by last week.
- src/lib/coach/focusSimulation.test.ts:60, :97, :224: the share per calendar week, and a new case
  that each Monday starts at nothing given and a week's additions stay within its share. Weekly
  totals per Focus muscle against the rolling 7 days (sets a week, before → after): chest 12 → 13,
  quads 12 → 13, quads+hamstrings 11/4 unchanged, calves+side delts+biceps 6/9/9 → 7/9/9, five
  muscles chest 12, side delts 6 → 7, biceps 7, quads 9 → 8, hamstrings 3 → 4; no goals unchanged.
- `TODAY = '2026-03-02'` in budget.test.ts:29, focus.test.ts:21, avoid.test.ts:15 and
  sometimes.test.ts:15 is a Monday, so under calendar weeks "this week" would be today alone and
  fixtures built as "n days ago" would fall into last week. As built: budget.test.ts builds its weeks
  from `weekStart()` and runs on a Wednesday and a Sunday, with Monday cases of its own; focus, avoid
  and sometimes move `TODAY` to a Sunday, where Monday to today is the same 7 days as counting back, so
  "n days ago" keeps its meaning, and the window cases (weekSets, focusWeek, own day this week or next,
  the beginner rotation, Sometimes on Monday) set Monday, Wednesday, Friday or Sunday explicitly. Two
  combined-day cases in rotationKeys.test.ts move to a Sunday the same way.
- New: a Sunday-night workout counts in its own week; a Monday after a full Sunday starts empty.

### Week screen (Неделя), route `/week`

Reached from a week line on Today's card (it already shows `weekProgress()`). Today stays the start
tab: the active workout, the next-workout card, limitation cards, the pain hint and the recent list
stay there as they were, and the Week screen is a page of its own (src/routes/Week.svelte, data from
`loadWeek()` in data.ts and the pure `weekStrip()`/`regionWeek()` in src/lib/coach/week.ts).

- Mode chip ("History" / "Plan"): shows the current mode and opens Настройка плана. It's the only
  place the mode is shown. The derived mode comes with no notice.
- Mon–Sun strip (`weekStart()` in src/lib/coach/summary.ts): days trained, today; "N of X this week"
  from `weekProgress()`.
- The next-workout card as on Today (or the open workout to resume), its week line not a link there.
- History mode: the rotation's next types for the rest of the week (`upcomingKeys()`, as
  `PlannedType.aheadThisWeek`: those due before next Monday).
  Plan mode: slots A, B, C… done / next / left, with "reserve" on reserve slots (phase 5). Until the
  planner, Plan mode shows the same as History mode with one line saying the week plan isn't built
  yet; no slots are shown.
- Sets this week per region against the range (`regionRange()`), ignored regions left out, Focus first,
  paused regions grey ("paused", never short); in History mode a soft line for each Focus region that's
  short ("Back: 4 sets short this week").
- Links to Настройка плана, the gym, and, in Plan mode, План недели (phase 5). Limitations stay on
  Today.

### Plan setup (Настройка плана), route `/plan-setup`

Mode switch with one line on each mode (the plan's settings below stay filled in either mode);
days: a range (two steppers, at most 6, and "more if needed") or "a fixed number a week" (one
stepper, 1–6), the range kept for when the user goes back to it; longest workout, 30–150 min in
steps of 15; region
goals (the same `settings.regionGoals` the Progress picker edits); split for 3 slots; gym. Changing
a value redraws Сколько ходить. Seven days a week isn't offered: at least one rest day.

As built in 4.3 (src/routes/PlanSetup.svelte): the mode with a line on each, and in Plan mode a line
that until the week plan is ready the rotation and Focus run as before; days as «Диапазон» (two
steppers 1–6; with `days` at 0 they show the usual week and say so, and «По истории» sets 0 again) or
«Ровно» (`pinned`, 1–6); «Больше, если нужно для целей» under the range; longest workout as a
stepper; region goals read-only, grouped by goal, paused ones marked, with «Изменить» opening
Progress. Every change saves `normalizePlan()` of the whole object. Split, gym and Сколько ходить
come with the planner (phase 5), which is the first to read them.

### Tests

- settings tests: v1/v2 settings rows with a Focus goal read `planMode: 'plan'`, without one
  `'history'`, loading writes nothing, and the first save stores the derived value; a stored `planMode` is never
  re-derived; adding a Focus goal later doesn't flip it; a row without `plan` reads `DEFAULT_PLAN`;
  a partial `plan` keeps its fields and fills the rest; `maxMinutes` 20 → 30, 160 → 150, 70 → 75;
  `days.max` 7 → default; `pinned` 7 → dropped; switching modes leaves `plan` as it was; unknown
  fields stay.
- migration.test.ts: "reads v1 settings with no plan fields" (same pattern as region goals), and an
  old backup with a Focus goal restores in Plan mode.
- next/focus tests: History mode adds no Focus picks and only small-muscle extra sets; Maintain
  still drops fillers in History mode; the calendar-week cases above.
  As built: src/lib/coach/mode.test.ts ("the rotation in each mode"); the Focus cases that load the
  next workout from the database set `planMode: 'plan'`, as a user with Focus goals has.
- week.test.ts: the strip runs Monday to Sunday with days trained and today; sets per region against
  the range, ignored left out, paused never short.
- i18n area: new src/lib/i18n/messages/week.ts for Неделя, Настройка плана, Сколько ходить and
  План недели; registered in src/lib/i18n/messages.ts.

---

## Phase 5. The planner

### What the user gets

- Сколько ходить (How often): with a range, options for each day count in it, e.g. (invented)
  "2 × 75 min: every muscle once", "3 × 55 min: back and legs twice (recommended)",
  "4 × 40 min: every big muscle twice". Each says what it covers, what stays short and how long its
  workouts are, never past the longest workout the user set. With a pinned count ("3 a week") the
  options are lengths at that count (e.g. 60 / 75 / 90 min), each with what it covers, up to the
  length the goals need or the longest workout, whichever is shorter.
  When the goals need more, it says so plainly ("Your goals need 3 workouts of 95 min; your longest
  is 75") and offers more days, longer workouts or trimming a goal. The user picks; the app never
  trims a goal, adds a day or raises the limit by itself.
- План недели (Week plan): slots A, B, C, each with its exercises and sets, each item with its
  reason. Lock (every week until unlocked), swap and remove (this week) per item; the plan rebuilds
  around the choices.
- Today in Plan mode: the next slot, with the same card and logger as now.

### Stored vs calculated

Stored (version 5):

```ts
interface PlanWeek {
  /** Monday of the week, local date: the key. */
  week: string;
  /** The option the user picked; none = the recommended one. */
  slots?: number;
  /** With a pinned count, the length picked (options are lengths there); none = the recommended one. */
  minutes?: number;
  edits: PlanEdit[];
}
type PlanEdit =
  | { kind: 'remove'; slot: string; exerciseId: string }
  | { kind: 'swap'; slot: string; exerciseId: string; with: string }
  | { kind: 'add'; slot: string; exerciseId: string };
```

- Locks aren't week edits: they live in `settings.plan.locks` (phase 4), so they last from week to
  week and survive a switch to History mode and back. A week's own edits stay in `planWeeks`, which
  no mode switch touches either.
- `this.version(5).stores({ planWeeks: 'week' })`, no upgrade step. `Workout.slot?: string`
  records which slot a workout was started from (a fact). `USER_TABLES` gains `'planWeeks'`.
- `normalizeTables()`: rows need `isDay(week)`; one under another day moves to its Monday unless the
  week has a row there already; one row a week; `slots` whole 1–6 or dropped; `minutes` (an option's
  longest workout, which can be under 30) whole 1–150 or dropped; `edits` keep only items with a known kind, a slot letter
  (one capital, A–Z) and non-empty text ids (`with` too for a swap). Unknown fields stay.
  `Workout.slot` text or dropped.
- `importHistory()`: adds weeks not stored; an existing week stays as it is.
- Saving (src/lib/db/repo.ts): `choosePlanOption()`, `addPlanEdit()` (the same edit again replaces
  the earlier one; removing an item the user added takes the add back, adding back a removed item
  takes the remove back, and removing or swapping an item swapped in changes that swap), `removePlanEdit()`,
  `loadPlanWeek()` (no row reads as no choices). `createFromPlan()` stores `WorkoutPlan.slot` on the
  workout; a workout started by hand or repeated has none.
- Calculated every time: targets, options, slots, exercises, sets, weights, reasons. A week's plan
  is rebuilt from the same inputs plus its edits, so changing the rules needs no migration.

### Inputs

`planWeek(input): PlannedWeek` in src/lib/coach/planner.ts (new), pure. The caller works out
everything that needs the database; the planner only reads it:

- `goals` (`settings.regionGoals`), `limits` (`limitState()`), `gear` (`gymGear()` at the current
  gym), `avoid`, `sometimes` (marked, due and last done, from `sometimesState()`), `capped`
  (exercises at their machine's cap with no other machine of theirs with room at this gym),
  `lastSetDrop` (from `readSignals()`), `settings` (per exercise: `workSets`, `goal`).
- History as `RotationWorkout[]` plus `sessions` per exercise (for known weights and sets).
- `days` (`plan.days`, with `pinned` when set; a range of 0–0 is resolved from history by the
  caller), `maxMinutes` (`plan.maxMinutes`, 30–150), `split`, `locks` (`plan.locks`),
  `minutesPerSet` (`planMinutesPerSet()`: `minutesPerSet()` from focus.ts over workouts that look
  timed for real, 15–180 min with at least 6 work sets; 3 with fewer than 5 of them; always within
  2–4.5 min a set, since imported times are often missing or wrong), `usualPoints` (`usualPoints()`: median difficulty points of the last 12
  workouts; 12 with no history).
- `week`: this week's done work by region (`weekSets()`). Through the week (step 5) the plan is built
  with none: from what was known on Monday, so its slots don't shift as the week goes.
- `edits`: this week's `PlanWeek.edits`.

### Step 1. Weekly sets per region

For each region: `need = regionRange(region, goal).low`, `cap = .high` (`weeklyTargets()`). A
Focus goal's low is already 1.5 × the usual low and a Maintain goal's a third of it, so Focus plans
more and Maintain less. A region with goal `'ignore'` or `'rare'`, or paused, gets `need = 0`. Paused here is
phase 1's `regions` and also any region whose every exercise is kept out by a limitation (paused,
waiting, or medium stress a pause doesn't offer), since the planner never brings those in. Work already done this week counts by region
weight and comes off `need`. Example (invented): chest focus `low 12`, lats normal `8`,
biceps maintain `2`. A slot's share of a region is `need / slots training it`, up to
`SESSION_REGION_SETS.high`, and an exercise's sets come from it through `derivedSets()` (phase 3).

### Step 2. Split by slot count

The table is the usual split for each count (`splitFor()`). The planner doesn't take it blindly: for
each count it fills every candidate and keeps the best. Candidates are the usual split, the others
in `fixedSplits()` (2: upper / lower; 3: full body ×3, push / pull / legs, upper / lower / full;
4: push / pull / legs / full, dropped since full body would follow push across the week's end; 5: push / pull / legs / upper / lower; 6: upper / lower ×3) and the
user's own split (`ownSplit()`): their regular rotation types of the last 8 weeks (done at least
twice), in the order last done, repeated to fill the days, each a template of its groups with their
chain partners. It's left out when they have more types than days, fewer than two, or two
neighbouring days would lead on the same chain, the last and the first included from 4 slots. With 3 slots a `split` other than 'auto' is the only
candidate. Every day must be worth the trip (the owner's rule: never a trip to the gym for one
exercise), read as a limitation's light day is (`worthTheTrip()`: `MIN_LIGHT_EXERCISES` exercises and
`LIGHT_DAY_SHARE` of a normal day's sets on what the day is for). A split with a core day that isn't
is rejected; when no split for a count passes, that count isn't offered and the best of fewer days
that passes stands in (`bestOption()`); when no count passes at all (days the user's usual difficulty
holds to two exercises), the count asked for stays with its light days costed, never one light day; with no time limit a fill that leaves a day light is tried again within
the longest workout, which spreads the work. A normal day is `PlannedWeek.daySets`
(`usualDaySets()`): the median work sets of the user's own last 12 workouts, those not started from a
plan slot (`fromPlan`), else 15, so the plan's longer workouts never raise the bar week by week. The
best of the splits that pass has the lowest cost: sets short weighted by goal (Focus 2, normal 1,
Maintain 0.5) plus `LIGHT_DAY_COST` (8) for a day the user's own removals made light, which stays
with its note. On equal cost, the split most like the user's own types wins, then the usual
one. So with chest and delts paused, a push day of two pushdowns doesn't win.

| Slots | Split | Slot templates (regions each may train at weight 1) |
|---|---|---|
| 1 | Full body | all |
| 2 | Full body A / B | all, with A and B leading on different main lifts |
| 3 | Full body ×3, or push / pull / legs | `plan.split`; `'auto'` picks push/pull/legs when the user's rotation already has those types, else full body |
| 4 | Upper / lower ×2 | upper: chest, delts, back, arms; lower: quads, hamstrings, glutes, calves, lower back |
| 5 | Upper / lower / push / pull / legs | upper and lower as for 4; push: chest, front and side delts, triceps; pull: back, rear delts, biceps; legs: as lower |
| 6 | Push / pull / legs ×2 | as for 3, each type twice, the second round leading on different main lifts where the user has done them |

Main lifts per slot (`TEMPLATES` in planner.ts): full body leads on chest, lats and quads; upper on
chest, lats and front delts; lower and legs on quads and hamstrings; push on chest and front delts;
pull on lats and upper back. The lower back is trained in lower and legs slots only.

Seven isn't offered: at most 6 slots, so the week keeps at least one rest day. `plan.days.max`,
`plan.pinned` and `PlanWeek.slots` all stop at 6, and "more if needed" never goes past it. With 5 the
order is upper, lower, push, pull, legs, so a group's main lifts sit at least two slots apart (chest A and C, back A and D, legs B and E).

`ANY_DAY_REGIONS` (side and rear delts, calves, abs and forearms; phase 3) may join any slot. The
templates follow the chains in phase 3. Push holds chest, front delts and triceps, and pull holds
back, biceps and rear delts. Upper slots carry both chains, so they never sit next to a push or pull
slot when the order allows. The slot just before a legs or lower slot gets no
`lowerBack: 'high'` lift (full-body slots don't count as legs here, or no full-body week could have one). In push / pull / legs (3, 5 and 6 slots) that's the pull slot, which picks
a chest-supported row or a pulldown over a bent row. Legs can take shoulders as a partner (rule 5),
and that pressing counts against the push chain's rest. The `days.min` slots that matter most for
the goals are core (with a pinned count, all of them): each slot scores the goal-weighted need of the
regions it's for, each region shared by the slots that train it. The rest, up to the option's count,
are reserve: they only top up. A reserve day must be worth the trip too: one that isn't is dropped
and the week filled again without it, so its work goes into the other days within `maxMinutes`, and
what doesn't fit is listed as `notPlaced`. That option then has fewer days, and a count that folds
into a smaller one is shown once. "More days" counts every one of its days as core.

### Step 3. Fill (greedy, per option)

Per slot limits: `maxSets = floor(maxMinutes / minutesPerSet)`; at most 6 exercises; difficulty points
at most `usualPoints + 1` (as Focus), where light isolation mainly for small muscles
(`smallIsolation()`: every main region in `SMALL_REGIONS`, the `SMALL` muscles plus side and rear delts)
counts no points (`cappedPoints()`): it costs a workout time, not effort, so only `maxSets` and the
exercise count hold it. A calf raise then fits a week whose days already sit at the usual difficulty.
Medium and hard work keeps the cap, and Replace's "harder than the day allows" reads it the same way. Per region, at most `SESSION_REGION_SETS.high` (8) weighted
sets in one slot, a starting value from phase 3: past that, more in one session adds little. At most
`MAX_SPINE_LIFTS` high-lower-back lifts.

1. **Main lifts.** For each slot, one compound per big region its template leads on (chest, back,
   legs groups; delts in upper/push), in core slots first. A region with under a set still to plan
   gets no lift of its own: front delts after the chest presses, say. The planner never brings in a
   hard exercise the user has never done. Pick order for an exercise: the user's own lead whose turn
   it is (step 6), then done before (known weights), at this gym, `'yes'` before `'maybe'`; not
   avoided, not paused, not Sometimes resting; a different family member from the other slots' lift
   for the same region where the user has done one. Sets are counted in phase 3's order: `workSets`, then `usualWorkSets()`, then
   `derivedSets()`.
2. **Deficits.** Repeat: take the region with the biggest remaining `need`, Focus regions first,
   then normal, then maintain; within a tier the furthest short. Find a slot, core before reserve, then
   one with nothing mainly for the region yet (so the work spreads over the week), then the one with
   the fewest sets (so the workouts come out about as long as each other, and a small muscle's top-up
   goes to the day with the most time to spare: the 60-minute day of a 90 / 90 / 60 week), that trains it, has room in sets, exercises, points and the region's per-slot cap, and
   respects recovery and pairing (below). Add an isolation exercise mainly for it, using the same
   pick order and light before medium, the least recently done first (step 6), with `derivedSets()` sets. With 6 exercises already, add a set
   more on an exercise mainly for it instead. When no slot has room in sets for `MIN_EXERCISE_SETS`,
   a slot's fillers give up sets past what every region they train still needs, down to
   `MIN_EXERCISE_SETS`, the most spare first, so a usual count of 4 wrist curls for a need of 2
   doesn't leave a Maintain region with nothing (their count then reads as worked out from the
   week). Never a main lift, the user's own count, a set more, Sometimes or what the user chose. That's at most `MAX_WORK_SETS` work sets an exercise,
   never on a hard or careful exercise, and never where `'lastSetDrop'` holds or the region is high
   in its range. Its sets come off `need` for every region they hit, by weight. Front-delt isolation is
   added only when chest pressing leaves a real shortfall (phase 3, rule 3).
3. **Stop** when every `need` is met or nothing fits. What's left is the option's shortfall; under a
   set (what helpers' half sets leave over) isn't short.
4. **Sometimes.** A due Sometimes exercise (src/lib/coach/sometimes.ts) goes into the first slot whose
   template trains its muscle, in place of a filler mainly for one of its regions, else the last
   filler of its group, else on top when there's room; one a week.
4b. **Rare.** A region on goal `'rare'` (Редко) has no weekly need (Step 1 reads it as none) and is
   never short. Once nothing mainly for it has been done in `RARE_DAYS` (35), this week included,
   `placeRare()` brings in one exercise for it, by the deficit pick order, into the slot that trains
   it with the most time to spare, within `maxMinutes` and the slot's other limits (pairing, the
   exercise count, points as above). With no such room it waits: it never lengthens a workout, drops
   an exercise or adds a day. Its sets don't count towards `minutesNeeded`. Reason `'rare'`. A reserve
   slot keeps it through the week while the region still has no work (`weekState()`), but it never
   makes a reserve day worth the trip by itself.
5. **Headroom.** For an exercise with goal `'progress'` at its machine's cap, the planner picks a
   machine or family sibling with headroom when the gym has one, ahead of the fixed cap order
   (phase 2), so the exercise keeps getting heavier. Its single-limb version is the same machine
   with the same cap, so it never takes its place.
6. **Edits** apply on top: a lock (`plan.locks`) is placed first and never moved (5.1; a lock a
   limitation, the gym or `avoid` now keeps out is listed in the slot's `held` with why); a removed one is left
   out of that slot for the week, the fill working around it (a removed lock too, that week only); a
   swap takes the item's place with the same sets and set source, after the fill (`applySwaps()`); an
   add counts like a locked one, placed with the locks. A choice that no longer fits (the exercise got
   paused, or the swapped item isn't in the slot any more) is listed in `held` with why. Sometimes never
   takes the place of a locked, added or swapped item (`USERS`).

Order in a slot follows phase 3, rule 4. The slot's main group goes first, then compounds before
isolation, with a helper's isolation after every compound it helps. A hard standing overhead press
never comes straight after a hard squat or deadlift.

Recovery and pairing: slots have no weekdays, so at plan time a chain's heavy work doesn't go in two
neighbouring slots when the split allows (A and C, not A and B). The week repeats, so from 4 slots
(fewer rest days than workouts, so some fall on consecutive days) the last slot is next to the first:
push, pull, legs, push isn't an own split, and full body never sits next to push across the week's
end (`neighbours()`, `WRAP_SLOTS`). That covers a region trained mainly
and a region trained as a helper alike, so back in A and biceps isolation in B moves the curls to
A or C. At workout time, when the slot comes up, a region whose last main work (`lastMainWork()` in
src/lib/coach/focus.ts) or heavy helper work (`chainLoad()`, at least `HEAVY_HELPER_SETS`) was under
`PAIR_REST_DAYS` ago has its exercises moved. They go to the end, or to a later slot when one is left
this week. The same applies to a `lowerBack: 'high'` lift the day before a legs slot. The card says
why (`'recovering'`, `'spineAfter'`).

### Step 4. Options and labels

For each count `n` from `days.min` to `days.max` (plus `max + 1` when `more` and no count in the
range meets the goals, never past 6), or for `n = plan.pinned` alone when the count is pinned:

- Fill once with no time limit to get `minutesNeeded(n)` = the biggest slot's sets ×
  `minutesPerSet`, rounded up to 5. When it's within `maxMinutes`, that fill is the option and its
  workouts are that long: the planner lengthens each workout up to the longest the user set rather
  than leave a goal short. When it's over, fill again within `maxMinutes`; what that leaves short is
  the option's shortfall.
- Times each big group (chest, back, legs) is trained at weight 1, and the shortfall per region.
- Label, from the results only: "every muscle once" when each region with a need is trained once;
  "{groups} twice" for big groups trained twice (calves, abs and the other any-day regions don't
  make a group); "{regions} stay short" for any shortfall. Message keys in planner.ts, list joined
  with `Intl.ListFormat` through `locale()`.
- With a pinned count the options are lengths at that count: `LENGTH_OPTIONS` (3) of them,
  `LENGTH_STEP` (15) minutes apart, ending at the length the goals need, or `maxMinutes` when they
  need more (e.g. 60 / 75 / 90). Each has its region coverage.
- Recommended: the fewest slots with no shortfall within `maxMinutes`; if none, the one with the
  smallest shortfall; ties to fewer slots. With a pinned count: the shortest length with no
  shortfall, else the least short. Every option shows its length, `min(minutesNeeded,
  maxMinutes)`, and `minutesNeeded` when that's more.
- Doesn't fit: no option (or, pinned, the one option) meets the goals within the days and
  `maxMinutes`. It shows "needs N × M min" and up to three actions, offered only when they help:
  "More days" (raises `days.max`, or `pinned`, by the fewest days that fit, never past 6),
  "Longer workouts" (raises `plan.maxMinutes` to the shortest length, 15 minutes apart up to 150,
  that leaves the least short at the same count, offered whenever that's less short than now; when
  it still leaves regions short, the action names them: one slot's per-region cap can't be
  lengthened away) and "Trim goals" (opens the goals with the short regions first). "Needs" reads
  from the same: that count and length, else the days that fit within `maxMinutes`, so it never
  names a length the levers don't offer. Nothing changes until the user picks. When neither more
  days nor longer workouts help, only "Trim goals" is offered, with the regions that stay short.

### Step 5. Through the week

`weekState()` in src/lib/coach/weekPlan.ts (pure), read by `loadWeekPlan()` in src/lib/coach/data.ts.

- The week's plan is `planWeek()` from what was known on Monday: history before it, and the days
  from `weeklyFrequency()` of the weeks before when `plan.days` is 0–0. Limitations, the gym, settings,
  locks and the week's edits are read as they are today. So its slots stay put through the week.
- The option is the one stored in `PlanWeek` (`slots`, and `minutes` with a pinned count), else the
  recommended one (`chosenOption()`; a count whose stored length the rebuilt plan doesn't have takes
  the closest length).
- Matching: a workout started from a slot stores `slot` and is that slot. One done by hand (an empty
  start, another type, a repeat) is matched to the open slot it has most in common with: weighted sets
  per region, the lesser of the workout's and the slot's, core before reserve on a tie, then slot
  order. Nothing in common, or every slot done: it's extra.
- The next slot is the first core slot not done this week, in slot order, then reserve slots.
- A missed slot is no debt: when fewer days are left in the week than core slots to do (today counts
  unless a workout was done today), the last ones are missed, and the next slot takes their main lifts
  in place of its own isolation work, the last first, within its limits (exercises, sets for
  `maxMinutes`, points, the per-region cap, `MAX_SPINE_LIFTS`), with reason `'moved'`. A region the
  next slot already leads on gets no second lift, and a lift the user removed from it this week stays out. A lift that doesn't fit even then stays out. With no
  day left, nothing is next.
- Reserve slots refill from the week's actual shortfall: they keep only items for a region still short
  after what's done and the core slots still to come, as `'topUp'`. One with nothing left, or with no
  day left for it, is closed: doing more than planned closes the reserve early.
- At workout time the next slot puts last what's recovering: a region worked hard under
  `PAIR_REST_DAYS` ago (`chainLoad()`, at least `HEAVY_HELPER_SETS`) or whose last main work
  (`lastMainWork()`) was then, with reason `'recovering'`. A slot of nothing but such work keeps its
  order. It isn't moved to a later slot, and `'spineAfter'` stays a plan-time rule (`spineAllows()`).
- A new week starts clean from its own targets; nothing carries over.
- Each exercise's weights and sets come from `buildView()`/`suggestSets()` as now, so progression,
  breaks, careful holds and caps are the same in both modes (5.3 wires the card).
- `loadWeekPlan()` returns `{ planned, state, choices }` in Plan mode and null in History mode.
- As built in 5.4: `loadPlanNext(letter?)` (data.ts) is Plan mode's next workout: the week's next slot
  (`nextSlot()`), or an open slot the user tapped, with each exercise's sets from `slotExercises()` (the
  same as `loadSlotDraft()`), its planner reason, careful and "if available" marks, the slot's `held`
  lines, and the other open slots to switch to. Today's card and the Week screen show it with one Start,
  which stores the slot; «Или: …» lists the other open slots by letter and type. With nothing left to
  start the card says the week's plan is done (an extra workout still counts), or that there's nothing
  to plan. History mode's card is the rotation's, unchanged.

### Step 6. Variety, Replace by the week, and the rest of the week rebuilt (5.5)

Agreed after a review of the first weeks in Plan mode: the plan picked the most recently done
exercise every time, so its own workouts kept it on the same lifts week after week.

- **Variety, no fixed rule.** There's no "every N weeks" change. Main lifts take turns the way the
  user already takes them: for each region a slot leads on, `regionLeads()` reads the lead in each
  workout (the first compound mainly for it, oldest first, the last `LEAD_LOOKBACK` (10) that are still
  allowed), and `leadTurns()` gives the slots leading on it, in the week's order, `nextVariant()`'s
  pick (History mode's variant order in next.ts), each pick added before the next. Smith squat and
  plate-loaded leg press alternate for someone who alternates them; a lead the user mostly repeats
  stays; until a lead repeats, the step 3 order stands. Accessories go least recently done first
  within their difficulty (`byLeastRecent()`), among those done in the `ROTATE_DAYS` (56) before the
  week; anything left longer ago comes after them, latest first (an exercise dropped a year ago would
  come back cut for the break and leave the week short), and what this week's plan has in another slot
  last. Both only reorder what the fill tries, and a different pick can cost time, points or a
  per-slot cap, so `fillWeek()` also fills without turns (`variety: false`) and keeps the turns only
  when they leave the week no further short (goal-weighted) and no more days light. Avoided, kept out and resting Sometimes exercises never take a turn (Sometimes keeps its 21
  days); a long gap is the break rules' job (`BREAKS`, gap-relative), with no frequency rule. The week
  is still built from Monday's inputs, so it stays put through the week.
- **Replace ranked by the week.** In Plan mode, for an item of this week's plan (a workout started from
  its slot, or a swap on План недели), `loadReplacements()` reads `REPLACE_POOL` (12) of
  `replacementOptions()` and `rankForSlot()` keeps `REPLACE_SHOWN` (4): first the weighted sets each
  gives the item's regions the week asks for (`need > 0`), each up to what the item gave, at the item's
  sets; then whether the slot stays within `usualPoints + POINTS_ROOM` (`pointsRoomFor()`); then the
  incoming order (stand-ins, same muscle and region, same kind). Limitations and the gym already keep
  what they rule out off the list. Each option has a line (`ReplaceFit`, `planner.replace.*`): covers N
  sets for the item's main region, a region left at least a set short (the furthest, ties to what the
  item was more for), or harder than the day allows. History mode, and anything not in the plan, keep
  the plain order.
- **Work off the plan rebuilds the rest.** A workout matched by what it trained or past the plan, or one
  started from a slot with an exercise the slot didn't have (`offPlan()`), makes `weekState()` rebuild
  the core slots still to do (`replanSlots()`, with the planner input as `replan`): the same kinds and
  letters, the week's done work as `week`, this week's workouts added to the history (so turns go on
  from them, and a Sometimes exercise done this week isn't due again), `maxMinutes`, pairing between
  the open slots, the user's locks and this week's edits placed as ever, worth the trip against
  Monday's normal day. A missed slot's work is taken in by the rebuild rather than moved lifts. A
  workout started from a slot counts against the slot as it was started (`asStarted`): a lift moved in
  from a missed slot is the plan's, and a first time done as started counts at its `firstTimeOf`, so
  following a rebuilt week changes nothing more. A slot with a workout in progress (`inProgress`) is
  never rebuilt; its items count as to come. A
  rebuilt slot that isn't worth the trip is closed when the other slots take its work with no more
  short (goal-weighted); otherwise it stays, light, with «Легче обычного…» on План недели. What can't be
  met is `WeekState.short`: План недели and the card say the rest was rebuilt and what stays short by
  Sunday, never a silent trim. Reserve slots then top up as before. A week followed as planned keeps
  Monday's slots; without `replan` (the tests of 5.2) nothing is rebuilt.

### Reasons

Each item has `reason: { code, ...params }`, turned into text by `planner.reason.*` keys in
src/lib/i18n/messages/planner.ts. Step 5.1 gives `'mainLift' { region }`, `'focus' { region }`,
`'short' { region, sets }` ("back is 4 sets short this week"), `'topUp' { region }` (reserve),
`'headroom' { instead }`, `'sometimes' { last? }`, `'rare' { region }` and `'locked'`. Step 5.2 adds `'added'`,
`'swapped' { instead }` (the user's edits), `'moved' { region, from }` (a missed slot's main lift,
`from` its letter) and `'recovering' { region, days }` ("quads worked hard 1 day ago", plural keys).
`careful` (joint) and `maybe` are flags on the item, not reasons; the set source is `setSource`
(`planner.sets.*`: your choice / your usual / worked out from the week), and a set more is
`extraSets` with `extraFor`. There's no `'standIn'`: the planner picks from what's allowed rather
than replacing an exercise, and a lock or edit kept out is in `held` with why. `'spineAfter'` isn't a
reason: the slot before legs never gets such a lift at plan time. Slot states have keys too
(`planner.slot.done`, `.next`, `.missed`, `.closed`, `planner.week.extra`). Reasons describe the plan
and never promise a result.

### Modules that change

- src/lib/coach/data.ts: new `loadWeekPlan()` (5.2); `loadNextWorkout()` branches on `planMode` with
  the card (5.3/5.4).
- src/lib/coach/weekPlan.ts (new, 5.2): `weekState()`, `chosenOption()`.
- src/lib/db/repo.ts: `createFromPlan()` stores `slot`; plan edits saved per week.
- src/lib/coach/focus.ts: export `minutesPerSet()`; Focus otherwise only as phase 4 changed it
  (the calendar week), and phase 3's `chainLoad()` check on its additions.
- src/lib/coach/volume.ts and src/lib/coach/pairing.ts (phase 3): the planner calls them, so both
  modes use the same set counts and pairing.
- Today.svelte: week line, gym chip, pain hint; Plan mode card shows the slot letter.
- As built in 5.4: src/components/coach/NextWorkoutCard.svelte branches on the mode; the Week screen
  drops its own start button (the card has the one) and the rotation's "then this week" line in Plan
  mode, and its short lines read `WeekState.short` (what stays short after what's done and still
  planned) with their own hint. The Progress goal picker says in Plan mode that the week plan gives a
  Focus muscle more sets (a Maintain one fewer), with no Focus share line; Настройка плана drops its
  "until the week plan is ready" line. The workout summary never showed Focus, so it's unchanged.

### Tests

- migration.test.ts, with `V5 = { ...V4, planWeeks: 'week' }`: opens v4 data with no plan weeks and
  workouts without `slot`; a safety copy before the upgrade; restores a v4 backup; keeps a v5 week
  with edits and a workout's slot through backup; drops bad edits, bad fields and a week key that
  isn't a Monday; importing twice adds a week once and keeps the device's own; an overtaken tab.
- weekPlan.test.ts: matching by slot and by what was trained, extra workouts, a missed slot's main
  lifts within limits, no day left, Monday reset, reserve top-up and closing early, recovering last,
  determinism, the chosen option, edits (remove, swap, add, a lock removed for the week).
- planner.test.ts with an invented catalogue subset and invented history:
  - targets: ignore and paused regions get none; work done this week counts by weight;
  - splits for 1 to 6 slots; 7 never offered, `more` stops at 6;
  - options for 2, 3, 4 slots; labels match the fill; recommended rule; "more" adds counts;
  - workouts lengthen up to `maxMinutes` before a shortfall shows; a pinned count gives one option;
  - goals that don't fit: the message, the actions that help (more days, longer max, trim goals),
    none past 6 days or 150 min, and goals, days and minutes unchanged until the user picks;
  - limits: sets, exercises, points, per-region cap (`SESSION_REGION_SETS.high`); no neighbouring
    main lifts when avoidable;
  - sets: a new exercise gets `derivedSets()`, a known one its usual count, and `workSets` wins;
    a set more never past `MAX_WORK_SETS`, on a hard exercise, where `'lastSetDrop'` holds or a
    region is high in its range;
  - pairing: no helper-then-target in neighbouring slots (back then biceps, chest then shoulders);
    at most one high-lower-back lift a slot and none in the slot before legs; triceps after the
    bench; no overhead press straight after a hard squat; legs with shoulders allowed; front-delt
    isolation only for a real shortfall; a region under `PAIR_REST_DAYS` from heavy helper work is
    moved at workout time with its reason;
  - picks: history before new, `'yes'` before `'maybe'`, never `'no'`, avoided or paused;
  - Sometimes once a week; headroom for capped machines;
  - edits: a lock survives a rebuild, a new week and a switch to History and back; remove stays out
    for the week, swap keeps sets;
  - missed slot hands on its main lifts; a new week starts clean; reasons on every item.
- A browser check of every new screen at phone width in all three languages.
- planSimulation.test.ts (5.4): invented people with 2, 3 and 4 days, with and without a shoulder
  pause, at a gym with no barbells, follow the plan for 8 weeks (a missed day, an extra Saturday, a
  Sunday-night workout, a week started on Saturday). Checks: each region within its goal's range in a
  week that went as planned and never past its top; no reserve day light, no core day under a
  limitation's light day; nothing paused, waiting or missing planned or done; on two days in a row
  what's recovering goes last; the same inputs give the same weeks. `SIM_REPORT=1` prints the weekly
  totals. Every planned day, core and reserve, and every day's next slot as the week left it (a
  reserve top-up, a missed slot's lifts moved in) passes `worthTheTrip()`; `daySets` stays the
  history's; each region moves at most 3 sets between plain weeks.
- No feedback loops (5.4): the plan's own workouts (`Workout.slot` set, passed as `fromPlan`) never
  set the user's habit: a normal day's sets, the usual difficulty points (`usualPoints()` in
  `loadWeekPlan()`), the user's own types and the 3-slot auto split read only workouts the user did on
  their own, the own-type window ending at their last one (`ownWorkouts()`, `ownUntil()`). Before
  that, eight simulated weeks shrank a 2-day week to one day and a 3-day week to two as the plan's
  longer workouts raised the bar, and the plan's types turned into the user's "own" split. What still
  moves: a family member taking turns (2 sets) and the weeks of the events themselves.
- A reserve slot whose top-up isn't worth the trip closes (`weekState()`), so the week never offers a
  trip for one or two leftover exercises. It reads a normal day as the planner did, within the room of
  the option's longest workout, so a reserve the plan offered isn't closed on Monday when the user's own
  days were longer than the max now allows.
- Own workouts are read however old: after months in Plan mode the habit stays at the user's last own
  workouts, and with none a normal day is 15 sets. A workout started from a slot is the plan's however
  much the user changed it.
- Consequence of the hard rule: with modest leg goals, 4-day upper/lower rarely passes (each lower day
  has too little of its own), so a 4-day range often plans 3; more days is offered only when the
  extra day would have enough of its own work.
- planRotation.test.ts (5.5, invented data): main lifts alternate the user's leads over three
  followed weeks with the same coverage; a lead mostly repeated stays; accessories rotate least recent
  first; avoided and resting Sometimes exercises take no turn; Replace ranking by weighted coverage,
  only regions the week asks for, difficulty as the tie-break, lines in three languages; a week as
  planned keeps Monday's slots; an exercise added rebuilds the rest with the targets met; an arms-only
  workout by hand rebuilds and reports what stays short; locks survive a rebuild; turns never leave a
  week further short than the fill without them; an accessory left long ago takes no turn; a moved
  lift rebuilds nothing; a slot in progress isn't rebuilt; following the rebuilt week settles. repo.test.ts:
  History mode's Replace order is unchanged, Plan mode's has lines, the card says the week was rebuilt.
- mode.test.ts: Plan mode's rotation runs no Focus. The Focus cases that load the card from the
  database (focus.test.ts, volume.test.ts) mock Plan mode's gate off, as it was before 5.4.

---

## Steps

Each step is run on its own: one agent implements, a second reviews independently. A step is done
when `npm test`, `npm run check` (0 errors, 0 warnings) and `npm run build` pass with no regression,
and, for a step with a screen, it has been checked in the browser at phone width. Then it is
committed and pushed to `main`.

| Step | What | Schema |
|---|---|---|
| 1.1 | `joints.ts`: joint stress for the whole catalogue, with a coverage test | — |
| 1.2 | `limitations` table, `normalizeTables()`, backup and import, migration test | v3 |
| 1.3 | Rules (`limits.ts`): pause through stand-ins, careful holds weight, a blocked type pauses in the rotation, Focus goals pause, return through `BREAKS`, chest pressing before delt work | — |
| 1.4 | Limitation sheet, banner on the start screen, paused regions grey on the body map, the `pain` hint, i18n | — |
| 2.1 | `gyms`, `machines`, `sets.machineId`, `workouts.gymId`; gym-change baselines become gyms; migration test | v4 |
| 2.2 | Records, comparisons and suggestions per machine; machine picker in the logger; "This is another machine" | — |
| 2.3 | Weight cap: `maxKg`, "No more weight on this machine", cap status instead of plateau, the fixed cap order, `fewerSets` | — |
| 2.4 | Gym equipment: `gear.ts`, gym screen, "This gym doesn't have it" in Replace, availability in stand-ins and plans | — |
| 2.5 | Single-limb exercises: catalogue, regions, difficulty, joints, photos, three languages | — |
| 3.1 | Region weights (1 / 0.5 / 0.25) in every count | — |
| 3.2 | Families and grips, grip joint stress, variant chips on the exercise page | — |
| 3.3 | Sets per exercise (`volume.ts`) and the logger hint | — |
| 3.4 | Which muscles share a day (`pairing.ts`), as a reason in the rotation | — |
| 4.1 | `settings.plan` with its own normalizer; mode derived from Focus goals | — |
| 4.2 | Calendar week for the budget and Focus; tests rewritten; simulation checks the weekly totals | — |
| 4.3 | Week screen and Plan setup, mode chip | — |
| 5.1 | Planner core: weekly sets, split, fill, options (pure functions and tests) | — |
| 5.2 | Through the week and reasons; `planWeeks` | v5 |
| 5.3 | Frequency and Week plan screens; starting a workout from a slot | — |
| 5.4 | Multi-week simulation; Focus retired in plan mode; the card follows the plan | — |
| 5.5 | Variety by the user's own turns, Replace ranked by the week, the rest of the week rebuilt after work off the plan | — |

## Risks and open questions

1. **Phase order.** Limitations (phase 1) need joints.ts, which the agreed order puts in phase 3. This
   spec builds joints.ts in phase 1 and only refines grips in phase 3.
2. **`machineSetting` can't move** to `machines.setting`: fields holding user data are never removed.
   It stays the primary machine's setting (above).
3. **Same exercise, different numbers, separate ids.** `machine-chest-press` and
   `plate-loaded-chest-press` (src/lib/catalog/exercises.ts:55, 60) and the pulldown machines
   (:150, :155) break the rule "only the numbers → machine". Ids can't merge; the `'machine'` grip
   in a family bridges them. Old sets stay on their ids.
4. **"Variant" already means something.** In src/lib/coach/next.ts a variant is a rotation type's
   lead exercise (`variantLeads()`, `VariantReason`). Code calls grip siblings `family`/`grip`;
   the interface may still say "variant".
5. **Alternating gyms.** "History since its start date" assumes one gym at a time. `Workout.gymId`
   covers someone who switches back and forth; the importer still turns `gymChanges` into baselines
   only.
6. **Single-limb catalogue gaps.** "One leg or arm" is only offered where a single-limb sibling
   exists; adding them is catalogue work with photos and three-language names. Until then the fixed
   cap order mostly goes from more reps straight to another machine.
7. **Pain hint guesses the joint** from the exercise, since tags carry none. An exercise that
   stresses two joints raises both; the user decides.
8. **Plan mode for current Focus users is a different coach.** Deriving the mode keeps what a Focus
   goal does (phase 4), but those users' workouts after the update come from the planner, not their
   rotation. The mode is derived silently. There's no notice and no choice card. The Week screen's
   mode chip shows the current mode and opens Настройка плана to switch.
9. **The calendar week touches History mode for everyone.** `muscleBudgets()` runs for every user, so
   Monday resets change which fillers come back, a little, for users who never set a goal. The
   day-after rule for borrowed small muscles is the one guard; the focusSimulation tests should show
   the weekly totals stay close to today's.
10. **A global training goal was considered and left out for now.** A week-wide `trainingGoal`
    (size / strength / general) setting default rep ranges and the cap order was discussed; for now
    there's no new setting: rep ranges stay as today, per-exercise `repLow`/`repHigh` win, and the
    cap order is fixed. It can come later as a `plan` field with a default, with no migration.
11. **Weekly range is 8–20, not 10–20.** The agreed "about 10–20 hard sets a week" is close to
    `RANGES` in src/lib/coach/balance.ts:29 (chest, lats and quads at 8–20, smaller regions lower).
    Set counts read `regionRange()` rather than adding a second weekly number, so the body map and
    the planner never disagree.
12. **Front delts are an any-day muscle today.** `ANY_DAY` in src/lib/coach/focus.ts:35 is
    `['shoulders', ...SMALL]`, so Focus brings front-delt work into any day. Pairing (phase 3) keeps
    them in the push chain. `SMALL` (src/lib/coach/budget.ts:17) leaves out every delt, while
    `ANY_DAY_REGIONS` includes side and rear delts. Focus works by `Muscle`, and the catalogue files
    all three delts as `'shoulders'`, so Focus can only follow `ANY_DAY_REGIONS` if it reads the
    exercise's main regions (`MUSCLE_OF`, focus.ts:37). Until then, History mode's Focus keeps today's
    `ANY_DAY`, and only the hint follows the chain.
13. **48 hours is read as 2 days.** Workouts store a local date only, so `PAIR_REST_DAYS` counts
    days, as `REST_DAYS` and `lastMainWork()` do. An evening workout followed by a morning one the
    next day reads as a day apart, not 12 hours.
14. **Habit beats the general rule.** `usualWorkSets()` comes before `derivedSets()`. A user who
    always does 5 sets keeps 5 until a signal and their own choice change it. The derived count only
    starts new exercises. Using it to move habits towards the range would change today's
    suggestions for every user, so it's left out.
15. **The failure mark is optional.** `'easySets'` needs failure marks in use. Users who never tap
    them get no effort hint, and that's by design, since equal sets alone don't show low effort.
16. **Helper load across days is new.** `priorWork()` (src/lib/coach/fatigue.ts) only counts
    earlier cards in the same workout, and reads phase 3's weights (`HELPER_WEIGHT` is gone). `chainLoad()` is a new reading across workouts. If phase 3's weights are late, it falls
    back to main 1 and helpers 0.5.
