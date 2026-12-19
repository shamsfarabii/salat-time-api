import { createAudioDir, withTimeZone } from './helpers/env.js';
import { HOUR, MINUTE, SECOND, advance, startFakeClock, stopFakeClock } from './helpers/clock.js';
import { DHAKA, TROMSO } from './helpers/locations.js';
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';
import { getNextAlarmTime, startCustomAlarm } from '../src/audio/custom-alarm.js';
import { FAILURE_RETRY_MS, createEventScheduler } from '../src/audio/event-scheduler.js';
import { createDeferredTimer, delayUntil, startOfNextLocalDay } from '../src/audio/event-timer.js';
import * as audio from '../src/audio/index.js';
import { getActiveNightDate } from '../src/audio/resolve-special-times.js';
import * as scheduleLog from '../src/audio/schedule-log.js';
import { computeSalahTimes } from '../src/compute.js';
import { closeDb, getDb, setJamaatTime, updateJamaatTime, getJamaatTimeByPrayer } from '../src/db/index.js';
import { addMinutes } from '../src/utils/date.js';
import { truncateToMinute } from '../src/utils/time-match.js';

const day = new Date(2026, 2, 10);
const times = computeSalahTimes(day, DHAKA);
const { latitude, longitude } = DHAKA;

let running = [];
let plays;
let errors;
/** Records what was played and the (fake) time it started. */
const playAudio = async (file) => {
  plays.push({ file: path.basename(file), at: Date.now() });
};
const options = { latitude, longitude, playAudio, audioBaseDir: audio.DEFAULT_AUDIO_BASE_DIR, onError: (e) => errors.push(e) };
const start = (scheduler) => {
  running.push(scheduler);
  return scheduler;
};
/** The fake clock ticks in whole seconds, so events play on the first tick at or after their time. */
const onTick = (time) => Math.ceil(time.getTime() / SECOND) * SECOND;
const files = () => plays.map((play) => play.file);

beforeEach(() => {
  plays = [];
  errors = [];
  getDb().exec('DELETE FROM jamaat_times');
});
afterEach(() => {
  running.forEach((scheduler) => scheduler.stop());
  running = [];
  stopFakeClock();
  mock.restoreAll();
});
after(closeDb);

describe('event timer', () => {
  it('computes delays and the next local midnight', () => {
    assert.equal(delayUntil(new Date(5000), new Date(2000)), 3000);
    assert.equal(delayUntil(new Date(2000), new Date(5000)), 0);
    assert.deepEqual(startOfNextLocalDay(new Date(2026, 11, 31, 23, 59)), new Date(2027, 0, 1));
    assert.deepEqual(startOfNextLocalDay(day), new Date(2026, 2, 11));
  });

  it('fires once at a deadline longer than one sleep', async () => {
    startFakeClock(0);
    const timer = createDeferredTimer();
    const fired = [];
    timer.schedule(100 * SECOND, () => fired.push(Date.now()));
    await advance(99 * SECOND);
    assert.deepEqual(fired, []);
    await advance(200 * SECOND);
    assert.deepEqual(fired, [100 * SECOND]);
  });

  it('replaces pending work and does nothing after stop', async () => {
    startFakeClock(0);
    const timer = createDeferredTimer();
    const fired = [];
    timer.schedule(1000, () => fired.push('old'));
    timer.schedule(2000, () => fired.push('new'));
    await advance(5000);
    assert.deepEqual(fired, ['new']);
    timer.schedule(1000, () => fired.push('never'));
    timer.stop();
    timer.schedule(1000, () => fired.push('never'));
    await advance(5000);
    assert.deepEqual(fired, ['new']);
  });

  it('never sleeps longer than 30 seconds, so suspends and clock changes are noticed', async () => {
    startFakeClock(0);
    const setTimeoutSpy = mock.method(globalThis, 'setTimeout');
    let fired = false;
    createDeferredTimer().schedule(HOUR, () => { fired = true; });
    mock.timers.setTime(2 * HOUR); // the clock jumps past the deadline
    await advance(30 * SECOND);
    assert.equal(fired, true);
    const delays = setTimeoutSpy.mock.calls.map((call) => call.arguments[1]);
    assert.ok(delays.length > 0 && delays.every((delay) => delay <= 30 * SECOND), String(delays));
  });
});

