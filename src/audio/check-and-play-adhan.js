import { computeSalahTimes } from '../compute.js';
import { ADHAN_PRAYERS } from './constants.js';
import {
  DEFAULT_ADHAN_AUDIO_FILES,
  DEFAULT_ASR_MADHAB,
  DEFAULT_AUDIO_BASE_DIR,
} from './config.js';
import { assertPlayAudio } from './event-scheduler.js';
import { getMatchingAdhanPrayer } from './get-matching-adhan.js';
import { playStartThenAdhan } from './play-start-then-adhan.js';
import { resolveAdhanSalahTimes } from './resolve-adhan-times.js';

/**
 * @typedef {Object} CheckAndPlayAdhanOptions
 * @property {number} latitude
 * @property {number} longitude
 * @property {Date} [now]
 * @property {Record<string, string>} [audioFiles]
 * @property {string} [audioBaseDir] Directory containing audio assets
 * @property {string[]} [prayers]
 * @property {(filePath: string, context: {
 *   prayer: string,
 *   time: Date,
 *   audioKind: 'start' | 'adhan',
 * }) => Promise<void>} playAudio
 * @property {(result: {
 *   prayer: string,
 *   time: Date,
 *   audioKind: 'start' | 'adhan',
 * }) => void} [onPlayed]
 * @property {'standard' | 'hanafi'} [asrMadhab]
 */

/**
 * Compute today's salah times, and play Start then Adhan when a configured
 * prayer time arrived less than a minute before `now`.
 *
 * @param {CheckAndPlayAdhanOptions} options
 * @returns {Promise<{ prayer: string, time: Date, audioKind: 'start' | 'adhan' } | null>}
 */
export async function checkAndPlayAdhan({
  latitude,
  longitude,
  now = new Date(),
  audioFiles = DEFAULT_ADHAN_AUDIO_FILES,
  audioBaseDir = DEFAULT_AUDIO_BASE_DIR,
  prayers = ADHAN_PRAYERS,
  playAudio,
  onPlayed,
  asrMadhab = DEFAULT_ASR_MADHAB,
}) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('latitude and longitude must be finite numbers');
  }

  assertPlayAudio(playAudio);

  const salahTimes = resolveAdhanSalahTimes(
    computeSalahTimes(now, { latitude, longitude }),
    asrMadhab
  );
  const prayer = getMatchingAdhanPrayer(now, salahTimes, prayers);

  if (!prayer) {
    return null;
  }

  if (!audioFiles[prayer]) {
    throw new Error(`No audio file configured for prayer: ${prayer}`);
  }

  return playStartThenAdhan({
    prayer,
    prayerTime: salahTimes[prayer],
    audioFiles,
    audioBaseDir,
    playAudio,
    onPlayed,
  });
}
