import { DAY_LENGTH_SEC, smoothStep } from './ocean-weather.js';

export const OCEAN_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type OceanSeason = (typeof OCEAN_SEASONS)[number];
export const OCEAN_SEASON_LABELS: Record<OceanSeason, string> = {
  spring: '春季', summer: '夏季', autumn: '秋季', winter: '冬季',
};
export const OCEAN_MONTH_DAYS = 15;
export const OCEAN_SEASON_DAYS = 3 * OCEAN_MONTH_DAYS;
export const OCEAN_YEAR_DAYS = 4 * OCEAN_SEASON_DAYS;

const DEG = Math.PI / 180;
const LATITUDE = 26 * DEG;
const OBLIQUITY = 23.4 * DEG;
// Fixed ship time, inspired by the coast of southeastern China, not a date-specific Earth ephemeris.
const SOLAR_NOON_HOUR = 12.62;
const SUMMER_PEAK_DAY = OCEAN_SEASON_DAYS + 19;

export function getOceanCalendar(timeSec: number, seasonEpochSec: number) {
  const elapsed = Math.max(0, (timeSec - seasonEpochSec) / DAY_LENGTH_SEC);
  const calendarDay = elapsed + OCEAN_SEASON_DAYS; // New worlds begin on the first day of summer.
  const yearDay = calendarDay % OCEAN_YEAR_DAYS;
  const month = Math.floor(yearDay / OCEAN_MONTH_DAYS) + 1;
  return {
    year: 1 + Math.floor(calendarDay / OCEAN_YEAR_DAYS),
    month,
    day: 1 + Math.floor(yearDay % OCEAN_MONTH_DAYS),
    season: OCEAN_SEASONS[Math.floor((month - 1) / 3)]!,
    hour: (elapsed % 1) * 24,
    yearDay,
  };
}

export function getOceanSeasonMidpoint(season: OceanSeason): number {
  return (OCEAN_SEASONS.indexOf(season) + .5) * OCEAN_SEASON_DAYS;
}

/** Earth-like tilted-axis solar angles, at one fixed northern latitude for Drift's sea. */
export function getOceanSolar(hour: number, yearDay = SUMMER_PEAK_DAY) {
  const declination = OBLIQUITY * Math.cos((yearDay - SUMMER_PEAK_DAY) * Math.PI * 2 / OCEAN_YEAR_DAYS);
  const angle = (hour - SOLAR_NOON_HOUR) * Math.PI / 12;
  const sinLat = Math.sin(LATITUDE), cosLat = Math.cos(LATITUDE);
  const sinDec = Math.sin(declination), cosDec = Math.cos(declination);
  const y = sinLat * sinDec + cosLat * cosDec * Math.cos(angle);
  // The apparent solar disk first appears a little before its center reaches the horizon.
  const horizonAngle = Math.acos((Math.sin(-.833 * DEG) - sinLat * sinDec) / (cosLat * cosDec)) * 12 / Math.PI;
  return {
    direction: {
      x: -cosDec * Math.sin(angle), y,
      z: sinLat * cosDec * Math.cos(angle) - cosLat * sinDec,
    },
    sunrise: SOLAR_NOON_HOUR - horizonAngle,
    sunset: SOLAR_NOON_HOUR + horizonAngle,
    daylight: smoothStep(-.115, .48, y),
    twilight: smoothStep(-.165, .005, y) * (1 - smoothStep(.055, .38, y)),
  };
}
