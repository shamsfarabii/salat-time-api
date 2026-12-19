import { createJamaatAdminApp } from './src/api/app.js';

const HOST = process.env.JAMAAT_UI_HOST ?? '127.0.0.1';
const PORT = Number(process.env.JAMAAT_UI_PORT ?? process.env.PORT ?? 3847);

createJamaatAdminApp().listen(PORT, HOST, (error) => {
  if (error) {
    console.error('Jamaat admin UI failed to start:', error.message);
    process.exit(1);
  }

  console.log(`Jamaat admin UI listening on http://${HOST}:${PORT}`);
  console.log('');
  console.log('From your Mac (SSH port forward — works on any network):');
  console.log(`  ssh -L ${PORT}:${HOST}:${PORT} <user>@<fedora-host>`);
  console.log(`  open http://127.0.0.1:${PORT}`);
  console.log('');
  console.log('Optional: listen on all interfaces (same LAN, no SSH):');
  console.log(`  JAMAAT_UI_HOST=0.0.0.0 npm run jamaat-ui`);
  console.log(`  then open http://<fedora-ip>:${PORT}`);
});
