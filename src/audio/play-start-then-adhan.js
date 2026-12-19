import { DEFAULT_AUDIO_BASE_DIR } from './config.js';
import {
  getAdhanAudioFileName,
  getStartAudioFileName,
  startAudioExists,
} from './prayer-audio-files.js';
import { resolveAudioPath } from './resolve-audio-path.js';

/**
 * @typedef {Object} AdhanPlayback
 * @property {string} prayer
 * @property {Date} time
 * @property {'start' | 'adhan'} audioKind
 */

/**
 * Play the Start cue (when its file exists), then the Adhan.
 * A failed Start cue is reported but does not prevent the Adhan.
 *
 * @param {Object} options
 * @param {string} options.prayer
 * @param {Date} options.prayerTime
 * @param {(filePath: string, context: AdhanPlayback) => Promise<void>} options.playAudio
 *   If it has `playExclusive`, both files play in one queue slot
 * @param {Record<string, string>} [options.audioFiles] Prayer → adhan file name
 * @param {string} [options.audioBaseDir]
 * @param {(playback: AdhanPlayback) => void} [options.onPlayed]
 * @param {(error: unknown) => void} [options.onError]
 * @returns {Promise<AdhanPlayback>}
 */
export async function playStartThenAdhan({
  prayer,
  prayerTime,
  playAudio,
  audioFiles = {},
  audioBaseDir = DEFAULT_AUDIO_BASE_DIR,
  onPlayed,
  onError,
}) {
  const playSequence = async (playOne) => {
    const play = async (fileName, audioKind) => {
      const playback = { prayer, time: prayerTime, audioKind };
      await playOne(resolveAudioPath(fileName, audioBaseDir), playback);
      onPlayed?.(playback);
      return playback;
    };

    if (startAudioExists(prayer, audioBaseDir)) {
      try {
        await play(getStartAudioFileName(prayer), 'start');
      } catch (error) {
        onError?.(error);
      }
    }

    return play(audioFiles[prayer] ?? getAdhanAudioFileName(prayer), 'adhan');
  };

  return playAudio.playExclusive
    ? playAudio.playExclusive(playSequence)
    : playSequence(playAudio);
}
