<script lang="ts">
  import { GEAR_ICONS, type GearId } from '../../lib/catalog/gear';

  /** A gear's line drawing (src/lib/catalog/gear.ts), drawn inline: nothing loads from elsewhere. */
  let { gear, size = 24 }: { gear: GearId; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={GEAR_ICONS[gear]} />
</svg>
