import { toISODate } from './dates';

/**
 * Today's date, kept current: a screen left open past midnight, or an app resumed the next morning,
 * moves on to the new day. Read `today.date` in a component or in a live() input.
 */
export const today = $state({ date: toISODate() });

function refresh() {
  const date = toISODate();
  if (today.date !== date) today.date = date;
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Wakes up just after the next midnight; a suspended app catches up on visibility or focus. */
function scheduleMidnight() {
  clearTimeout(timer);
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  timer = setTimeout(() => {
    refresh();
    scheduleMidnight();
  }, next.getTime() - now.getTime());
}

if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refresh();
    scheduleMidnight();
  });
  window.addEventListener('focus', refresh);
  scheduleMidnight();
}
