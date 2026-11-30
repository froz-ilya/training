<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import Sheet from '../components/Sheet.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import AddProteinSheet from '../components/nutrition/AddProteinSheet.svelte';
  import CreatineChecks from '../components/nutrition/CreatineChecks.svelte';
  import FoodForm from '../components/nutrition/FoodForm.svelte';
  import WeekStrip from '../components/nutrition/WeekStrip.svelte';
  import { weekStart } from '../lib/coach/summary';
  import { fmtDate, fromISODate, isDay, toISODate } from '../lib/dates';
  import { db } from '../lib/db/schema';
  import { locale, t, tn } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { CREATINE_WINDOW_DAYS, creatineRun } from '../lib/nutrition/creatine';
  import { dayProtein, targetOn, weekProtein } from '../lib/nutrition/protein';
  import { byTime, deleteCreatineDose, fieldNumber, parseAmount, saveCreatineDose, timeOf, workoutOn } from '../lib/nutrition/store';
  import { cycleText, dayLabel, doseLabel, entryLabel, fmtG, fmtTime, foodFacts } from '../lib/nutrition/text';
  import { go, route } from '../lib/router.svelte';
  import { settings } from '../lib/settings.svelte';
  import { today as clock } from '../lib/today.svelte';
  import { writeFailed } from '../lib/nutrition/failed';
  import { MAX_CREATINE_DOSE_G } from '../lib/db/safety';
  import { newId } from '../lib/db/schema';
  import { confirmAction, showToast } from '../lib/ui/dialogs.svelte';
  import type { CreatineDose, Food, ProteinEntry } from '../lib/types';

  /**
   * Питание (Nutrition), `/nutrition`: a day at a time with ‹ ›, its entries and creatine checks, the
   * week Mon–Sun, and the user's foods. `?day=YYYY-MM-DD` opens on that day.
   */
  /** Follows the clock, so the screen moves on past midnight. */
  const today = $derived(clock.date);
  const asked = route.query.get('day');
  let day = $state(isDay(asked) && asked <= clock.date ? asked : clock.date);

  function shift(date: string, days: number): string {
    const next = fromISODate(date);
    next.setDate(next.getDate() + days);
    return toISODate(next);
  }

  const data = live(
    async (date: string) => {
      const monday = weekStart(date);
      const [week, doses, workoutThatDay, foods, weights] = await Promise.all([
        db.proteinEntries.where('date').between(monday, shift(monday, 6), true, true).toArray(),
        db.creatineDoses.toArray(),
        workoutOn(date),
        db.foods.toArray(),
        db.bodyWeights.orderBy('date').toArray(),
      ]);
      return { date, week, doses, workoutThatDay, foods, weights };
    },
    () => day,
  );

  const nutrition = $derived(settings.nutrition);
  /**
   * The day the content shows: the one loaded. While another day loads, the last one stays on screen
   * rather than flashing an empty day, which would read as nothing eaten.
   */
  const view = $derived(data.value);
  const shown = $derived(view?.date ?? day);
  const targetFor = (date: string) => targetOn(nutrition.target, view?.weights ?? [], date);
  const entries = $derived(byTime((view?.week ?? []).filter((entry) => entry.date === shown)));
  const summary = $derived(dayProtein(view?.week ?? [], shown, targetFor(shown)));
  const target = $derived(targetFor(shown));
  const week = $derived(weekProtein(view?.week ?? [], shown, targetFor));
  const run = $derived(view ? creatineRun(view.doses, nutrition.creatineRoutine, shown, view.workoutThatDay) : null);
  const doses = $derived(run ? [...run.taken].sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '')) : []);
  const collator = $derived(new Intl.Collator(locale()));
  const foods = $derived((data.value?.foods ?? []).filter((food) => !food.hidden).sort((a, b) => collator.compare(a.name, b.name)));

  // ---------- Protein ----------

  let adding = $state(false);
  let editingEntry = $state<ProteinEntry | undefined>(undefined);

  function addEntry() {
    editingEntry = undefined;
    adding = true;
  }

  function editEntry(entry: ProteinEntry) {
    editingEntry = entry;
    adding = true;
  }

  // ---------- Foods ----------

  let foodOpen = $state(false);
  let editingFood = $state<Food | undefined>(undefined);
  /** Remounts the form for each food. */
  let foodKey = $state(0);

  function openFood(food?: Food) {
    editingFood = food;
    foodKey++;
    foodOpen = true;
  }

  // ---------- Creatine doses ----------

  let doseOpen = $state(false);
  let editingDose = $state<CreatineDose | undefined>(undefined);
  let doseGrams = $state('');
  let doseTime = $state('');
  let doseBusy = $state(false);
  const uid = $props.id();
  const doseValue = $derived(parseAmount(doseGrams, MAX_CREATINE_DOSE_G));

  function openDose(dose?: CreatineDose) {
    editingDose = dose;
    doseGrams = fieldNumber(dose?.grams ?? nutrition.creatineRoutine.slots[0]?.grams ?? 5);
    doseTime = dose ? (dose.time ?? '') : shown === today ? timeOf() : '';
    doseOpen = true;
  }

  async function saveDose(e: SubmitEvent) {
    e.preventDefault();
    if (doseValue === null || doseBusy) return;
    const base: CreatineDose = editingDose ? ($state.snapshot(editingDose) as CreatineDose) : { id: newId(), date: shown, grams: doseValue };
    const row: CreatineDose = { ...base, grams: doseValue, time: doseTime };
    if (!/^\d{2}:\d{2}$/.test(doseTime)) delete row.time;
    doseBusy = true;
    try {
      await saveCreatineDose(row);
      doseOpen = false;
    } catch (err) {
      writeFailed(err);
    } finally {
      doseBusy = false;
    }
  }

  async function removeDose() {
    if (!editingDose || doseBusy) return;
    if (!(await confirmAction({ title: t('nutrition.dose.deleteConfirm'), confirmLabel: t('common.delete'), destructive: true }))) return;
    doseBusy = true;
    try {
      const removed = await deleteCreatineDose(editingDose.id);
      doseOpen = false;
      if (removed) showToast(t('nutrition.dose.removed'), { actionLabel: t('common.undo'), onAction: () => void saveCreatineDose(removed).catch(writeFailed) });
    } catch (err) {
      writeFailed(err);
    } finally {
      doseBusy = false;
    }
  }
