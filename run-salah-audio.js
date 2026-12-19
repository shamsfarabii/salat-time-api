import { startSalahAudio } from './src/audio/start-salah-audio.js';

const salahAudio = startSalahAudio();

process.on('SIGINT', () => {
  salahAudio.stop();
  console.log('\nSalah audio scheduler stopped');
  process.exit(0);
});
