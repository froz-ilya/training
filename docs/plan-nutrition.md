# Nutrition: protein and creatine

The app learns to log protein and creatine quickly, gives a general daily target that explains its
reason, and shows them as context next to training. It never changes a workout because of what the
user ate.
The rules in [CLAUDE.md](../CLAUDE.md) apply to every phase: no personal data anywhere, user data
stays compatible, only raw facts are stored, and all text is in English, German and Russian. Every
number in this file is an invented example or a starting value that suits any user.

## Goal

| Part | What the user gets | What's stored |
|---|---|---|
| Protein | Today's grams against a target, logged in one or two taps | One row per thing eaten: grams of protein |
| Foods | Their own presets ("Quark, 250 g"), a small built-in list, and an opt-in online lookup | The user's presets only |
| Creatine | The user's own routine (one or more doses a day, an optional cycle), one tap per dose, calendar reminders | One row per dose: grams and time |
| Context | Protein and creatine next to the week, on the Body tab and with body weight, plus a careful note on Progress when strength dips | Nothing: calculated |

Both parts are off until the user turns them on in the Body tab's settings (its gear, `/nutrition-settings`), so someone who only wants
to log workouts sees no change.

Everything here is general guidance for healthy adults. The app says so once, on the Nutrition
settings screen: it isn't medical advice, and with a kidney condition, during pregnancy or on
medication the user asks a doctor. Nothing in the app promises a result ("+2 kg of muscle").

## Schema versions

`SCHEMA_VERSION` is 5 after [plan-week.md](plan-week.md) (limitations 3, gyms and machines 4,
`planWeeks` 5). Nutrition needs one version, 6, in N1.

| Phase | Version | Stores |
|---|---|---|
| N1 Log, target, creatine | 6 | `proteinEntries: 'id, date'`, `foods: 'id, barcode'`, `creatineDoses: 'id, date'`; settings field `nutrition` |
| N2 Built-in foods | — | Static table only |
| N3 Online lookup | — | Rows in `foods` with `source: 'online'`; settings field already in N1 |
| N4 Context in training screens | — | Calculations only |

As with every version, the three tables go in `USER_TABLES`, get a step in `normalizeTables()`
(src/lib/db/safety.ts) and a merge in `importHistory()` (src/lib/db/backup.ts), and get cases in
src/lib/db/migration.test.ts. A backup from any earlier version restores with the three tables
empty and `nutrition` at its defaults.

---

## Phase N1. Protein log, target and creatine

### What the user gets

- **Today card.** Under the next-workout card, when it's on, a card shows "Protein 85 / 130 g",
  a thin bar and the chips `+10` `+20` `+30` `…`. A chip adds that many grams to today at once,
  and a toast offers Undo. There's no confirm dialog. Below it there's one row: "Creatine 5 g", with
  a check that one tap fills, one row per dose due today (see Creatine below). When creatine is off,
  the rows aren't there. When protein is off and creatine is on, the card is only those rows.
- **`…` opens the add sheet:** recent foods first (by last use, read from the entries), then a
  search over the user's foods (and over the built-in list from N2 and online results from N3). Picking a food
  shows an amount stepper, in grams of food or in portions for a food with a portion, and the
  protein it works out to. A "Just grams" field takes a number directly. The day defaults to today
  and the time to now. A date-and-time chip changes them, so last night's dinner can go under
  yesterday at 20:00.
- **Meals come later, from the time.** Each entry stores the local time it was eaten, which is a raw
  fact. Breakfast, lunch, dinner and snacks aren't stored. A later step can read them from `time` by
  hour ranges (a setting with defaults), so the ranges can change without a migration, and entries
  from before that step are read too. A quick chip stores the time of the tap.
- **Питание screen (Nutrition), route `/nutrition`:** a day at a time, with ‹ › to move between
  days. It lists the day's entries (time, food or "Protein", grams), each can be edited or deleted,
  and shows the creatine check for the day. There's also a Week strip Mon–Sun: reached, under, or not
  logged.
