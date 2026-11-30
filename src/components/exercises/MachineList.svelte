<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { MachineHistory } from '../../lib/coach/data';
  import type { SessionSet } from '../../lib/coach/strength';
  import { fmtSet } from '../../lib/coach/text';
  import { fmtDate, toISODate } from '../../lib/dates';
  import { t, tn } from '../../lib/i18n.svelte';
  import { currentGym, machineList, splitsByGym, type MachineChoice, type MachineLine } from '../../lib/machines';
  import { settings } from '../../lib/settings.svelte';
  import type { Exercise, Gym, Machine } from '../../lib/types';

  /**
   * The machines an exercise was done on or has, by gym, each with its name, setting and best.
   * Tapping one shows its numbers on the page. Shows nothing while there's only one machine.
   */
  let {
    exercise,
    histories,
    rows,
    gyms,
    machineSetting,
    shown,
    onpick,
  }: {
    exercise: Exercise;
    histories: MachineHistory[];
    /** This exercise's machine rows. */
    rows: Machine[];
    gyms: Gym[];
    /** `exerciseSettings.machineSetting`: the setting of the current gym's primary machine. */
    machineSetting: string | undefined;
    /** The machine the page shows. */
    shown: string;
    onpick: (key: string) => void;
  } = $props();

  /** The current gym first, then the others newest first; only gyms where the exercise was done. */
  const groups = $derived(machineList(exercise, histories, rows, gyms, machineSetting, currentGym(gyms, settings.gymId, toISODate())?.id));
  const count = $derived(groups.reduce((n, g) => n + g.lines.length, 0));

  function gymName(gymId: string | undefined): string {
    if (!splitsByGym(exercise) && groups.length === 1) return t('gym.gym.all');
    const gym = gyms.find((g) => g.id === gymId);
    if (!gym) return t('gym.gym.earlier');
    return gym.name.trim() || t('gym.gym.since', { date: fmtDate(gym.since) });
  }

  const nameOf = (choice: MachineChoice) => choice.row?.name || t('gym.machine.n', { n: choice.number });

  /** Its sessions, heaviest set since its latest change and last date. */
  function detail({ history }: MachineLine<SessionSet>): string {
    if (!history?.lastDate) return t('gym.machines.none');
    const sessions = tn('common.workouts', history.sessions);
    const date = fmtDate(history.lastDate);
    return history.best ? t('gym.machines.summary', { sessions, set: fmtSet(history.best, exercise.load), date }) : t('gym.machines.count', { sessions, date });
  }
</script>

{#if count > 1}
  <div class="section">
    <div class="section-title">{t('gym.machines.title')}</div>
    <p class="muted small hint">{t('gym.machines.text')}</p>
    {#each groups as group (group.gymId ?? '')}
      {#if groups.length > 1 || splitsByGym(exercise)}<div class="gym small muted">{gymName(group.gymId)}</div>{/if}
      <div class="list">
        {#each group.lines as line (line.choice.key)}
          {@const on = line.choice.key === shown}
          <button class="list-item" aria-pressed={on} onclick={() => onpick(line.choice.key)}>
            <span class="body">
              <span class="title">{nameOf(line.choice)}</span>
              {#if line.setting}<span class="sub">{line.setting}</span>{/if}
              <span class="sub">{detail(line)}</span>
            </span>
            {#if on}<span class="shown small">{t('gym.machines.shown')}</span>{:else}<Icon name="chevron" size={16} />{/if}
          </button>
        {/each}
      </div>
    {/each}
  </div>
{/if}

<style>
  .hint {
    margin: 0 4px 8px;
  }
  .gym {
    margin: 10px 4px 6px;
    font-weight: 600;
  }
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-wrap: anywhere;
  }
  .shown {
    flex-shrink: 0;
    color: var(--accent);
    font-weight: 700;
  }
  .list-item :global(svg) {
    flex-shrink: 0;
    color: var(--muted);
  }
</style>