describe('event scheduler', () => {
  const at = (ms) => new Date(day.getTime() + ms);
  const run = (events, extra = {}) => {
    const played = [];
    start(createEventScheduler({
      getEvents: () => events,
      playEvent: async (event) => {
        played.push(event.id);
        if (event.fails) {
          throw new Error(event.id);
        }
      },
      onError: (e) => errors.push(e.message),
      ...extra,
    }));
    return played;
  };

  it('plays each event once, in time order, ignoring invalid times', async () => {
    startFakeClock(day);
    const played = run([
      { id: 'b', time: at(3 * MINUTE) }, { id: 'a', time: at(MINUTE) }, { id: 'a2', time: at(MINUTE + 5000) },
      { id: 'none', time: null }, { id: 'bad', time: new Date(NaN) },
    ]);
    await advance(10 * MINUTE);
    assert.deepEqual(played, ['a', 'a2', 'b']);
  });

  it('plays an event that came due within the last minute but not an older one', async () => {
    startFakeClock(at(5 * MINUTE + 40_000));
    const played = run([{ id: 'past', time: at(4 * MINUTE) }, { id: 'current', time: at(5 * MINUTE) }]);
    await advance(MINUTE);
    assert.deepEqual(played, ['current']);
  });

  it('does not play late after the machine slept through an event', async () => {
    startFakeClock(day);
    const played = run([{ id: 'missed', time: at(10 * MINUTE) }, { id: 'next', time: at(70 * MINUTE) }]);
    mock.timers.setTime(at(HOUR).getTime());
    await advance(15 * MINUTE);
    assert.deepEqual(played, ['next']);
  });

  it('reports a failure, never retries it, and carries on', async () => {
    startFakeClock(day);
    const played = run([{ id: 'bad', time: at(MINUTE), fails: true }, { id: 'good', time: at(3 * MINUTE) }]);
    await advance(5 * MINUTE);
    assert.deepEqual(played, ['bad', 'good']);
    assert.deepEqual(errors, ['bad']);
  });

  it('waits between attempts when reading events keeps failing', async () => {
    startFakeClock(day);
    let reads = 0;
    run([], {
      maxSleepMs: 1000,
      getEvents: () => {
        reads += 1;
        if (reads > 1) {
          throw new Error('db down');
        }
        return [];
      },
    });
    await advance(SECOND + 3 * FAILURE_RETRY_MS);
    assert.equal(errors.length, 4);
  });

  it('checkNow returns the result, or null when nothing is due', async () => {
    startFakeClock(day);
    const scheduler = start(createEventScheduler({
      getEvents: () => [{ id: 'x', time: at(0) }], playEvent: async () => 'played',
    }));
    assert.equal(await scheduler.checkNow(), 'played');
    assert.equal(await scheduler.checkNow(), null);
  });

  it('stops', async () => {
    startFakeClock(day);
    const played = run([{ id: 'a', time: at(MINUTE) }]);
    running[0].stop();
    await advance(5 * MINUTE);
    assert.deepEqual(played, []);
  });
});

it('every scheduler insists on a playAudio function', async () => {
  for (const create of [
    audio.startAdhanScheduler, audio.startJamaatReminderScheduler, audio.startSpecialTimeScheduler,
    (o) => startCustomAlarm({ ...o, hours: 1, minutes: 1, audioFile: 'a' }),
  ]) {
    assert.throws(() => create({ latitude, longitude }), /playAudio callback is required/);
  }
  await assert.rejects(audio.checkAndPlayAdhan({ latitude, longitude }), /playAudio callback is required/);
});

describe('adhan scheduler', () => {
  it('plays Start then Adhan for all five prayers, two days running', async () => {
    startFakeClock(day);
    start(audio.startAdhanScheduler(options));
    await advance(48 * HOUR);

    const expected = [day, new Date(2026, 2, 11)].flatMap((date) => {
      const t = computeSalahTimes(date, DHAKA);
      return [
        ['FajrStart.mp3', 'Fajr.mp3', t.fajr], ['DhuhrStart.mp3', 'OtherAdhan.mp3', t.zuhr],
        ['AsrStart.mp3', 'OtherAdhan.mp3', t.asrHanafi], ['MagribStart.mp3', 'OtherAdhan.mp3', t.magrib],
        ['IshaStart.mp3', 'OtherAdhan.mp3', t.isha],
      ].flatMap(([cue, adhan, time]) => {
        const playedAt = onTick(time);
        return [{ file: cue, at: playedAt }, { file: adhan, at: playedAt }];
      });
    });
    assert.deepEqual(plays, expected);
    assert.deepEqual(errors, []);
  });

  it('uses standard asr and a subset of prayers when asked', async () => {
    startFakeClock(new Date(2026, 2, 10, 12, 30));
    start(audio.startAdhanScheduler({ ...options, prayers: ['asr'], asrMadhab: 'standard' }));
    await advance(8 * HOUR);
    assert.deepEqual(plays.map((p) => p.at), [onTick(times.asr), onTick(times.asr)]);
  });

  it('stays quiet when there is no sun', () => {
    withTimeZone(TROMSO.timeZone, () => {
      const { asr, asrHanafi } = computeSalahTimes(new Date(2026, 11, 21), TROMSO);
      assert.deepEqual([asr, asrHanafi], [null, null]);
    });
  });
});