- **Own foods:** "Save as a food" in the add sheet, or New food on the Nutrition screen: a name,
  protein per 100 g and/or per portion, and the portion size. A food can be edited, and
  editing it never changes earlier entries, which keep their own grams. Deleting a food hides it
  (`hidden: true`) rather than removing the row.
- **Body tab → gear (`/nutrition-settings`):** switches for protein and for creatine; the target (below); the three
  quick chips (each 1–100 g); the creatine routine, cycle and calendar reminders; the note on general
  guidance.

### Target and its reason (src/lib/nutrition/protein.ts, new)

```ts
type ProteinTarget = { kind: 'perKg'; gPerKg: number } | { kind: 'fixed'; grams: number };

/** Grams a day: per kg rounded to 5, fixed as typed; null when it's per kg and there's no weigh-in yet. */
export function targetGrams(target: ProteinTarget, bodyKg: number): number | null;
export function targetReason(target: ProteinTarget, bodyKg: number): ReasonCode;
```

- The default is `{ kind: 'perKg', gPerKg: 1.6 }`. 1.6 g/kg is a common general figure for people
  who lift. The picker offers 1.2–2.2 in steps of 0.1, and its explanation says that "around
  1.4–2.2 g/kg is the range usually given for people who train; more than that adds little".
  These are starting values, not tuned to anyone.
- Weight comes from `settings.bodyWeightKg`, the latest weigh-in, as the rest of the app's
  comparisons do. With no weigh-in, the card says "Add your weight to get a target", which links to
  `/body/weight`, and suggests the fixed option.
- `fixed` is for anyone the per-kg number doesn't suit, for example someone with a lot of body fat, for
  whom total weight overstates the need. The explanation says so in one line. The app never asks
  for body fat.
- A target is never a limit: going over it is shown as "reached", never as a warning. Above 2.2 g/kg
  the picker says "more than the usual range".
- The reason is always visible under the target: "1.6 g × 81 kg (weigh-in 12 Nov)" or "Your own
  number".

### Day and week (calculated)

```ts
type DayProtein = { date: string; grams: number; state: 'reached' | 'close' | 'under' | 'logged' | 'none' };
export function dayProtein(entries: ProteinEntry[], date: string, target: number | null): DayProtein;
export function weekProtein(entries: ProteinEntry[], weekStart: string, target: number | null): {
  days: DayProtein[]; logged: number; reached: number; averageLogged: number;
};
```

- `close` is at least `CLOSE_SHARE = 0.8` of the target. The value is a starting one.
- `logged` is a day with entries but no target (per kg with no weigh-in): it counts as logged, never
  as under.
- **A day with no entries is `'none'`, never 0 g.** It counts as not logged everywhere: the week
  average is over logged days only, and N4's note needs enough logged days before it says anything.
  This matters more than anything else in this part, because a forgotten log would otherwise read
  as a day with no protein.
- The target for a past day reads the weight on that day (`weightOn()`), since the target followed
  the scales at the time. The target setting isn't stored per day, so a change applies to past days
  too, and the screen says "against today's target setting".
- A week is Monday to Sunday (`weekStart()`, src/lib/coach/summary.ts), as in plan-week.md phase 4.

### Creatine (src/lib/nutrition/creatine.ts, new)

The app follows the user's own routine and explains the general advice next to it. It doesn't
enforce a protocol.

**Routine (a setting).** A list of doses, each with grams, a time of day and which days it's for:

| Field | Values | Example |
|---|---|---|
| `when` | `'morning'`, `'preWorkout'`, `'postWorkout'`, `'evening'`, `'any'` | morning |
| `days` | `'every'`, `'workout'` (only on a day with a workout) | every |
| `grams` | 1–10 | 5 |
| `remindAt` | `'HH:MM'`, optional, for the calendar file below | 08:00 |

The default is one dose: 5 g, `'any'`, every day. A routine like "5 g every morning, and 5 g more
before training" is two doses: `{ morning, every, 5 }` and `{ preWorkout, workout, 5 }`.

