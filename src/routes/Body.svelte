<script lang="ts">
  import Header from '../components/Header.svelte';
  import Icon from '../components/Icon.svelte';
  import Skeleton from '../components/Skeleton.svelte';
  import WeighInSheet from '../components/body/WeighInSheet.svelte';
  import NutritionCard from '../components/nutrition/NutritionCard.svelte';
  import NutritionWeeks from '../components/nutrition/NutritionWeeks.svelte';
  import { weightChangeText } from '../lib/bodyWeight';
  import { fmtKg } from '../lib/coach/text';
  import { fmtDate, fromISODate } from '../lib/dates';
  import { db } from '../lib/db/schema';
  import { t } from '../lib/i18n.svelte';
  import { live } from '../lib/live.svelte';
  import { go } from '../lib/router.svelte';
  import { settings } from '../lib/settings.svelte';

  /**
   * The Body tab (`/body`): the user's own numbers, apart from training and from Settings. Weight
   * always shows; protein and creatine show while one of them is on, otherwise one row invites to
   * turn them on. The gear opens their settings (`/nutrition-settings`). Nothing here feeds the coach
   * beyond what the weight already does.
   */

  /** Days of weigh-ins the small chart covers, back from the latest one. */
  const SPARK_DAYS = 90;
  const SPARK_H = 56;
  const SPARK_PAD = 4;

  const log = live(() => db.bodyWeights.orderBy('date').toArray());
  const entries = $derived(log.value ?? []);
  const latest = $derived(entries[entries.length - 1]);
  const nutritionOn = $derived(settings.nutrition.protein || settings.nutrition.creatine);

  let open = $state(false);
  let width = $state(0);

  /** The last `SPARK_DAYS` of weigh-ins, placed by date; none with fewer than two. */
  const spark = $derived.by(() => {
    if (!latest || width <= 0) return null;
    const end = fromISODate(latest.date).getTime();
    const start = end - SPARK_DAYS * 86_400_000;
    const shown = entries.filter((e) => fromISODate(e.date).getTime() >= start);
    if (shown.length < 2) return null;
    const times = shown.map((e) => fromISODate(e.date).getTime());
    const first = times[0];
    const span = Math.max(1, end - first);
    const low = Math.min(...shown.map((e) => e.kg));
    const high = Math.max(...shown.map((e) => e.kg));
    // A flat line sits in the middle rather than on the floor.
    const range = Math.max(high - low, 1);
    const mid = (high + low) / 2;
    const x = (time: number) => SPARK_PAD + ((time - first) / span) * (width - SPARK_PAD * 2);
    const y = (kg: number) => SPARK_H / 2 - ((kg - mid) / range) * (SPARK_H - SPARK_PAD * 2);
    const points = shown.map((e, i) => [x(times[i]), y(e.kg)] as const);
    return {
      line: points.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' '),
      last: points[points.length - 1],
    };
  });
</script>

<div class="page">
  <Header title={t('shell.tab.body')}>
    {#snippet actions()}
      <button class="icon-btn" aria-label={t('body.settings')} onclick={() => go('/nutrition-settings')}><Icon name="gear" /></button>
    {/snippet}
  </Header>

  {#if !log.value}
    <Skeleton />
  {:else}
    <div class="content-in">
      <div class="section first">
        <div class="section-title">{t('progress.weight')}</div>
        {#if latest}
          <div class="card weight">
            <div class="now">
              <b>{fmtKg(latest.kg)}</b>
              <span class="muted small">{fmtDate(latest.date)}</span>
              {#if entries.length >= 2}<span class="small">{weightChangeText(entries)}</span>{/if}
            </div>
            <div class="spark" bind:clientWidth={width}>
              {#if spark}
                <svg width="100%" height={SPARK_H} viewBox="0 0 {width} {SPARK_H}" aria-hidden="true">
                  <polyline points={spark.line} />
                  <circle cx={spark.last[0]} cy={spark.last[1]} r="3.5" />
                </svg>
              {/if}
            </div>
          </div>
        {:else}
          <div class="card">
            <p class="muted small empty-weight">{t('progress.weight.empty')}</p>
          </div>
        {/if}
        <button class="btn btn-primary btn-block log" onclick={() => (open = true)}>{t('progress.weight.log')}</button>
        {#if latest}
          <div class="list rows">
            <a class="list-item" href="#/body/weight">
              <span class="grow title">{t('body.weight.all')}</span>
              <span class="muted small">{entries.length}</span>
              <span class="go"><Icon name="chevron" size={16} /></span>
            </a>
          </div>
        {/if}
        <p class="muted small hint">{t('body.weight.hint')}</p>
      </div>

      <div class="section">
        <div class="section-title">{t('body.nutrition')}</div>
        {#if nutritionOn}
          <NutritionCard />
          <div class="list rows">
            <a class="list-item" href="#/nutrition">
              <span class="grow title">{t('body.nutrition.days')}</span>
              <span class="go"><Icon name="chevron" size={16} /></span>
            </a>
          </div>
        {:else}
          <div class="list">
            <a class="list-item" href="#/nutrition-settings">
              <span class="grow invite">
                <span class="title">{t('body.nutrition.invite')}</span>
                <span class="sub">{t('body.nutrition.inviteHint')}</span>
              </span>
              <span class="go"><Icon name="chevron" size={16} /></span>
            </a>
          </div>
        {/if}
      </div>

      {#if nutritionOn}
        <NutritionWeeks />
      {/if}
    </div>
  {/if}
</div>

<WeighInSheet bind:open latestKg={latest?.kg} />

<style>
  .first {
    margin-top: 8px;
  }
  .weight {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .now {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .now b {
    font-family: var(--font-display);
    font-size: 32px;
    font-weight: 800;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }
  .spark {
    min-height: 0;
  }
  .spark svg {
    display: block;
    overflow: visible;
  }
  .spark polyline {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .spark circle {
    fill: var(--accent);
    stroke: var(--surface);
    stroke-width: 2;
  }
  .empty-weight {
    margin: 0;
  }
  .log {
    margin-top: 12px;
  }
  .rows {
    margin-top: 12px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .invite {
    display: flex;
    flex-direction: column;
  }
  .go {
    display: inline-flex;
    flex-shrink: 0;
    color: var(--faint);
  }
  .hint {
    margin: 8px 4px 0;
  }
</style>
