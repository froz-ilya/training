<script lang="ts">
  import type { DotState } from '../../lib/nutrition/context';

  /**
   * A day's dot, the same on the Nutrition screen and the Week screen. Each state differs in shape,
   * not only colour: full when the target was reached, half when close, a ring with a dot in it when
   * under, a small dot alone when logged with no target or today so far, and a faint dashed ring when
   * nothing was logged. Never red: a day without entries is a day not logged, not a day without protein.
   * Creatine uses `reached` for a day with a dose and `none` for one without.
   */
  let { state, size = 16 }: { state: DotState; size?: number } = $props();
</script>

<span class="dot {state}" style:--size="{size}px" aria-hidden="true"></span>

<style>
  .dot {
    position: relative;
    display: inline-block;
    flex-shrink: 0;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    box-sizing: border-box;
  }
  .none {
    border: 2px dashed var(--surface-3);
  }
  .reached {
    background: var(--accent-bar);
  }
  .close {
    background: linear-gradient(to top, var(--accent-bar) 50%, transparent 50%);
    box-shadow: inset 0 0 0 2px var(--accent-bar);
  }
  .under {
    box-shadow: inset 0 0 0 2px var(--accent-bar);
  }
  .under::after,
  .logged::after,
  .soFar::after {
    content: '';
    position: absolute;
    inset: 0;
    margin: auto;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--accent-bar);
  }
  .logged::after,
  .soFar::after {
    width: 8px;
    height: 8px;
    background: var(--text-2);
  }
</style>
