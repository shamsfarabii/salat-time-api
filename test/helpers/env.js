/**
 * Import this FIRST in every test file. It isolates the test process from the
 * real machine: a fixed time zone, a throwaway database, and fake audio players
 * placed first on PATH so nothing is ever heard.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'salah-test-'));
const binDir = path.join(tempDir, 'bin');
const playLogPath = path.join(tempDir, 'played.log');

process.env.TZ = 'Asia/Dhaka';
process.env.SALAH_DB_PATH = path.join(tempDir, 'salah.db');
process.env.FAKE_PLAYER_LOG = playLogPath;
process.env.PATH = `${binDir}${path.delimiter}${process.env.PATH}`;

// Logs the file it was asked to play (always the last argument).
const FAKE_PLAYER = `#!/bin/sh
for last; do :; done
echo "$last" >> "$FAKE_PLAYER_LOG"
exit "\${FAKE_PLAYER_EXIT:-0}"
`;

fs.mkdirSync(binDir);
for (const command of ['afplay', 'mpv', 'ffplay', 'mpg123']) {
  fs.writeFileSync(path.join(binDir, command), FAKE_PLAYER, { mode: 0o755 });
}

process.on('exit', () => fs.rmSync(tempDir, { recursive: true, force: true }));

/** @returns {string[]} Paths handed to the fake player, oldest first */
export function readPlayLog() {
  return fs.existsSync(playLogPath)
    ? fs.readFileSync(playLogPath, 'utf8').trim().split('\n').filter(Boolean)
    : [];
}

export function clearPlayLog() {
  fs.rmSync(playLogPath, { force: true });
}

/** Run `fn` with the process in another time zone. */
export function withTimeZone(timeZone, fn) {
  const previous = process.env.TZ;
  process.env.TZ = timeZone;
  try {
    return fn();
  } finally {
    process.env.TZ = previous;
  }
}

/** Create a directory containing empty files with the given names. */
export function createAudioDir(fileNames) {
  const directory = fs.mkdtempSync(path.join(tempDir, 'audio-'));
  for (const fileName of fileNames) {
    fs.writeFileSync(path.join(directory, fileName), '');
  }
  return directory;
}
