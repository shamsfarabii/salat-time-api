import { getFajrTime } from './fajr.js';

export function getSehriEndTime(date, latitude, longitude, timeZone) {
  return getFajrTime(date, latitude, longitude, timeZone);
}
