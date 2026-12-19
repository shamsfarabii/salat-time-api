/**
 * Independent oracle: NOAA's sunrise equation (equation of time + hour angle),
 * https://gml.noaa.gov/grad/solcalc/. The app scans solar elevation instead, so
 * agreement between the two is real evidence rather than the same code twice.
 */
const rad = (degrees) => (degrees * Math.PI) / 180;
const deg = (radians) => (radians * 180) / Math.PI;

function sunAt(epochMs) {
  const t = (epochMs / 86_400_000 + 2440587.5 - 2451545) / 36525;
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(rad(m)) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(rad(2 * m)) * (0.019993 - 0.000101 * t) +
    Math.sin(rad(3 * m)) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const epsilon =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 +
    0.00256 * Math.cos(rad(omega));
  const y = Math.tan(rad(epsilon / 2)) ** 2;
  const equationOfTime =
    4 *
    deg(
      y * Math.sin(2 * rad(l0)) -
        2 * e * Math.sin(rad(m)) +
        4 * e * y * Math.sin(rad(m)) * Math.cos(2 * rad(l0)) -
        0.5 * y * y * Math.sin(4 * rad(l0)) -
        1.25 * e * e * Math.sin(2 * rad(m))
    );
  return {
    declination: deg(Math.asin(Math.sin(rad(epsilon)) * Math.sin(rad(lambda)))),
    equationOfTime,
  };
}

/** Solar noon of the UTC calendar date `year-month-day` at `longitude`, in epoch ms. */
export function noaaNoon(utcMidnightMs, longitude) {
  let time = utcMidnightMs + (720 - 4 * longitude) * 60_000;
  for (let i = 0; i < 3; i += 1) {
    time = utcMidnightMs + (720 - 4 * longitude - sunAt(time).equationOfTime) * 60_000;
  }
  return time;
}

/** Time the sun is at `elevation`, before (-1) or after (+1) noon; null if never. */
export function noaaCrossing(utcMidnightMs, { latitude, longitude }, elevation, side) {
  let time = noaaNoon(utcMidnightMs, longitude);
  for (let i = 0; i < 5; i += 1) {
    const { declination, equationOfTime } = sunAt(time);
    const cosHourAngle =
      (Math.sin(rad(elevation)) - Math.sin(rad(latitude)) * Math.sin(rad(declination))) /
      (Math.cos(rad(latitude)) * Math.cos(rad(declination)));
    if (Math.abs(cosHourAngle) > 1) {
      return null;
    }
    const minutes =
      720 - 4 * longitude - equationOfTime + side * 4 * deg(Math.acos(cosHourAngle));
    time = utcMidnightMs + minutes * 60_000;
  }
  return time;
}

export const noaaDeclination = (epochMs) => sunAt(epochMs).declination;
