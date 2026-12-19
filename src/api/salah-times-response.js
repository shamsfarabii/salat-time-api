import { getQiblaDirection } from '../astronomy/qibla.js';
import { computeSalahTimes } from '../compute.js';
import { ISHRAQ_MINUTES_AFTER_SUNRISE } from '../constants.js';
import { addMinutes } from '../utils/date.js';
import { isValidDate } from '../utils/time-match.js';
import { getTimezoneOffsetSeconds } from '../utils/time-zone.js';

const SETSTART_MINUTES_BEFORE_MAGRIB = 5;

/**
 * @param {import('./salah-times-request.js').SalahTimesRequest} request
 */
export function buildSalahTimesResponse({ lat, lon, latText, lonText, date, tzname, is_gps, name }) {
  const times = computeSalahTimes(date, { latitude: lat, longitude: lon, timeZone: tzname });

  return {
    lon: lonText,
    lat: latText,
    tzname,
    tz: getTimezoneOffsetSeconds(date, tzname),
    date: formatApiDate(date, tzname),
    is_gps,
    qibla: getQiblaDirection(lat, lon),
    data: formatData(times, tzname),
    name,
  };
}

function formatData(times, timeZone) {
  const ishraq = times.sunrise
    ? addMinutes(times.sunrise, ISHRAQ_MINUTES_AFTER_SUNRISE)
    : null;
  const setstart = times.magrib
    ? addMinutes(times.magrib, -SETSTART_MINUTES_BEFORE_MAGRIB)
    : null;

  return {
    fajar18: formatTimeEntry(times.fajr, timeZone),
    rise: formatTimeEntry(times.sunrise, timeZone),
    noon: formatTimeEntry(times.zuhr, timeZone),
    asar1: formatTimeEntry(times.asr, timeZone),
    asar2: formatTimeEntry(times.asrHanafi, timeZone),
    set: formatTimeEntry(times.magrib, timeZone),
    magrib12: formatTimeEntry(times.redSkyEnd, timeZone),
    esha: formatTimeEntry(times.isha, timeZone),
    night1: formatTimeEntry(times.night.oneThird, timeZone),
    midnight: formatTimeEntry(times.night.half, timeZone),
    night2: formatTimeEntry(times.night.twoThird, timeZone),
    night6: formatTimeEntry(times.night.lastSixth, timeZone),
    sehri: formatTimeEntry(times.sehri, timeZone),
    setstart: formatTimeEntry(setstart, timeZone),
    ishraq: formatTimeEntry(ishraq, timeZone),
    asarend: formatTimeEntry(times.asrMakruhStart, timeZone),
  };
}

/**
 * @param {Intl.DateTimeFormat} formatter
 * @param {Date} date
 * @returns {Record<string, string>} Part type → text, e.g. `{ hour: '5', minute: '07' }`
 */
function formatToPartMap(formatter, date) {
  return Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
}

/** Format a date as DD-Mon-YYYY, e.g. 24-Aug-2022. */
function formatApiDate(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const { day, month, year } = formatToPartMap(formatter, date);
  return `${day}-${month}-${year}`;
}

/**
 * @param {Date | null} time
 * @param {string} timeZone
 * @returns {{ short: string, long: string, secs: number } | null}
 */
function formatTimeEntry(time, timeZone) {
  if (!isValidDate(time)) {
    return null;
  }

  const longFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  const shortFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  const nearestMinute = new Date(Math.round(time.getTime() / 60_000) * 60_000);
  const { hour, minute } = formatToPartMap(shortFormatter, nearestMinute);

  return {
    short: `${hour}:${minute}`,
    long: longFormatter.format(time).toLowerCase().replace(/\u202f/g, ' '),
    secs: time.getTime() / 1000,
  };
}
