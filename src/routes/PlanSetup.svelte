<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import { BODY_REGIONS } from '../lib/catalog/regions';
  import { loadPausedRegions, loadPerWeek } from '../lib/coach/data';
  import { fmtNumber, locale, t } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { normalizePlan, PLAN_MAX_DAYS, PLAN_MINUTES, saveSettings, settings } from '../lib/settings.svelte';
  import type { BodyRegion, PlanMode, PlanSettings, RegionGoal } from '../lib/types';

  /*
   * Настройка плана: which coach builds the workouts (`settings.planMode`) and the plan's own settings
   * (`settings.plan`). The plan's settings stay whatever the mode, so switching never loses them. Every
   * change goes through normalizePlan() before it's saved. Region goals are only shown here: they're
   * edited on Progress, where the body map is.
   */
  const MODES: PlanMode[] = ['plan', 'history'];
  const GOALS: RegionGoal[] = ['focus', 'maintain', 'ignore'];

  const perWeek = live(() => loadPerWeek());
  const paused = live(() => loadPausedRegions());

  const plan = $derived(settings.plan);
  const exact = $derived(plan.pinned !== undefined);
  /** Days 0 means "from history": the steppers start at the usual week, at most 6. */
  const usual = $derived(Math.max(1, Math.min(PLAN_MAX_DAYS, perWeek.value ?? 3)));
  const fromHistory = $derived(plan.days.min === 0);
  const shown = $derived(fromHistory ? { min: usual, max: usual } : plan.days);

  const goalRows = $derived(
    GOALS.map((goal) => ({ goal, regions: BODY_REGIONS.filter((region) => settings.regionGoals[region] === goal) })).filter((row) => row.regions.length),
  );

  /** A list of regions as the language writes it ("A, B and C"), split so each name can carry its badge. */
  function listParts(regions: BodyRegion[]): ({ region: BodyRegion } | { text: string })[] {
    return new Intl.ListFormat(locale(), { type: 'conjunction' })
      .formatToParts(regions)
      .map((part) => (part.type === 'element' ? { region: part.value as BodyRegion } : { text: part.value }));
  }

  function save(next: Partial<PlanSettings>) {
    settings.plan = normalizePlan({ ...$state.snapshot(settings.plan), ...next });
    void saveSettings();
  }

  function setMode(mode: PlanMode) {
    if (settings.planMode === mode) return;
    settings.planMode = mode;
    void saveSettings();
  }

  const clampDays = (n: number) => Math.max(1, Math.min(PLAN_MAX_DAYS, n));

  function setMin(n: number) {
    const min = clampDays(n);
    save({ days: { ...plan.days, min, max: Math.max(min, shown.max) } });
  }

  function setMax(n: number) {
    const max = clampDays(n);
    save({ days: { ...plan.days, min: Math.min(max, shown.min), max } });
  }

  function setExact(on: boolean) {
    if (on === exact) return;
    if (on) save({ pinned: clampDays(shown.max) });
    else {
      // The range stays as it was stored, for when the user goes back to it.
      const { pinned: _, ...range } = $state.snapshot(settings.plan);
      settings.plan = normalizePlan(range);
      void saveSettings();
    }
  }

  function setMinutes(n: number) {
    save({ maxMinutes: Math.max(PLAN_MINUTES.min, Math.min(PLAN_MINUTES.max, n)) });
  }
</script>

