import { clearPlayLog, createAudioDir, readPlayLog } from './helpers/env.js';
import assert from 'node:assert/strict';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import * as audio from '../src/audio/index.js';
import { createNodeAudioPlayer, getPlayerConfig } from '../src/audio/node-player.js';
import { createPlaybackQueue } from '../src/audio/playback-queue.js';

describe('audio file names', () => {
  it('maps prayers and special times, rejecting unknown ones', () => {
    assert.equal(audio.getAdhanAudioFileName('fajr'), 'Fajr.mp3');
    assert.equal(audio.getAdhanAudioFileName('isha'), 'OtherAdhan.mp3');
    assert.equal(audio.getStartAudioFileName('zuhr'), 'DhuhrStart.mp3');
    assert.equal(audio.getMasjidAudioFileName('magrib'), 'MagribMasjid.mp3');
    assert.equal(audio.getSpecialTimeAudioFileName('ishraq'), 'IshrakStart.mp3');
    assert.throws(() => audio.getAdhanAudioFileName('x'), /Unknown prayer: x/);
    assert.throws(() => audio.getStartAudioFileName('x'), /Unknown prayer: x/);
    assert.throws(() => audio.getSpecialTimeAudioFileName('x'), /Unknown special time event: x/);
  });

  it('ships every file the schedulers can ask for', () => {
    const directory = audio.DEFAULT_AUDIO_BASE_DIR;
    for (const prayer of audio.ADHAN_PRAYERS) {
      assert.ok(audio.startAudioExists(prayer, directory), `${prayer} start`);
      assert.ok(audio.masjidAudioExists(prayer, directory), `${prayer} masjid`);
      assert.ok(audio.audioFileExists(audio.getAdhanAudioFileName(prayer), directory), `${prayer} adhan`);
    }
    for (const event of audio.SPECIAL_TIME_EVENTS) {
      assert.ok(audio.specialTimeAudioExists(event, directory), event);
    }
    assert.equal(audio.audioFileExists('Nope.mp3', directory), false);
  });

  it('resolves paths', () => {
    assert.equal(audio.resolveAudioPath('/a/b.mp3', '/base'), '/a/b.mp3');
    assert.equal(audio.resolveAudioPath('b.mp3', '/base'), path.join('/base', 'b.mp3'));
    assert.equal(audio.resolveAudioPath('b.mp3'), 'b.mp3');
  });

  it('provides default options that can be overridden', () => {
    const options = audio.getDefaultAdhanOptions({ asrMadhab: 'standard' });
    assert.equal(options.asrMadhab, 'standard');
    assert.equal(options.latitude, audio.DEFAULT_LOCATION.latitude);
    assert.equal(audio.getDefaultAdhanOptions().asrMadhab, 'hanafi');
    assert.deepEqual(Object.keys(options.audioFiles), audio.ADHAN_PRAYERS);
  });
});

describe('getPlayerConfig', () => {
  const only = (...names) => (command) => names.includes(command);

  it('uses afplay on macOS', () => {
    const { command, args } = getPlayerConfig('darwin');
    assert.deepEqual([command, args('a.mp3')], ['afplay', ['a.mp3']]);
  });

  it('prefers mpv, then ffplay, then mpg123 on Linux', () => {
    assert.equal(getPlayerConfig('linux').command, 'mpv'); // found on PATH
    for (const [available, expected] of [
      [['mpg123', 'ffplay', 'mpv'], 'mpv'], [['mpg123', 'ffplay'], 'ffplay'], [['mpg123'], 'mpg123'],
    ]) {
      const { command, args } = getPlayerConfig('linux', only(...available));
      assert.equal(command, expected);
      assert.equal(args('a.mp3').at(-1), 'a.mp3');
    }
    assert.throws(() => getPlayerConfig('linux', only()), /No MP3 audio player found/);
  });

  it('falls back to Windows Media Player, escaping quotes', () => {
    assert.equal(getPlayerConfig('win32', only('mpv')).command, 'mpv');
    const { command, args } = getPlayerConfig('win32', only());
    assert.equal(command, 'powershell');
    assert.match(args("C:\\it's.mp3").at(-1), /URL='C:\\it''s\.mp3'/);
  });

  it('rejects unknown platforms', () => {
    assert.throws(() => getPlayerConfig('plan9'), /plan9/);
  });
});

