import { mock } from 'node:test';

const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Replace `Date` and `setTimeout` with a clock starting at `now`. */
export function startFakeClock(now) {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date(now).getTime() });
}

export function stopFakeClock() {
  mock.timers.reset();
}

/**
 * Advance in small steps, letting promises settle in between. (A single big
 * tick would show every timer the final time, like a machine waking from sleep.)
 */
export async function advance(totalMs, stepMs = 1000) {
  for (let elapsed = 0; elapsed < totalMs; elapsed += stepMs) {
    mock.timers.tick(Math.min(stepMs, totalMs - elapsed));
    await flush();
  }
}

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
