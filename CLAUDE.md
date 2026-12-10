# Training — notes for Claude

Workout tracking PWA for anyone to use at the gym. It runs offline with no backend, and all user
data stays on the user's device. Interface and exercise names are in Russian, English and German.

Svelte 5 (runes) + TypeScript + Vite + Dexie (IndexedDB) + vite-plugin-pwa. Deployed to GitHub Pages
from `main` (base path `/training/`). The build plan is in docs/plan.md.

## Commands

```bash
npm run dev      # dev server
npm test         # vitest (includes database migration tests)
npm run check    # svelte-check, must stay at 0 errors / 0 warnings
npm run build    # production build
npm run icons    # redraw public/icons from scripts/icons.mjs
```

## Personal data never enters the repo (hard rule)

This repository is public-facing. It holds only the app and general content that lets anyone use
it for their own workouts, such as the exercise catalogue.

- A user's history lives only on their device. That covers workouts, weights, notes, chat exports,
  messages from a trainer and receipts. None of it goes into the repo, the built app, test
  fixtures, commit messages, issues, pull requests or workflows.
- History comes into the app on the device, from a private file the user selects. It's never
  bundled with the app or fetched from the deployed site.
- Scripts that convert exports write their output outside the repo, or to a gitignored path.
- Tests and examples use invented data, never data copied from a real user.
- Defaults and thresholds suit any user. Never tune them to one person's exercises or numbers.

## User data must stay compatible (hard rule)

There's no backend, so the device holds the only copy of the data. Every update must open data
saved by any earlier version without losing anything. If a change can't be compatible, it needs a
migration that is tested.

- **IndexedDB:** never edit or remove an existing schema version. Add a new version with an upgrade
  step that fills defaults or converts data. Only add tables and indexes; never rename or drop a
  table or a field that holds user data.
- **New fields** on stored records get a default in the upgrade step, or are optional and read with
  a fallback.
- **Raw facts only:** store what happened (date, exercise, weight, reps, set type). Strength
  estimates, statuses and suggestions are calculated when needed, so changing how they work never
  needs a migration.
- **Exercise ids never change.** Names and translations live apart from the id, so they can change
  freely. Merging two exercises keeps the old id working as an alias.
- **Settings:** new fields get a default; saved values are merged over the defaults. Never change
  the meaning of an existing value.
- **localStorage:** read every key inside try/catch and validate it; unknown or missing values fall
  back to a default.
- **Imported history** keeps its original text on the device, so it can be read again by a better
  importer, and importing the same data twice creates no duplicates.
- **Backups:** the backup file carries a version number, and import must accept every older
  version.
- **Upgrades:** save a safety copy on the device before a schema upgrade. An old cached app that
  finds newer data asks the user to update and doesn't touch the data.
- **Tests:** every schema or stored-format change adds a migration test that creates the old
  database exactly as that version stored it and checks that it opens correctly. Old schema
  snapshots are never edited.

## Scope

- Suggestions and plateau detection use on-device rules. They stay editable, explain their reason
  and never promise a result.
- Not wanted: a keep-screen-on feature or a spoken rest timer.
- Food lookup (Open Food Facts) is the only network call. It's off until the user turns it on, runs
  only on a tap, and sends only a barcode or the typed search text. Nothing else waits for it or
  needs it: offline, only the lookup is unavailable.

## Conventions

- UI: shared tokens and classes in src/styles/app.css (light and dark themes via `html[data-theme]`).
  Motion goes through `dur()` (src/lib/motion.ts) so Reduce Motion is respected.
- No native `prompt/confirm/alert`: use src/lib/ui/dialogs.svelte.ts.
- Version 1 of the schema isn't released yet, so it can still change. From the first deploy, the
  rules above apply to it in full.
- Database: schema in src/lib/db/schema.ts. Raising `SCHEMA_VERSION` also means a new
  `this.version()` block, a step in `normalizeTables()` (src/lib/db/safety.ts) when a field or format
  changes, and a case in src/lib/db/migration.test.ts. A new table goes in `USER_TABLES`.
