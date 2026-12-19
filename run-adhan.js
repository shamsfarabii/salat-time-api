import {
  createNodeAudioPlayer,
  getDefaultAdhanOptions,
  resolveAdhanSalahTimes,
  startAdhanScheduler,
} from './src/audio/index.js';
import { logAdhanPlayed, printAdhanSchedule } from './src/audio/schedule-log.js';
import { computeSalahTimes } from './src/compute.js';

const adhanOptions = getDefaultAdhanOptions();
const { latitude, longitude, asrMadhab } = adhanOptions;

console.log('Adhan scheduler started');
console.log(`Location: ${latitude}, ${longitude}`);
console.log('At each prayer time: Start cue, then Adhan when Start ends');
console.log("Today's schedule:");
printAdhanSchedule(
  resolveAdhanSalahTimes(computeSalahTimes(new Date(), { latitude, longitude }), asrMadhab)
);

const scheduler = startAdhanScheduler({
  ...adhanOptions,
  playAudio: createNodeAudioPlayer(),
  onPlayed: logAdhanPlayed,
  onError: (error) => console.error('Adhan playback failed:', error),
});

process.on('SIGINT', () => {
  scheduler.stop();
  console.log('\nAdhan scheduler stopped');
  process.exit(0);
});
