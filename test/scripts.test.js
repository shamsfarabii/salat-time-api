import { clearPlayLog, projectRoot, readPlayLog, tempDir } from './helpers/env.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';

/**
 * Run a script as a real process. With `until`, interrupt it (Ctrl+C) once that
 * text has been printed and `whileRunning` has finished.
 */
async function run(script, { args = [], env = {}, until, whileRunning } = {}) {
  const child = spawn(process.execPath, [path.join(projectRoot, script), ...args], {
    env: { ...process.env, ...env },
  });
  let output = '';
  const killer = setTimeout(() => child.kill('SIGKILL'), 20_000);
  const closed = new Promise((resolve) => child.on('close', resolve));
  const ready = new Promise((resolve) => {
    const collect = (chunk) => {
      output += chunk;
      if (until && output.includes(until)) resolve();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
  });

  try {
    if (until) {
      await Promise.race([ready, closed]);
      await whileRunning?.();
      child.kill('SIGINT');
    }
    return { code: await closed, output };
  } finally {
    clearTimeout(killer);
    child.kill('SIGKILL');
  }
}

const listen = (port = 0) =>
  new Promise((resolve) => {
    const server = net.createServer().listen(port, '127.0.0.1', () => resolve(server));
  });
async function getFreePort() {
  const server = await listen();
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** The current time as HH:MM, with at least 15 seconds of the minute left. */
async function currentMinute() {
  while (new Date().getSeconds() >= 45) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const now = new Date();
  return `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
}

beforeEach(clearPlayLog);

describe('schedulers', () => {
  for (const [script, until, stopped] of [
    ['run-adhan.js', 'isha ', 'Adhan scheduler stopped'],
    ['run-jamaat-reminders.js', 'none configured', 'Jamaat Masjid reminder scheduler stopped'],
    ['run-salah-audio.js', 'none configured', 'Salah audio scheduler stopped'],
  ]) {
    it(`${script} starts and stops on Ctrl+C`, async () => {
      const env = { SALAH_DB_PATH: path.join(tempDir, `${script}.db`) };
      const { code, output } = await run(script, {
        until, env, whileRunning: () => new Promise((resolve) => setTimeout(resolve, 200)),
      });
      assert.equal(code, 0, output);
      assert.ok(output.includes(stopped), output);
    });
  }
});

describe('jamaat scripts', () => {
  const env = { SALAH_DB_PATH: path.join(tempDir, 'jamaat-scripts.db') };

  it('run-jamaat.js and seed-jamaat.js share the database', async () => {
    const saved = await run('run-jamaat.js', { env, args: ['set', 'jamat', 'fajr', '5:55AM'] });
    assert.deepEqual([saved.code, saved.output], [0, 'Jamaat time saved: fajr 5:55 AM\n']);
    assert.equal((await run('run-jamaat.js', { env })).code, 1);
    const seeded = await run('scripts/seed-jamaat.js', { env });
    assert.equal(seeded.code, 0);
    assert.ok(seeded.output.includes(env.SALAH_DB_PATH));
    const { output } = await run('run-jamaat.js', { env, args: ['all', 'jamat', 'time'] });
    assert.match(output, /fajr {3}5:30 AM[\s\S]*isha {3}8:00 PM/);
  });
});

describe('run-set-alarm.js', () => {
  it('explains bad arguments', async () => {
    assert.match((await run('run-set-alarm.js')).output, /Usage/);
    for (const [args, message] of [
      [['25:00', 'Fajr.mp3'], /Invalid 24-hour time/], [['5:00', 'Nope.mp3'], /Audio file not found/],
    ]) {
      const { code, output } = await run('run-set-alarm.js', { args });
      assert.equal(code, 1);
      assert.match(output, message);
    }
  });

  it('plays once and exits', async () => {
    const { code, output } = await run('run-set-alarm.js', { args: [await currentMinute(), 'Fajr.mp3'] });
    assert.equal(code, 0, output);
    assert.match(output, /Custom alarm set for[\s\S]*Played alarm/);
    assert.deepEqual(readPlayLog().map((file) => path.basename(file)), ['Fajr.mp3']);
  });

  it('exits with an error when playback fails', async () => {
    const { code, output } = await run('run-set-alarm.js', {
      args: [await currentMinute(), 'Fajr.mp3'], env: { FAKE_PLAYER_EXIT: '1' },
    });
    assert.equal(code, 1);
    assert.match(output, /Alarm playback failed/);
  });

  it('keeps a daily alarm running until Ctrl+C', async () => {
    const { code, output } = await run('run-set-alarm.js', {
      args: [await currentMinute(), 'Fajr.mp3', '--daily'], until: 'Played alarm',
    });
    assert.equal(code, 0);
    assert.match(output, /Daily alarm set for[\s\S]*Custom alarm cancelled/);
  });
});

describe('servers', () => {
  it('server.js serves the API with audio off', async () => {
    const PORT = String(await getFreePort());
    let health;
    const { code, output } = await run('server.js', {
      env: { PORT, HOST: '127.0.0.1', SALAH_AUDIO: 'off' },
      until: 'Salah audio disabled',
      whileRunning: async () => {
        health = await (await fetch(`http://127.0.0.1:${PORT}/health`)).json();
      },
    });
    assert.deepEqual(health, { status: 'ok' });
    assert.equal(code, 0);
    assert.match(output, /Salah Time server stopped/);
  });

  it('server.js starts audio by default', async () => {
    const { code, output } = await run('server.js', {
      env: { PORT: String(await getFreePort()), HOST: '127.0.0.1', SALAH_DB_PATH: path.join(tempDir, 'server.db') },
      until: 'none configured',
    });
    assert.equal(code, 0);
    assert.match(output, /Salah audio scheduler started/);
  });

  it('run-jamaat-admin.js serves the admin page', async () => {
    const port = String(await getFreePort());
    let page;
    await run('run-jamaat-admin.js', {
      env: { JAMAAT_UI_PORT: port }, until: 'then open',
      whileRunning: async () => {
        page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      },
    });
    assert.match(page, /Jamaat times/);
  });

  it('both exit without playing audio when the port is taken', async () => {
    const blocker = await listen();
    const port = String(blocker.address().port);
    try {
      for (const [script, env] of [
        ['server.js', { PORT: port, HOST: '127.0.0.1' }], ['run-jamaat-admin.js', { JAMAAT_UI_PORT: port }],
      ]) {
        const { code, output } = await run(script, { env });
        assert.equal(code, 1);
        assert.match(output, /failed to start/);
        assert.doesNotMatch(output, /scheduler started/);
      }
    } finally {
      blocker.close();
    }
  });
});