describe('createNodeAudioPlayer', () => {
  beforeEach(clearPlayLog);

  it('runs the player process for each file in order', async () => {
    const play = createNodeAudioPlayer();
    await Promise.all([play("/tmp/a b's.mp3"), play('/tmp/c.mp3')]);
    assert.deepEqual(readPlayLog(), ["/tmp/a b's.mp3", '/tmp/c.mp3']);
  });

  it('rejects when the player fails or cannot be started', async () => {
    process.env.FAKE_PLAYER_EXIT = '3';
    try {
      await assert.rejects(createNodeAudioPlayer()('a.mp3'), /exited with code 3/);
    } finally {
      delete process.env.FAKE_PLAYER_EXIT;
    }
    const play = createNodeAudioPlayer();
    const previousPath = process.env.PATH;
    process.env.PATH = '/nonexistent';
    try {
      await assert.rejects(play('a.mp3'), { code: 'ENOENT' });
    } finally {
      process.env.PATH = previousPath;
    }
  });
});

describe('createPlaybackQueue', () => {
  function createSlowPlayer() {
    const log = [];
    return {
      log,
      play: async (file) => {
        log.push(`+${file}`);
        await new Promise((resolve) => setImmediate(resolve));
        log.push(`-${file}`);
        if (file === 'bad') {
          throw new Error('bad file');
        }
      },
    };
  }

  it('never overlaps and survives failures', async () => {
    const { log, play } = createSlowPlayer();
    const queue = createPlaybackQueue(play);
    const results = await Promise.allSettled([queue('a'), queue('bad'), queue('b')]);
    assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled']);
    assert.deepEqual(log, ['+a', '-a', '+bad', '-bad', '+b', '-b']);
  });

  it('keeps an exclusive sequence together', async () => {
    const { log, play } = createSlowPlayer();
    const queue = createPlaybackQueue(play);
    await Promise.all([
      queue.playExclusive(async (playOne) => {
        await playOne('start');
        await playOne('adhan');
      }),
      queue('other'),
    ]);
    assert.deepEqual(log, ['+start', '-start', '+adhan', '-adhan', '+other', '-other']);
  });
});

describe('playStartThenAdhan', () => {
  const prayerTime = new Date();

  function setup(files, failOn) {
    const audioBaseDir = createAudioDir(files);
    const played = [];
    const errors = [];
    return {
      played,
      errors,
      options: {
        prayer: 'asr', prayerTime, audioBaseDir,
        onPlayed: ({ audioKind }) => played.push(audioKind),
        onError: (error) => errors.push(error.message),
        playAudio: async (file) => {
          if (path.basename(file) === failOn) {
            throw new Error('broken');
          }
        },
      },
    };
  }

  it('plays both, in order, and returns the adhan', async () => {
    const { played, options } = setup(['AsrStart.mp3']);
    assert.deepEqual(await audio.playStartThenAdhan(options), { prayer: 'asr', time: prayerTime, audioKind: 'adhan' });
    assert.deepEqual(played, ['start', 'adhan']);
  });

  it('skips a missing Start cue and still plays the adhan after a broken one', async () => {
    const missing = setup([]);
    await audio.playStartThenAdhan(missing.options);
    assert.deepEqual([missing.played, missing.errors], [['adhan'], []]);
    const broken = setup(['AsrStart.mp3'], 'AsrStart.mp3');
    await audio.playStartThenAdhan(broken.options);
    assert.deepEqual([broken.played, broken.errors], [['adhan'], ['broken']]);
  });

  it('rejects when the adhan fails, and honours custom files', async () => {
    const { options } = setup([], 'Mine.mp3');
    await assert.rejects(
      audio.playStartThenAdhan({ ...options, audioFiles: { asr: 'Mine.mp3' } }), /broken/);
  });
});