describe('checkAndPlayAdhan', () => {
  it('plays from the prayer time for one minute, never before', async () => {
    const played = [];
    const result = await audio.checkAndPlayAdhan({
      ...options, now: times.magrib, onPlayed: (p) => played.push(p.audioKind),
    });
    assert.deepEqual(result, { prayer: 'magrib', time: times.magrib, audioKind: 'adhan' });
    assert.deepEqual(played, ['start', 'adhan']);
    for (const offset of [-0.01, 1, 2]) {
      assert.equal(
        await audio.checkAndPlayAdhan({ ...options, now: addMinutes(times.magrib, offset) }), null);
    }
  });

  it('validates its options', async () => {
    await assert.rejects(audio.checkAndPlayAdhan({ ...options, latitude: NaN }), /must be finite/);
    await assert.rejects(
      audio.checkAndPlayAdhan({ ...options, now: times.magrib, audioFiles: {} }), /No audio file configured/);
  });
});

describe('special times', () => {
  it('plays tahajjud, sunrise and ishraq once a day, on time', async () => {
    startFakeClock(day);
    const played = [];
    start(audio.startSpecialTimeScheduler({ ...options, onPlayed: (p) => played.push(p.event) }));
    await advance(24 * HOUR);
    const lastNight = computeSalahTimes(new Date(2026, 2, 9), DHAKA).night;
    assert.deepEqual(plays, [
      { file: 'TahajjudStart.mp3', at: onTick(lastNight.twoThird) },
      { file: 'SunriseStart.mp3', at: onTick(times.sunrise) },
      { file: 'IshrakStart.mp3', at: onTick(addMinutes(times.sunrise, 15)) },
    ]);
    assert.deepEqual(played, ['tahajjud', 'sunrise', 'ishraq']);
  });

  it('skips events without an audio file', async () => {
    startFakeClock(addMinutes(new Date(truncateToMinute(times.sunrise)), -2));
    start(audio.startSpecialTimeScheduler({ ...options, audioBaseDir: createAudioDir(['IshrakStart.mp3']) }));
    await advance(30 * MINUTE);
    assert.deepEqual(files(), ['IshrakStart.mp3']);
  });

  it('attributes the hours before fajr to the previous night', () => {
    const fajr = times.fajr;
    assert.deepEqual(getActiveNightDate(new Date(2026, 2, 10, 1), fajr), new Date(2026, 2, 9));
    assert.deepEqual(getActiveNightDate(fajr, fajr), day);
    assert.deepEqual(getActiveNightDate(new Date(2026, 2, 10, 1), null), day);
  });

  it('falls back to the given times without a location, and to null when missing', () => {
    assert.deepEqual(audio.resolveSpecialSalahTimes(times).tahajjud, times.night.twoThird);
    assert.deepEqual(audio.resolveSpecialSalahTimes({}), { sunrise: null, tahajjud: null, ishraq: null });
  });
});

