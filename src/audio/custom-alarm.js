import { buildDailyTime } from './jamaat-time-utils.js';
import { truncateToMinute } from '../utils/time-match.js';
import { nextDay } from '../utils/date.js';
import { assertPlayAudio, createEventScheduler } from './event-scheduler.js';
import { resolveAudioPath } from './resolve-audio-path.js';

/**
 * The next time the clock shows `hours:minutes`; the current minute still counts.
 *
 * @param {number} hours
 * @param {number} minutes
 * @param {Date} [now]
 * @returns {Date}
 */
export function getNextAlarmTime(hours, minutes, now = new Date()) {
  const today = buildDailyTime(now, hours, minutes);
  return today.getTime() < truncateToMinute(now) ? nextDay(today) : today;
}

/**
 * Play an audio file at a clock time, once or every day.
 *
 * @param {Object} options
 * @param {number} options.hours
 * @param {number} options.minutes
 * @param {string} options.audioFile
 * @param {(filePath: string, context: { time: Date }) => Promise<void>} options.playAudio
 * @param {string} [options.audioBaseDir]
 * @param {'once' | 'daily'} [options.repeat]
 * @param {(alarmAt: Date, repeat: 'once' | 'daily') => void} [options.onScheduled]
 * @param {(result: { time: Date }) => void} [options.onPlayed]
 * @param {(error: unknown) => void} [options.onError]
 * @returns {{ stop: () => void, alarmAt: Date, repeat: 'once' | 'daily' }}
 */
export function startCustomAlarm({
  hours,
  minutes,
  audioFile,
  playAudio,
  audioBaseDir,
  repeat = 'once',
  onScheduled,
  onPlayed,
  onError,
}) {
  assertPlayAudio(playAudio);

  if (!audioFile) {
    throw new Error('audioFile is required');
  }

  const alarmAt = getNextAlarmTime(hours, minutes);
  onScheduled?.(alarmAt, repeat);

  const scheduler = createEventScheduler({
    getEvents: (now) => [{ id: 'alarm', time: buildDailyTime(now, hours, minutes) }],
    playEvent: async ({ time }) => {
      if (repeat === 'once') {
        scheduler.stop();
      }

      await playAudio(resolveAudioPath(audioFile, audioBaseDir), { time });
      onPlayed?.({ time });
      return { time };
    },
    onError,
  });

  return { stop: scheduler.stop, alarmAt, repeat };
}
