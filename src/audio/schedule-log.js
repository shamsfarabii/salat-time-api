import { formatJamaatClock } from '../db/constants.js';
import { getAllJamaatTimes } from '../db/jamaat-schedule.js';
import { listJamaatTimes } from '../db/repositories/jamaat-times.js';
import { ADHAN_PRAYERS, SPECIAL_TIME_EVENTS } from './constants.js';
import {
  buildMasjidSchedules,
  getReminderTimeForToday,
  resolveMasjidReferenceTimeForToday,
} from './jamaat-time-utils.js';
import {
  MAGRIB_MASJID_MINUTES_BEFORE_WAQT,
  MASJID_MINUTES_BEFORE_JAMAAT,
  getAdhanAudioFileName,
  getMasjidAudioFileName,
  getSpecialTimeAudioFileName,
  getStartAudioFileName,
} from './prayer-audio-files.js';

export const MASJID_REMINDER_RULE =
  `${MASJID_MINUTES_BEFORE_JAMAAT} min before jamaat; ` +
  `magrib ${MAGRIB_MASJID_MINUTES_BEFORE_WAQT} min before waqt`;

/** @param {Date} date */
const formatClock = (date) => formatJamaatClock(date.getHours(), date.getMinutes());

/** @param {Date | null | undefined} time */
const formatTime = (time) => time?.toLocaleTimeString() ?? 'n/a';

/**
 * @param {Record<string, Date | null | undefined>} salahTimes
 */
export function printAdhanSchedule(salahTimes) {
  for (const prayer of ADHAN_PRAYERS) {
    const files = `${getStartAudioFileName(prayer)}  →  ${getAdhanAudioFileName(prayer)}`;
    console.log(`  ${prayer.padEnd(6)} ${formatTime(salahTimes[prayer])}  ${files}`);
  }
}

/**
 * @param {Record<string, Date | null>} specialTimes
 */
export function printSpecialTimeSchedule(specialTimes) {
  for (const event of SPECIAL_TIME_EVENTS) {
    console.log(
      `  ${event.padEnd(8)} ${formatTime(specialTimes[event])}  ${getSpecialTimeAudioFileName(event)}`
    );
  }
}

/**
 * @param {Object} options
 * @param {Date} options.now
 * @param {{ latitude: number, longitude: number }} options.location
 * @param {string} options.audioBaseDir
 */
export function printJamaatSchedule({ now, location, audioBaseDir }) {
  const savedTimes = getAllJamaatTimes().filter((entry) => entry.isSet);
  if (savedTimes.length === 0) {
    console.log('  (none configured — use: npm run jamaat -- set jamat fajr 5:55AM)');
    return;
  }

  const schedules = buildMasjidSchedules(
    listJamaatTimes({ includeDisabled: false }),
    audioBaseDir
  );

  for (const { prayer, formatted } of savedTimes) {
    const label = prayer.padEnd(6);
    const schedule = schedules.find((entry) => entry.prayer === prayer);

    if (!schedule) {
      console.log(
        `  ${label} jamaat ${formatted}  →  ${getMasjidAudioFileName(prayer)} (off or missing)`
      );
      continue;
    }

    const reminderTime = getReminderTimeForToday(now, schedule, location);
    const reference =
      prayer === 'magrib'
        ? `waqt ${formatClock(resolveMasjidReferenceTimeForToday(now, schedule, location))}`
        : `jamaat ${formatted}`;

    console.log(
      `  ${label} ${formatClock(reminderTime)}  ${schedule.audioFile}  →  ${reference}`
    );
  }
}

/**
 * @param {import('./play-start-then-adhan.js').AdhanPlayback} playback
 */
export function logAdhanPlayed({ prayer, time, audioKind }) {
  const label = audioKind === 'start' ? 'Start cue' : 'Adhan';
  console.log(`Played ${label} for ${prayer} at ${time.toLocaleTimeString()}`);
}

/**
 * @param {import('./special-time-scheduler.js').SpecialTimePlayback} playback
 */
export function logSpecialTimePlayed({ event, time }) {
  console.log(`Played ${event} cue at ${time.toLocaleTimeString()}`);
}

/**
 * @param {import('./jamaat-reminder-scheduler.js').JamaatReminderPlayback} playback
 */
export function logJamaatReminderPlayed({ prayer, reminderTime, minutesBefore }) {
  const reference = prayer === 'magrib' ? 'waqt' : 'jamaat';
  console.log(
    `Played Masjid reminder for ${prayer} at ${reminderTime.toLocaleTimeString()} ` +
      `(${minutesBefore} min before ${reference})`
  );
}