describe('jamaat reminders', () => {
  it('plays 10 minutes before jamaat, and 5 minutes before the magrib waqt', async () => {
    setJamaatTime('zuhr', '1:15PM');
    setJamaatTime('magrib', '11:00PM'); // ignored in favour of sunset
    startFakeClock(new Date(2026, 2, 10, 12));
    const played = [];
    start(audio.startJamaatReminderScheduler({ ...options, onPlayed: (p) => played.push(p) }));
    await advance(12 * HOUR);
    assert.deepEqual(plays, [
      { file: 'DhuhrMasjid.mp3', at: new Date(2026, 2, 10, 13, 5).getTime() },
      { file: 'MagribMasjid.mp3', at: onTick(addMinutes(times.magrib, -5)) },
    ]);
    assert.deepEqual(played.map((p) => [p.prayer, p.minutesBefore, p.reminderId, p.audioKind]), [
      ['zuhr', 10, 'zuhr-masjid', 'masjid'], ['magrib', 5, 'magrib-masjid', 'masjid'],
    ]);
    assert.deepEqual(played[0].jamaatTime, new Date(2026, 2, 10, 13, 15));
    assert.deepEqual(played[1].jamaatTime, times.magrib);
  });

  it('picks up edits while running', async () => {
    setJamaatTime('asr', '5:00PM');
    startFakeClock(new Date(2026, 2, 10, 16));
    start(audio.startJamaatReminderScheduler(options));
    await advance(10 * MINUTE);
    setJamaatTime('asr', '4:30PM');
    await advance(20 * MINUTE);
    assert.deepEqual(plays, [{ file: 'AsrMasjid.mp3', at: new Date(2026, 2, 10, 16, 20).getTime() }]);
  });

  it('ignores disabled times', async () => {
    setJamaatTime('asr', '4:30PM');
    updateJamaatTime(getJamaatTimeByPrayer('asr').id, { enabled: false });
    startFakeClock(new Date(2026, 2, 10, 16));
    start(audio.startJamaatReminderScheduler(options));
    await advance(HOUR);
    assert.deepEqual(plays, []);
  });

  it('plays for a jamaat just after midnight', async () => {
    setJamaatTime('isha', '12:05AM');
    startFakeClock(new Date(2026, 2, 10, 23, 30));
    const played = [];
    start(audio.startJamaatReminderScheduler({ ...options, onPlayed: (p) => played.push(p.jamaatTime) }));
    await advance(HOUR);
    assert.deepEqual(plays, [{ file: 'IshaMasjid.mp3', at: new Date(2026, 2, 10, 23, 55).getTime() }]);
    assert.deepEqual(played, [new Date(2026, 2, 11, 0, 5)]);
  });
});

describe('jamaat time utils', () => {
  const row = { id: 7, prayer: 'asr', hours: 16, minutes: 30 };
  const [schedule] = audio.buildMasjidSchedules([row], audio.DEFAULT_AUDIO_BASE_DIR);

  it('builds schedules only for prayers with a Masjid file', () => {
    assert.deepEqual(schedule, {
      reminderId: 'asr-masjid', jamaatTimeId: 7, prayer: 'asr', jamaatHours: 16, jamaatMinutes: 30,
      minutesBefore: 10, audioFile: 'AsrMasjid.mp3',
    });
    assert.deepEqual(audio.buildMasjidSchedules([row], createAudioDir([])), []);
  });

  it('subtracts clock minutes across midnight', () => {
    assert.deepEqual(audio.subtractMinutesFromClockTime(5, 30, 10), { hours: 5, minutes: 20 });
    assert.deepEqual(audio.subtractMinutesFromClockTime(0, 5, 10), { hours: 23, minutes: 55 });
    assert.deepEqual(audio.subtractMinutesFromClockTime(0, 0, 1440), { hours: 0, minutes: 0 });
  });

  it('uses the saved magrib time only when the waqt is unknown', () => {
    const magrib = { ...schedule, prayer: 'magrib', jamaatHours: 18, jamaatMinutes: 30 };
    const saved = new Date(2026, 2, 10, 18, 30);
    for (const location of [undefined, { latitude: NaN, longitude: 1 }]) {
      assert.equal(audio.resolveMagribWaqtForToday(day, location), null);
      assert.deepEqual(audio.resolveMasjidReferenceTimeForToday(day, magrib, location), saved);
      assert.deepEqual(audio.getReminderTimeForToday(day, magrib, location), addMinutes(saved, -10));
    }
    assert.deepEqual(audio.resolveMasjidReferenceTimeForToday(day, magrib, DHAKA), times.magrib);
  });

  it('finds the reminder due now', () => {
    assert.equal(audio.getMatchingJamaatReminder(new Date(2026, 2, 10, 16, 20, 59), [schedule]), schedule);
    assert.equal(audio.getMatchingJamaatReminder(new Date(2026, 2, 10, 16, 21), [schedule]), null);
  });

  it('maps reminder rows', () => {
    assert.deepEqual(
      audio.mapReminderRowToSchedule({
        id: 1, jamaat_time_id: 2, prayer: 'asr', jamaat_hours: 3, jamaat_minutes: 4, minutes_before: 5, audio_file: 'f',
      }),
      { reminderId: 1, jamaatTimeId: 2, prayer: 'asr', jamaatHours: 3, jamaatMinutes: 4, minutesBefore: 5, audioFile: 'f' });
  });
});

