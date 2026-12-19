import { tempDir } from './helpers/env.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import Database from 'better-sqlite3';
import * as db from '../src/db/index.js';

beforeEach(() => {
  db.getDb().exec('DELETE FROM jamaat_reminders; DELETE FROM jamaat_times;');
});
afterEach(() => {
  db.closeDb();
  mock.restoreAll();
});

const addTime = (prayer = 'fajr', hours = 5, minutes = 30, rest = {}) =>
  db.upsertJamaatTime({ prayer, hours, minutes, ...rest });

describe('database client', () => {
  it('uses the test database, never the real one', () => {
    assert.ok(db.DEFAULT_DB_PATH.startsWith(tempDir));
    assert.equal(db.getDb().name, db.DEFAULT_DB_PATH);
  });

  it('creates missing directories, records the schema version and persists data', () => {
    db.closeDb();
    const dbPath = path.join(tempDir, 'nested/dir/new.db');
    const connection = db.getDb({ dbPath });
    assert.ok(fs.existsSync(dbPath));
    assert.equal(db.getDb(), connection);
    assert.equal(connection.pragma('foreign_keys', { simple: true }), 1);
    addTime();
    db.closeDb();
    db.closeDb(); // safe to repeat
    assert.equal(db.getDb({ dbPath }).prepare('SELECT MAX(version) v FROM schema_migrations').get().v, db.SCHEMA_VERSION);
    assert.equal(db.listJamaatTimes().length, 1);
  });
});

/** A version 1 database, which stored jamaat times per location. */
function createV1Database(name, rows) {
  const dbPath = path.join(tempDir, name);
  const old = new Database(dbPath);
  old.exec(`
    CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
    INSERT INTO schema_migrations (version) VALUES (1);
    CREATE TABLE locations (id INTEGER PRIMARY KEY);
    INSERT INTO locations VALUES (1), (2);
    CREATE TABLE jamaat_times (
      id INTEGER PRIMARY KEY, location_id INTEGER REFERENCES locations(id), prayer TEXT, hours INTEGER,
      minutes INTEGER, enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE jamaat_reminders (
      id INTEGER PRIMARY KEY, jamaat_time_id INTEGER REFERENCES jamaat_times(id), minutes_before INTEGER,
      audio_file TEXT, enabled INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now')));
  `);
  for (const { id, location, hours, reminder, audio = 'a.mp3' } of rows) {
    old.prepare("INSERT INTO jamaat_times (id, location_id, prayer, hours, minutes) VALUES (?, ?, 'fajr', ?, 0)")
      .run(id, location, hours);
    old.prepare("INSERT INTO jamaat_reminders (jamaat_time_id, minutes_before, audio_file) VALUES (?, ?, ?)")
      .run(id, reminder, audio);
  }
  old.close();
  return dbPath;
}

