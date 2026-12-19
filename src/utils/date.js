import { DAY_MS } from '../constants.js';
import { startOfDayInTimeZone } from './time-zone.js';

/**
 * @param {Date} date
 * @param {string} [timeZone] IANA name; defaults to the system time zone
 * @returns {Date}
 */
export function startOfDay(date, timeZone) {
  if (timeZone) {
    return startOfDayInTimeZone(date, timeZone);
  }

  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return start;
}

export function endOfDay(date, timeZone) {
  return new Date(startOfDay(date, timeZone).getTime() + DAY_MS);
}

/**
 * The same clock time on the next day. With a `timeZone`, the start of the
 * next calendar day there.
 *
 * @param {Date} date
 * @param {string} [timeZone]
 * @returns {Date}
 */
export function nextDay(date, timeZone) {
  if (timeZone) {
    // 36 hours after midnight is about noon tomorrow, whatever DST does.
    return startOfDay(addMilliseconds(startOfDay(date, timeZone), 1.5 * DAY_MS), timeZone);
  }

  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  return next;
}

export function previousDay(date) {
  const previous = new Date(date);
  previous.setDate(previous.getDate() - 1);
  return previous;
}

export function addMilliseconds(date, milliseconds) {
  return new Date(date.getTime() + milliseconds);
}

export function addMinutes(date, minutes) {
  return addMilliseconds(date, minutes * 60 * 1000);
}
