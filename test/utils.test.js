import { withTimeZone } from './helpers/env.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addMilliseconds, addMinutes, endOfDay, nextDay, previousDay, startOfDay,
} from '../src/utils/date.js';
import { parseTimeString } from '../src/utils/parse-time-string.js';
import {
  getMatchingPrayer, isDue, isSameMinute, isValidDate, truncateToMinute,
} from '../src/utils/time-match.js';

describe('date utils', () => {
  it('finds the local day boundaries without mutating the input', () => {
    const date = new Date(2026, 1, 28, 15, 30, 20, 5);
    const before = date.getTime();
    assert.deepEqual(startOfDay(date), new Date(2026, 1, 28));
    assert.deepEqual(endOfDay(date), new Date(2026, 2, 1));
    assert.equal(nextDay(date).getTime(), new Date(2026, 2, 1, 15, 30, 20, 5).getTime());
    assert.equal(previousDay(date).getTime(), new Date(2026, 1, 27, 15, 30, 20, 5).getTime());
    assert.equal(date.getTime(), before);
  });

  it('crosses leap days and year ends', () => {
    assert.deepEqual(nextDay(new Date(2028, 1, 28)), new Date(2028, 1, 29));
    assert.deepEqual(nextDay(new Date(2026, 11, 31)), new Date(2027, 0, 1));
    assert.deepEqual(previousDay(new Date(2027, 0, 1)), new Date(2026, 11, 31));
  });

  it('keeps the wall clock when stepping days over a DST change', () => {
    withTimeZone('America/New_York', () => {
      const next = nextDay(new Date(2026, 2, 7, 12)); // 23-hour day follows
      assert.equal(next.getHours(), 12);
      assert.equal(next.getDate(), 8);
    });
  });

  it('adds time in either direction', () => {
    const date = new Date(0);
    assert.equal(addMilliseconds(date, 1500).getTime(), 1500);
    assert.equal(addMinutes(date, 2.5).getTime(), 150_000);
    assert.equal(addMinutes(date, -1).getTime(), -60_000);
  });
});

describe('days in another time zone', () => {
  const iso = (date) => date.toISOString();

  it('finds midnight there, not here', () => {
    const instant = new Date('2022-08-24T02:00:00Z'); // still the 23rd in New York
    assert.equal(iso(startOfDay(instant, 'America/New_York')), '2022-08-23T04:00:00.000Z');
    assert.equal(iso(nextDay(instant, 'America/New_York')), '2022-08-24T04:00:00.000Z');
    assert.equal(iso(startOfDay(instant, 'Asia/Kolkata')), '2022-08-23T18:30:00.000Z');
    assert.equal(iso(startOfDay(instant, 'UTC')), '2022-08-24T00:00:00.000Z');
  });

  it('handles DST changes, including ones that skip midnight', () => {
    const noon = (day) => new Date(`${day}T12:00:00Z`);
    // New York springs forward on 13 March 2022, Sydney on 2 October 2022.
    assert.equal(iso(startOfDay(noon('2022-03-13'), 'America/New_York')), '2022-03-13T05:00:00.000Z');
    assert.equal(iso(nextDay(noon('2022-03-13'), 'America/New_York')), '2022-03-14T04:00:00.000Z');
    assert.equal(iso(startOfDay(new Date('2022-10-02T01:00:00Z'), 'Australia/Sydney')), '2022-10-01T14:00:00.000Z');
    // Havana jumped from 00:00 to 01:00 on 13 March 2022, so the day starts at 01:00.
    assert.equal(iso(startOfDay(noon('2022-03-13'), 'America/Havana')), '2022-03-13T05:00:00.000Z');
  });
});

describe('parseTimeString', () => {
  for (const [input, hours, minutes] of [
    ['12:00AM', 0, 0], ['12:59 am', 0, 59], ['1:05AM', 1, 5], ['11:59AM', 11, 59],
    ['12:00PM', 12, 0], ['1:00 pm', 13, 0], ['11:50PM', 23, 50],
    ['0:00', 0, 0], ['05:07', 5, 7], ['23:59', 23, 59], ['  6:35 PM  ', 18, 35],
  ]) {
    it(`parses ${JSON.stringify(input)}`, () => {
      assert.deepEqual(parseTimeString(input), { hours, minutes });
    });
  }

  for (const [input, message] of [
    ['', /required/], ['   ', /required/], [undefined, /required/], [null, /required/], [530, /required/],
    ['noon', /Invalid time format/], ['5', /Invalid time format/], ['5:5', /Invalid time format/],
    ['5:30:00', /Invalid time format/], ['-1:30', /Invalid time format/], ['5:30XM', /Invalid time format/],
    ['24:00', /Invalid 24-hour/], ['99:00', /Invalid 24-hour/],
    ['0:30AM', /Invalid 12-hour/], ['13:00PM', /Invalid 12-hour/],
    ['5:60', /Invalid minutes/], ['5:99PM', /Invalid minutes/],
  ]) {
    it(`rejects ${JSON.stringify(input) ?? 'undefined'}`, () => {
      assert.throws(() => parseTimeString(input), message);
    });
  }
});

describe('time matching', () => {
  const at = (h, m, s = 0, ms = 0) => new Date(2026, 0, 1, h, m, s, ms);

  it('recognises only valid Date objects', () => {
    assert.equal(isValidDate(new Date()), true);
    for (const value of [new Date(NaN), null, undefined, 0, '2026-01-01', {}]) {
      assert.equal(isValidDate(value), false);
    }
  });

  it('truncates to the minute', () => {
    assert.equal(truncateToMinute(at(5, 6, 7, 8)), at(5, 6).getTime());
  });

  it('compares minutes at their edges and tolerates missing dates', () => {
    assert.equal(isSameMinute(at(5, 6, 0), at(5, 6, 59, 999)), true);
    assert.equal(isSameMinute(at(5, 6, 59, 999), at(5, 7, 0)), false);
    assert.equal(isSameMinute(at(5, 6), at(6, 6)), false);
    assert.equal(isSameMinute(null, at(5, 6)), false);
    assert.equal(isSameMinute(at(5, 6), undefined), false);
    assert.equal(isSameMinute(new Date(NaN), new Date(NaN)), false);
  });

  it('is due from its exact time for one minute', () => {
    const time = at(5, 6, 30);
    assert.equal(isDue(time, at(5, 6, 29, 999)), false);
    assert.equal(isDue(time, time), true);
    assert.equal(isDue(time, at(5, 7, 29, 999)), true);
    assert.equal(isDue(time, at(5, 7, 30)), false);
    assert.equal(isDue(null, time), false);
    assert.equal(isDue(new Date(NaN), time), false);
  });

  it('finds the prayer that is due, in priority order', () => {
    const times = { a: at(5, 0), b: at(5, 0, 30), c: null };
    assert.equal(getMatchingPrayer(at(5, 0, 10), times), 'a');
    assert.equal(getMatchingPrayer(at(5, 0, 40), times, ['b', 'a']), 'b');
    assert.equal(getMatchingPrayer(at(5, 0, 29), times, ['b']), null); // not yet
    assert.equal(getMatchingPrayer(at(5, 0), times, ['c', 'missing']), null);
    assert.equal(getMatchingPrayer(at(6, 0), times), null);
  });
});
