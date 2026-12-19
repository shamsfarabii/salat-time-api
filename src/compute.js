import {
  getAsrTimes,
  getFajrTime,
  getIftarTime,
  getIshaTime,
  getMagribTime,
  getMakruhTimes,
  getNightTimes,
  getRedSkyEndTime,
  getSehriEndTime,
  getSunriseTime,
  getZuhrTime,
} from './salah/index.js';

/**
 * Salah times for the calendar day that `date` falls on.
 *
 * @param {Date} date
 * @param {Object} options
 * @param {number} options.latitude
 * @param {number} options.longitude
 * @param {string} [options.timeZone] Zone that decides which day it is; defaults to the system's
 */
export function computeSalahTimes(date, { latitude, longitude, timeZone }) {
  const { asr, asrHanafi } = getAsrTimes(date, latitude, longitude, timeZone);
  const { iftar } = getIftarTime(date, latitude, longitude, { timeZone });
  const { asrMakruhStart, ishaMakruhStart } = getMakruhTimes(date, latitude, longitude, timeZone);

  return {
    fajr: getFajrTime(date, latitude, longitude, timeZone),
    sehri: getSehriEndTime(date, latitude, longitude, timeZone),
    sunrise: getSunriseTime(date, latitude, longitude, timeZone),
    zuhr: getZuhrTime(date, latitude, longitude, timeZone),
    asr,
    asrHanafi,
    magrib: getMagribTime(date, latitude, longitude, timeZone),
    iftar,
    redSkyEnd: getRedSkyEndTime(date, latitude, longitude, timeZone),
    isha: getIshaTime(date, latitude, longitude, timeZone),
    asrMakruhStart,
    ishaMakruhStart,
    night: getNightTimes(date, latitude, longitude, timeZone),
  };
}
