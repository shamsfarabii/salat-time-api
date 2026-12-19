/**
 * Longest single sleep before re-checking the wall clock. `setTimeout` pauses
 * while the machine is suspended and ignores system clock changes, so one long
 * timer can fire late.
 */
export const MAX_SLEEP_MS = 30_000;

/**
 * Milliseconds from `now` until `target` (0 if `target` is in the past).
 *
 * @param {Date} target
 * @param {Date} [now]
 * @returns {number}
 */
export function delayUntil(target, now = new Date()) {
  return Math.max(0, target.getTime() - now.getTime());
}

/**
 * Local midnight at the start of the calendar day after `now`.
 *
 * @param {Date} now
 * @returns {Date}
 */
export function startOfNextLocalDay(now) {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return next;
}

/**
 * A single-slot timer that fires at a wall-clock deadline, sleeping at most
 * {@link MAX_SLEEP_MS} at a time. Scheduling again replaces the pending work;
 * after `stop()` nothing can be scheduled.
 *
 * @returns {{ schedule: (delayMs: number, onFire: () => void) => void, stop: () => void }}
 */
export function createDeferredTimer() {
  let timerId = null;
  let stopped = false;

  const schedule = (delayMs, onFire) => {
    clearTimeout(timerId);
    if (stopped) {
      return;
    }

    const deadlineMs = Date.now() + Math.max(0, delayMs);

    const sleep = () => {
      const remainingMs = Math.max(0, deadlineMs - Date.now());
      timerId = setTimeout(wakeUp, Math.min(remainingMs, MAX_SLEEP_MS));
    };

    const wakeUp = () => {
      if (Date.now() < deadlineMs) {
        sleep();
      } else {
        onFire();
      }
    };

    sleep();
  };

  const stop = () => {
    stopped = true;
    clearTimeout(timerId);
  };

  return { schedule, stop };
}