**Cycle (optional, the user's own).** `cycle: { onDays, offDays, from }`, for example 30 on and 30 off.
The Today row then says "Day 12 of 30", or during the pause "Pause: 9 days left", with no check to tap.
The settings screen says in one line that general guidance doesn't call for cycling. It still follows
the user's plan when one is set. The cycle is a setting, not a fact: the doses actually taken are
the facts, so changing the cycle never rewrites history.

**What the user sees.**

- The Today card has one check per dose due today. A `'workout'` dose shows only once a workout has
  started that day.
- The logger has a chip at the top of a workout, "Creatine before training, 5 g", when a
  `preWorkout` dose is due and not yet taken. One tap logs it.
- A dose logged by hand (no slot) fills the first open slot due that day, `'every'` before
  `'workout'`, so the check and the chip never invite a second dose.
- A tap logs a dose for its slot at the current time, and another tap removes it. The Nutrition
  screen edits the grams and time for a day.

**The explanation** (general, under the routine; three languages):

> Common general advice is 3–5 g a day, every day. Taking it every day matters more than the time,
> and taking it with a meal is fine. At that dose the muscles fill up over about 3–4 weeks. A loading
> week of about 20 g a day, split into doses, gets there in about a week. After stopping, they take
> about 4–6 weeks to come back down. A missed day needs no double dose.

These are general figures for healthy adults, given as ranges with no promise attached. The app
doesn't calculate doses from body weight.

```ts
export function creatineRun(doses: CreatineDose[], routine: CreatineRoutine, today: string): {
  due: CreatineSlot[]; taken: CreatineDose[]; lastDays: number /* days with a dose, of 28 */;
  since?: string; cycle?: { phase: 'on' | 'off'; day: number; of: number };
};
```

- **The 28 days** is a display window, the same four weeks the app uses elsewhere (the pain hint). It
  roughly matches how long the muscles take to fill up or empty, so "24 of 28" says whether the habit
  has held long enough to matter. It's a starting value.
- **`since`** is the first day of the current run: the first dose after 28 days or more without one.
  It's the date N4 marks on charts.

**Reminders (N1.4), without a server.** The app has no backend, so it can't send push notifications.
Web Push needs a server to send them, and browsers never shipped notifications scheduled on the device.
What works on any phone is the phone's own calendar:

- Body → gear → "Add reminders to calendar" builds an `.ics` file on the device. Each dose with
  `remindAt` and `days: 'every'` becomes a recurring daily event with an alarm (`RRULE:FREQ=DAILY`,
  `VALARM`). With a cycle, the file holds the "on" stretches for the next 6 months as separate series.
  The calendar's own alarm does the reminding, so it works with the app closed and offline.
- The file goes out through the existing share/download path (`shareOrDownload()`,
  src/lib/db/backup.ts) and holds only the dose and the time, nothing else. Each event has a fixed
  `UID` per dose, so importing the file again updates rather than duplicates in calendars that support
  that. The screen says that a changed routine means sharing the file again, and that removing reminders is
  done in the calendar.
- A `'workout'` dose gets no calendar event, because the app can't know the day in advance. The
  logger chip is its reminder.

### Data model (version 6)

```ts
interface ProteinEntry {
  id: string;
  /** Local day it counts for (src/lib/dates.ts). */
  date: string;
  /** Grams of protein eaten: the fact every number is calculated from. */
  grams: number;
  /** Local time it was eaten, 'HH:MM'. Defaults to the time of logging; the sheet lets it change. */
  time?: string;
  /** When the row was logged, ms. Kept apart from `time`, since dinner is often logged the next day. */
  at?: number;
  /** Where the grams came from, as it was then; a later edit of the food never rewrites this. */
  food?: { id: string; label: string; amountG?: number; portions?: number };
}

interface Food {
  id: string;                     // 'food-…' for the user's own, catalogue id for a saved built-in one
  name: string;
  proteinPer100?: number;         // g per 100 g
  portionG?: number;              // grams in one portion
  proteinPerPortion?: number;     // when the label gives it per portion only
  barcode?: string;               // digits only (N3)
  source: 'own' | 'catalog' | 'online';
  /** Credit for online data, e.g. "Open Food Facts" (N3). */
  credit?: string;
  hidden?: boolean;
}

interface CreatineDose {
  id: string;
  date: string;
  /** Local time taken, 'HH:MM'. */
  time?: string;
  grams: number;
  /** The routine's slot it was logged for; none = logged by hand. */
  slot?: string;
}

type CreatineWhen = 'morning' | 'preWorkout' | 'postWorkout' | 'evening' | 'any';

interface CreatineSlot {
  id: string;
  when: CreatineWhen;
  days: 'every' | 'workout';
  grams: number;
  remindAt?: string;
}

interface CreatineRoutine {
  slots: CreatineSlot[];
  cycle?: { onDays: number; offDays: number; from: string };
}

interface NutritionSettings {
  protein: boolean;
  creatine: boolean;
  target: ProteinTarget;
  quick: [number, number, number];
  creatineRoutine: CreatineRoutine;
  /** N3: lookups in Open Food Facts; off until the user turns it on. */
  onlineLookup: boolean;
}

const DEFAULT_NUTRITION: NutritionSettings = {
  protein: false,
  creatine: false,
  target: { kind: 'perKg', gPerKg: 1.6 },
  quick: [10, 20, 30],
  creatineRoutine: { slots: [{ id: 'a', when: 'any', days: 'every', grams: 5 }] },
  onlineLookup: false,
};
```

- Raw facts only: an entry stores the grams eaten and a snapshot of what they came from. The state
  of a day, the week, the target in grams and every N4 reading are calculated.
- `this.version(6).stores({ proteinEntries: 'id, date', foods: 'id, barcode', creatineDoses: 'id, date' })`,
  with no upgrade step, so the tables start empty.
- `normalizeSettings()` gets `normalizeNutrition()`, for the same reason as `normalizePlan()` in
  plan-week.md: the merge is shallow, so the saved object is merged over `DEFAULT_NUTRITION` field by
  field. Switches go through `isTrue`. `gPerKg` must be 0.5–3.0, rounded to 0.1, and `grams` 10–400.
  Anything else in `target` gives the default. Each `quick` chip must be a whole 1–100, else its
  default. `creatineRoutine`: slots need an id, a known `when` and `days` and 1–10 g, else they're
  dropped; `remindAt` must be `HH:MM`; an empty list gives the default. `cycle` needs whole `onDays`
  and `offDays` of 1–180 and `isDay(from)`, else it's dropped. Unknown fields stay.
- `normalizeTables()`:
  - **Entries:** need `id`, `isDay(date)` and `0 < grams <= MAX_PROTEIN_G = 400`; otherwise the row is dropped.
    `at` is dropped when it isn't a finite number. `food` is dropped when it has no text `id` and `label`,
    and its amounts are dropped when they aren't positive. `time` is dropped unless it's a valid
    `HH:MM` (00:00–23:59).
  - **Foods:** need `id` and a text `name`. A number field that isn't positive and within bounds
    (protein per 100 g of 100 or less) is dropped. A food left with no protein value at all is
    dropped. `barcode` keeps digits only, 8–14 of them. An unknown `source` reads as `'own'`.
  - **Creatine:** needs `id`, `isDay(date)` and `0 < grams <= 50`. `time` follows the entries' rule;
    `slot` is dropped when it isn't text.
  - A file without one of these tables gives `[]`.
- `importHistory()`: entries, foods and doses are added when their id isn't stored (`newRows()`). The stored row wins on a clash, so importing the same backup twice adds
  nothing.

### Screens and text

- **Routes:** `/nutrition` joins `isKnownRoute()` (src/lib/router.svelte.ts). It isn't a tab, and
  it's reached from the Today card and from the Body tab (`/body`).
- **i18n:** new src/lib/i18n/messages/nutrition.ts, registered in src/lib/i18n/messages.ts. Grams go
  through `fmtNumber()`; "g" and "g/kg" are message keys, not literals. German and Russian labels on
  the chips and the card are checked at phone width.
- The add sheet and the editors use the existing sheet and dialog patterns
  (src/lib/ui/dialogs.svelte.ts), with no native `prompt`.

### Tests

- **migration.test.ts**, with `V6 = { ...V5, proteinEntries: 'id, date', foods: 'id, barcode', creatineDoses: 'id, date' }`:
  - opens v5 data with the three tables empty and everything else as stored;
  - restores a v2 backup with none of the keys as `[]`, and the settings without `nutrition` read
    `DEFAULT_NUTRITION`;
  - keeps a v6 entry, food and dose unchanged through backup and restore;
  - drops an entry with no date or with 0 or 900 g, and drops a bad `food` snapshot while keeping the entry;
  - drops a food with no protein value, and strips a bad barcode;
  - importing the same backup twice adds each row once;
  - a v5 tab overtaken by v6 data stops, as in the existing pattern.
- **settings tests:** a partial `nutrition` keeps its fields and fills the rest; `gPerKg` 4 → default;
  a quick chip of 0 → its default; a fixed target of 1000 → default.
- **protein.test.ts:**
  - `targetGrams` rounds to 5, and gives null with no weight on a per-kg target;
  - a day with no entries is `'none'`;
  - the week average is over logged days only;
  - a past day reads that day's weight.
- **creatine.test.ts:**
  - days of 28 count days with any dose, not doses;
  - `since` after a gap of 28 days;
  - a `'workout'` slot is due only once a workout has started that day;
  - a cycle reads its day and phase, and nothing is due during the pause;
  - a second tap removes the dose.
- **calendar.test.ts:**
  - the `.ics` holds one daily series per `remindAt` slot with a fixed `UID`;
  - a cycle gives "on" stretches only;
  - `'workout'` slots are left out;
  - no text but the dose and the time goes in.

---

## Phase N2. Built-in foods (nothing stored)

### What the user gets

The add sheet's search also finds a short list of everyday foods (quark, eggs, chicken breast,
lentils, tofu, skyr, tuna, oats…) in the user's language, each with protein per 100 g and a usual
portion. Picking one works like an own food. "Save as a food" copies it into `foods` with
`source: 'catalog'`, so the user can change the portion.

