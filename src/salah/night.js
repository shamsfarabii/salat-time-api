import { addMilliseconds, nextDay } from '../utils/date.js';
import { getFajrTime } from './fajr.js';
import { getMagribTime } from './magrib.js';

/**
 * The night from magrib on `date` to fajr the next day. `durationMs` is null
 * when either end does not occur (e.g. white nights at high latitudes).
 *
 * @param {Date} date
 * @param {number} latitude
 * @param {number} longitude
 * @param {string} [timeZone] Zone that decides where the day starts; defaults to the system's
 * @returns {{ magrib: Date | null, fajr: Date | null, durationMs: number | null }}
 */
export function getNightPeriod(date, latitude, longitude, timeZone) {
  const magrib = getMagribTime(date, latitude, longitude, timeZone);
  const fajr = getFajrTime(nextDay(date, timeZone), latitude, longitude, timeZone);
  const durationMs = magrib && fajr ? fajr.getTime() - magrib.getTime() : null;

  return { magrib, fajr, durationMs };
}

function afterMagrib({ magrib, durationMs }, fraction) {
  return durationMs ? addMilliseconds(magrib, durationMs * fraction) : null;
}

function beforeFajr({ fajr, durationMs }, fraction) {
  return durationMs ? addMilliseconds(fajr, -durationMs * fraction) : null;
}

export function getOneThirdOfNight(date, latitude, longitude, timeZone) {
  return afterMagrib(getNightPeriod(date, latitude, longitude, timeZone), 1 / 3);
}

export function getTwoThirdOfNight(date, latitude, longitude, timeZone) {
  return afterMagrib(getNightPeriod(date, latitude, longitude, timeZone), 2 / 3);
}

export function getHalfNight(date, latitude, longitude, timeZone) {
  return afterMagrib(getNightPeriod(date, latitude, longitude, timeZone), 1 / 2);
}

export function getLastSixthOfNight(date, latitude, longitude, timeZone) {
  return beforeFajr(getNightPeriod(date, latitude, longitude, timeZone), 1 / 6);
}

export function getNightTimes(date, latitude, longitude, timeZone) {
  const night = getNightPeriod(date, latitude, longitude, timeZone);

  return {
    start: night.magrib,
    end: night.fajr,
    durationMs: night.durationMs,
    oneThird: afterMagrib(night, 1 / 3),
    twoThird: afterMagrib(night, 2 / 3),
    half: afterMagrib(night, 1 / 2),
    lastSixth: beforeFajr(night, 1 / 6),
  };
}
