<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import GearIcon from '../components/gym/GearIcon.svelte';
  import { GEAR_SECTIONS, type GearId } from '../lib/catalog/gear';
  import { loadGymPage } from '../lib/coach/data';
  import { fmtKg } from '../lib/coach/text';
  import { fmtDate, fromISODate, toISODate } from '../lib/dates';
  import { addGym, currentGymRow, renameGym, saveDumbbellMax, saveGearAnswer, saveGymSince, sinceRange, unmarkMissing } from '../lib/db/repo';
  import { nameOf } from '../lib/exercises.svelte';
  import { fmtNumber, t, tn } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { saveSettings, settings } from '../lib/settings.svelte';
  import { promptText, showToast } from '../lib/ui/dialogs.svelte';
  import type { Exercise, GearAnswer, Gym } from '../lib/types';

  /*
   * Зал и оборудование: the gym the user trains at now (`settings.gymId`), what its history already
   * shows, and a checklist for the rest. Everything stored is the user's own answers on the gym row;
   * what history shows is worked out each time (src/lib/coach/gym.ts).
   */
  const page = live((gymId) => loadGymPage(gymId), () => settings.gymId);
  const data = $derived(page.value);
  const gym = $derived(data?.gym);
  const today = toISODate();

  const gymName = (g: Gym | undefined) => (g?.name ? g.name : g ? t('gym.gym.since', { date: fmtDate(g.since) }) : t('gym.page.yourGym'));

  /** The shown gym's row, made first for the implicit gym, which has none until its first edit. */
  const row = async () => gym?.id ?? (await currentGymRow());

  function failed(error: unknown) {
    console.error(error);
    showToast(t('workout.saveFailed'));
  }

  function pick(g: Gym) {
    if (g.id === gym?.id && settings.gymId === g.id) return;
    settings.gymId = g.id;
    void saveSettings();
  }

  async function add() {
    const name = await promptText({ title: t('gym.page.add'), message: t('gym.page.addText'), placeholder: t('gym.page.namePlaceholder'), confirmLabel: t('common.save') });
    if (name === null) return;
    try {
      settings.gymId = await addGym(name);
      void saveSettings();
      showToast(t('gym.page.added'));
    } catch (error) {
      failed(error);
    }
  }

  async function rename() {
    const name = await promptText({ title: t('gym.page.renameTitle'), value: gym?.name ?? '', placeholder: t('gym.page.namePlaceholder'), confirmLabel: t('common.save') });
    if (name === null) return;
    renameGym(await row(), name).catch(failed);
  }

  // The start day stays between the gyms either side, so they keep their order and their history.
  const range = $derived(data && gym ? sinceRange(data.gyms, gym.id) : {});
  const dayFrom = (date: string, days: number) => toISODate(new Date(fromISODate(date).getTime() + days * 86400000));
  const minSince = $derived(range.after ? dayFrom(range.after, 1) : undefined);
  const maxSince = $derived(range.before && range.before <= today ? dayFrom(range.before, -1) : today);

  async function setSince(input: HTMLInputElement) {
    const value = input.value;
    if (!value || value > today) return void (input.value = gym?.since ?? '');
    try {
      if (await saveGymSince(await row(), value)) return;
      input.value = gym?.since ?? '';
      showToast(t('gym.page.sinceOrder'));
    } catch (error) {
      failed(error);
    }
  }

  const answerOf = (id: GearId): GearAnswer | undefined => gym?.gear?.[id];

  async function answer(id: GearId, value: GearAnswer | undefined) {
    if (answerOf(id) === value) return;
    saveGearAnswer(await row(), id, value).catch(failed);
  }

  async function setDumbbells(text: string) {
    const kg = Number(text.trim().replace(',', '.'));
    saveDumbbellMax(await row(), text.trim() && Number.isFinite(kg) && kg > 0 ? kg : undefined).catch(failed);
  }

  async function bringBack(exercise: Exercise) {
    if (!gym) return;
    try {
      await unmarkMissing(gym.id, exercise.id);
      showToast(t('gym.page.missingRemoved', { name: nameOf(exercise) }));
    } catch (error) {
      failed(error);
    }
  }

  const knownGear = $derived(new Map((data?.known ?? []).map((k) => [k.gear, k.exercises])));
  const chips = $derived(data ? (data.gyms.length ? data.gyms : []) : []);
</script>