### Static table: src/lib/catalog/foods.ts

```ts
interface CatalogFood {
  id: string;                         // 'food-quark-lowfat': never changes, as exercise ids
  names: Record<Lang, string>;
  proteinPer100: number;
  portionG?: number;
}
```

- **Size and scope:** about 150–250 generic foods, a few tens of KB. No brands: branded products come
  from the user's own presets or from N3.
- **Source:** the values come from the Bundeslebensmittelschlüssel (BLS), the German national food
  database from the Max Rubner-Institut. Version 4.0 has been free to use since December 2025 and
  holds more than 7,000 foods. The build only takes protein per 100 g for the foods picked. The licence
  terms on blsdb.de are checked before the first values are copied, and the exercise page's credit
  pattern gives a credit line ("Values: BLS 4.0, MRI") in the add sheet.
- **Not bundling all of the BLS:** its names are German only, most of its rows are dishes nobody
  will search for, and the size would go into every install for a feature that's off by default.
- **Names:** three-language names, like exercises. The interface language picks the name, and the
  search matches all three, so "Quark" finds "творог".
- **Coverage test:** src/lib/catalog/foods.test.ts checks ids are unique and `food-`, protein is
  0–100, portions are positive, and every food has three names.

---

## Phase N3. Online lookup in Open Food Facts (opt-in)

