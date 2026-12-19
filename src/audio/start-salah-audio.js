import { computeSalahTimes } from '../compute.js';
import { startAdhanScheduler } from './adhan-scheduler.js';
import { getDefaultAdhanOptions } from './config.js';
import { startJamaatReminderScheduler } from './jamaat-reminder-scheduler.js';
import { createNodeAudioPlayer } from './node-player.js';
import { resolveAdhanSalahTimes } from './resolve-adhan-times.js';
import { resolveSpecialSalahTimes } from './resolve-special-times.js';
import {
  MASJID_REMINDER_RULE,
  logAdhanPlayed,
  logJamaatReminderPlayed,
  logSpecialTimePlayed,
  printAdhanSchedule,
  printJamaatSchedule,
  printSpecialTimeSchedule,
} from './schedule-log.js';
import { startSpecialTimeScheduler } from './special-time-scheduler.js';

/**
 * Print today's schedule and start the adhan, jamaat and special time schedulers.
 * They share one player, so their audio never overlaps.
 *
 * @returns {{ stop: () => void }}
 */
export function startSalahAudio() {
  const playAudio = createNodeAudioPlayer();
  const adhanOptions = getDefaultAdhanOptions();
  const { latitude, longitude, audioBaseDir, asrMadhab } = adhanOptions;
  const location = { latitude, longitude };

  printTodaysSchedule({ location, audioBaseDir, asrMadhab });

  const schedulers = [
    startAdhanScheduler({
      ...adhanOptions,
      playAudio,
      onPlayed: logAdhanPlayed,
      onError: (error) => console.error('Adhan playback failed:', error),
    }),
    startJamaatReminderScheduler({
      ...location,
      audioBaseDir,
      playAudio,
      onPlayed: logJamaatReminderPlayed,
      onError: (error) => console.error('Jamaat Masjid playback failed:', error),
    }),
    startSpecialTimeScheduler({
      ...location,
      audioBaseDir,
      playAudio,
      onPlayed: logSpecialTimePlayed,
      onError: (error) => console.error('Special time playback failed:', error),
    }),
  ];

  return {
    stop: () => schedulers.forEach((scheduler) => scheduler.stop()),
  };
}

function printTodaysSchedule({ location, audioBaseDir, asrMadhab }) {
  const now = new Date();
  const salahTimes = computeSalahTimes(now, location);

  console.log('Salah audio scheduler started');
  console.log(`Location: ${location.latitude}, ${location.longitude}`);

  console.log('\nAdhan schedule (Start → Adhan):');
  printAdhanSchedule(resolveAdhanSalahTimes(salahTimes, asrMadhab));

  console.log('\nSpecial time cues (rise / night2 / ishraq):');
  printSpecialTimeSchedule(resolveSpecialSalahTimes(salahTimes, { now, ...location }));

  console.log(`\nJamaat Masjid reminders (${MASJID_REMINDER_RULE}):`);
  printJamaatSchedule({ now, location, audioBaseDir });
}