- Backup files carry the schema version of their data, so old backups and old safety copies restore
  through the same `normalizeTables()`.
- Exercises: src/lib/catalog/exercises.ts holds the catalogue. A user's own exercises get a
  `custom-` id. Names always go through `nameOf()` (src/lib/exercises.svelte.ts), never a stored name.
  A new catalogue exercise also needs its body regions in src/lib/catalog/regions.ts and its level in
  src/lib/catalog/difficulty.ts.
- Exercise photos: src/lib/catalog/photos.ts credits each picture in public/photos, and the exercise
  page shows the credit. Pictures ship with the app, so nothing loads from another site. Use only
  files with a free licence on Wikimedia Commons, checked on the file's own page, and look at the
  picture: Commons titles can be wrong. No recognisable people. Never use a manufacturer's images:
  Technogym's terms forbid copying them without written permission. A machine with no fitting
  picture has none, which is better than showing the wrong machine.
- The body map on Progress shows training, never muscle size: work sets a week per region against a
  general range (src/lib/coach/balance.ts). Every count of sets per region (the map, Focus, fatigue)
  reads the exercise's weight for it, 1, 0.5 or 0.25, through `weightOf()` (src/lib/catalog/regions.ts);
  `main` is the regions at 1. Goals per region are in `settings.regionGoals`. In History mode a goal
  also steers the next workout (src/lib/coach/focus.ts): Focus applies to History mode only, frozen as
  Modes says; in Plan mode the planner fills the goals instead. A week is the calendar week, Monday to Sunday
  (`weekStart()`), for Focus and the rotation's muscle budgets (src/lib/coach/budget.ts);
  a workout counts in the week of its stored date. A new week isn't rest: the rotation never borrows a
  small muscle into a day the day after it was trained. Focus adds one exercise per region while it's short
  for the week, at most two a workout, and only if the workout stays within a point of its usual
  difficulty. A pick swaps a filler that trains its other main muscle; otherwise the first goes on top
  if that fits, and any other swaps a filler, or goes on top too when there's none. On the muscle's own
  day a pick goes straight after the main lifts and any medium or hard pick before it, even a light
  one. Other medium and hard picks go there too, and other light ones last. Chest, back and legs only
  join their own day, so a Focus muscle among them that's still short may also get one light exercise
  mainly for it on another type's day: one a workout, placed last. It waits two days
  after the muscle's last main work, and the day before its own day, going by the type the rotation
  expects next. Its own day's work comes first: when that day comes later this week (the rotation's types
  for the rest of the usual week, each due at its last date plus its usual gap), the week's share
  must keep a new exercise's sets after the light one, or the light one waits. Light work for chest, back or legs on another type's day never makes that day's type,
  a partner muscle or a group in its title, so it doesn't move the rotation. A muscle still short then gets a set more on
  exercises already planned for it, lightest first, one an exercise and four a workout, unless that
  exercise's plan is easing off (pain, a break, a lighter week). Never on a hard exercise or a medium
  main lift; a light exercise among the main lifts can take one. Only on what the user has done, so a
  pick takes one from its second time, not its first. Light work on another day and a Sometimes
  exercise keep their sets. With nothing that qualifies, the muscle waits. Those sets are stored with
  `extra: true`: the usual set count leaves them out, so turning Focus off goes straight back to it,
  while everything else counts them as work. All Focus adds in a week shares a fifth of the usual
  week's work sets (median of the last 4 calendar weeks with workouts, this one left out), at least 4;
  it starts afresh on Monday. A set more on an exercise
  mainly for small muscles alone is free: it still keeps to four a workout and the workout's length,
  but not to the share (`extraCounts()`). Nothing new is stored for
  it, so only what Focus can be shown to have added counts (`focusWeek()`): its other extra sets, light chest,
  back or legs work on another type's day, and an exercise new to its type, one that type's workouts
  in the 8 weeks before didn't have. That counts in the week it first came. The plan keeps a type's usual
  number of exercises, so a pick it doesn't keep yet comes back on top: a workout past that number
  also counts what's over it, while that exercise is in under half of the type's workouts. To get back
  to that number the rotation (src/lib/coach/next.ts) cuts what the variant has done least in its
  recent workouts, the later one on a tie, and never a main lift, so a pick after the main lifts goes
  rather than the usual last filler. A partner muscle skipped last time comes back in the place of the
  filler done least, by the same rule. Plain work
  never counts, so a type trained twice in a week uses none of the share, and today's plan doesn't
  count either. A new exercise counts at its usual sets. New exercises and extra sets go in tiers:
  first chest, back and legs muscles the day's type trains, then a light exercise for one of them on
  another day, its only other chance in the week, then small muscles (delts, arms, abs, calves), which
  can join any day. Within a tier the furthest short by Sunday goes first, counting what the types still to come this
  week did last time. Chest, back and legs muscles also take
  turns: one that got nothing from Focus this week goes first in its tier (then the one that got least
  last week), and what it needs is kept for it until its day comes, if that's this week: a day next
  week has a fresh share.
  It's kept from its own tier and the ones after, never from a tier before it. Small muscles don't jump the queue and nothing is kept for them: a missed day just means the
  next one. A workout with Focus additions stays within its type's usual length plus 15 minutes, at the user's own minutes a set; with no timed workouts there's no limit. The next-workout
  card says when one of these held Focus back, and the goal picker says when more than three muscles
  share it.
  Maintain drops fillers once its range is met. Main lifts and weights don't change.
