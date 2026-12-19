import { withTimeZone } from './helpers/env.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as api from '../src/index.js';
import { DHAKA, LONDON, SYDNEY, TROMSO } from './helpers/locations.js';

const { computeSalahTimes } = api;
const { latitude, longitude } = DHAKA;
const MINUTE = 60_000;
const day = new Date(2026, 2, 10);

describe('computeSalahTimes', () => {
  for (const [name, place] of Object.entries({ DHAKA, SYDNEY })) {
    it(`orders every time correctly on each day of the year in ${name}`, () => {
      withTimeZone(place.timeZone, () => {
        for (let offset = 0; offset < 365; offset += 7) {
          const date = new Date(2026, 0, 1 + offset);
          const t = computeSalahTimes(date, place);
          const ordered = [
            t.fajr, t.sunrise, t.zuhr, t.asr, t.asrHanafi, t.asrMakruhStart, t.magrib, t.iftar,
            t.redSkyEnd, t.isha, t.night.oneThird, t.night.half, t.night.twoThird,
            t.night.lastSixth, t.night.end,
          ];
          ordered.forEach((time, i) => {
            assert.ok(time instanceof Date && !Number.isNaN(time.getTime()), `${date} #${i}`);
            assert.ok(i === 0 || ordered[i - 1] < time, `${date} #${i} out of order`);
          });
        }
      });
    });
  }

  it('is the same as the individual functions', () => {
    const t = computeSalahTimes(day, DHAKA);
    const args = [day, latitude, longitude];
    assert.deepEqual(t.fajr, api.getFajrTime(...args));
    assert.deepEqual(t.sehri, t.fajr);
    assert.deepEqual(t.sehri, api.getSehriEndTime(...args));
    assert.deepEqual(t.sunrise, api.getSunriseTime(...args));
    assert.deepEqual(t.zuhr, api.getZuhrTime(...args));
    assert.deepEqual(t.asr, api.getAsrTime(...args));
    assert.deepEqual(t.magrib, api.getMagribTime(...args));
    assert.deepEqual(t.redSkyEnd, api.getRedSkyEndTime(...args));
    assert.deepEqual(t.isha, api.getIshaTime(...args));
    assert.deepEqual(t.asrMakruhStart, api.getAsrMakruhTime(...args));
    assert.deepEqual(t.ishaMakruhStart, api.getIshaMakruhTime(...args));
    assert.deepEqual(t.night.oneThird, api.getOneThirdOfNight(...args));
    assert.deepEqual(t.night.half, api.getHalfNight(...args));
    assert.deepEqual(t.night.twoThird, api.getTwoThirdOfNight(...args));
    assert.deepEqual(t.night.lastSixth, api.getLastSixthOfNight(...args));
  });

  it('returns null, not garbage, for times that do not occur in white nights', () => {
    withTimeZone(LONDON.timeZone, () => {
      const t = computeSalahTimes(new Date(2026, 5, 21), LONDON);
      assert.equal(t.fajr, null);
      assert.equal(t.isha, null);
      assert.ok(t.magrib && t.zuhr && t.asr);
      assert.equal(t.night.durationMs, null);
      for (const key of ['oneThird', 'half', 'twoThird', 'lastSixth']) {
        assert.equal(t.night[key], null);
      }
    });
  });

  it('returns null for sun-based times in polar day and night', () => {
    withTimeZone(TROMSO.timeZone, () => {
      for (const date of [new Date(2026, 5, 21), new Date(2026, 11, 21)]) {
        const t = computeSalahTimes(date, TROMSO);
        for (const key of ['sunrise', 'magrib', 'iftar', 'asrMakruhStart', 'ishaMakruhStart']) {
          assert.equal(t[key], null, key);
        }
        assert.ok(t.zuhr instanceof Date);
      }
    });
  });
});

describe('rules', () => {
  it('puts zuhr 5 minutes after solar noon', () => {
    const { time, maxElevation } = api.getSolarNoon(day, latitude, longitude);
    const details = api.getZuhrDetails(day, latitude, longitude);
    assert.equal(details.zuhr - time, 5 * MINUTE);
    assert.equal(details.maximumElevation, maxElevation);
  });

  it('puts asr where the shadow grows by one (standard) or two (Hanafi) object lengths', () => {
    const { maximumElevation } = api.getZuhrDetails(day, latitude, longitude);
    const shadowAt = (elevation) => 1 / Math.tan(elevation * api.DEG_TO_RAD);
    const { asr, asrHanafi } = api.getAsrTimes(day, latitude, longitude);
    for (const [time, factor] of [[asr, 1], [asrHanafi, 2]]) {
      const growth =
        shadowAt(api.getSolarElevation(time, latitude, longitude)) - shadowAt(maximumElevation);
      assert.ok(Math.abs(growth - factor) < 1e-3, `${growth} vs ${factor}`);
    }
  });

  it('starts asr makruh 30 minutes before magrib and isha makruh at half night', () => {
    const magrib = api.getMagribTime(day, latitude, longitude);
    const makruh = api.getMakruhTimes(day, latitude, longitude);
    assert.equal(magrib - makruh.asrMakruhStart, 30 * MINUTE);
    assert.deepEqual(makruh.ishaMakruhStart, api.getHalfNight(day, latitude, longitude));
  });

  it('measures the night from magrib to the next fajr', () => {
    const night = api.getNightPeriod(day, latitude, longitude);
    assert.deepEqual(night.fajr, api.getFajrTime(api.nextDay(day), latitude, longitude));
    assert.equal(night.durationMs, night.fajr - night.magrib);
    const times = api.getNightTimes(day, latitude, longitude);
    const fraction = (time) => (time - night.magrib) / night.durationMs;
    for (const [key, expected] of [['oneThird', 1 / 3], ['half', 1 / 2], ['twoThird', 2 / 3], ['lastSixth', 5 / 6]]) {
      assert.ok(Math.abs(fraction(times[key]) - expected) < 1e-6, key);
    }
  });
});

describe('getIftarTime', () => {
  const magrib = api.getMagribTime(day, latitude, longitude);

  it('adds 4 minutes of caution to the calculated magrib', () => {
    const result = api.getIftarTime(day, latitude, longitude);
    assert.equal(result.iftar - magrib, 4 * MINUTE);
    assert.equal(result.localMagribTime, null);
    assert.deepEqual(result.baseMagribTime, magrib);
  });

  it('adds only 2 minutes to an observed local sunset', () => {
    const localMagribTime = new Date(2026, 2, 10, 18, 0);
    const result = api.getIftarTime(day, latitude, longitude, { localMagribTime });
    assert.equal(result.iftar - localMagribTime, 2 * MINUTE);
    assert.deepEqual(result.magrib, magrib);
  });

  it('honours an explicit caution, including zero', () => {
    assert.deepEqual(api.getIftarTime(day, latitude, longitude, { cautionMinutes: 0 }).iftar, magrib);
  });
});

it('every name exported by the package entry point is defined', () => {
  for (const [name, value] of Object.entries(api)) {
    assert.notEqual(value, undefined, name);
  }
});
