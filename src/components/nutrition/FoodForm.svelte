<script lang="ts">
  import { t } from '../../lib/i18n.svelte';
  import { fieldNumber, foodFromDraft, saveFood, setFoodHidden, type FoodDraft } from '../../lib/nutrition/store';
  import { showToast } from '../../lib/ui/dialogs.svelte';
  import { writeFailed } from '../../lib/nutrition/failed';
  import type { Food } from '../../lib/types';

  /**
   * The food editor: a name and protein per 100 g and/or per portion, with the portion's size. Editing
   * a food never changes earlier entries, which keep their own snapshot. Deleting hides it.
   */
  let {
    food,
    name = '',
    copy = false,
    onsaved,
    onhidden,
  }: {
    /** The food being edited; none for a new one. */
    food?: Food;
    /** A new food's name to start from, such as the search text. */
    name?: string;
    /** `food` is a built-in food being saved as the user's own: a new food, filled in from it. */
    copy?: boolean;
    onsaved: (food: Food) => void;
    onhidden?: (food: Food) => void;
  } = $props();

  const uid = $props.id();
  let busy = $state(false);

  const num = (n: number | undefined) => (n ? fieldNumber(n) : '');

  // The form starts from the props once: it's mounted afresh for each food.
  const start = (): FoodDraft => ({
    name: food?.name ?? name,
    proteinPer100: num(food?.proteinPer100),
    portionG: num(food?.portionG),
    proteinPerPortion: num(food?.proteinPerPortion),
  });
  let draft = $state<FoodDraft>(start());

  const result = $derived(foodFromDraft(draft, food));

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!result || busy) return;
    busy = true;
    try {
      await saveFood(result);
      showToast(t('nutrition.food.saved'));
      onsaved(result);
    } catch (err) {
      writeFailed(err);
    } finally {
      busy = false;
    }
  }

  async function hide() {
    if (!food || busy) return;
    const shown = $state.snapshot(food) as Food;
    busy = true;
    try {
      await setFoodHidden(shown.id, true);
      showToast(t('nutrition.food.hidden', { name: shown.name }), {
        actionLabel: t('common.undo'),
        onAction: () => void setFoodHidden(shown.id, false).catch(writeFailed),
      });
      onhidden?.(shown);
    } catch (err) {
      writeFailed(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="stack" onsubmit={save}>
  <div class="field">
    <label class="label" for="{uid}-name">{t('nutrition.food.name')}</label>
    <input id="{uid}-name" class="input" type="text" autocomplete="off" placeholder={t('nutrition.food.namePlaceholder')} bind:value={draft.name} />
  </div>
  <div class="field">
    <label class="label" for="{uid}-proteinPer100">{t('nutrition.food.per100')}</label>
    <input id="{uid}-proteinPer100" class="input" type="text" inputmode="decimal" autocomplete="off" bind:value={draft.proteinPer100} />
  </div>
  <div class="pair">
    <div class="field">
      <label class="label" for="{uid}-portionG">{t('nutrition.food.portionG')}</label>
      <input id="{uid}-portionG" class="input" type="text" inputmode="decimal" autocomplete="off" bind:value={draft.portionG} />
    </div>
    <div class="field">
      <label class="label" for="{uid}-proteinPerPortion">{t('nutrition.food.perPortion')}</label>
      <input id="{uid}-proteinPerPortion" class="input" type="text" inputmode="decimal" autocomplete="off" bind:value={draft.proteinPerPortion} />
    </div>
  </div>
  <p class="muted small hint">{food && !copy ? t('nutrition.food.editHint') : t('nutrition.food.hint')}</p>
  <button class="btn btn-primary btn-block" type="submit" disabled={!result || busy}>{t('common.save')}</button>
  {#if food && onhidden}
    <button class="btn btn-danger btn-block" type="button" disabled={busy} onclick={hide}>{t('nutrition.food.hide')}</button>
  {/if}
</form>

<style>
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    align-items: end;
  }
  .hint {
    margin: 0 4px;
  }
</style>
