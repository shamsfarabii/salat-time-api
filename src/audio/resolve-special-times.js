import { ISHRAQ_MINUTES_AFTER_SUNRISE } from '../constants.js';
import { getTwoThirdOfNight } from '../salah/night.js';
import { addMinutes, previousDay, startOfDay } from '../utils/date.js';
import { isValidDate } from '../utils/time-match.js';

/**
 * Calendar date whose maghrib→fajr night is active at `now`.
 * Between midnight and fajr, the in-progress night started the previous day.
 *
 * @param {Date} now
 * @param {Date | null | undefined} fajrTime Today's fajr for the calendar day of `now`
 * @returns {Date}
 */
export function getActiveNightDate(now, fajrTime) {
  const today = startOfDay(now);
  return isValidDate(fajrTime) && now < fajrTime ? previousDay(today) : today;
}

/**
 * Derive special-time playback moments from computed salah times.
 *
 * @param {Record<string, any>} salahTimes
 * @param {Object} [options]
 * @param {Date} [options.now] Defaults to the current time
 * @param {number} [options.latitude] Required to correct tahajjud between midnight and fajr
 * @param {number} [options.longitude] Required to correct tahajjud between midnight and fajr
 * @returns {{ sunrise: Date | null, tahajjud: Date | null, ishraq: Date | null }}
 */
export function resolveSpecialSalahTimes(
  salahTimes,
  { now = new Date(), latitude, longitude } = {}
) {
  const hasLocation = Number.isFinite(latitude) && Number.isFinite(longitude);
  const sunrise = validDateOrNull(salahTimes.sunrise);

  const tahajjud = hasLocation
    ? getTwoThirdOfNight(getActiveNightDate(now, salahTimes.fajr), latitude, longitude)
    : validDateOrNull(salahTimes.night?.twoThird);

  return {
    sunrise,
    tahajjud,
    ishraq: sunrise && addMinutes(sunrise, ISHRAQ_MINUTES_AFTER_SUNRISE),
  };
}

/**
 * @param {unknown} value
 * @returns {Date | null}
 */
function validDateOrNull(value) {
  return isValidDate(value) ? value : null;
}
