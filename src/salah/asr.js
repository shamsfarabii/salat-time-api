import { DEG_TO_RAD, RAD_TO_DEG } from '../constants.js';
import { getSunElevationCrossings } from '../astronomy/sun-events.js';
import { getZuhrDetails } from './zuhr.js';

export const SHADOW_FACTOR_STANDARD = 1; // Shafi'i, Maliki, Hanbali
export const SHADOW_FACTOR_HANAFI = 2;

function getAsrElevation(maximumElevation, shadowFactor) {
  const noonShadow = 1 / Math.tan(maximumElevation * DEG_TO_RAD);
  return Math.atan(1 / (shadowFactor + noonShadow)) * RAD_TO_DEG;
}

function findAsrTime(date, latitude, longitude, asrElevation, zuhrTime, timeZone) {
  const { dusk, crossings } = getSunElevationCrossings(
    date,
    latitude,
    longitude,
    asrElevation,
    timeZone
  );

  if (dusk && dusk > zuhrTime) {
    return dusk;
  }

  const afternoonCrossing = crossings.find(
    (crossing) => crossing.direction === 'downward' && crossing.time > zuhrTime
  );

  return afternoonCrossing ? afternoonCrossing.time : null;
}

export function getAsrTime(date, latitude, longitude, timeZone) {
  return getAsrTimes(date, latitude, longitude, timeZone).asr;
}

export function getAsrTimes(date, latitude, longitude, timeZone) {
  const { zuhr, maximumElevation } = getZuhrDetails(date, latitude, longitude, timeZone);

  // The sun never clears the horizon (polar night), so nothing casts a shadow.
  if (maximumElevation <= 0) {
    return { asr: null, asrHanafi: null };
  }

  const standardElevation = getAsrElevation(maximumElevation, SHADOW_FACTOR_STANDARD);
  const hanafiElevation = getAsrElevation(maximumElevation, SHADOW_FACTOR_HANAFI);

  return {
    asr: findAsrTime(date, latitude, longitude, standardElevation, zuhr, timeZone),
    asrHanafi: findAsrTime(date, latitude, longitude, hanafiElevation, zuhr, timeZone),
  };
}
