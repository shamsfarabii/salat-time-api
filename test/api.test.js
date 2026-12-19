import { withTimeZone } from './helpers/env.js';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp, createJamaatAdminApp } from '../src/api/app.js';
import { parseSalahTimesRequest } from '../src/api/salah-times-request.js';
import { buildSalahTimesResponse } from '../src/api/salah-times-response.js';
import { closeDb, getDb } from '../src/db/index.js';
import { getTimezoneOffsetSeconds } from '../src/utils/time-zone.js';

let server;
let base;

const listen = (app) =>
  new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

before(async () => {
  server = await listen(createApp());
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  closeDb();
});

async function call(method, path, body) {
  const response = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const isJson = response.headers.get('content-type')?.includes('json');
  return { status: response.status, body: isJson ? JSON.parse(text) : text, headers: response.headers };
}

const DHAKA_QUERY = 'lat=23.8103&lon=90.4125&date=24-Aug-2022';

describe('parseSalahTimesRequest', () => {
  const parse = (extra = {}) => parseSalahTimesRequest({ lat: '23.81', lon: '90.41', ...extra });

  it('fills in defaults and keeps the coordinates as sent', () => {
    const { ok, value } = parse({ lat: '23.810' });
    assert.equal(ok, true);
    assert.deepEqual(
      [value.lat, value.latText, value.tzname, value.is_gps, value.name],
      [23.81, '23.810', 'Asia/Dhaka', 1, 'GPS Location']);
    assert.ok(Math.abs(value.date - Date.now()) < 5000);
  });

  it('accepts the longer coordinate names and the limits', () => {
    assert.equal(parseSalahTimesRequest({ latitude: 1, longitude: 2 }).value.lon, 2);
    assert.equal(parseSalahTimesRequest({ latitude: 1, lng: 3 }).value.lon, 3);
    assert.equal(parseSalahTimesRequest({ lat: -90, lon: 180 }).ok, true);
    assert.equal(parseSalahTimesRequest({ lat: 0, lon: 0 }).ok, true);
  });

  it('reads both date formats', () => {
    assert.deepEqual(parse({ date: '4-aug-2022' }).value.date, new Date(2022, 7, 4));
    assert.deepEqual(parse({ date: '2022-08-24T10:00:00Z' }).value.date, new Date(Date.UTC(2022, 7, 24, 10)));
  });

  for (const [input, message] of [
    [{ lat: undefined }, 'lat is required'], [{ lon: '' }, 'lon is required'],
    [{ lat: 'north' }, 'lat must be a valid number'], [{ lat: 'Infinity' }, 'lat must be a valid number'],
    [{ lat: ['1', '2'] }, 'lat must be a valid number'],
    [{ lat: 90.1 }, 'lat must be between -90 and 90'], [{ lon: -181 }, 'lon must be between -180 and 180'],
    [{ date: 'someday' }, 'date must be a valid ISO 8601 or DD-Mon-YYYY date'],
    [{ date: '24-Foo-2022' }, 'date must use a valid month abbreviation (e.g. 24-Aug-2022)'],
    [{ date: '31-Feb-2022' }, 'date must be a valid calendar date (e.g. 24-Aug-2022)'],
    [{ date: '29-Feb-2023' }, 'date must be a valid calendar date (e.g. 24-Aug-2022)'],
    [{ tzname: 'Mars/Base' }, 'tzname must be a valid IANA timezone (e.g. Asia/Dhaka)'],
    [{ is_gps: 'yes' }, 'is_gps must be a number'],
  ]) {
    it(`rejects ${JSON.stringify(input)}`, () => {
      assert.deepEqual(parse(input), { ok: false, error: message });
    });
  }

  it('rejects blank coordinates', () => {
    assert.equal(parse({ lat: ' ' }).ok, false);
  });

  it('rejects impossible ISO dates', () => {
    for (const date of ['2022-02-31', '2022-02-31T10:00:00Z', '2022-13-01', '2023-02-29']) {
      assert.equal(parse({ date }).ok, false, date);
    }
  });
});