describe('migration from version 1', () => {
  it('keeps the newest time per prayer, its reminders, and drops locations', () => {
    db.closeDb();
    const dbPath = createV1Database('v1.db', [
      { id: 1, location: 1, hours: 4, reminder: 10 },
      { id: 2, location: 2, hours: 5, reminder: 15 },
    ]);
    const connection = db.getDb({ dbPath });
    assert.deepEqual(db.listJamaatTimes().map((t) => t.hours), [5]);
    assert.deepEqual(db.listActiveReminders().map((r) => r.minutes_before), [10, 15]);
    assert.equal(
      connection.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name = 'locations'").get().n, 0);
    db.closeDb();
    assert.equal(db.getDb({ dbPath }) && db.listJamaatTimes().length, 1); // does not migrate twice
  });

  it('survives two locations having the same reminder', () => {
    db.closeDb();
    const dbPath = createV1Database('v1-duplicate.db', [
      { id: 1, location: 1, hours: 4, reminder: 10, audio: 'old.mp3' },
      { id: 2, location: 2, hours: 5, reminder: 10, audio: 'new.mp3' },
    ]);
    db.getDb({ dbPath });
    assert.deepEqual(db.listActiveReminders().map((r) => r.audio_file), ['new.mp3']);
  });
});

describe('validation helpers', () => {
  it('accepts only known prayers', () => {
    assert.deepEqual(db.JAMAAT_PRAYERS, ['fajr', 'zuhr', 'asr', 'magrib', 'isha']);
    assert.equal(db.assertJamaatPrayer('asr'), 'asr');
    assert.equal(db.isJamaatPrayer('Fajr'), false);
    assert.throws(() => db.assertJamaatPrayer('tahajjud'), /Invalid prayer "tahajjud"/);
  });

  it('checks times and reminder minutes', () => {
    db.assertTimeOfDay(0, 0);
    db.assertTimeOfDay(23, 59);
    for (const [h, m] of [[24, 0], [-1, 0], [1.5, 0], ['5', 0]]) {
      assert.throws(() => db.assertTimeOfDay(h, m), /Invalid hours/);
    }
    for (const m of [60, -1, 0.5, undefined]) {
      assert.throws(() => db.assertTimeOfDay(5, m), /Invalid minutes/);
    }
    db.assertMinutesBefore(1);
    for (const m of [0, -5, 1.5, '10']) {
      assert.throws(() => db.assertMinutesBefore(m), /Invalid minutesBefore/);
    }
  });

  it('formats 12-hour clocks', () => {
    assert.equal(db.formatJamaatClock(0, 5), '12:05 AM');
    assert.equal(db.formatJamaatClock(12, 0), '12:00 PM');
    assert.equal(db.formatJamaatClock(17, 30), '5:30 PM');
  });
});

describe('jamaat times', () => {
  it('inserts, then updates the same row for the same prayer', () => {
    const first = addTime();
    assert.equal(first.enabled, 1);
    const second = addTime('fajr', 6, 0, { enabled: false });
    assert.equal(second.id, first.id);
    assert.deepEqual([second.hours, second.minutes, second.enabled], [6, 0, 0]);
  });

  it('lists in prayer order and can leave out disabled times', () => {
    addTime('isha', 20, 0);
    addTime('asr', 16, 0, { enabled: false });
    addTime('fajr');
    assert.deepEqual(db.listJamaatTimes().map((t) => t.prayer), ['fajr', 'asr', 'isha']);
    assert.deepEqual(
      db.listJamaatTimes({ includeDisabled: false }).map((t) => t.prayer), ['fajr', 'isha']);
  });

  it('finds by id and prayer', () => {
    const { id } = addTime();
    assert.equal(db.getJamaatTimeById(id).prayer, 'fajr');
    assert.equal(db.getJamaatTimeByPrayer('fajr').id, id);
    assert.equal(db.getJamaatTimeByPrayer('isha'), undefined);
    assert.equal(db.getJamaatTimeById(999), undefined);
    assert.throws(() => db.getJamaatTimeByPrayer('nope'), /Invalid prayer/);
  });

  it('changes only the given fields and rejects invalid ones', () => {
    const { id } = addTime();
    assert.deepEqual(
      (({ hours, minutes, enabled }) => [hours, minutes, enabled])(db.updateJamaatTime(id, { minutes: 0 })),
      [5, 0, 1]);
    assert.equal(db.updateJamaatTime(id, { enabled: false }).enabled, 0);
    assert.equal(db.updateJamaatTime(id, { enabled: true }).enabled, 1);
    assert.equal(db.updateJamaatTime(999, { hours: 1 }), undefined);
    assert.throws(() => db.updateJamaatTime(id, { hours: 24 }), /Invalid hours/);
    assert.throws(() => addTime('fajr', 25, 0), /Invalid hours/);
    assert.equal(db.getJamaatTimeById(id).hours, 5);
  });

  it('deletes a time together with its reminders', () => {
    const { id } = addTime();
    const reminder = db.upsertJamaatReminder({ jamaatTimeId: id, minutesBefore: 10, audioFile: 'a.mp3' });
    assert.equal(db.deleteJamaatTime(id), true);
    assert.equal(db.deleteJamaatTime(id), false);
    assert.equal(db.getReminderById(reminder.id), undefined);
  });
});

describe('jamaat reminders', () => {
  let jamaatTimeId;
  beforeEach(() => {
    jamaatTimeId = addTime().id;
  });
  const addReminder = (minutesBefore = 10, rest = {}) =>
    db.upsertJamaatReminder({ jamaatTimeId, minutesBefore, audioFile: ' a.mp3 ', ...rest });

  it('inserts with a trimmed file name and updates on the same minute', () => {
    const first = addReminder();
    assert.equal(first.audio_file, 'a.mp3');
    const second = addReminder(10, { audioFile: 'b.mp3', enabled: false });
    assert.deepEqual([second.id, second.audio_file, second.enabled], [first.id, 'b.mp3', 0]);
  });

  it('rejects bad input', () => {
    assert.throws(() => addReminder(0), /Invalid minutesBefore/);
    assert.throws(() => addReminder(10, { jamaatTimeId: 999 }), /Jamaat time not found: 999/);
    assert.throws(() => addReminder(10, { audioFile: '  ' }), /audioFile is required/);
    assert.throws(() => addReminder(10, { audioFile: undefined }), /audioFile is required/);
  });

  it('lists by time, and lists active ones only when both sides are enabled', () => {
    addReminder(20);
    addReminder(5);
    addReminder(10, { enabled: false });
    const zuhr = addTime('zuhr', 13, 0, { enabled: false });
    addReminder(10, { jamaatTimeId: zuhr.id });
    const minutes = (rows) => rows.map((r) => r.minutes_before);
    assert.deepEqual(minutes(db.listRemindersByJamaatTime(jamaatTimeId)), [5, 10, 20]);
    assert.deepEqual(minutes(db.listRemindersByJamaatTime(jamaatTimeId, { includeDisabled: false })), [5, 20]);
    assert.deepEqual(minutes(db.listActiveReminders()), [5, 20]);
    assert.equal(db.listActiveReminders()[0].jamaat_hours, 5);
  });

  it('updates fields, refusing conflicts and empty files', () => {
    const { id } = addReminder(10);
    addReminder(20);
    assert.equal(db.updateJamaatReminder(id, { minutesBefore: 15 }).minutes_before, 15);
    assert.equal(db.updateJamaatReminder(id, { audioFile: 'c.mp3' }).audio_file, 'c.mp3');
    assert.equal(db.updateJamaatReminder(id, { enabled: false }).enabled, 0);
    assert.equal(db.updateJamaatReminder(id, { enabled: true }).enabled, 1);
    assert.throws(() => db.updateJamaatReminder(id, { minutesBefore: 20 }), /already exists 20 minutes/);
    assert.throws(() => db.updateJamaatReminder(id, { minutesBefore: -1 }), /Invalid minutesBefore/);
    assert.throws(() => db.updateJamaatReminder(id, { audioFile: null }), /cannot be empty/);
    assert.equal(db.updateJamaatReminder(999, {}), undefined);
  });

  it('deletes', () => {
    const { id } = addReminder();
    assert.equal(db.deleteJamaatReminder(id), true);
    assert.equal(db.deleteJamaatReminder(id), false);
  });
});

describe('jamaat schedule', () => {
  it('saves from text, ignoring case, and re-enables a disabled time', () => {
    addTime('fajr', 1, 0, { enabled: false });
    assert.deepEqual(db.setJamaatTime('FAJR', '5:55am'),
      { prayer: 'fajr', hours: 5, minutes: 55, formatted: '5:55 AM' });
    assert.equal(db.getJamaatTimeByPrayer('fajr').enabled, 1);
    assert.throws(() => db.setJamaatTime('witr', '5:55'), /Invalid prayer/);
    assert.throws(() => db.setJamaatTime('fajr', '25:00'), /Invalid 24-hour/);
  });

  it('always returns all five prayers', () => {
    addTime('asr', 16, 45);
    const all = db.getAllJamaatTimes();
    assert.deepEqual(all.map((t) => t.prayer), [...db.JAMAAT_PRAYERS]);
    assert.deepEqual(all[0],
      { prayer: 'fajr', hours: null, minutes: null, formatted: 'not set', isSet: false, updatedAt: null });
    assert.equal(all[2].formatted, '4:45 PM');
    assert.match(all[2].updatedAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  });
});

describe('jamaat CLI', () => {
  function run(...args) {
    const log = mock.method(console, 'log', () => {});
    const error = mock.method(console, 'error', () => {});
    const code = db.runJamaatCli(args);
    const text = (spy) => spy.mock.calls.map((call) => call.arguments.join(' ')).join('\n');
    const result = { code, out: text(log), err: text(error) };
    mock.restoreAll();
    return result;
  }

  it('sets and prints times', () => {
    assert.deepEqual(run('set', 'jamat', 'Magrib', '6:35', 'PM'),
      { code: 0, out: 'Jamaat time saved: magrib 6:35 PM', err: '' });
    const { code, out } = run('all', 'jamat', 'time');
    assert.equal(code, 0);
    assert.match(out, /fajr {3}not set/);
    assert.match(out, /magrib 6:35 PM/);
    assert.equal(run('ALL', 'jamat', 'times').code, 0);
  });

  it('fails with a message for bad input and usage otherwise', () => {
    assert.match(run('set', 'jamat', 'nope', '5:00').err, /Invalid prayer/);
    assert.equal(run('set', 'jamat', 'fajr', 'soon').code, 1);
    for (const args of [[], ['help'], ['set', 'jamat', 'fajr']]) {
      const { code, err } = run(...args);
      assert.equal(code, 1);
      assert.match(err, /^Usage:/);
    }
  });
});