This is the one feature that talks to another site. The owner approved it on 2026-11-30, on one
condition: being online must never be needed for anything that exists. Without a connection, or
when Open Food Facts is down or refuses the request, only the online lookup doesn't work, and the
rest of the app behaves exactly as it does today.

Step N3.0 adds this line to CLAUDE.md (Scope), in the same commit as the code:

> Food lookup (Open Food Facts) is the only network call. It's off until the user turns it on, runs
> only on a tap, and sends only a barcode or the typed search text. Nothing else waits for it or
> needs it: offline, only the lookup is unavailable.

### Never blocking

- **No network on start.** Opening the app, Today, the logger, the add sheet and saving entries make
  no request. The service worker precaches the app as today and never depends on the lookup.
- **Lazy and separate.** `lookup.ts` and the scanner are dynamic imports, loaded only when the user
  taps the barcode button or "Search online". If that chunk or the `.wasm` fails to load, the button
  says so, and the sheet keeps working.
- **A timeout on every call.** `AbortController` cancels it after `LOOKUP_TIMEOUT_MS = 8000`. Nothing
  waits for a response before it can be saved: "Just grams", local foods and the built-in list stay
  usable while a lookup runs.
- **Errors stay in the sheet.** A failed lookup shows one line in the sheet ("Offline", "No answer
  from Open Food Facts", "Not found") with "Type the grams" next to it. There's no global error, no
  toast that interrupts the workout and no retry loop.
- **Offline is checked first.** With `navigator.onLine` false, the online row reads "Offline" and
  makes no request. Barcodes that are already saved are still found locally.
- **Turning it off** (or never on) hides the online parts entirely.

### What the user gets

- With Body → gear → "Look up products online" on, the add sheet has a barcode button and
  a "Search online" row under the local results.
- A barcode is read with the camera on both phones, through one API. Chrome on Android has
  `BarcodeDetector` built in. iOS Safari has it only behind a setting, so the npm package
  `barcode-detector` fills it in, using ZXing compiled to WebAssembly, and only where the built-in
  one is missing. The camera comes from `getUserMedia`, which also works in an installed PWA on iOS.
  - **The `.wasm` ships with the app.** By default the package fetches it from jsDelivr, so its path
    is set to a local file in `public/`. It's loaded lazily the first time the scanner opens, then
    cached by the service worker, so scanning works offline and the first screen doesn't get bigger.
    N3.1 measures its size at build. If it's too large, a zbar.wasm polyfill is the lighter option,
    reportedly about 200 KB.
  - **Typing the digits** stays as the fallback when the camera is refused or missing.
- The result shows the product name, brand, protein per 100 g and the portion if the label gives
  one, with "Data: Open Food Facts". Using it saves it to `foods` with `source: 'online'`, its
  barcode and `credit`. From then on it's an own food: offline, editable, found by barcode with no
  request.
- With no connection the button says "Offline: type the grams or add it as your own food". Nothing
  is queued for later.

### How it calls (src/lib/nutrition/lookup.ts, new)

- **Barcode lookup:**
  `GET https://world.openfoodfacts.org/api/v2/product/{barcode}?fields=product_name,product_name_de,product_name_en,product_name_ru,brands,nutriments,serving_quantity`.
  It reads `nutriments.proteins_100g` and `serving_quantity`. A product with no protein value is
  shown as "no protein on this product's page", and the grams field opens.
- **Text search:** only on submit, never as the user types. Open Food Facts limits searches much more
  tightly than product reads, at about 10 a minute against 100. A 503 shows "busy, try again" with no
  retry loop.
- **What's sent:** no key, no account, no cookie, nothing from the user's data. Browsers don't let a
  page set `User-Agent`, so the request goes as the browser makes it.
- **Caching:** the service worker doesn't cache these responses (no `runtimeCaching` for them in
  vite.config). The saved food is the cache.
