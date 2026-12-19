import { addMinutes } from '../utils/date.js';
import { getMagribTime } from './magrib.js';
import { getHalfNight } from './night.js';

export const ASR_MAKRUH_MINUTES_BEFORE_MAGRIB = 30;

export function getAsrMakruhTime(date, latitude, longitude, timeZone) {
  const magrib = getMagribTime(date, latitude, longitude, timeZone);
  return magrib ? addMinutes(magrib, -ASR_MAKRUH_MINUTES_BEFORE_MAGRIB) : null;
}

export function getIshaMakruhTime(date, latitude, longitude, timeZone) {
  return getHalfNight(date, latitude, longitude, timeZone);
}

export function getMakruhTimes(date, latitude, longitude, timeZone) {
  return {
    asrMakruhStart: getAsrMakruhTime(date, latitude, longitude, timeZone),
    ishaMakruhStart: getIshaMakruhTime(date, latitude, longitude, timeZone),
  };
}
