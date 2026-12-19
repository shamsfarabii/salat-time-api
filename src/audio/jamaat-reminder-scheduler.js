import { listJamaatTimes } from '../db/repositories/jamaat-times.js';
import { assertPlayAudio, createEventScheduler } from './event-scheduler.js';
import {
  buildMasjidSchedules,
  getMasjidMinutesBeforeReference,
  getUpcomingReminders,
} from './jamaat-time-utils.js';
import { resolveAudioPath } from './resolve-audio-path.js';

/** How often saved jamaat times are re-read, so edits from the admin UI or CLI apply. */
const RELOAD_INTERVAL_MS = 30_000;

/**
 * @typedef {Object} JamaatReminderPlayback
 * @property {string} prayer
 * @property {Date} reminderTime
 * @property {Date} jamaatTime Jamaat time, or the waqt for magrib
 * @property {number} minutesBefore
 * @property {string} reminderId
 * @property {'masjid'} audioKind
 */

/**
 * Play the Masjid audio before each saved jamaat (for magrib: before the waqt).
 *
 * @param {Object} options
 * @param {(filePath: string, context: JamaatReminderPlayback) => Promise<void>} options.playAudio
 * @param {number} [options.latitude] Needed to calculate the magrib waqt
 * @param {number} [options.longitude] Needed to calculate the magrib waqt
 * @param {string} [options.audioBaseDir]
 * @param {string} [options.dbPath]
 * @param {(playback: JamaatReminderPlayback) => void} [options.onPlayed]
 * @param {(error: unknown) => void} [options.onError]
 * @returns {{ stop: () => void, checkNow: () => Promise<JamaatReminderPlayback | null> }}
 */
export function startJamaatReminderScheduler({
  playAudio,
  latitude,
  longitude,
  audioBaseDir,
  dbPath,
  onPlayed,
  onError,
}) {
  assertPlayAudio(playAudio);

  const location = { latitude, longitude };

  return createEventScheduler({
    maxSleepMs: RELOAD_INTERVAL_MS,
    getEvents: (now) => {
      const jamaatTimes = listJamaatTimes({ dbPath, includeDisabled: false });
      return buildMasjidSchedules(jamaatTimes, audioBaseDir).flatMap((schedule) =>
        getUpcomingReminders(now, schedule, location).map(({ reminderTime, jamaatTime }) => ({
          id: schedule.reminderId,
          time: reminderTime,
          jamaatTime,
          schedule,
        }))
      );
    },
    playEvent: async ({ time: reminderTime, jamaatTime, schedule }) => {
      const playback = {
        prayer: schedule.prayer,
        reminderTime,
        jamaatTime,
        minutesBefore: getMasjidMinutesBeforeReference(schedule),
        reminderId: schedule.reminderId,
        audioKind: 'masjid',
      };
      await playAudio(resolveAudioPath(schedule.audioFile, audioBaseDir), playback);
      onPlayed?.(playback);
      return playback;
    },
    onError,
  });
}
