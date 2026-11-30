<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import { isTime, toISODate } from '../lib/dates';
  import { shareOrDownload } from '../lib/db/backup';
  import { db, newId } from '../lib/db/schema';
  import { fmtNumber, t } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { targetGrams, targetReason, USUAL_MAX_G_PER_KG } from '../lib/nutrition/protein';
  import { fixedTargetFrom } from '../lib/nutrition/store';
  import { creatineIcs, reminderSlots } from '../lib/nutrition/calendar';
  import { fmtG, reasonText, slotLabel } from '../lib/nutrition/text';
  import { showToast } from '../lib/ui/dialogs.svelte';
  import {
    CREATINE_CYCLE_DAYS,
    CREATINE_SLOT_G,
    normalizeNutrition,
    PROTEIN_FIXED_G,
    PROTEIN_PER_KG,
    QUICK_CHIP_G,
    saveSettings,
    settings,
  } from '../lib/settings.svelte';
  import { writeFailed } from '../lib/nutrition/failed';
  import type { CreatineDays, CreatineSlot, CreatineWhen, NutritionSettings } from '../lib/types';

  /**
   * Body's settings (`/nutrition-settings`, the gear on the Body tab): the two switches, the online lookup's switch (N3), the protein target and its reason,
   * the quick chips, the creatine routine and its optional cycle, and the one note on general guidance.
   */

  /** The per-kg picker: from 1.2 in steps of 0.1. Above 2.2 it says "more than the usual range". */
  const PICKER_MIN = 1.2;
  /** The range the explanation names as the one usually given for people who train. */
  const USUAL_MIN_G_PER_KG = 1.4;
  /** Starting values when the user switches to them: suit anyone, changed in a tap. */
  const PER_KG_START = 1.6;
  const CYCLE_START = 30;
  const SLOT_STEP = 0.5;

  const WHEN: CreatineWhen[] = ['any', 'morning', 'preWorkout', 'postWorkout', 'evening'];
  const DAYS: CreatineDays[] = ['every', 'workout'];

  const uid = $props.id();
  const nutrition = $derived(settings.nutrition);
  const latest = live(() => db.bodyWeights.orderBy('date').last());
  const reason = $derived(targetReason(nutrition.target, settings.bodyWeightKg, latest.value?.date));
  const grams = $derived(targetGrams(nutrition.target, settings.bodyWeightKg));

  /** Applies a change to a copy, reads it back as stored settings are read, and saves it. */
  function update(change: (next: NutritionSettings) => void) {
    const next = $state.snapshot(settings.nutrition) as NutritionSettings;
    change(next);
    settings.nutrition = normalizeNutrition(next);
    saveSettings().catch(writeFailed);
  }

  const round1 = (n: number) => Math.round(n * 10) / 10;

  function stepPerKg(direction: 1 | -1) {
    if (nutrition.target.kind !== 'perKg') return;
    const next = round1(nutrition.target.gPerKg + direction * 0.1);
    if (next < Math.min(PICKER_MIN, nutrition.target.gPerKg) || next > PROTEIN_PER_KG.max) return;
    update((n) => (n.target = { kind: 'perKg', gPerKg: next }));
  }

  function setKind(kind: 'perKg' | 'fixed') {
    if (nutrition.target.kind === kind) return;
    // Seeded from today's target, kept within what a fixed target may be, or normalize would reset it.
    const seed = fixedTargetFrom(grams);
    update((n) => (n.target = kind === 'fixed' ? { kind, grams: seed } : { kind, gPerKg: PER_KG_START }));
  }

  /** A whole number typed in a field, or null when it's not one within `range`. */
  function whole(value: string, range: { min: number; max: number }): number | null {
    const n = Number(value.trim());
    return value.trim() && Number.isInteger(n) && n >= range.min && n <= range.max ? n : null;
  }

  function setFixed(input: HTMLInputElement) {
    const n = whole(input.value, PROTEIN_FIXED_G);
    if (n === null) {
      if (nutrition.target.kind === 'fixed') input.value = String(nutrition.target.grams);
      return;
    }
    update((next) => (next.target = { kind: 'fixed', grams: n }));
  }

  function setQuick(i: number, input: HTMLInputElement) {
    const n = whole(input.value, QUICK_CHIP_G);
    if (n === null) {
      input.value = String(nutrition.quick[i]);
      return;
    }
    update((next) => (next.quick[i] = n));
  }

  // ---------- Creatine ----------

  function setSlot(id: string, change: Partial<CreatineSlot>) {
    update((n) => (n.creatineRoutine.slots = n.creatineRoutine.slots.map((slot) => (slot.id === id ? { ...slot, ...change } : slot))));
  }

  function stepSlot(slot: CreatineSlot, direction: 1 | -1) {
    const next = round1(slot.grams + direction * SLOT_STEP);
    if (next >= CREATINE_SLOT_G.min && next <= CREATINE_SLOT_G.max) setSlot(slot.id, { grams: next });
  }

  /** A reminder time for the calendar file, or none when the field is cleared. */
  function setRemindAt(id: string, value: string) {
    update((n) => {
      const slot = n.creatineRoutine.slots.find((s) => s.id === id);
      if (!slot) return;
      if (isTime(value)) slot.remindAt = value;
      else delete slot.remindAt;
    });
  }

  /** The reminders file for the routine as it is now, or null when there's nothing to add. */
  function buildIcs(): string | null {
    const now = new Date();
    return creatineIcs($state.snapshot(nutrition.creatineRoutine) as NutritionSettings['creatineRoutine'], {
      today: toISODate(now),
      now: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      stamp: now,
      summary: (slot) => slotLabel({ when: 'any', grams: slot.grams }),
    });
  }

  const reminders = $derived(reminderSlots(nutrition.creatineRoutine));
  /** Why the button is off: no every-day dose, no time set, or no day on in the cycle within the horizon. */
  const nothing = $derived.by((): 'workoutOnly' | 'none' | 'later' | null => {
    if (!nutrition.creatineRoutine.slots.some((slot) => slot.days === 'every')) return 'workoutOnly';
    if (!reminders.length) return 'none';
    return buildIcs() ? null : 'later';
  });
  let sharing = $state(false);

  /** Builds the reminders file on the device and hands it to the share sheet, or downloads it. */
  async function addReminders() {
    if (sharing) return;
    sharing = true;
    try {
      const ics = buildIcs();
      if (!ics) return;
      const result = await shareOrDownload(new Blob([ics], { type: 'text/calendar' }), 'creatine.ics');
      if (result === 'downloaded') showToast(t('nutrition.calendar.downloaded'), { timeout: 8000 });
    } catch (error) {
      console.error(error);
      showToast(t('nutrition.calendar.failed'), { timeout: 8000 });
    } finally {
      sharing = false;
    }
  }

  function addSlot() {
    update((n) => n.creatineRoutine.slots.push({ id: newId(), when: 'preWorkout', days: 'workout', grams: 5 }));
  }

  function removeSlot(id: string) {
    if (nutrition.creatineRoutine.slots.length < 2) return;
    update((n) => (n.creatineRoutine.slots = n.creatineRoutine.slots.filter((slot) => slot.id !== id)));
  }

  function toggleCycle(on: boolean) {
    update((n) => {
      if (on) n.creatineRoutine.cycle = { onDays: CYCLE_START, offDays: CYCLE_START, from: toISODate() };
      else delete n.creatineRoutine.cycle;
    });
  }

  function setCycleDays(key: 'onDays' | 'offDays', input: HTMLInputElement) {
    const cycle = nutrition.creatineRoutine.cycle;
    if (!cycle) return;
    const n = whole(input.value, CREATINE_CYCLE_DAYS);
    if (n === null) {
      input.value = String(cycle[key]);
      return;
    }
    update((next) => {
      if (next.creatineRoutine.cycle) next.creatineRoutine.cycle[key] = n;
    });
  }

  function setCycleFrom(value: string) {
    if (!value) return;
    update((next) => {
      if (next.creatineRoutine.cycle) next.creatineRoutine.cycle.from = value;
    });
  }
