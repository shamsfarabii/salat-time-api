import { createApp } from './src/api/app.js';
import { startSalahAudio } from './src/audio/start-salah-audio.js';

const HOST = process.env.HOST ?? '0.0.0.0';
const PORT = Number(process.env.PORT) || 3000;
/** Set SALAH_AUDIO=off to run the API without playing audio. */
const AUDIO_ENABLED = process.env.SALAH_AUDIO !== 'off';

/** @type {{ stop: () => void } | null} */
let salahAudio = null;

createApp().listen(PORT, HOST, (error) => {
  // Exit before starting audio so a second instance cannot play every adhan twice.
  if (error) {
    console.error('Server failed to start:', error.message);
    process.exit(1);
  }

  console.log(`Salah Time API listening on http://${HOST}:${PORT}`);
  console.log(`Jamaat admin UI: http://${HOST}:${PORT}/jamaat`);

  if (!AUDIO_ENABLED) {
    console.log('Salah audio disabled (SALAH_AUDIO=off)');
    return;
  }

  try {
    salahAudio = startSalahAudio();
  } catch (audioError) {
    console.error('Salah audio failed to start; API is still running:', audioError);
  }
});

process.on('SIGINT', () => {
  salahAudio?.stop();
  console.log('\nSalah Time server stopped');
  process.exit(0);
});
