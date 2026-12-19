import {
  createNodeAudioPlayer,
  getDefaultAdhanOptions,
  startJamaatReminderScheduler,
} from './src/audio/index.js';
import {
  MASJID_REMINDER_RULE,
  logJamaatReminderPlayed,
  printJamaatSchedule,
} from './src/audio/schedule-log.js';

const { latitude, longitude, audioBaseDir } = getDefaultAdhanOptions();

console.log('Jamaat Masjid reminder scheduler started');
console.log(`Masjid audio: ${MASJID_REMINDER_RULE}`);
console.log('Jamaat times:');
printJamaatSchedule({ now: new Date(), location: { latitude, longitude }, audioBaseDir });

const scheduler = startJamaatReminderScheduler({
  latitude,
  longitude,
  audioBaseDir,
  playAudio: createNodeAudioPlayer(),
  onPlayed: logJamaatReminderPlayed,
  onError: (error) => console.error('Jamaat Masjid playback failed:', error),
});

process.on('SIGINT', () => {
  scheduler.stop();
  console.log('\nJamaat Masjid reminder scheduler stopped');
  process.exit(0);
});