- **Before building:** a short spike checks from the deployed origin that CORS allows the request.
  If it doesn't, N3 stops there: no proxy, since the app has no backend.

### Tests

- lookup.test.ts with a mocked `fetch`:
  - maps a product to a food;
  - handles no protein, a 404, a 503 and being offline;
  - never sends a request while `onlineLookup` is off, or while offline;
  - aborts after the timeout, and the sheet can still save "Just grams" while a lookup runs;
  - a failed dynamic import of the scanner leaves the sheet working;
  - the URL holds only the barcode or the search text.
- privacy.test.ts (src/lib/db/privacy.test.ts already exists) gains a check that no other module calls
  `fetch` to another origin.

---

## Phase N4. Context in training screens (nothing stored)

The rule for this whole phase is that nutrition is shown next to training and never steers it. No
weight, set, Focus pick or rotation choice reads protein or creatine. Nutrition doesn't move the off-day logic
either: only the user's tags do that.

### Where it shows

- **Week screen (plan-week.md phase 4, `/week`):** under the Mon–Sun strip, one protein row (a dot a
  day: reached, close, under, or empty for not logged) and one creatine row. Tapping either opens
  `/nutrition` on that day. With both off, there are no rows.
- **Workout summary (`/summary/:id`):** one chip, "+ Protein", for the shake after training, which
  opens the add sheet for the workout's day. It shows no protein figure, since the day isn't over
  when the summary shows.
