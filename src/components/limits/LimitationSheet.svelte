<script lang="ts">
  import Sheet from '../Sheet.svelte';
  import { JOINTS } from '../../lib/catalog/joints';
  import { loadLimitations, type LimitationsData } from '../../lib/coach/data';
  import { isActiveOn, limitationPreview, offerPreview, regionsPausedBy, withChoice, type PreviewItem } from '../../lib/coach/limits';
  import { toISODate } from '../../lib/dates';
  import { nameOf } from '../../lib/exercises.svelte';
  import { fmtNumber, t } from '../../lib/i18n.svelte';
  import { deleteLimitation, endLimitation, saveLimitation } from '../../lib/limitations';
  import { settings } from '../../lib/settings.svelte';
  import { confirmAction, showToast } from '../../lib/ui/dialogs.svelte';
  import { limitSheet } from '../../lib/ui/limitSheet.svelte';
  import type { Exercise, Joint, LimitChoice, LimitLevel, Limitation } from '../../lib/types';

  /**
   * Adding or changing a limitation: the joint, the level, the dates and a note, with what it does to
   * the exercises the user does. Any of those can be moved by hand; the choice is kept on the
   * limitation. Opened through openLimitation() (src/lib/ui/limitSheet.svelte.ts).
   */

  const LEVELS: LimitLevel[] = ['pause', 'careful'];
  const CHOICES: LimitChoice[] = ['pause', 'careful', 'allowed'];

  let data = $state.raw<LimitationsData | null>(null);
  /** The stored row being changed; none for a new one. */
  let stored = $state.raw<Limitation | undefined>(undefined);
  let joint = $state<Joint>('shoulder');
  let level = $state<LimitLevel>('pause');
  let from = $state(toISODate());
  let until = $state('');
  let note = $state('');
  let choices = $state.raw<Limitation['exercises']>(undefined);
  let busy = $state(false);
  /** Read again on every open: the sheet lives as long as the app, which can stay open past midnight. */
  let today = $state(toISODate());

  // Each open starts again from what's stored, so a change left unsaved never comes back.
  $effect(() => {
    if (!limitSheet.opened) return;
    const { id, joint: forJoint } = limitSheet;
    let stale = false;
    void loadLimitations().then((loaded) => {
      if (stale) return;
      today = toISODate();
      data = loaded;
      stored = id ? loaded.all.find((l) => l.id === id) : undefined;
      joint = stored?.joint ?? forJoint ?? 'shoulder';
      level = stored?.level ?? 'pause';
      from = stored?.from ?? today;
      until = stored?.until ?? '';
      note = stored?.note ?? '';
      choices = stored?.exercises;
    });
    return () => {
      stale = true;
    };
  });

  const draft = $derived<Limitation>({
    id: stored?.id ?? '',
    joint,
    level,
    from: from || today,
    ...(until && { until }),
    ...(note.trim() && { note: note.trim() }),
    ...(choices && { exercises: choices }),
  });
  const badDates = $derived(!!until && until < (from || today));
  const items = $derived(data ? limitationPreview(draft, data.done) : []);
  const groups = $derived(CHOICES.map((choice) => ({ choice, items: items.filter((item) => item.choice === choice) })));
  // Medium-stress exercises that could take a paused one's place, off until the user switches them on.
  const offers = $derived(data ? offerPreview(draft, data.done, data.exercises) : []);
  const paused = $derived(data && level === 'pause' ? regionsPausedBy(draft, data.all, data.exercises, today, new Set(data.done.map((e) => e.id))) : []);
  const focusPaused = $derived(paused.filter((region) => settings.regionGoals[region] === 'focus'));
  const regionNames = (list: typeof paused) => list.map((region) => t(`exercises.region.${region}`)).join(', ');
  const focusLine = $derived(
    level === 'careful'
      ? t('limits.focus.careful')
      : focusPaused.length
        ? t('limits.focus.goals', { regions: regionNames(focusPaused) })
        : paused.length
          ? t('limits.focus.regions', { regions: regionNames(paused) })
          : t('limits.focus.none'),
  );
  /** Ending one means it's on now or still to come. */
  const endable = $derived(!!stored && (stored.until === undefined || stored.until >= today));

  function pickJoint(next: Joint) {
    if (next === joint) return;
    joint = next;
    // Choices were for the other joint's exercises.
    choices = undefined;
  }

  function choose(exercise: Exercise, choice: LimitChoice) {
    choices = withChoice({ joint, level, exercises: choices }, exercise, choice);
  }

  function offer(exercise: Exercise, on: boolean) {
    if (on) {
      choices = withChoice({ joint, level, exercises: choices }, exercise, 'careful');
      return;
    }
    const { [exercise.id]: _, ...rest } = choices ?? {};
    choices = Object.keys(rest).length ? rest : undefined;
  }

  function why(item: PreviewItem): string {
    const stress = t(`limits.stress.${item.stress}`);
    return item.own ? t('limits.own', { why: stress }) : stress;
  }

  function close() {
    limitSheet.open = false;
  }

  async function save() {
    if (badDates) return;
    busy = true;
    try {
      const { id, ...row } = draft;
      await saveLimitation(id ? draft : row);
      close();
    } finally {
      busy = false;
    }
  }

  async function end() {
    if (!stored) return;
    const unstarted = stored.from >= today;
    const ok = await confirmAction({
      title: t('limits.end.confirm'),
      message: t(unstarted ? 'limits.end.confirmUnstarted' : 'limits.end.confirmText'),
      confirmLabel: t('limits.end'),
    });
    if (!ok) return;
    await endLimitation(stored.id, today);
    close();
    showToast(t('limits.end.done'));
  }

  async function remove() {
    if (!stored) return;
    const row = stored;
    const ok = await confirmAction({ title: t('limits.delete.confirm'), message: t('limits.delete.confirmText'), confirmLabel: t('common.delete'), destructive: true });
    if (!ok) return;
    await deleteLimitation(row.id);
    close();
    showToast(t('limits.deleted'), { actionLabel: t('common.undo'), onAction: () => void saveLimitation(row) });
  }