</script>

<div class="page">
  <Header title={t('nutrition.title')} backTo="/">
    {#snippet actions()}
      <button class="icon-btn" aria-label={t('nutrition.settings.title')} onclick={() => go('/nutrition-settings')}><Icon name="gear" /></button>
    {/snippet}
  </Header>

  {#if !nutrition.protein && !nutrition.creatine}
    <div class="empty">
      <p>{t('nutrition.off')}</p>
      <a class="btn btn-ghost" href="#/nutrition-settings">{t('nutrition.off.open')}</a>
    </div>
  {:else if !data.value}
    <Skeleton lines={5} />
  {:else}
    <div class="content-in">
      <div class="day-nav">
        <button class="icon-btn" aria-label={t('nutrition.day.prev')} onclick={() => (day = shift(day, -1))}><Icon name="back" /></button>
        <div class="day-title">
          <b>{dayLabel(day, today)}</b>
          {#if day === today || day === shift(today, -1)}<span class="muted small">{fmtDate(day, { day: 'numeric', month: 'long' })}</span>{/if}
        </div>
        <button class="icon-btn" aria-label={t('nutrition.day.next')} disabled={day >= today} onclick={() => (day = shift(day, 1))}><Icon name="chevron" /></button>
      </div>

      {#if nutrition.protein}
        <section class="section first">
          <h2 class="section-title">{t('nutrition.protein')}</h2>
          <div class="card total">
            {#if summary.state === 'none'}
              <!-- Not logged is not 0 g: no number, only the target. -->
              <b class="amount quiet">{t('nutrition.day.notLogged')}</b>
              {#if target !== null}<span class="muted small">{t('nutrition.day.target', { g: fmtG(target) })}</span>{/if}
            {:else}
              <b class="amount">
                {target === null ? t('nutrition.card.eaten', { eaten: Math.round(summary.grams) }) : t('nutrition.card.of', { eaten: Math.round(summary.grams), target })}
              </b>
              {#if target !== null}
                <div class="bar" aria-hidden="true"><span style:width="{Math.min(1, summary.grams / target) * 100}%"></span></div>
              {/if}
            {/if}
            {#if shown !== today}<span class="muted small">{t('nutrition.day.againstToday')}</span>{/if}
          </div>

          {#if entries.length}
            <div class="list entries">
              {#each entries as entry (entry.id)}
                <button type="button" class="list-item" onclick={() => editEntry(entry)}>
                  <span class="time muted">{fmtTime(entry.time)}</span>
                  <span class="grow title">{entryLabel(entry)}</span>
                  <b class="grams">{fmtG(entry.grams)}</b>
                </button>
              {/each}
            </div>
          {:else}
            <p class="muted small note">{t('nutrition.day.empty')}</p>
          {/if}
          <button class="btn btn-block add" onclick={addEntry}><Icon name="plus" size={20} />{t('nutrition.day.add')}</button>
        </section>
      {/if}

      {#if nutrition.creatine && run}
        <section class="section">
          <h2 class="section-title">{t('nutrition.creatine')}</h2>
          <div class="card creatine">
            {#if run.due.length}
              <CreatineChecks {run} date={shown} />
            {:else}
              <p class="muted small none">{t('nutrition.dose.none')}</p>
            {/if}
            <p class="muted small line">
              {#if run.cycle}{cycleText(run.cycle)} · {/if}{t('nutrition.last', { n: run.lastDays, days: CREATINE_WINDOW_DAYS })}
            </p>
          </div>
          {#if doses.length}
            <div class="label doses-label">{t('nutrition.doses')}</div>
            <div class="list">
              {#each doses as dose (dose.id)}
                <button type="button" class="list-item" onclick={() => openDose(dose)}>
                  <span class="time muted">{fmtTime(dose.time)}</span>
                  <span class="grow title">{doseLabel(dose, nutrition.creatineRoutine.slots)}</span>
                  <Icon name="edit" size={18} />
                </button>
              {/each}
            </div>
          {/if}
          <button class="btn btn-ghost btn-block add" onclick={() => openDose()}><Icon name="plus" size={20} />{t('nutrition.dose.add')}</button>
        </section>
      {/if}

      {#if nutrition.protein}
        <section class="section">
          <h2 class="section-title">{t('nutrition.week.title')}</h2>
          <div class="card">
            <WeekStrip days={week.days} selected={day} {today} onpick={(date) => (day = date <= today ? date : day)} />
            <p class="small week-line">
              {week.logged ? tn('nutrition.week.average', week.logged, { g: fmtG(week.averageLogged) }) : t('nutrition.week.nothing')}
            </p>
            <p class="muted small legend">{t('nutritionContext.legend')}</p>
          </div>
        </section>

        <section class="section">
          <h2 class="section-title">{t('nutrition.foods.title')}</h2>
          {#if foods.length}
            <div class="list">
              {#each foods as food (food.id)}
                <button type="button" class="list-item" onclick={() => openFood(food)}>
                  <span class="grow body">
                    <span class="title">{food.name}</span>
                    <span class="sub">{foodFacts(food)}</span>
                  </span>
                  <Icon name="chevron" size={18} />
                </button>
              {/each}
            </div>
          {:else}
            <p class="muted small note">{t('nutrition.foods.empty')}</p>
          {/if}
          <button class="btn btn-ghost btn-block add" onclick={() => openFood()}><Icon name="plus" size={20} />{t('nutrition.food.new')}</button>
        </section>
      {/if}
    </div>
  {/if}
</div>

{#if nutrition.protein}
  <AddProteinSheet bind:open={adding} date={shown} entry={editingEntry} />

  <Sheet bind:open={foodOpen} title={editingFood ? t('nutrition.food.edit') : t('nutrition.food.new')}>
    {#key foodKey}
      <FoodForm food={editingFood} onsaved={() => (foodOpen = false)} onhidden={() => (foodOpen = false)} />
    {/key}
  </Sheet>
{/if}

<Sheet bind:open={doseOpen} title={t('nutrition.dose.edit')}>
  <form class="stack" onsubmit={saveDose}>
    <div class="dose-fields">
      <div class="field">
        <label class="label" for="{uid}-dose-grams">{t('nutrition.dose.grams')}</label>
        <input id="{uid}-dose-grams" class="input" type="text" inputmode="decimal" autocomplete="off" bind:value={doseGrams} />
      </div>
      <div class="field">
        <label class="label" for="{uid}-dose-time">{t('nutrition.add.time')}</label>
        <input id="{uid}-dose-time" class="input" type="time" bind:value={doseTime} />
      </div>
    </div>
    <button class="btn btn-primary btn-block" type="submit" disabled={doseValue === null || doseBusy}>{t('common.save')}</button>
    {#if editingDose}
      <button class="btn btn-danger btn-block" type="button" disabled={doseBusy} onclick={removeDose}>{t('common.delete')}</button>
    {/if}
  </form>
</Sheet>

<style>
  .day-nav {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 -8px;
  }
  .day-nav .icon-btn:disabled {
    opacity: 0.3;
  }
  .day-title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .day-title b {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 800;
    text-transform: capitalize;
  }
  .first {
    margin-top: 16px;
  }
  .total {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .amount {
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
  }
  .amount.quiet {
    font-size: 20px;
    color: var(--muted);
  }
  .bar {
    height: 6px;
    border-radius: 3px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent-bar);
  }
  .entries {
    margin-top: 12px;
  }
  .time {
    flex-shrink: 0;
    min-width: 44px;
    font-variant-numeric: tabular-nums;
    font-size: 14px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .grams {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
  }
  .body {
    display: flex;
    flex-direction: column;
  }
  .add {
    margin-top: 12px;
  }
  .note {
    margin: 12px 4px 0;
  }
  .creatine {
    padding-top: 6px;
    padding-bottom: 12px;
  }
  .none {
    margin: 10px 0 4px;
  }
  .line {
    margin: 4px 0 0;
  }
  .doses-label {
    margin: 14px 4px 8px;
  }
  .week-line {
    margin: 12px 4px 0;
  }
  .legend {
    margin: 4px 4px 0;
  }
  .dose-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
</style>
