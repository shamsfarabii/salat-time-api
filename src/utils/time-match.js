const MINUTE_MS = 60_000;

/**
 * @param {unknown} value
 * @returns {value is Date}
 */
export function isValidDate(value) {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/**
 * @param {Date} date
 * @returns {number} Epoch milliseconds at the start of the minute
 */
export function truncateToMinute(date) {
  return Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS;
}

/**
 * @param {Date | null | undefined} a
 * @param {Date | null | undefined} b
 * @returns {boolean} False when either date is missing or invalid
 */
export function isSameMinute(a, b) {
  return isValidDate(a) && isValidDate(b) && truncateToMinute(a) === truncateToMinute(b);
}

/**
 * Whether `time` has arrived, less than a minute ago. Never true early; the
 * minute of slack covers late timers and restarts.
 *
 * @param {Date | null | undefined} time
 * @param {Date} now
 * @returns {boolean} False when `time` is missing or invalid
 */
export function isDue(time, now) {
  const elapsedMs = isValidDate(time) ? now.getTime() - time.getTime() : -1;
  return elapsedMs >= 0 && elapsedMs < MINUTE_MS;
}

/**
 * Find the first prayer that is due at `now`: its time has arrived, less than a minute ago.
 *
 * @param {Date} now
 * @param {Record<string, Date | null | undefined>} times Prayer name → time
 * @param {string[]} [prayers] Names to check, in priority order
 * @returns {string | null}
 */
export function getMatchingPrayer(now, times, prayers = Object.keys(times)) {
  return prayers.find((prayer) => isDue(times[prayer], now)) ?? null;
}