<div class="page">
  <Header title={t('gym.page.title')} backTo="/settings" />

  {#if !data}
    <Skeleton />
  {:else}
    <div class="content-in">
      <div class="gyms" role="radiogroup" aria-label={t('gym.page.gyms')}>
        {#each chips as g (g.id)}
          <button type="button" class="chip" class:on={g.id === gym?.id} role="radio" aria-checked={g.id === gym?.id} onclick={() => pick(g)}>{gymName(g)}</button>
        {/each}
        {#if !chips.length || !gym}
          <span class="chip on" role="radio" aria-checked="true">{gymName(gym)}</span>
        {/if}
        <button type="button" class="chip new" onclick={add}><Icon name="plus" size={16} />{t('gym.page.add')}</button>
      </div>

      <div class="list">
        <button type="button" class="list-item" onclick={rename}>
          <span class="body grow">
            <span class="title">{gymName(gym)}</span>
            <span class="sub">{data.workouts ? tn('gym.page.workouts', data.workouts) : t('gym.page.noWorkouts')}</span>
          </span>
          <span class="muted small">{t('gym.page.rename')}</span>
        </button>
        <label class="list-item since">
          <span class="grow">{t('gym.page.since')}</span>
          <input class="input date" type="date" min={minSince} max={maxSince} value={gym?.since ?? ''} onchange={(e) => void setSince(e.currentTarget)} />
        </label>
      </div>

      <section class="section">
        <h2 class="section-title">{t('gym.page.known')}</h2>
        {#if data.known.length}
          <div class="list">
            {#each data.known as k (k.gear)}
              <div class="list-item static">
                <span class="pic"><GearIcon gear={k.gear} /></span>
                <span class="body grow">
                  <span class="title">{t(`gym.gear.${k.gear}`)}</span>
                  <span class="sub">
                    {k.gear === 'dumbbells' && data.dumbbellsUsedKg
                      ? t('gym.page.upTo', { count: tn('gym.page.exercises', k.exercises.length), kg: fmtKg(data.dumbbellsUsedKg) })
                      : tn('gym.page.exercises', k.exercises.length)}
                  </span>
                </span>
              </div>
            {/each}
          </div>
          <p class="hint small muted">{t('gym.page.knownText')}</p>
        {:else}
          <p class="hint small muted">{t('gym.page.knownEmpty')}</p>
        {/if}
      </section>

      <section class="section">
        <h2 class="section-title">{t('gym.page.checklist')}</h2>
        {#each GEAR_SECTIONS as part (part.id)}
          <h3 class="part muted small">{t(`gym.section.${part.id}`)}</h3>
          <div class="list">
            {#each part.gear as id (id)}
              {@const own = answerOf(id)}
              {@const fromHistory = knownGear.has(id) && own === undefined}
              <div class="list-item static gear">
                <div class="gear-head">
                  <span class="pic"><GearIcon gear={id} /></span>
                  <span class="title grow" id="gear-{id}">{t(`gym.gear.${id}`)}</span>
                  {#if fromHistory}<span class="tag">{t('gym.page.fromHistory')}</span>{/if}
                </div>
                {#if !fromHistory}
                  <div class="segmented" role="radiogroup" aria-labelledby="gear-{id}">
                    <button type="button" role="radio" aria-checked={own === 'yes'} class:active={own === 'yes'} class="yes" onclick={() => void answer(id, 'yes')}>{t('gym.answer.yes')}</button>
                    <button type="button" role="radio" aria-checked={own === 'no'} class:active={own === 'no'} onclick={() => void answer(id, 'no')}>{t('gym.answer.no')}</button>
                    <button type="button" role="radio" aria-checked={own === undefined} class:active={own === undefined} onclick={() => void answer(id, undefined)}>{t('gym.answer.unknown')}</button>
                  </div>
                {/if}
                {#if id === 'dumbbells' && (own === 'yes' || fromHistory)}
                  <label class="kg-row">
                    <span class="grow small">{t('gym.page.dumbbellMax')}</span>
                    {#key gym?.dumbbellMaxKg}
                      <input
                        class="input kg"
                        type="text"
                        inputmode="decimal"
                        autocomplete="off"
                        placeholder={data.dumbbellsUsedKg ? fmtNumber(data.dumbbellsUsedKg) : ''}
                        value={gym?.dumbbellMaxKg ? fmtNumber(gym.dumbbellMaxKg) : ''}
                        onchange={(e) => void setDumbbells(e.currentTarget.value)}
                      />
                    {/key}
                  </label>
                {/if}
              </div>
            {/each}
          </div>
        {/each}
        <p class="hint small muted">{t('gym.page.unknownHint')}</p>
      </section>

      {#if data.missing.length}
        <section class="section">
          <h2 class="section-title">{t('gym.page.missing')}</h2>
          <div class="list">
            {#each data.missing as exercise (exercise.id)}
              <div class="list-item static">
                <span class="title grow">{nameOf(exercise)}</span>
                <button type="button" class="icon-btn" aria-label={t('gym.page.missingRemove', { name: nameOf(exercise) })} onclick={() => void bringBack(exercise)}>
                  <Icon name="x" size={18} />
                </button>
              </div>
            {/each}
          </div>
          <p class="hint small muted">{t('gym.page.missingText')}</p>
        </section>
      {/if}
    </div>
  {/if}
</div>

<style>
  .gyms {
    display: flex;
    flex-wrap: wrap;
    gap: 0 8px;
    margin: 4px 0 12px;
  }
  .chip {
    min-height: 34px;
    border: 0;
    color: var(--text);
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .chip.on {
    background: var(--accent-soft);
    color: var(--accent);
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }
  .chip.new {
    background: transparent;
    color: var(--accent);
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .since .date {
    width: auto;
    max-width: 52%;
  }
  .pic {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 13px;
    background: var(--surface-2);
    color: var(--text);
  }
  .gear {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }
  .gear-head {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .gear-head .title {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .segmented button {
    min-width: 0;
    padding: 0 4px;
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .segmented button.yes.active {
    color: var(--good-strong);
  }
  .tag {
    flex-shrink: 1;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 12px;
    font-weight: 700;
    text-align: center;
  }
  .kg-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .kg {
    width: 84px;
    min-height: 44px;
    text-align: center;
    font-size: 16px;
  }
  .part {
    margin: 14px 4px 8px;
    font-weight: 700;
  }
  .hint {
    margin: 8px 4px 0;
  }
</style>