- Dates are local `YYYY-MM-DD` strings (src/lib/dates.ts).
- Workout titles are derived from the muscle groups trained (src/lib/workout/title.ts) and never
  stored, so they follow the interface language. They read a day as the rotation does (`dayWork()` in
  src/lib/catalog/groups.ts): light work for chest, back or legs is left out, sets and all, when another
  of them had medium or hard work. A day of only light work for them is read in full. Medium or hard
  work for chest, back or legs (2 sets or more) always names its group, whatever its share of the day,
  ahead of groups that only round it off (at most three); lower-back work alone (a back extension)
  doesn't, so a leg day stays a leg day. Only titles read it so: the rotation (`leadingGroup()`) goes by
  share alone. Today's card, the «Или» chips and the started workout read a planned slot's sets the
  same way. Focus's extra
  sets don't count towards a title or the rotation's reading (`namingSets()`), so a set more never
  changes a day's name.
- Sets: a new set starts with last time's `failure` mark, so someone who always trains to failure only
  taps the exception, and only done sets count. `level` is copied too, and reps are never compared
  across levels, because whether higher is easier depends on the exercise.
- Breaks: the cut grows with time away (src/lib/coach/suggest.ts, `BREAKS`). When other exercises kept the
  muscle trained, half the cut goes, but the muscle's own rest still counts in full. Weighted reps stay
  within the range: below it, they come up to its low at the weight with the same Epley estimate,
  rounded down to a step (`weightAtReps()`; none lighter to load keeps the reps), and above it they come
  down to its high. Bodyweight reps with nothing added and timed work keep the plain cut. After a break
  the weight climbs a step a session back to the old numbers, held to the range the same way, then
  normal progression takes over; the set-count signals (`settledSessions()`) read from that same target. A first time from a sibling keeps reps within the range the same way.
- Body weight: `bodyWeights` holds one weigh-in a day (src/lib/bodyWeight.ts). An exercise's chart and
  records read each session at that day's weight. Status, suggestions, new bests and the logger's marks
  hold every session at the latest weight, kept in `settings.bodyWeightKg`, so a swing on the scales
  never reads as a change in strength.
