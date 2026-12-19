import { DAY_MS } from '../constants.js';

/** @type {Map<string, Intl.DateTimeFormat>} Formatters are slow to create */
const offsetFormatters = new Map();

function getOffsetFormatter(timeZone) {
  if (!offsetFormatters.has(timeZone)) {
    offsetFormatters.set(
      timeZone,
      new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    );
  }

  return offsetFormatters.get(timeZone);
}

/**
 * @param {Date} date
 * @param {string} timeZone
 * @returns {number} Offset from UTC in seconds, e.g. 21600 for GMT+06:00
 */
export function getTimezoneOffsetSeconds(date, timeZone) {
  const { value } = getOffsetFormatter(timeZone)
    .formatToParts(date)
    .find(({ type }) => type === 'timeZoneName');

  const match = value.match(/^GMT([+-])(\d{2}):(\d{2})/);
  if (!match) {
    return 0; // plain "GMT"
  }

  const [, sign, hours, minutes] = match;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 3600 + Number(minutes) * 60);
}

/**
 * The first instant of a calendar date in a time zone.
 *
 * @param {number} utcMidnightMs The calendar date, as midnight UTC of that date
 * @param {string} timeZone
 * @returns {Date}
 */
export function startOfCalendarDate(utcMidnightMs, timeZone) {
  const offsetMsAt = (ms) => getTimezoneOffsetSeconds(new Date(ms), timeZone) * 1000;

  const guessMs = utcMidnightMs - offsetMsAt(utcMidnightMs);
  const startMs = utcMidnightMs - offsetMsAt(guessMs);

  // When a DST change skips midnight the two never agree; the later one starts the day.
  const isStable = offsetMsAt(startMs) === offsetMsAt(guessMs);
  return new Date(isStable ? startMs : Math.max(guessMs, startMs));
}

/**
 * Midnight at the start of the calendar day that `date` falls on in a time zone.
 *
 * @param {Date} date
 * @param {string} timeZone
 * @returns {Date}
 */
export function startOfDayInTimeZone(date, timeZone) {
  const wallClockMs = date.getTime() + getTimezoneOffsetSeconds(date, timeZone) * 1000;
  return startOfCalendarDate(Math.floor(wallClockMs / DAY_MS) * DAY_MS, timeZone);
}
