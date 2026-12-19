import { isDue, isValidDate } from '../utils/time-match.js';
import { createDeferredTimer, delayUntil, startOfNextLocalDay } from './event-timer.js';

/** Pause before waking again after a failure, so a persistent error cannot busy-loop. */
export const FAILURE_RETRY_MS = 10_000;

/**
 * @typedef {Object} ScheduledEvent
 * @property {string} id Together with the time, identifies the event
 * @property {Date | null | undefined} time Events without a valid time are ignored
 */

/**
 * @param {unknown} playAudio
 */
export function assertPlayAudio(playAudio) {
  if (typeof playAudio !== 'function') {
    throw new Error('playAudio callback is required');
  }
}

/**
 * Plays each of the day's events once, never before its time. Sleeps until the next event
 * (or the next midnight), then asks `getEvents` again for that day's events.
 *
 * A failed event is reported and skipped, never retried: stopping the player
 * by hand also counts as a failure, and must not restart the audio.
 *
 * @template {ScheduledEvent} TEvent
 * @template TResult
 * @param {Object} options
 * @param {(now: Date) => TEvent[]} options.getEvents Events for the calendar day of `now`; later ones are allowed
 * @param {(event: TEvent) => Promise<TResult>} options.playEvent
 * @param {number} [options.maxSleepMs] Re-read events at least this often
 * @param {(error: unknown) => void} [options.onError]
 * @returns {{ stop: () => void, checkNow: () => Promise<TResult | null> }}
 */
export function createEventScheduler({
  getEvents,
  playEvent,
  maxSleepMs = Infinity,
  onError,
}) {
  const playedKeys = new Set();
  const timer = createDeferredTimer();

  const getKey = (event) => `${event.id}@${event.time.getTime()}`;

  const getPendingEvents = (now) =>
    getEvents(now)
      .filter((event) => isValidDate(event.time) && !playedKeys.has(getKey(event)))
      .sort((a, b) => a.time.getTime() - b.time.getTime());

  const checkNow = async () => {
    const now = new Date();
    const dueEvents = getPendingEvents(now).filter((event) => isDue(event.time, now));

    let lastResult = null;
    for (const event of dueEvents) {
      playedKeys.add(getKey(event));
      lastResult = await playEvent(event);
    }

    return lastResult;
  };

  const armNextWake = () => {
    const now = new Date();
    const nextEvent = getPendingEvents(now).find(
      (event) => event.time > now || isDue(event.time, now)
    );
    const wakeAt = nextEvent?.time ?? startOfNextLocalDay(now);

    timer.schedule(Math.min(delayUntil(wakeAt, now), maxSleepMs), wake);
  };

  const wake = async () => {
    try {
      await checkNow();
      armNextWake();
    } catch (error) {
      timer.schedule(FAILURE_RETRY_MS, wake);
      onError?.(error);
    }
  };

  armNextWake();

  return { stop: timer.stop, checkNow };
}
