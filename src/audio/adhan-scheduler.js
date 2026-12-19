import { computeSalahTimes } from '../compute.js';
import {
  DEFAULT_ADHAN_AUDIO_FILES,
  DEFAULT_ASR_MADHAB,
  DEFAULT_AUDIO_BASE_DIR,
} from './config.js';
import { ADHAN_PRAYERS } from './constants.js';
import { assertPlayAudio, createEventScheduler } from './event-scheduler.js';
import { playStartThenAdhan } from './play-start-then-adhan.js';
import { resolveAdhanSalahTimes } from './resolve-adhan-times.js';

/**
 * @typedef {import('./play-start-then-adhan.js').AdhanPlayback} AdhanPlayback
 */

/**
 * At each prayer time, play the Start cue and then the Adhan.
 *
 * @param {Object} options
 * @param {number} options.latitude
 * @param {number} options.longitude
 * @param {(filePath: string, context: AdhanPlayback) => Promise<void>} options.playAudio
 * @param {Record<string, string>} [options.audioFiles] Prayer → adhan file name
 * @param {string} [options.audioBaseDir]
 * @param {string[]} [options.prayers]
 * @param {'standard' | 'hanafi'} [options.asrMadhab]
 * @param {(playback: AdhanPlayback) => void} [options.onPlayed]
 * @param {(error: unknown) => void} [options.onError]
 * @returns {{ stop: () => void, checkNow: () => Promise<AdhanPlayback | null> }}
 */
export function startAdhanScheduler({
  latitude,
  longitude,
  playAudio,
  audioFiles = DEFAULT_ADHAN_AUDIO_FILES,
  audioBaseDir = DEFAULT_AUDIO_BASE_DIR,
  prayers = ADHAN_PRAYERS,
  asrMadhab = DEFAULT_ASR_MADHAB,
  onPlayed,
  onError,
}) {
  assertPlayAudio(playAudio);

  return createEventScheduler({
    getEvents: (now) => {
      const salahTimes = resolveAdhanSalahTimes(
        computeSalahTimes(now, { latitude, longitude }),
        asrMadhab
      );
      return prayers.map((prayer) => ({ id: prayer, time: salahTimes[prayer] }));
    },
    playEvent: ({ id: prayer, time: prayerTime }) =>
      playStartThenAdhan({
        prayer,
        prayerTime,
        audioFiles,
        audioBaseDir,
        playAudio,
        onPlayed,
        onError,
      }),
    onError,
  });
}