- Workout time and rest: a workout's start and end are edited in its details (src/lib/workout/times.ts);
  both fall on its date, and an earlier end is after midnight. The logger's rest line counts from the
  last set checked off, is silent and lives only in localStorage (src/lib/workout/rest.ts): rest is
  never stored with a set, so sets entered afterwards skew nothing. After a restart on `/`, the app
  goes back to the workout it was showing (src/lib/workout/resume.ts).
- Logger speed: a tap never waits for the database. Set changes show at once
  (src/lib/workout/pending.ts), and each card's suggestion reloads only when `suggestionInputs()`
  (src/lib/coach/data.ts) changes, never on a set's weight, reps or check in an open workout: it reads
  the whole history, and writes queue behind it. Anything new that `loadExerciseView()` reads goes in
  `suggestionInputs()` too.
- Logger layout stays put: nothing above a set appears, disappears or changes height from checking it
  off. Grip chips are one sideways-scrolling row and stay, disabled, once a set is done; open warm-ups
  don't fold themselves (a whole exercise does, once its last set is done, as the page moves on to the
  next one in one motion); cards show only once their lines have loaded; a line that comes with done sets goes under the sets. The page scrolls only
  when the next row is out of view, bringing its card to the top.
- Workout summary (`/summary/:id`, src/lib/coach/data.ts): shown after finishing and from a past
  workout's menu. Nothing in it is stored. Each exercise card is one row. Changes come from
  `compareExercise()` and new bests from `newBests()`, the same rules as the logger's marks and
  Progress. No change is shown across a machine or gym change. A time over 5 hours means the workout
  was left open, so it isn't shown.
- Week pages back (`/week?from=<Monday>`, `loadPastWeek()`): days, workouts and sets per region only,
  against today's goals; the plan and the next workout belong to the current week.
- Month and year summaries (`/review`, src/lib/coach/review.ts, `loadReview()`): nothing stored. A
  running period is held against the same days of the one before. The current year opens on
  `YEAR_OPENS` (15 December); past years are always there.
- Comments: `exerciseNotes` holds them, per exercise in a workout or per set through `setId`. Built-in
  tag ids are in src/lib/notes/tags.ts and never change; a user's own tags are in
  `settings.customTags`. A session with an off-day tag doesn't count against an exercise, but a new
  best in it still counts, and `pain` blocks an increase at the next session.
