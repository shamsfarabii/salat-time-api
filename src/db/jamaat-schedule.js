import { parseTimeString } from '../utils/parse-time-string.js';
import { JAMAAT_PRAYERS, assertJamaatPrayer, formatJamaatClock } from './constants.js';
import { listJamaatTimes, upsertJamaatTime } from './repositories/jamaat-times.js';

/**
 * Save (and enable) the jamaat time of one prayer.
 *
 * @param {string} prayer Case-insensitive prayer name
 * @param {string} timeInput e.g. "5:55AM" or "17:30"
 * @returns {{ prayer: string, hours: number, minutes: number, formatted: string }}
 */
export function setJamaatTime(prayer, timeInput) {
  const normalizedPrayer = assertJamaatPrayer(prayer.toLowerCase());
  const { hours, minutes } = parseTimeString(timeInput);

  upsertJamaatTime({ prayer: normalizedPrayer, hours, minutes, enabled: true });

  return {
    prayer: normalizedPrayer,
    hours,
    minutes,
    formatted: formatJamaatClock(hours, minutes),
  };
}

/**
 * One entry per prayer, in prayer order, including prayers with no saved time.
 *
 * @returns {Array<{
 *   prayer: string,
 *   hours: number | null,
 *   minutes: number | null,
 *   formatted: string,
 *   isSet: boolean,
 *   updatedAt: string | null,
 * }>}
 */
export function getAllJamaatTimes() {
  const savedByPrayer = new Map(listJamaatTimes().map((entry) => [entry.prayer, entry]));

  return JAMAAT_PRAYERS.map((prayer) => {
    const saved = savedByPrayer.get(prayer);

    return {
      prayer,
      hours: saved?.hours ?? null,
      minutes: saved?.minutes ?? null,
      formatted: saved ? formatJamaatClock(saved.hours, saved.minutes) : 'not set',
      isSet: Boolean(saved),
      updatedAt: saved?.updated_at ?? null,
    };
  });
}