{#snippet stepper(label: string, value: string, canLess: boolean, canMore: boolean, less: () => void, more: () => void)}
  <div class="step-row">
    <span class="step-label">{label}</span>
    <div class="stepper">
      <button type="button" class="icon-btn" aria-label={t('setup.less', { label })} disabled={!canLess} onclick={less}><Icon name="minus" size={20} /></button>
      <span class="step-value" aria-live="polite">{value}</span>
      <button type="button" class="icon-btn" aria-label={t('setup.more', { label })} disabled={!canMore} onclick={more}><Icon name="plus" size={20} /></button>
    </div>
  </div>
{/snippet}

<div class="page">
  <Header title={t('setup.title')} backTo="/week" />

  <div class="content-in">
    <section>
      <h2 class="section-title">{t('setup.mode.label')}</h2>
      <div class="list" role="radiogroup" aria-label={t('setup.mode.label')}>
        {#each MODES as mode (mode)}
          {@const active = settings.planMode === mode}
          <button class="list-item mode" role="radio" aria-checked={active} onclick={() => setMode(mode)}>
            <span class="radio" class:active aria-hidden="true">{#if active}<Icon name="check" size={14} />{/if}</span>
            <span class="grow">
              <span class="title">{t(`week.mode.${mode}`)}</span>
              <span class="sub">{t(`setup.mode.${mode}`)}</span>
              {#if mode === 'plan'}<span class="sub">{t('setup.mode.planNow')}</span>{/if}
            </span>
          </button>
        {/each}
      </div>
      <p class="muted small note">{t('setup.mode.kept')}</p>
    </section>

    <section class="section">
      <h2 class="section-title">{t('setup.days.label')}</h2>
      <div class="card stack">
        <div class="segmented" role="radiogroup" aria-label={t('setup.days.label')}>
          <button role="radio" aria-checked={!exact} class:active={!exact} onclick={() => setExact(false)}>{t('setup.days.range')}</button>
          <button role="radio" aria-checked={exact} class:active={exact} onclick={() => setExact(true)}>{t('setup.days.exact')}</button>
        </div>
        {#if exact}
          {@const pinned = plan.pinned ?? usual}
          {@render stepper(t('setup.days.every'), fmtNumber(pinned), pinned > 1, pinned < PLAN_MAX_DAYS, () => save({ pinned: pinned - 1 }), () => save({ pinned: pinned + 1 }))}
        {:else}
          {@render stepper(t('setup.days.min'), fmtNumber(shown.min), shown.min > 1, shown.min < PLAN_MAX_DAYS, () => setMin(shown.min - 1), () => setMin(shown.min + 1))}
          {@render stepper(t('setup.days.max'), fmtNumber(shown.max), shown.max > 1, shown.max < PLAN_MAX_DAYS, () => setMax(shown.max - 1), () => setMax(shown.max + 1))}
          {#if fromHistory}
            <p class="muted small">{t('setup.days.auto', { n: fmtNumber(usual) })}</p>
          {:else}
            <button class="btn btn-ghost history" onclick={() => save({ days: { ...plan.days, min: 0, max: 0 } })}>{t('setup.days.useHistory')}</button>
          {/if}
          <label class="toggle">
            <input type="checkbox" checked={plan.days.more} onchange={(e) => save({ days: { ...plan.days, more: e.currentTarget.checked } })} />
            <span class="grow">
              <span class="toggle-title">{t('setup.days.more')}</span>
              <span class="muted small">{t('setup.days.moreHint')}</span>
            </span>
          </label>
        {/if}
      </div>
      <p class="muted small note">{t('setup.days.rest')}</p>
    </section>

    <section class="section">
      <h2 class="section-title">{t('setup.minutes.label')}</h2>
      <div class="card">
        {@render stepper(
          t('setup.minutes.max'),
          t('setup.minutes.value', { n: fmtNumber(plan.maxMinutes) }),
          plan.maxMinutes > PLAN_MINUTES.min,
          plan.maxMinutes < PLAN_MINUTES.max,
          () => setMinutes(plan.maxMinutes - PLAN_MINUTES.step),
          () => setMinutes(plan.maxMinutes + PLAN_MINUTES.step),
        )}
      </div>
      <p class="muted small note">{t('setup.minutes.hint')}</p>
    </section>

    <section class="section">
      <h2 class="section-title">
        {t('setup.goals.label')}
        <a class="edit" href="#/progress">{t('setup.goals.edit')}</a>
      </h2>
      <div class="card goals">
        {#each goalRows as row (row.goal)}
          <div class="goal">
            <span class="goal-name">{t(`progress.body.goal.${row.goal}`)}</span>
            <span class="goal-regions">
              <!-- Separators come from Intl.ListFormat, and no whitespace sits between the parts. -->
              {#each listParts(row.regions) as part, i (i)}{#if 'region' in part}{@const region = part.region}{@const isPaused = paused.value?.has(region) && row.goal !== 'ignore'}<span class:paused-region={isPaused}>{t(`exercises.region.${region}`)}{#if isPaused}&nbsp;<span class="tag">{t('setup.goals.paused')}</span>{/if}</span>{:else}{part.text}{/if}{/each}
            </span>
          </div>
        {:else}
          <p class="muted small none">{t('setup.goals.none')}</p>
        {/each}
      </div>
      {#if goalRows.some((row) => row.goal !== 'ignore' && row.regions.some((region) => paused.value?.has(region)))}
        <p class="muted small note">{t('setup.goals.pausedHint')}</p>
      {/if}
    </section>

    {#if settings.planMode === 'plan'}
      <a class="btn btn-primary btn-lg btn-block next" href="#/frequency">{t('setup.next')}</a>
    {/if}
  </div>
</div>

<style>
  .note {
    margin: 8px 4px 0;
  }
  .mode {
    align-items: flex-start;
  }
  .mode .grow {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .radio {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    margin-top: 1px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 2px var(--border);
    color: var(--on-tone);
    transition: background-color var(--dur-fast) var(--ease);
  }
  .radio.active {
    background: var(--accent);
    box-shadow: none;
  }
  .step-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .step-label {
    font-weight: 600;
  }
  .stepper {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;
  }
  .stepper .icon-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .step-value {
    min-width: 64px;
    text-align: center;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .history {
    align-self: flex-start;
  }
  .toggle {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding-top: 4px;
  }
  .toggle .grow {
    display: flex;
    flex-direction: column;
  }
  .toggle-title {
    font-weight: 600;
  }
  .edit {
    font-size: 14px;
    font-weight: 700;
    text-transform: none;
    letter-spacing: 0;
    color: var(--accent);
    text-decoration: none;
    padding: 12px 0;
    margin: -12px 0;
  }
  .goals {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .goal {
    display: flex;
    flex-direction: column;
  }
  .goal-name {
    font-weight: 700;
  }
  .goal-regions {
    font-size: 14px;
  }
  .paused-region {
    color: var(--muted);
  }
  .tag {
    font-size: 12px;
    font-weight: 700;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--surface-2);
  }
  .none {
    margin: 0;
  }
  .next {
    margin-top: 28px;
  }
</style>