describe('salah times response', () => {
  const build = (input) => buildSalahTimesResponse(parseSalahTimesRequest(input).value);

  it('computes time zone offsets', () => {
    const summer = new Date(Date.UTC(2022, 6, 1));
    const winter = new Date(Date.UTC(2022, 0, 1));
    assert.equal(getTimezoneOffsetSeconds(summer, 'Asia/Dhaka'), 21600);
    assert.equal(getTimezoneOffsetSeconds(summer, 'America/New_York'), -14400);
    assert.equal(getTimezoneOffsetSeconds(winter, 'America/New_York'), -18000);
    assert.equal(getTimezoneOffsetSeconds(summer, 'Asia/Kolkata'), 19800);
    assert.equal(getTimezoneOffsetSeconds(summer, 'UTC'), 0);
  });

  it('keeps the derived times a fixed distance apart', () => {
    const { data } = build({ lat: 23.8103, lon: 90.4125, date: '24-Aug-2022' });
    assert.equal(Math.round(data.ishraq.secs - data.rise.secs), 15 * 60);
    assert.equal(Math.round(data.set.secs - data.setstart.secs), 5 * 60);
    assert.equal(Math.round(data.set.secs - data.asarend.secs), 30 * 60);
    assert.deepEqual(data.sehri, data.fajar18);
  });

  it('sends null for times that do not occur', () => {
    const { data } = build({ lat: 69.65, lon: 18.96, date: '21-Jun-2022', tzname: 'Europe/Oslo' });
    for (const key of ['fajar18', 'rise', 'set', 'setstart', 'ishraq', 'midnight', 'asarend']) {
      assert.equal(data[key], null, key);
    }
    assert.notEqual(data.noon, null);
  });

  it('answers for the requested day when its time zone differs from the server', () => {
    const { date, data } = build({
      lat: 40.7128, lon: -74.006, date: '24-Aug-2022', tzname: 'America/New_York',
    });
    assert.equal(date, '24-Aug-2022');
    assert.notEqual(data.asar1, null);
    assert.ok(data.set.secs > data.rise.secs, 'sunset is after sunrise');
    assert.ok(data.midnight.secs - data.set.secs < 12 * 3600, 'half night is before noon');
  });

  it('gives the same answer whatever time zone the server runs in', () => {
    for (const [input, date] of [
      [{ lat: 40.7128, lon: -74.006, tzname: 'America/New_York' }, '24-Aug-2022'],
      [{ lat: -33.87, lon: 151.21, tzname: 'Australia/Sydney' }, '2022-10-02'], // DST starts
      [{ lat: 21.3, lon: -157.86, tzname: 'Pacific/Honolulu' }, '2022-08-24'],
      [{ lat: 23.81, lon: 90.41 }, '2022-08-24'],
    ]) {
      const answers = ['Asia/Dhaka', 'UTC', 'America/Los_Angeles', 'Pacific/Auckland'].map((zone) =>
        withTimeZone(zone, () => build({ ...input, date })));
      answers.forEach((answer) => assert.deepEqual(answer, answers[0]));
      assert.equal(answers[0].date, date === '2022-10-02' ? '02-Oct-2022' : '24-Aug-2022');
      const { fajar18, rise, noon, asar1, set, esha, midnight, night6 } = answers[0].data;
      const secs = [fajar18, rise, noon, asar1, set, esha, midnight, night6].map((entry) => entry.secs);
      assert.deepEqual(secs, secs.toSorted((a, b) => a - b));
    }
  });
});