- **Body tab (`/body`):** weekly charts of protein against the target (average of logged days, last 8
  weeks) and creatine days a week. It's shown only when that part is on and something is logged.
- **Body weight (`/body/weight`):** the chart marks the day a creatine run started (`since`), with "In the
  first weeks creatine often adds 1–2 kg, mostly water". This is the one place where creatine is
  directly related to a number in the app. Since comparisons hold every session at the latest weight,
  a bodyweight exercise's status moves with it. The note explains why.
- **Exercise chart:** the same `since` marker, with no claim attached. It's a date on the line and
  nothing more.

### The careful note (src/lib/nutrition/context.ts, new)

```ts
export function proteinDipNote(input: {
  statuses: { exerciseId: string; state: ExerciseState }[];   // main lifts, exerciseStatus()
  entries: ProteinEntry[]; target: number | null; notes: ExerciseNote[]; today: string;
}): ProteinDipNote | null;
```

It's shown on Progress (the weekly charts are on the Body tab), only when all of these hold:

- at least 2 main lifts are `'stalled'` or `'dropping'` (src/lib/coach/status.ts), and none of
  them is `'returning'` from a break, because a break explains it better;
- in the last `DIP_DAYS = 14` days at least `MIN_LOGGED = 6` days were logged, and protein was
  `'under'` on at least half of the logged days;
- there's a target.

Its text says what was seen and what wasn't proven: "Protein was under your target on 6 of 9 logged
days while bench press and squat dipped. That can be part of it, but sleep, stress and time off matter
too. This doesn't show a cause." When the same 14 days hold `tired`, `poorSleep` or `sick` tags
(src/lib/notes/tags.ts), the note names them first. It never appears on Today or in the logger.
Dismissing it saves the date under the localStorage key `nutrition.dipNote`, read in try/catch, and
the note comes back at the earliest 28 days later.

It works in one direction only. There's no "you progressed thanks to protein" message, and no
creatine version of the note, and no comparison between "on" and "off" stretches of a cycle. Those
stretches differ in too much else to show anything.

### Tests

context.test.ts:

- no note with fewer than 6 logged days;
- no note when a lift is `'returning'`;
- tags are named first;
- not-logged days never count as under;
- dismissal comes back after 28 days;
- a bad localStorage value reads as not dismissed.

Coach tests check that no plan, suggestion or Focus result changes when the nutrition tables are filled.

---

## Steps

Each step is run on its own and checked as in plan-week.md: `npm test`, `npm run check` with 0 errors
and 0 warnings, and `npm run build`, plus a browser check at phone width for a step with a screen. It's
committed and pushed to `main` once green.

