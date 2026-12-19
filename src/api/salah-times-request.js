import { startOfCalendarDate } from '../utils/time-zone.js';

const DEFAULT_TIME_ZONE = 'Asia/Dhaka';
const DEFAULT_LOCATION_NAME = 'GPS Location';
const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** A problem with the request that should be shown to the caller. */
class InvalidInputError extends Error {}

/**
 * @typedef {Object} SalahTimesRequest
 * @property {number} lat
 * @property {number} lon
 * @property {string} latText Latitude exactly as it was sent
 * @property {string} lonText Longitude exactly as it was sent
 * @property {Date} date
 * @property {string} tzname
 * @property {number} is_gps
 * @property {string} name
 */

/**
 * Validate the query string or JSON body of a salah times request.
 *
 * @param {Record<string, unknown>} input
 * @returns {{ ok: true, value: SalahTimesRequest } | { ok: false, error: string }}
 */
export function parseSalahTimesRequest(input) {
  const latInput = input.lat ?? input.latitude;
  const lonInput = input.lon ?? input.longitude ?? input.lng;

  try {
    const lat = parseCoordinate(latInput, 'lat');
    const lon = parseCoordinate(lonInput, 'lon');
    assertRange(lat, 'lat', 90);
    assertRange(lon, 'lon', 180);
    const tzname = parseTimeZone(input.tzname);

    return {
      ok: true,
      value: {
        lat,
        lon,
        latText: String(latInput),
        lonText: String(lonInput),
        date: parseDate(input.date, tzname),
        tzname,
        is_gps: parseIsGps(input.is_gps),
        name: isMissing(input.name) ? DEFAULT_LOCATION_NAME : String(input.name),
      },
    };
  } catch (error) {
    if (error instanceof InvalidInputError) {
      return { ok: false, error: error.message };
    }

    throw error;
  }
}

function isMissing(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

function parseCoordinate(value, name) {
  if (isMissing(value)) {
    throw new InvalidInputError(`${name} is required`);
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new InvalidInputError(`${name} must be a valid number`);
  }

  return parsed;
}

function assertRange(value, name, limit) {
  if (Math.abs(value) > limit) {
    throw new InvalidInputError(`${name} must be between -${limit} and ${limit}`);
  }
}

/**
 * Accepts DD-Mon-YYYY or anything `Date` understands; defaults to now.
 * Dates without a time mean that calendar day in `timeZone`.
 */
function parseDate(value, timeZone) {
  if (isMissing(value)) {
    return new Date();
  }

  const text = String(value).trim();
  const apiDateMatch = text.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (apiDateMatch) {
    const [, day, monthName, year] = apiDateMatch;
    return parseCalendarDate(Number(year), parseMonthName(monthName), Number(day), timeZone);
  }

  const isoDateMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})(?!\d)/);
  if (isoDateMatch) {
    const [isoDate, year, month, day] = isoDateMatch;
    const startOfDate = parseCalendarDate(Number(year), Number(month) - 1, Number(day), timeZone);
    if (text === isoDate) {
      return startOfDate;
    }
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    throw new InvalidInputError('date must be a valid ISO 8601 or DD-Mon-YYYY date');
  }

  return parsed;
}

function parseMonthName(monthName) {
  const monthIndex = MONTH_NAMES.findIndex(
    (name) => name.toLowerCase() === monthName.toLowerCase()
  );
  if (monthIndex === -1) {
    throw new InvalidInputError(
      'date must use a valid month abbreviation (e.g. 24-Aug-2022)'
    );
  }

  return monthIndex;
}

function parseCalendarDate(year, monthIndex, day, timeZone) {
  // `Date` rolls 31-Feb over into March, so check that the day survived.
  const utcMidnight = new Date(Date.UTC(year, monthIndex, day));
  if (utcMidnight.getUTCMonth() !== monthIndex || utcMidnight.getUTCDate() !== day) {
    throw new InvalidInputError('date must be a valid calendar date (e.g. 24-Aug-2022)');
  }

  return startOfCalendarDate(utcMidnight.getTime(), timeZone);
}

function parseTimeZone(value) {
  const timeZone = isMissing(value) ? DEFAULT_TIME_ZONE : String(value);

  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    throw new InvalidInputError('tzname must be a valid IANA timezone (e.g. Asia/Dhaka)');
  }
}

function parseIsGps(value) {
  const isGps = isMissing(value) ? 1 : Number(value);
  if (!Number.isFinite(isGps)) {
    throw new InvalidInputError('is_gps must be a number');
  }

  return isGps;
}
