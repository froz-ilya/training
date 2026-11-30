import { isStorageFull } from '../db/repo';
import { t } from '../i18n.svelte';
import { showToast, ui } from '../ui/dialogs.svelte';

/** A write that didn't reach the database, reported as the logger does: once, with the reason when it's a full device. */
export function writeFailed(error: unknown): void {
  console.error(error);
  const message = t(isStorageFull(error) ? 'workout.storageFull' : 'workout.saveFailed');
  if (!ui.toasts.some((toast) => toast.message === message)) showToast(message, { timeout: 8000 });
}
