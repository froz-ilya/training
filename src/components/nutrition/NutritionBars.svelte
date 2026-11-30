<script lang="ts">
  import { fmtDate } from '../../lib/dates';
  import { fmtNumber } from '../../lib/i18n.svelte';

  /**
   * Weeks as columns from one baseline, in the style of the volume chart (WeeklyBars.svelte). A week
   * with nothing logged has no column at all, never one at 0. `target` draws a short tick across a
   * week's column. Tapping a column shows its week in the line above.
   */
  let {
    weeks,
    max: fixedMax,
    label,
    latest,
    describe,
    targetLabel,
  }: {
    weeks: { week: string; value: number | null; target?: number | null }[];
    /** The top of the scale; the largest value or target when left out. */
    max?: number;
    label: string;
    /** The line above the chart with no column picked. */
    latest: string;
    describe: (i: number) => string;
    /** The legend for the target ticks, when there are any. */
    targetLabel?: string;
  } = $props();

  const HEIGHT = 110;
  const LABEL = 18;
  const TOP = 16;
  const MAX_BAR = 24;

  let width = $state(0);
  let active = $state<number | null>(null);

  const max = $derived(fixedMax ?? Math.max(1, ...weeks.flatMap((w) => [w.value ?? 0, w.target ?? 0])));
  const slot = $derived(width / Math.max(1, weeks.length));
  const barW = $derived(Math.min(MAX_BAR, Math.max(4, slot - 2)));
  const plotH = HEIGHT - LABEL - TOP;
  const baseline = TOP + plotH;
  const y = (value: number) => baseline - Math.min(1, value / max) * plotH;
  /** No week has a column yet (say, only today is logged): the text line alone, no empty plot. */
  const columns = $derived(weeks.some((w) => w.value !== null && w.value > 0));
  const ticks = $derived(weeks.some((w) => w.target != null));

  /** A column with its top corners rounded and its foot square on the baseline. */
  function bar(i: number, value: number): string {
    const h = Math.max(4, baseline - y(value));
    const r = Math.min(4, barW / 2, h);
    const left = slot * i + (slot - barW) / 2;
    const top = baseline - h;
    return `M${left} ${baseline}V${top + r}Q${left} ${top} ${left + r} ${top}H${left + barW - r}Q${left + barW} ${top} ${left + barW} ${top + r}V${baseline}Z`;
  }
</script>

<div class="bars">
  <div class="muted small line">{active !== null ? describe(active) : latest}</div>
  {#if columns}
    <div class="plot" bind:clientWidth={width}>
      {#if width > 0 && weeks.length}
        <!-- The columns are for pointers; the list below gives every week as text. -->
        <svg {width} height={HEIGHT} aria-hidden="true">
          <line class="base" x1="0" x2={width} y1={baseline} y2={baseline} />
          <text class="axis" x="0" y="11">{fmtNumber(Math.round(max))}</text>
          {#each weeks as week, i (week.week)}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <g
              class="column"
              class:dim={active !== null && active !== i}
              onpointerenter={(e) => e.pointerType === 'mouse' && (active = i)}
              onpointerleave={(e) => e.pointerType === 'mouse' && (active = null)}
              onclick={() => (active = active === i ? null : i)}
            >
              <rect x={slot * i} y="0" width={slot} height={HEIGHT} fill="transparent" />
              {#if week.value !== null && week.value > 0}<path d={bar(i, week.value)} />{/if}
              {#if week.target != null}
                <line class="target" x1={slot * i + (slot - barW) / 2 - 3} x2={slot * i + (slot + barW) / 2 + 3} y1={y(week.target)} y2={y(week.target)} />
              {/if}
            </g>
          {/each}
          <text class="axis" x="0" y={HEIGHT - 3}>{fmtDate(weeks[0].week, { day: 'numeric', month: 'short' })}</text>
          <text class="axis" x={width} y={HEIGHT - 3} text-anchor="end">{fmtDate(weeks[weeks.length - 1].week, { day: 'numeric', month: 'short' })}</text>
        </svg>
      {/if}
    </div>
    <ul class="visually-hidden" aria-label={label}>
      {#each weeks as week, i (week.week)}
        <li>{describe(i)}</li>
      {/each}
    </ul>
    {#if ticks && targetLabel}
      <div class="legend small muted"><i class="key" aria-hidden="true"></i>{targetLabel}</div>
    {/if}
  {/if}
</div>

<style>
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
  .line {
    min-height: 20px;
    margin-bottom: 6px;
  }
  .plot {
    min-height: 110px;
  }
  svg {
    display: block;
  }
  .base {
    stroke: var(--border);
    stroke-width: 1;
  }
  .column {
    cursor: pointer;
  }
  .column path {
    fill: var(--accent-bar);
    transition: opacity var(--dur-fast) var(--ease);
  }
  .column.dim path,
  .column.dim .target {
    opacity: 0.4;
  }
  .target {
    stroke: var(--text-2);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .axis {
    fill: var(--muted);
    font-size: 11px;
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
  }
  .key {
    display: inline-block;
    width: 14px;
    height: 2px;
    border-radius: 1px;
    background: var(--text-2);
  }
</style>
