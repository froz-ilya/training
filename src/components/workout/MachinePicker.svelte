<script lang="ts" module>
  /** The machine an exercise card is on, and the others of its exercise at the workout's gym. */
  export interface MachineInfo {
    key: string;
    /** What the chip reads: the name, with the setting when there is one. */
    label: string;
    choices: { key: string; name: string }[];
  }
</script>

<script lang="ts">
  import Icon from '../Icon.svelte';
  import { collapse } from '../../lib/motion';
  import { t } from '../../lib/i18n.svelte';

  /**
   * The machine chip on an exercise card. It opens in place: the machines of this exercise at this
   * gym, one more, and the name and setting of the one in use.
   */
  let {
    machine,
    onpick,
    onadd,
    onrename,
    onsetting,
  }: {
    machine: MachineInfo;
    onpick: (key: string) => void;
    onadd: () => void;
    onrename: () => void;
    onsetting: () => void;
  } = $props();

  let open = $state(false);
  const current = $derived(machine.choices.find((c) => c.key === machine.key));

  function pick(key: string) {
    if (key !== machine.key) onpick(key);
    open = false;
  }
</script>

<div class="machine">
  <button
    type="button"
    class="chip toggle"
    aria-expanded={open}
    aria-label={t('gym.machine.picker', { name: machine.label })}
    onclick={() => (open = !open)}
  >
    <span class="text">{machine.label}</span>
    <span class="chevron" class:open aria-hidden="true"><Icon name="chevron" size={14} /></span>
  </button>
  {#if open}
    <div class="picker" transition:collapse>
      <p class="hint">{t('gym.machine.hint')}</p>
      <div class="choices" role="group" aria-label={t('gym.machines.title')}>
        {#each machine.choices as choice (choice.key)}
          <button type="button" class="chip" class:active={choice.key === machine.key} aria-pressed={choice.key === machine.key} onclick={() => pick(choice.key)}>
            {choice.name}
          </button>
        {/each}
        <button type="button" class="chip add" onclick={() => ((open = false), onadd())}>
          <Icon name="plus" size={14} />
          {t('gym.machine.add')}
        </button>
      </div>
      {#if current}
        <div class="actions">
          <button type="button" class="link" onclick={() => ((open = false), onrename())}>{t('gym.machine.rename')}</button>
          <button type="button" class="link" onclick={() => ((open = false), onsetting())}>{t('gym.machine.setting')}</button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .machine {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
  }
  .chip {
    max-width: 100%;
    border: 0;
    color: var(--text-2);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .toggle {
    min-width: 0;
  }
  .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chevron {
    flex-shrink: 0;
    display: grid;
    transform: rotate(90deg);
    transition: transform var(--dur) var(--ease);
  }
  .chevron.open {
    transform: rotate(-90deg);
  }
  .picker {
    width: 100%;
  }
  .hint {
    margin: 2px 4px 0;
    font-size: 12.5px;
    line-height: 1.3;
    color: var(--muted);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    column-gap: 6px;
  }
  .choices .chip {
    overflow-wrap: anywhere;
    text-align: left;
  }
  .choices .chip.active {
    background: var(--accent-fill);
    color: var(--accent-text);
  }
  .choices .add {
    color: var(--accent);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }
  .link {
    min-height: 44px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }
</style>
