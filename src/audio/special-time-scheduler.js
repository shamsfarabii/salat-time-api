import { computeSalahTimes } from '../compute.js';
import { SPECIAL_TIME_EVENTS } from './constants.js';
import { assertPlayAudio, createEventScheduler } from './event-scheduler.js';
import { getSpecialTimeAudioFileName, specialTimeAudioExists } from './prayer-audio-files.js';
import { resolveAudioPath } from './resolve-audio-path.js';
import { resolveSpecialSalahTimes } from './resolve-special-times.js';

/**
 * @typedef {{ event: string, time: Date, audioKind: 'special' }} SpecialTimePlayback
 */

/**
 * Play a cue at sunrise, tahajjud and ishraq. Events without an audio file are skipped.
 *
 * @param {Object} options
 * @param {number} options.latitude
 * @param {number} options.longitude
 * @param {(filePath: string, context: SpecialTimePlayback) => Promise<void>} options.playAudio
 * @param {string} [options.audioBaseDir]
 * @param {string[]} [options.events]
 * @param {(playback: SpecialTimePlayback) => void} [options.onPlayed]
 * @param {(error: unknown) => void} [options.onError]
 * @returns {{ stop: () => void, checkNow: () => Promise<SpecialTimePlayback | null> }}
 */
export function startSpecialTimeScheduler({
  latitude,
  longitude,
  playAudio,
  audioBaseDir,
  events = SPECIAL_TIME_EVENTS,
  onPlayed,
  onError,
}) {
  assertPlayAudio(playAudio);

  const playableEvents = events.filter((event) => specialTimeAudioExists(event, audioBaseDir));

  return createEventScheduler({
    getEvents: (now) => {
      const specialTimes = resolveSpecialSalahTimes(
        computeSalahTimes(now, { latitude, longitude }),
        { now, latitude, longitude }
      );
      return playableEvents.map((event) => ({ id: event, time: specialTimes[event] }));
    },
    playEvent: async ({ id: event, time }) => {
      const playback = { event, time, audioKind: 'special' };
      await playAudio(
        resolveAudioPath(getSpecialTimeAudioFileName(event), audioBaseDir),
        playback
      );
      onPlayed?.(playback);
      return playback;
    },
    onError,
  });
}