describe('GET and POST /salah-times', () => {
  it('returns the full payload', async () => {
    const { status, body } = await call('GET', `/salah-times?${DHAKA_QUERY}&name=Home&is_gps=0`);
    assert.equal(status, 200);
    assert.deepEqual(
      [body.lat, body.lon, body.tzname, body.tz, body.date, body.is_gps, body.name],
      ['23.8103', '90.4125', 'Asia/Dhaka', 21600, '24-Aug-2022', 0, 'Home']);
    assert.ok(Math.abs(body.qibla - 277.57) < 0.01);
    assert.deepEqual(Object.keys(body.data), [
      'fajar18', 'rise', 'noon', 'asar1', 'asar2', 'set', 'magrib12', 'esha', 'night1',
      'midnight', 'night2', 'night6', 'sehri', 'setstart', 'ishraq', 'asarend',
    ]);
    assert.equal(body.data.rise.short, '5:37');
    assert.equal(body.data.rise.long, '5:37:08 am');
    assert.equal(body.data.set.long, '6:24:08 pm');
  });

  it('gives the same answer by POST', async () => {
    const viaGet = await call('GET', `/salah-times?${DHAKA_QUERY}`);
    const viaPost = await call('POST', '/salah-times', { lat: 23.8103, lon: 90.4125, date: '24-Aug-2022' });
    assert.deepEqual(viaPost.body, viaGet.body);
  });

  it('answers 400 for bad or missing input', async () => {
    assert.deepEqual((await call('GET', '/salah-times')).body, { error: 'lat is required' });
    assert.equal((await call('POST', '/salah-times')).status, 400);
    assert.equal((await call('GET', '/salah-times?lat=91&lon=0')).status, 400);
  });
});

describe('app plumbing', () => {
  it('serves health, CORS, preflight, the admin page and JSON 404s', async () => {
    const health = await call('GET', '/health');
    assert.deepEqual(health.body, { status: 'ok' });
    assert.equal(health.headers.get('access-control-allow-origin'), '*');
    assert.equal((await call('OPTIONS', '/jamaat-times')).status, 204);
    assert.match((await call('GET', '/jamaat/')).body, /<h1>Jamaat times<\/h1>/);
    const missing = await call('GET', '/nope');
    assert.deepEqual([missing.status, missing.body], [404, { error: 'Not found' }]);
  });

  it('answers malformed JSON with a JSON error', async () => {
    const response = await fetch(`${base}/salah-times`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops',
    });
    assert.equal(response.status, 400);
    assert.match(response.headers.get('content-type'), /json/);
    assert.deepEqual(await response.json(), { error: 'Request body must be valid JSON' });
    const badPath = await call('PUT', '/jamaat-times/%E0', {});
    assert.equal(badPath.status, 400);
    assert.match(badPath.body.error, /decode/);
  });

  it('runs the standalone admin app with the page at the root', async () => {
    const admin = await listen(createJamaatAdminApp());
    try {
      const url = `http://127.0.0.1:${admin.address().port}`;
      assert.deepEqual(await (await fetch(`${url}/health`)).json(), { status: 'ok', service: 'jamaat-admin' });
      assert.match(await (await fetch(url)).text(), /<h1>Jamaat times<\/h1>/);
      assert.equal((await fetch(`${url}/jamaat-times/setup`)).status, 200);
      const missing = await fetch(`${url}/salah-times`);
      assert.equal(missing.status, 404);
      assert.equal(missing.headers.get('access-control-allow-origin'), null);
    } finally {
      admin.closeAllConnections();
      admin.close();
    }
  });
});