</script>

<Sheet bind:open={limitSheet.open} title={t('limits.title')}>
  {#if data}
    <div class="form">
      <section>
        <h3 class="section-title">{t('limits.joint')}</h3>
        <div class="joints" role="group" aria-label={t('limits.joint')}>
          {#each JOINTS as item (item)}
            <button type="button" class="tag" class:on={item === joint} aria-pressed={item === joint} onclick={() => pickJoint(item)}>
              {t(`limits.joint.${item}`)}
            </button>
          {/each}
        </div>
      </section>

      <section>
        <h3 class="section-title" id="limit-level">{t('limits.level')}</h3>
        <div class="levels" role="radiogroup" aria-labelledby="limit-level">
          {#each LEVELS as item (item)}
            <label class="level" class:on={item === level}>
              <input type="radio" name="limit-level" value={item} bind:group={level} />
              <span class="level-text">
                <span class="level-name">{t(`limits.level.${item}`)}</span>
                <span class="muted small">{t(`limits.level.${item}.text`)}</span>
              </span>
            </label>
          {/each}
        </div>
      </section>

      <div class="dates">
        <div class="field">
          <label for="limit-from">{t('limits.from')}</label>
          <input id="limit-from" class="input" type="date" bind:value={from} />
        </div>
        <div class="field">
          <label for="limit-until">{t('limits.until')}</label>
          <input id="limit-until" class="input" type="date" min={from || today} bind:value={until} aria-invalid={badDates} />
        </div>
      </div>
      {#if badDates}<p class="error small">{t('limits.untilBeforeFrom')}</p>{/if}

      <div class="field">
        <label for="limit-note">{t('limits.note')}</label>
        <textarea id="limit-note" class="input" rows="2" placeholder={t('limits.notePlaceholder')} bind:value={note}></textarea>
      </div>

      <section>
        <h3 class="section-title">{t('limits.preview')} <span class="hint">{t('limits.preview.hint')}</span></h3>
        {#if items.length}
          <div class="list preview">
            {#each groups as group (group.choice)}
              <div class="group">
                <div class="group-title {group.choice}"><i class="dot"></i>{t(`limits.group.${group.choice}`)} <span class="muted count">{fmtNumber(group.items.length)}</span></div>
                {#if !group.items.length}
                  <p class="muted small empty-line">{t(group.choice === 'pause' && level === 'careful' ? 'limits.group.emptyCareful' : 'limits.group.empty')}</p>
                {/if}
                {#each group.items as item (item.exercise.id)}
                  <div class="item">
                    <span class="item-text">
                      <span class="item-name">{nameOf(item.exercise)}</span>
                      <span class="muted small">{why(item)}</span>
                    </span>
                    <select
                      class="choice"
                      aria-label={t('limits.choice.label', { name: nameOf(item.exercise) })}
                      value={item.choice}
                      onchange={(e) => choose(item.exercise, e.currentTarget.value as LimitChoice)}
                    >
                      {#each CHOICES as choice (choice)}
                        <option value={choice}>{t(`limits.choice.${choice}`)}</option>
                      {/each}
                    </select>
                  </div>
                {/each}
              </div>
            {/each}
            {#if offers.length}
              <div class="group">
                <div class="group-title offer"><i class="dot"></i>{t('limits.offer.title')} <span class="muted count">{fmtNumber(offers.length)}</span></div>
                <p class="muted small empty-line">{t('limits.offer.hint')}</p>
                {#each offers as item (item.exercise.id)}
                  <div class="item">
                    <span class="item-text">
                      <span class="item-name">{nameOf(item.exercise)}</span>
                      <span class="muted small">{t('limits.stress.medium')}</span>
                    </span>
                    <select
                      class="choice"
                      aria-label={t('limits.offer.label', { name: nameOf(item.exercise) })}
                      value={item.offered ? 'on' : 'off'}
                      onchange={(e) => offer(item.exercise, e.currentTarget.value === 'on')}
                    >
                      <option value="off">{t('limits.offer.off')}</option>
                      <option value="on">{t('limits.offer.on')}</option>
                    </select>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {:else}
          <p class="muted small">{t('limits.preview.none')}</p>
        {/if}
      </section>

      <p class="small focus">{focusLine}</p>
      <p class="small muted honest">{t('limits.honest')}</p>

      <div class="actions">
        <button type="button" class="btn btn-primary btn-block btn-lg" disabled={busy || badDates} onclick={save}>{t('common.save')}</button>
        {#if endable}
          <button type="button" class="btn btn-danger btn-block" disabled={busy} onclick={end}>{t('limits.end')}</button>
          {#if stored && isActiveOn(stored, today)}<p class="muted small center">{t('limits.end.hint')}</p>{/if}
        {/if}
        {#if stored}
          <button type="button" class="btn btn-ghost btn-block" disabled={busy} onclick={remove}>{t('limits.delete')}</button>
        {/if}
      </div>
    </div>
  {/if}
</Sheet>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
    padding-bottom: 12px;
  }
  .form > * {
    min-width: 0;
  }
  .section-title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .hint {
    font-size: 13px;
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }
  .joints {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .tag {
    min-height: 44px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--hairline);
    color: var(--text);
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease),
      color var(--dur-fast) var(--ease),
      box-shadow var(--dur-fast) var(--ease);
  }
  .tag.on {
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1.5px var(--accent);
    color: var(--accent);
  }
  .levels {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .level {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 14px 16px;
    border-radius: var(--radius);
    background: var(--surface);
    box-shadow: inset 0 0 0 1px var(--hairline);
    cursor: pointer;
    transition:
      box-shadow var(--dur-fast) var(--ease),
      background-color var(--dur-fast) var(--ease);
  }
  .level.on {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .level input {
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    margin: 1px 0 0;
    accent-color: var(--accent-bar);
  }
  .level-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .level-name {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 800;
  }
  /* Side by side only when both fit a whole date (with the calendar icon); on a phone they stack. */
  .dates {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: 10px;
  }
  .dates .field {
    min-width: 0;
  }
  .dates label {
    overflow-wrap: anywhere;
  }
  .error {
    margin: -10px 4px 0;
    color: var(--bad);
  }
  textarea {
    min-height: 76px;
    resize: none;
    font-size: 16px;
  }
  .preview {
    overflow: hidden;
  }
  .group + .group {
    border-top: 1px solid var(--hairline);
  }
  .group-title {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 16px 4px;
    font-family: var(--font-display);
    font-size: 14px;
    font-weight: 900;
  }
  .count {
    font-family: var(--font-ui);
    font-size: 13px;
    font-weight: 700;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
  }
  .group-title.pause {
    color: var(--bad);
  }
  .group-title.careful {
    color: var(--warn);
  }
  .group-title.allowed {
    color: var(--good);
  }
  .group-title.offer {
    color: var(--text-2);
  }
  .empty-line {
    margin: 0;
    padding: 2px 16px 12px;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    padding: 6px 12px 6px 16px;
  }
  .item-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-wrap: anywhere;
  }
  .item-name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .choice {
    flex-shrink: 0;
    min-width: 0;
    max-width: 45%;
    min-height: 44px;
    padding: 0 30px 0 12px;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--surface-2)
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238f97ab' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")
      no-repeat right 11px center;
    appearance: none;
    -webkit-appearance: none;
    color: var(--text);
    /* 16px or more, so iOS doesn't zoom in on focus. */
    font-size: 16px;
    font-weight: 700;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .choice:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .focus {
    margin: 0 4px;
    color: var(--text-2);
  }
  .honest {
    margin: 0 4px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--inset-bg);
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .center {
    margin: 0;
    text-align: center;
  }
</style>