| Step | What | Schema | Fits with plan-week.md |
|---|---|---|---|
| N1.1 | Tables, `normalizeTables()`, `normalizeNutrition()`, backup and import, migration tests | v6 | After plan-week (done) |
| N1.2 | `protein.ts`, `creatine.ts` and their tests | — | Independent |
| N1.3 | Today card, add sheet, Nutrition screen, its settings (Body tab's gear), logger chip for a pre-workout dose, i18n | — | Independent; best before phase 4 so the Week screen can show it |
| N1.4 | Calendar reminders (`.ics` through `shareOrDownload()`) | — | Independent |
| N2.1 | `foods.ts` from BLS 4.0 (licence checked first), three-language names, test, credit | — | Independent |
| N3.0 | CORS spike from the deployed origin; CLAUDE.md line (approved 2026-11-30) | — | Independent |
| N3.1 | `lookup.ts`, barcode (`BarcodeDetector` + the `barcode-detector` polyfill with a local `.wasm`, size measured), saving to `foods` | — | Independent |
| N4.1 | Progress section, body weight and exercise chart markers, summary chip | — | After N1 |
| N4.2 | Week screen rows | — | After plan-week step 4.3 |
| N4.3 | `proteinDipNote()` | — | After N1, with weeks of data to try it on |

## What not to build

- **Calories, fat, carbs, fibre and water.** This is a protein and creatine log, not a diet app. A
  second number to chase makes logging slower for everyone.
- **A meal plan, recipes, or per-meal targets and scoring.** Spreading protein over meals is at most
  one line of explanation.
- **Photo recognition of food,** or any AI that guesses grams.
- **The whole BLS or Open Food Facts bundled** in the app.
- **Other supplements** beyond creatine. A user who wants more can log protein from a shake as food.
- **Creatine dose advice by body weight, or an automatic loading phase.** The routine is the user's.
  A loading week is just a routine with more doses, set by hand.
- **Push notifications.** They need a server. Reminders go through the phone's calendar.
- **Any change to training from nutrition:** no held weight, no fewer sets, no off-day without a tag.
- **Claims of results, streak pressure** ("don't break your streak!") **or red warnings** for being
  over target.
- **Medical advice.** There's one general line, and the rest is up to the user and their doctor.

## Risks and open questions

1. **Not logged vs zero.** Every reading treats a day with no entries as not logged. The UI must
   make the difference visible (an empty dot, never a red one), or people will feel judged for days they
   didn't log.
2. **Per-kg targets for heavy users.** Total weight overstates the need with a lot of body fat. The
   fixed target is the way out, and the explanation says so. There's no body fat or lean mass input.
3. **Schema numbering.** Plan-week took 3–5, so nutrition is 6.
4. **CORS and iOS for N3.** If Open Food Facts refuses cross-origin calls from the site, N3 isn't
   built, since there's no backend for a proxy. iOS scans through the WebAssembly polyfill, so its
   size and speed on an iPhone are checked in N3.1.
5. **Network call vs CLAUDE.md.** N3 is the first request to another site. It stays opt-in, on a
   tap, and sends only the barcode or the search text. Approved on 2026-11-30, on condition that it never
   blocks anything ("Never blocking" above); the CLAUDE.md line goes in with N3.0.
6. **BLS licence.** It's free since 4.0, but the exact terms (credit, redistribution in an app) are
   checked on blsdb.de before N2.1 copies any values.
7. **Protein powder varies** (about 60–90 g per 100 g). The built-in list has no generic powder,
   and the add sheet asks for the label's figure as an own food.
8. **The dip note's thresholds** (14 days, 6 logged, half under) are starting values, checked
   against invented multi-week fixtures before N4.3 ships.
9. **Late dinners after midnight** count for the day chosen in the sheet, which defaults to today.
   There's no automatic cut-off at 4 am. That would surprise as often as it helps.
10. **Calendar reminders don't follow the app.** Once the `.ics` is in the calendar, a changed routine
    needs the file shared again. Calendars treat a repeated `UID` differently: some update the
    event, some add a copy. Removing reminders is done in the calendar. Step N1.4 is checked on an
    iPhone (Calendar) and on Android (Google Calendar) before it ships.
11. **The trainer's routine vs general advice.** 5 g in the morning plus 5 g before training, a month on
    and a month off, is a valid routine for the app to follow. Where it differs from general advice
    (cycling isn't needed, and stores take about 4–6 weeks to drop after stopping), the settings
    screen says so in one neutral line. It never blocks the routine or argues with it.