describe('jamaat routes', () => {
  beforeEach(() => getDb().exec('DELETE FROM jamaat_times'));
  const create = async (body = {}) =>
    (await call('POST', '/jamaat-times', { prayer: 'fajr', hours: 5, minutes: 30, ...body })).body;

  it('sets a time from text and shows it in the setup list', async () => {
    const saved = await call('POST', '/jamaat-times/set', { prayer: ' Fajr ', time: ' 5:55 AM ' });
    assert.deepEqual([saved.status, saved.body.formatted], [200, '5:55 AM']);
    const { prayers } = (await call('GET', '/jamaat-times/setup')).body;
    assert.deepEqual(prayers.map((p) => p.isSet), [true, false, false, false, false]);
  });

  it('validates /jamaat-times/set', async () => {
    for (const [body, error] of [
      [undefined, /prayer is required/], [{ time: '5:00' }, /prayer is required/],
      [{ prayer: 'fajr', time: ' ' }, /time is required/], [{ prayer: 'x', time: '5:00' }, /Invalid prayer/],
      [{ prayer: 'fajr', time: '25:00' }, /Invalid 24-hour/],
    ]) {
      const result = await call('POST', '/jamaat-times/set', body);
      assert.equal(result.status, 400);
      assert.match(result.body.error, error);
    }
  });

  it('creates, lists, updates and deletes times', async () => {
    const created = await call('POST', '/jamaat-times', { prayer: 'asr', hours: '16', minutes: 45, enabled: 'false' });
    assert.deepEqual([created.status, created.body.hours, created.body.enabled], [201, 16, 0]);
    const path = `/jamaat-times/${created.body.id}`;
    assert.equal((await call('GET', '/jamaat-times')).body.jamaat_times.length, 1);
    const updated = await call('PUT', path, { minutes: 0, enabled: 1 });
    assert.deepEqual([updated.body.hours, updated.body.minutes, updated.body.enabled], [16, 0, 1]);
    assert.equal((await call('PUT', path)).body.enabled, 1); // empty update changes nothing
    assert.equal((await call('DELETE', path)).status, 204);
    assert.equal((await call('DELETE', path)).status, 404);
    assert.equal((await call('PUT', path, { hours: 1 })).status, 404);
  });

  it('answers 400 for invalid time input', async () => {
    const { id } = await create();
    for (const [method, path, body] of [
      ['POST', '/jamaat-times'], ['POST', '/jamaat-times', { prayer: 'fajr', hours: 5 }],
      ['POST', '/jamaat-times', { prayer: 'fajr', hours: 24, minutes: 0 }],
      ['POST', '/jamaat-times', { hours: 5, minutes: 0 }],
      ['PUT', '/jamaat-times/abc', {}], ['PUT', `/jamaat-times/${id}`, { hours: null }],
      ['PUT', `/jamaat-times/${id}`, { minutes: 1.5 }], ['DELETE', '/jamaat-times/abc'],
    ]) {
      assert.equal((await call(method, path, body)).status, 400, `${method} ${path} ${JSON.stringify(body)}`);
    }
  });

  it('creates, lists, updates and deletes reminders', async () => {
    const { id } = await create();
    const created = await call('POST', '/jamaat-reminders',
      { jamaat_time_id: id, minutes_before: 10, audio_file: 'a.mp3' });
    assert.equal(created.status, 201);
    const path = `/jamaat-reminders/${created.body.id}`;
    assert.equal((await call('GET', '/jamaat-reminders')).body.reminders[0].prayer, 'fajr');
    const updated = await call('PUT', path, { minutes_before: 15, audio_file: 'b.mp3', enabled: false });
    assert.deepEqual([updated.body.minutes_before, updated.body.audio_file, updated.body.enabled], [15, 'b.mp3', 0]);
    assert.equal((await call('GET', '/jamaat-reminders')).body.reminders.length, 0);
    assert.equal((await call('GET', `/jamaat-reminders?jamaat_time_id=${id}`)).body.reminders.length, 1);
    assert.equal((await call('DELETE', path)).status, 204);
    assert.equal((await call('DELETE', path)).status, 404);
    assert.equal((await call('PUT', path, {})).status, 404);
  });

  it('answers 400 for invalid reminder input', async () => {
    const { id } = await create();
    for (const [method, path, body] of [
      ['POST', '/jamaat-reminders'], ['POST', '/jamaat-reminders', { jamaat_time_id: id }],
      ['POST', '/jamaat-reminders', { jamaat_time_id: id, minutes_before: 0, audio_file: 'a' }],
      ['POST', '/jamaat-reminders', { jamaat_time_id: id, minutes_before: 5 }],
      ['POST', '/jamaat-reminders', { jamaat_time_id: 999999, minutes_before: 5, audio_file: 'a' }],
      ['PUT', '/jamaat-reminders/x', {}], ['DELETE', '/jamaat-reminders/x'],
    ]) {
      assert.equal((await call(method, path, body)).status, 400, `${method} ${path} ${JSON.stringify(body)}`);
    }
  });

  it('answers 500 when the database itself fails', async () => {
    getDb().exec('ALTER TABLE jamaat_times RENAME TO hidden');
    try {
      const { status, body } = await call('GET', '/jamaat-times');
      assert.equal(status, 500);
      assert.match(body.error, /no such table/);
    } finally {
      getDb().exec('ALTER TABLE hidden RENAME TO jamaat_times');
    }
  });
});