- Modes (`settings.planMode`, src/lib/coach/mode.ts): derived silently from Focus goals, shown only in
  Plan setup (`/plan-setup`), which the gear on the Week screen (`/week`, reached from Today's week
  strip) opens. Today's week strip (`loadWeekStrip()`, `weekGlance()` in
  src/lib/coach/week.ts) shows the days, the count the card goes by (Plan mode: core slots), the slots
  in Plan mode and one line of what's short; in Plan mode it takes the card's `PlanNext.glance`, never
  building the plan twice. Week shares the days row (WeekStrip.svelte) and names the next workout in one
  row with Start; the full card is Today's only. History mode freezes Focus through `coachGoals()`: no new exercises, a set
  more only for small muscles (`SMALL`); the Progress goal picker says so for any other Focus muscle and
  offers the switch. Plan mode (`MODE_GATING.plan` on) takes the next workout from the week plan
  (src/lib/coach/planner.ts, weekPlan.ts): `loadPlanNext()` gives Today's card the
  next slot (`upNextSlot()`), one Start, the other open slots as «Или: …», each exercise with the planner's reason.
  Focus doesn't run there (no picks, no set more); the planner fills the goals, and limitations, caps,
  gear, families, set counts and pairing apply inside it. The goal picker's hints, Week's short lines
  (`WeekState.short`) and the card follow the plan in that mode, never Focus's text.
  Every planned day is worth the trip (`worthTheTrip()`, never a trip for one exercise): a split with
  a light day is rejected, and a count no split passes isn't offered; when no count passes at all,
  the count asked for stays, its light days costed. The plan's own workouts (`Workout.slot`) never
  feed its inputs: a normal day's sets, usual points and the user's own types read only workouts the
  user did on their own (`ownWorkouts()`), however old, so after months in Plan mode they stay at the
  user's last own workouts; with none, the defaults (15 sets). A workout started from a slot counts as
  the plan's however much the user changed it.
  Variety in Plan mode has no "every N weeks" rule. A main lift takes turns among the user's own leads
  for its region (`leadTurns()`: the first compound mainly for it in each workout, read with History
  mode's `nextVariant()`), so a Smith squat and a leg press alternate when the user alternates them and
  a lead they mostly repeat stays. Accessories go least recently done first within their difficulty,
  and what this week's plan has in another slot comes after. Both only reorder what the fill tries, so
  coverage stays as before; avoided, kept out and resting Sometimes exercises never take a turn, and long
  gaps are the break rules' job. The week's plan still comes from Monday's inputs.
  Replace in Plan mode (a workout started from a slot, or a swap on План недели) ranks the picks by what
  the slot's item was meant to cover this week (`rankForSlot()`): weighted sets on the item's regions the
  week asks for, at the item's sets, then staying within the day's usual difficulty, then the usual
  order. Each pick has a line (covers N sets for a region, a region won't get enough, or harder than the
  day allows).
  A slot's difficulty cap (usual points + 1) counts no points for light isolation mainly for small
  muscles (`smallIsolation()`: `SMALL_REGIONS`, the `SMALL` muscles plus side and rear delts); time and
  the six-exercise cap hold that work, and a short region's exercise goes to the slot with the most time
  to spare among those with nothing for it yet. Medium and hard work keeps the cap. Core slots come
  first, even trimming spare sets, and a reserve only gets what they can't take. With a reserve, every
  short region (small muscles and lower back included) gets one chance at a core slot before any region
  a second exercise there, the arms on a core day of any kind (pairing still applies); that fill stands
  unless it leaves the week further short or a day more light (`fillOnce()`).
- Region goal `rare` (Редко): a muscle trained now and then on purpose. No weekly range: never short,
  the body map shows it neutral with its label, and `coachGoals()` reads it as no goal, so History mode's
  Focus and Maintain ignore it. In Plan mode the planner brings in one exercise for it once it's had
  `RARE_DAYS` (35) without work mainly for it (`placeRare()`), only in a slot with time to spare within
  `maxMinutes` and room in exercises; otherwise it waits. It never sets how long the goals need. Builds
  before it drop the unknown goal on read (`normalizeRegionGoals()`), so the region reads as usual there.
  Work off the plan (a workout by hand or past the plan, an exercise its slot didn't have) rebuilds the
  core slots still to do from what's still short (`replanSlots()` through `weekState()`'s `replan`):
  same kinds and letters, within `maxMinutes`, pairing, locks and the week's edits as ever, and a missed
  slot's work taken in. A rebuilt day that isn't worth the trip closes when the others take its work
  with nothing more short; otherwise it stays, light, with its own note. What still can't be met is
  `WeekState.short`, shown on План недели and the card with the rebuild's note. A week followed as
  planned keeps Monday's slots. A reserve slot only tops up Monday's items while a core slot is to do,
  and closes when too small to be worth the trip. Once every core slot is done and the week is still
  short, it keeps what it still has use for and is filled again for the rest through `replanSlots()`
  (`refilled`), and stays open, light or not, while it does something for it; small muscles (the arms
  too) join it whatever its kind. With nothing short it closes, not needed; closed while something is
  short it says why (`closedWhy`: no day left, too little until the core days are done, nothing fits).
  A short region nothing can be planned for (`noOptionFor()`: gym, avoided, limitation) says so.
  Each week is planned afresh, but what last calendar week left short is added to this week's target
  (`lastWeekCarry()`, `RegionTarget.carry`): last week's own target less all its workouts, whole sets,
  at most `CARRY_SHARE` (half) of the low; never chained (last week's carry isn't read), none for
  rare, ignored, paused (any day last week, or today) regions, or when last week or the week before
  had no workout. Days, split, lengths, levers and the recommendation come from the week's own targets
  (`withCarry()`); the carry only fills those days more, after the week's own needs, and what it adds
  says so (`PlanItem.carried`). Main lifts are sized without it.
  `settings.plan` stays whatever the mode and is saved through `normalizePlan()`.
- Avoided exercises: `avoid` in `exerciseSettings` means the coach never suggests the exercise, while the
  user can still add it by hand. History, the rotation and Progress keep reading it. A plan swaps it for a
  stand-in (src/lib/coach/standIn.ts) that trains the same main region, what the user has done first, or
  drops it if nothing fits. Anything new that suggests an exercise has to leave avoided ones out.
- Replacing: in a workout that isn't finished, an exercise with nothing done yet can be swapped from its
  menu (`replaceAsPlanned()`), in the same place, with the sets it would get if planned there (its
  suggestion in that place, or a first time's start from a sibling; else as if added). The replaced
  exercise's Focus set more goes with its place when it still fits (`keepsExtraSets()`). The picker offers
  `replacementOptions()` (src/lib/coach/standIn.ts) first: the plan's stand-ins, then the same muscle and
  region in any kind of lift, then the same kind of lift for the muscle. In Plan mode, for an item of
  this week's plan, those are ranked by the week first (`rankForSlot()`, see Modes). It also sets how the replaced
  exercise comes back in plans, the same Suggest / Sometimes / Don't suggest as its page.
- Grip chips swap the same movement, so they keep the card's number of warm-ups and work sets
  (`keepCount`), with the new grip's numbers. Replace from the menu takes the planned count. Both put the
  new sets under the old ones' ids (`inPlaceOf()`), so rows change in place without moving the card, and
  an older undo overwrites them instead of adding a second lot.
- Set counts (src/lib/coach/volume.ts): the user's own `workSets`, else their usual, else worked out
  from the week for something new. Something never done (on any machine) gets `FIRST_TIME_SETS` (2) at
  most, in Plan and History mode alike, to find a working weight; no set more goes on it. A first
  session of exactly that many alone doesn't set the usual (`usualWorkSets()`), so the next time isn't
  stuck there. The planner counts a first time for the week at the sets it would have had
  (`firstTimeOf`): it's lighter on purpose, so nothing else, no extra day and no light-day verdict makes
  up the difference; its time and slot caps go by the real sets. A first time with a family sibling of the same
  `equipment` and `load` (never across a plate-loaded and a selectorized machine) that the user has done
  starts from that sibling's latest session (`firstTimeStart()`, src/lib/coach/firstTime.ts; a tie on
  the day goes to more sets, then the id). Machines, cables and Smith read only sets at the current
  gym; free weights any gym. Its lead weight, cut by `BREAKS` for the days since (rounded down to a step)
  and capped at `maxKg`, at its reps kept within the range, no failure mark, for the first time's count,
  with the `sibling` reason (another text when the weight is lower than the sibling's). It's `ExerciseView.firstTime`; `suggestion` stays null, so
  «впервые», `fresh`, `setSource === 'first'` and the first-time count don't change. It fills Plan slots
  and History's new exercises (`first`), and the logger's suggestion line; without such a sibling, nothing. Signals from the stored sets only lead to a logger hint with its
  reason; taking it is a `moreSets`/`fewerSets` choice (a `stallRecord`, undoable) and the reading starts
  again after it. No hint while the plan eases off, or while a limitation touches the exercise or ended
  under 4 weeks ago; one on other work for its region leaves the region's place unread. Focus adds no set while the last set adds little or the user chose one fewer.
- Short on time (`shorten()`, src/lib/coach/shorten.ts): a chip in an unfinished workout removes open
  sets until what's left fits the minutes picked, at the user's minutes a set, with undo. Nothing new
  is stored.
- Applying a suggestion ("Use") updates the open sets in place, keeping their ids, so rows don't
  close and reopen. Focus's open set more stays, at the last suggested work set, unless the suggestion
  eases off (`applySuggestion()`).
- Families (src/lib/catalog/families.ts): catalogue exercises that are one movement with another grip,
  handle or machine. Each keeps its own id and progression; the family only links them. Stand-ins and
  Replace prefer a sibling (Replace puts the one easiest on a limited joint first), the rotation's pool
  swap does too, and the exercise page shows them as chips. Single-limb versions are never members.
  Grips differ in joints.ts where the joint does, and families.test.ts holds every family to that.
- Pairing (src/lib/coach/pairing.ts, `CHAINS` in src/lib/catalog/groups.ts): push or pull muscles go on
  the same day or `PAIR_REST_DAYS` apart, legs and shoulders share a day freely. In History mode it's only
  note lines on the next-workout card (a muscle worked hard yesterday, lower-back lifts, isolation before
  the compound it helps, a hard overhead press straight after squats); the rotation's type, exercises and
  order never change. Focus adds nothing for a muscle worked hard yesterday unless today's type trains it.
- Sometimes: `sometimes` in `exerciseSettings` is for a hard exercise the user wants to do now and then
  (src/lib/coach/sometimes.ts). `avoid` wins if a row has both. It goes by the date last done, not the
  rotation's window, so skipping it never makes it drop out. From 21 days after it was last done, or if
  it never was, it's due: one a workout, on a day its muscle can join. It takes a same-muscle filler's
  place, or waits if that muscle has had its week, or goes on top, or takes another filler's place, with no
  limit on difficulty. Until then it rests: out of the plan, the pool and Focus, unless it leads its variant.
- Limitations: the `limitations` table stores only the user's choices (joint, level, dates, exceptions
  per exercise; level `pause` reads «Не нагружать» / "Spare it", `careful` «Осторожно»);
  src/lib/coach/limits.ts works out the rest. A limitation acts only on exercises; muscles and days
  are consequences, worked out each time. src/lib/catalog/joints.ts rates each catalogue exercise's
  stress per joint: general starting values, never advice. Under a pause, high stress is out (avoided:
  a stand-in that loads the joint less, or dropped) and medium is careful where the user already does
  it, but nothing brings new medium work in (a stand-in, Replace, a Focus pick, Sometimes, grip chips,
  `notOffered()`) until the user chose careful or allowed for it; the sheet lists those as replacements
  to switch on. The week plan, made afresh each week, reads "already does it" as done since the pause
  began or in the `IN_USE_DAYS` (28) before (`LimitState.inUse`, `notPlanned()`): planned careful, as a
  main lift and in `leadTurns()` too; other medium work added by hand is held with its own reason
  (`unoffered`), not as paused. Careful asks for care on high and medium. Per-exercise choices win. Chest work is never
  low on the shoulder: only presses that stop short of the end of the range are medium; a user's own
  chest exercise reads as high. Careful never adds weight; reps climb to the top of the range at most.
  A paused exercise added by hand gets the same care. A region is paused only when nothing allowed
  trains it (a muscle the joint doesn't load never is): its goal reads as ignore, the body map shows
  it paused, never short, and the card offers its gentle medium options with «Разрешить», which
  stores them as careful choices (`allowOnLimitation()`, undoable). There's no paused day: the rotation
  keeps its order and a day a limitation touches is rebuilt (`limitedDays()` in next.ts). It stays as
  a light day with at least `MIN_LIGHT_EXERCISES` exercises and `LIGHT_DAY_SHARE` of the type's usual
  work sets; otherwise the rotation skips it, never overdue, and its leftover moves into other days as
  plain work (`moved`): at most `MOVED_PER_WORKOUT` a workout, within the workout's usual length, each
  once in the rotation's usual wait for a type, not the day after its muscle's main work; small muscles
  anywhere, chest, back and legs only light and per pairing, never changing how the rotation reads
  that day, and never counted as Focus's (`focusWeek()` leaves the skipped types' leftover out). When a shoulder pause ends, overhead presses
  and front-delt raises wait until the chest press has been done `SHOULDER_RETURN_SESSIONS` times with no
  `pain` tag. `painHint()` offers a limitation after `pain` on a joint's medium or high exercises on 2
  days within 28. Dismissing it (localStorage `limits.painHint`) keeps it away for 28 days.
- Gyms and machines (src/lib/gyms.ts, src/lib/machines.ts): a workout's gym is its `gymId`, else the
  gym with the latest `since` on or before its date, else the implicit gym. The current gym is
  `settings.gymId`, else the latest. A set with no `machineId`, or one pointing at no row, is on the
  primary machine of the gym its date falls in. Free weights share one primary machine across gyms.
  Records, comparisons and suggestions are per machine, and a session on another machine is a
  restart. Muscles, the rotation and goals stay per exercise. After a sharp lasting drop the app asks;
  "Yes, another machine" (`moveToNewMachine()`) moves the sets from that date to a new machine,
  deletes nothing, and `undoMachineMove()` puts them back.
- Weight cap: `Machine.maxKg` (machines and cables, not timed work). Suggestions never go above it.
  Holding or stalled at the cap reads as `atMax`, not a plateau, but falling still reads as falling.
  `capOptions()` (src/lib/coach/plateau.ts) gives the ways forward in the same order for everyone: a
  higher rep range up to `MAX_CAP_REPS`, one limb at a time, another machine with more weight (first
  when the goal is progress), one more set. Only the options that apply are shown.
- Gym equipment: gear ids (src/lib/catalog/gear.ts) are keys of the stored `Gym.gear`, so they never
  change. `available()` (src/lib/coach/gym.ts) takes the first match: marked missing (`Gym.missing`)
  is no, even over history, and doing the exercise there again clears the mark. Then done there is
  yes, then the gear answers, and a gym with no answers reads as yes. Anything that suggests treats
  no like avoided. Maybe is still suggested, after known ones, and marked "if available".
- Single-limb versions (src/lib/catalog/singleLimb.ts) map a machine or cable exercise to its one-leg
  or one-arm version, for the cap's one-limb option. They never stand in for each other
  (`findStandIn()`), though the replace picker still offers them. Every name and alias of a one-limb
  exercise says one limb, so a two-limb log name never lands on it.

## Interface language

The interface is in English, German and Russian (`settings.uiLang`: auto, en, de, ru; auto follows
the phone). Exercise names have their own setting (`settings.exerciseLang`).

- Text the user can see never goes in code: it's a key in src/lib/i18n/messages/<area>.ts, with all
  three languages side by side. Each file's English object ends in `as const`, or placeholders aren't
  type-checked. `npm run check` fails on a missing or unknown key, and src/lib/i18n.test.ts on
  different placeholders.
- `t('key', { name })` in .svelte and .ts; `tn('common.sets', n)` for counts; `tParts` when a sentence
  has markup in it. Never build a sentence from pieces: word order differs. Russian plurals need
  `.one`, `.few`, `.many` and `.other`.
- Numbers and dates go through `fmtNumber()`, `fmtDate()` and `locale()`.
- German uses informal "du". Russian uses formal "вы". German and Russian run longer than English:
  check narrow rows and buttons at phone width.

## Local environment quirks

- npm's default cache isn't writable here: use `npm_config_cache=<scratchpad>/npm-cache npm …`.
- The desktop app's preview launcher can't start servers in ~/Documents: run
  `npx vite --port 5173 --strictPort --host 127.0.0.1` from Bash in the background and attach with
  the `dev-attach` config in .claude/launch.json.