describe('custom alarm', () => {
  const alarm = (extra = {}) =>
    start(startCustomAlarm({ ...options, hours: 7, minutes: 0, audioFile: 'Fajr.mp3', ...extra }));

  it('finds the next alarm time', () => {
    const now = new Date(2026, 2, 10, 7, 0, 45);
    assert.deepEqual(getNextAlarmTime(7, 0, now), new Date(2026, 2, 10, 7));
    assert.deepEqual(getNextAlarmTime(6, 59, now), new Date(2026, 2, 11, 6, 59));
    assert.deepEqual(getNextAlarmTime(7, 1, now), new Date(2026, 2, 10, 7, 1));
  });

  it('plays once, tomorrow when today has passed', async () => {
    startFakeClock(new Date(2026, 2, 10, 8));
    const scheduled = [];
    const played = [];
    const { alarmAt, repeat } = alarm({
      onScheduled: (...args) => scheduled.push(args), onPlayed: ({ time }) => played.push(time),
    });
    const expected = new Date(2026, 2, 11, 7);
    assert.deepEqual([alarmAt, repeat, scheduled], [expected, 'once', [[expected, 'once']]]);
    await advance(72 * HOUR);
    assert.deepEqual(plays, [{ file: 'Fajr.mp3', at: expected.getTime() }]);
    assert.deepEqual(played, [expected]);
  });

  it('repeats daily, even after a failure', async () => {
    startFakeClock(new Date(2026, 2, 10, 6));
    let attempts = 0;
    alarm({
      repeat: 'daily',
      playAudio: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('broken');
        }
      },
    });
    await advance(72 * HOUR);
    assert.equal(attempts, 3);
    assert.equal(errors.length, 1);
  });

  it('can be cancelled and needs an audio file', async () => {
    startFakeClock(new Date(2026, 2, 10, 6));
    alarm().stop();
    await advance(2 * HOUR);
    assert.deepEqual(plays, []);
    assert.throws(() => alarm({ audioFile: '' }), /audioFile is required/);
  });
});

describe('startSalahAudio and schedule logging', () => {
  let lines;
  beforeEach(() => {
    lines = [];
    mock.method(console, 'log', (line) => lines.push(line));
  });

  it('prints the whole schedule and stops cleanly', () => {
    setJamaatTime('asr', '5:00PM');
    startFakeClock(day);
    start(audio.startSalahAudio()).stop();
    const output = lines.join('\n');
    for (const expected of [
      /Salah audio scheduler started/, /fajr .*FajrStart\.mp3 {2}→ {2}Fajr\.mp3/,
      /tahajjud .*TahajjudStart\.mp3/, /asr {4}4:50 PM {2}AsrMasjid\.mp3 {2}→ {2}jamaat 5:00 PM/,
    ]) {
      assert.match(output, expected);
    }
  });

  it('prints jamaat rows for nothing saved, magrib, and disabled times', () => {
    const print = () => scheduleLog.printJamaatSchedule({
      now: day, location: DHAKA, audioBaseDir: audio.DEFAULT_AUDIO_BASE_DIR,
    });
    print();
    assert.match(lines.pop(), /none configured/);
    setJamaatTime('magrib', '6:30PM');
    print();
    assert.match(lines.pop(), /magrib .*→ {2}waqt 6:0\d PM/);
    updateJamaatTime(getJamaatTimeByPrayer('magrib').id, { enabled: false });
    print();
    assert.match(lines.pop(), /MagribMasjid\.mp3 \(off or missing\)/);
  });

  it('logs playbacks and missing times', () => {
    const time = new Date(2026, 2, 10, 5);
    scheduleLog.logAdhanPlayed({ prayer: 'fajr', time, audioKind: 'start' });
    scheduleLog.logAdhanPlayed({ prayer: 'fajr', time, audioKind: 'adhan' });
    scheduleLog.logSpecialTimePlayed({ event: 'ishraq', time });
    scheduleLog.logJamaatReminderPlayed({ prayer: 'asr', reminderTime: time, minutesBefore: 10 });
    scheduleLog.logJamaatReminderPlayed({ prayer: 'magrib', reminderTime: time, minutesBefore: 5 });
    assert.match(lines[0], /Start cue for fajr/);
    assert.match(lines[1], /Adhan for fajr/);
    assert.match(lines[2], /ishraq cue/);
    assert.match(lines[3], /10 min before jamaat/);
    assert.match(lines[4], /5 min before waqt/);
    scheduleLog.printAdhanSchedule({});
    assert.match(lines[5], /n\/a/);
  });
});
