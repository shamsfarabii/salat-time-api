import { HORIZON_ELEVATION } from '../constants.js';
import { getSunElevationCrossings } from '../astronomy/sun-events.js';

export function getSunriseTime(date, latitude, longitude, timeZone) {
  return getSunElevationCrossings(date, latitude, longitude, HORIZON_ELEVATION, timeZone)
    .dawn;
}