</script>

<div class="page">
  <Header title={t('nutrition.settings.title')} backTo="/body" />

  <div class="content-in">
    <div class="list">
      <div class="list-item">
        <label class="grow title" for="{uid}-protein">{t('nutrition.settings.protein')}</label>
        <input id="{uid}-protein" type="checkbox" role="switch" checked={nutrition.protein} onchange={(e) => update((n) => (n.protein = e.currentTarget.checked))} />
      </div>
      <div class="list-item">
        <label class="grow title" for="{uid}-creatine">{t('nutrition.settings.creatine')}</label>
        <input id="{uid}-creatine" type="checkbox" role="switch" checked={nutrition.creatine} onchange={(e) => update((n) => (n.creatine = e.currentTarget.checked))} />
      </div>
    </div>
    <p class="hint small muted">{t('nutrition.settings.hint')}</p>
    {#if nutrition.protein}
      <div class="list">
        <div class="list-item">
          <label class="grow title" for="{uid}-lookup">{t('lookup.settings.title')}</label>
          <input id="{uid}-lookup" type="checkbox" role="switch" checked={nutrition.onlineLookup} onchange={(e) => update((n) => (n.onlineLookup = e.currentTarget.checked))} />
        </div>
      </div>
      <p class="hint small muted">{t('lookup.settings.hint')}</p>
    {/if}
    {#if nutrition.protein || nutrition.creatine}
      <a class="btn btn-ghost btn-block" href="#/nutrition">{t('nutrition.card.open')}</a>
    {/if}

    {#if nutrition.protein}
      <section class="section">
        <h2 class="section-title">{t('nutrition.target.title')}</h2>
        <div class="card stack">
          <div class="segmented" role="radiogroup" aria-label={t('nutrition.target.title')}>
            <button role="radio" aria-checked={nutrition.target.kind === 'perKg'} class:active={nutrition.target.kind === 'perKg'} onclick={() => setKind('perKg')}>{t('nutrition.target.perKg')}</button>
            <button role="radio" aria-checked={nutrition.target.kind === 'fixed'} class:active={nutrition.target.kind === 'fixed'} onclick={() => setKind('fixed')}>{t('nutrition.target.fixed')}</button>
          </div>

          {#if nutrition.target.kind === 'perKg'}
            <div class="stepper">
              <button class="icon-btn" aria-label={t('nutrition.step.lowerTarget')} disabled={nutrition.target.gPerKg <= PICKER_MIN} onclick={() => stepPerKg(-1)}><Icon name="minus" /></button>
              <b class="value" aria-live="polite">{t('nutrition.gPerKg', { n: nutrition.target.gPerKg })}</b>
              <button class="icon-btn" aria-label={t('nutrition.step.higherTarget')} disabled={nutrition.target.gPerKg >= PROTEIN_PER_KG.max} onclick={() => stepPerKg(1)}><Icon name="plus" /></button>
            </div>
            {#if nutrition.target.gPerKg > USUAL_MAX_G_PER_KG}
              <p class="small above">{t('nutrition.target.above')}</p>
            {/if}
            <p class="muted small text">{t('nutrition.target.range', { low: fmtNumber(USUAL_MIN_G_PER_KG), high: fmtNumber(USUAL_MAX_G_PER_KG) })}</p>
          {:else}
            <div class="field">
              <label class="label" for="{uid}-fixed">{t('nutrition.target.fixedLabel')}</label>
              <input id="{uid}-fixed" class="input" type="text" inputmode="numeric" autocomplete="off" value={String(nutrition.target.grams)} onchange={(e) => setFixed(e.currentTarget)} />
            </div>
          {/if}
          <p class="muted small text">{t('nutrition.target.fixedHint')}</p>

          <div class="reason">
            {#if reason.kind === 'noWeight'}
              <a href="#/body/weight">{reasonText(reason)}</a>
            {:else}
              <span>{reasonText(reason)}</span>
            {/if}
            {#if grams !== null}<b>{t('nutrition.target.perDay', { g: fmtG(grams) })}</b>{/if}
          </div>
        </div>
      </section>

      <section class="section">
        <h2 class="section-title">{t('nutrition.quick.title')}</h2>
        <div class="quick">
          {#each nutrition.quick as value, i (i)}
            <div class="field">
              <label class="label" for="{uid}-quick-{i}">{t('nutrition.quick.label', { n: i + 1 })}</label>
              <input id="{uid}-quick-{i}" class="input" type="text" inputmode="numeric" autocomplete="off" value={String(value)} onchange={(e) => setQuick(i, e.currentTarget)} />
            </div>
          {/each}
        </div>
        <p class="hint small muted">{t('nutrition.quick.hint')}</p>
      </section>
    {/if}

    {#if nutrition.creatine}
      <section class="section">
        <h2 class="section-title">{t('nutrition.routine.title')}</h2>
        <div class="stack">
          {#each nutrition.creatineRoutine.slots as slot, i (slot.id)}
            <div class="card stack slot">
              <div class="row">
                <b class="grow">{t('nutrition.routine.dose', { n: i + 1 })}</b>
                {#if nutrition.creatineRoutine.slots.length > 1}
                  <button class="icon-btn" aria-label={t('nutrition.routine.remove')} onclick={() => removeSlot(slot.id)}><Icon name="trash" size={18} /></button>
                {/if}
              </div>
              <div class="field">
                <label class="label" for="{uid}-when-{slot.id}">{t('nutrition.routine.when')}</label>
                <select id="{uid}-when-{slot.id}" class="input" value={slot.when} onchange={(e) => setSlot(slot.id, { when: e.currentTarget.value as CreatineWhen })}>
                  {#each WHEN as when (when)}
                    <option value={when}>{t(`nutrition.when.${when}`)}</option>
                  {/each}
                </select>
              </div>
              <div class="field">
                <span class="label" id="days-{slot.id}">{t('nutrition.routine.days')}</span>
                <div class="segmented" role="radiogroup" aria-labelledby="days-{slot.id}">
                  {#each DAYS as days (days)}
                    <button role="radio" aria-checked={slot.days === days} class:active={slot.days === days} onclick={() => setSlot(slot.id, { days })}>
                      {days === 'every' ? t('nutrition.routine.every') : t('nutrition.routine.workout')}
                    </button>
                  {/each}
                </div>
              </div>
              {#if slot.days === 'every'}
                <div class="field">
                  <label class="label" for="{uid}-remind-{slot.id}">{t('nutrition.routine.remindAt')}</label>
                  <input id="{uid}-remind-{slot.id}" class="input" type="time" value={slot.remindAt ?? ''} onchange={(e) => setRemindAt(slot.id, e.currentTarget.value)} />
                </div>
              {/if}
              <div class="field">
                <span class="label" id="{uid}-grams-{slot.id}">{t('nutrition.routine.grams')}</span>
                <div class="stepper" role="group" aria-labelledby="{uid}-grams-{slot.id}">
                  <button class="icon-btn" aria-label={t('nutrition.step.lessCreatine')} disabled={slot.grams <= CREATINE_SLOT_G.min} onclick={() => stepSlot(slot, -1)}><Icon name="minus" /></button>
                  <b class="value" aria-live="polite">{fmtG(slot.grams)}</b>
                  <button class="icon-btn" aria-label={t('nutrition.step.moreCreatine')} disabled={slot.grams >= CREATINE_SLOT_G.max} onclick={() => stepSlot(slot, 1)}><Icon name="plus" /></button>
                </div>
              </div>
            </div>
          {/each}
          <button class="btn btn-ghost btn-block" onclick={addSlot}><Icon name="plus" size={20} />{t('nutrition.routine.add')}</button>
        </div>
        {#if nutrition.creatineRoutine.slots.some((slot) => slot.days === 'workout')}
          <p class="hint small muted">{t('nutrition.routine.workoutHint')}</p>
        {/if}
      </section>

      <section class="section">
        <h2 class="section-title">{t('nutrition.cycle.title')}</h2>
        <div class="list">
          <div class="list-item">
            <label class="grow title" for="{uid}-cycle">{t('nutrition.cycle.use')}</label>
            <input id="{uid}-cycle" type="checkbox" role="switch" checked={!!nutrition.creatineRoutine.cycle} onchange={(e) => toggleCycle(e.currentTarget.checked)} />
          </div>
        </div>
        {#if nutrition.creatineRoutine.cycle}
          {@const cycle = nutrition.creatineRoutine.cycle}
          <div class="cycle">
            <div class="field">
              <label class="label" for="{uid}-on">{t('nutrition.cycle.onDays')}</label>
              <input id="{uid}-on" class="input" type="text" inputmode="numeric" autocomplete="off" value={String(cycle.onDays)} onchange={(e) => setCycleDays('onDays', e.currentTarget)} />
            </div>
            <div class="field">
              <label class="label" for="{uid}-off">{t('nutrition.cycle.offDays')}</label>
              <input id="{uid}-off" class="input" type="text" inputmode="numeric" autocomplete="off" value={String(cycle.offDays)} onchange={(e) => setCycleDays('offDays', e.currentTarget)} />
            </div>
            <div class="field from">
              <label class="label" for="{uid}-from">{t('nutrition.cycle.from')}</label>
              <input id="{uid}-from" class="input" type="date" value={cycle.from} onchange={(e) => setCycleFrom(e.currentTarget.value)} />
            </div>
          </div>
        {/if}
        <p class="hint small muted">{t('nutrition.cycle.note')}</p>
      </section>

      <section class="section">
        <h2 class="section-title">{t('nutrition.calendar.title')}</h2>
        <button class="btn btn-ghost btn-block" disabled={!!nothing || sharing} onclick={addReminders}>
          <Icon name="calendar" size={20} />{t('nutrition.calendar.add')}
        </button>
        {#if nothing === 'none'}
          <p class="hint small muted">{t('nutrition.calendar.none')}</p>
        {:else if nothing === 'later'}
          <p class="hint small muted">{t('nutrition.calendar.later')}</p>
        {/if}
        <p class="hint small muted">{t('nutrition.calendar.note')}</p>
        <p class="hint small muted">{t('nutrition.calendar.change')}</p>
        {#if nutrition.creatineRoutine.slots.some((slot) => slot.days === 'workout')}
          <p class="hint small muted">{t('nutrition.calendar.workout')}</p>
        {/if}
      </section>

      <section class="section">
        <div class="card about">
          <p>{t('nutrition.creatine.about')}</p>
          <p>{t('nutrition.creatine.production')}</p>
        </div>
      </section>
    {/if}

    <p class="hint small muted guidance">{t('nutrition.guidance')}</p>
  </div>
</div>

<style>
  .hint {
    margin: 8px 4px 12px;
  }
  /* The whole row's height takes the tap, not just the line of text. */
  .list-item label {
    align-self: stretch;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .stepper {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .stepper .icon-btn:disabled {
    opacity: 0.3;
  }
  .value {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
  }
  .above {
    margin: 0;
    color: var(--accent);
    font-weight: 600;
    text-align: center;
  }
  .text {
    margin: 0;
  }
  .reason {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 12px;
    padding-top: 10px;
    border-top: 1px solid var(--border);
  }
  .reason a {
    color: var(--accent);
    font-weight: 600;
  }
  .quick {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }
  .slot {
    gap: 10px;
  }
  .cycle {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-top: 12px;
  }
  .cycle .from {
    grid-column: 1 / -1;
  }
  .about p {
    margin: 0;
    line-height: 1.5;
  }
  .about p + p {
    margin-top: 8px;
  }
  .guidance {
    margin-top: 28px;
  }
</style>
