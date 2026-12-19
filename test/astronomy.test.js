import { withTimeZone } from './helpers/env.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getQiblaDirection } from '../src/astronomy/qibla.js';
import { getSolarElevation } from '../src/astronomy/solar-position.js';
import { getSolarNoon, getSunElevationCrossings } from '../src/astronomy/sun-events.js';
import { DHAKA, LONDON, NEW_YORK, QUITO, SYDNEY, TROMSO } from './helpers/locations.js';
import { noaaCrossing, noaaDeclination, noaaNoon } from './helpers/noaa.js';

const TOLERANCE_MS = 60_000;
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

describe('sun events agree with the NOAA equations', () => {
  const dates = [[2026, 0, 15], [2026, 2, 20], [2026, 5, 21], [2026, 8, 23], [2026, 11, 21], [2028, 1, 29]];

  for (const [name, place] of Object.entries({ DHAKA, LONDON, SYDNEY, NEW_YORK, QUITO })) {
    it(`${name}: noon, sunrise, sunset and twilights through the year`, () => {
      withTimeZone(place.timeZone, () => {
        const { latitude, longitude } = place;
        for (const [y, m, d] of dates) {
          const date = new Date(y, m, d, 12);
          const utcMidnight = Date.UTC(y, m, d);
          const label = `${name} ${y}-${m + 1}-${d}`;

          const noon = getSolarNoon(date, latitude, longitude);
          near(noon.time.getTime(), noaaNoon(utcMidnight, longitude), TOLERANCE_MS, `${label} noon`);
          near(
            noon.maxElevation,
            90 - Math.abs(latitude - noaaDeclination(noon.time.getTime())),
            0.05,
            `${label} max elevation`
          );

          for (const elevation of [-0.833, -12, -18]) {
            const { dawn, dusk } = getSunElevationCrossings(date, latitude, longitude, elevation);
            for (const [event, side] of [[dawn, -1], [dusk, 1]]) {
              const expected = noaaCrossing(utcMidnight, place, elevation, side);
              if (expected === null) {
                assert.equal(event, null, `${label} ${elevation} should not occur`);
              } else {
                near(event.getTime(), expected, TOLERANCE_MS, `${label} ${elevation}`);
              }
            }
          }
        }
      });
    });
  }
});

describe('sun events', () => {
  it('matches the published London midsummer almanac (04:43–21:21 BST)', () => {
    withTimeZone(LONDON.timeZone, () => {
      const { dawn, dusk } = getSunElevationCrossings(
        new Date(2024, 5, 21), LONDON.latitude, LONDON.longitude, -0.833
      );
      near(dawn.getTime(), new Date(2024, 5, 21, 4, 43).getTime(), 90_000, 'sunrise');
      near(dusk.getTime(), new Date(2024, 5, 21, 21, 21).getTime(), 90_000, 'sunset');
    });
  });

  it('reports elevation and direction of each crossing, in order', () => {
    const { crossings } = getSunElevationCrossings(
      new Date(2026, 0, 1), DHAKA.latitude, DHAKA.longitude, -0.833
    );
    assert.deepEqual(crossings.map((c) => c.direction), ['upward', 'downward']);
    crossings.forEach((c) => near(c.elevation, -0.833, 0.001, 'elevation'));
    assert.ok(crossings[0].time < crossings[1].time);
  });

  it('returns null for polar day, polar night and unreachable elevations', () => {
    withTimeZone(TROMSO.timeZone, () => {
      for (const date of [new Date(2026, 5, 21), new Date(2026, 11, 21)]) {
        assert.deepEqual(
          getSunElevationCrossings(date, TROMSO.latitude, TROMSO.longitude, -0.833),
          { dawn: null, dusk: null, crossings: [] }
        );
      }
    });
    assert.equal(getSunElevationCrossings(new Date(2026, 0, 1), 0, 0, 89.9).crossings.length, 0);
  });

  it('does not depend on the time of day passed in', () => {
    const run = (hour) =>
      getSunElevationCrossings(new Date(2026, 3, 4, hour), DHAKA.latitude, DHAKA.longitude, -18);
    assert.deepEqual(run(0), run(23));
  });

  it('keeps solar elevation within physical limits', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      for (const latitude of [-90, -45, 0, 45, 90]) {
        const elevation = getSolarElevation(new Date(Date.UTC(2026, 5, 21, hour)), latitude, 0);
        assert.ok(elevation >= -90 && elevation <= 90);
      }
    }
    near(getSolarElevation(new Date(Date.UTC(2026, 5, 21, 12)), 90, 0), 23.44, 0.05, 'north pole');
  });
});

describe('getQiblaDirection', () => {
  for (const [name, place, expected] of [
    ['Dhaka', DHAKA, 277.6], ['London', LONDON, 119.0], ['New York', NEW_YORK, 58.5], ['Sydney', SYDNEY, 277.5],
  ]) {
    it(`points ${expected}° from ${name}`, () => {
      near(getQiblaDirection(place.latitude, place.longitude), expected, 0.1, name);
    });
  }

  it('is due south / north on the Kaaba meridian and always within 0–360', () => {
    near(getQiblaDirection(60, 39.826206), 180, 1e-6, 'north of Kaaba');
    near(getQiblaDirection(-30, 39.826206), 0, 1e-6, 'south of Kaaba');
    for (let lon = -180; lon <= 180; lon += 15) {
      const bearing = getQiblaDirection(10, lon);
      assert.ok(bearing >= 0 && bearing < 360);
    }
  });
});
