/** Real seconds per in-game day and a seeded sequence of marine fronts. */
export const DAY_LENGTH_SEC = 30 * 60;
const FRONT_SLOT_SEC = DAY_LENGTH_SEC * 1.5;
const SLOTS_PER_PERIOD = 4;

const wrap = (n: number, period: number) => ((n % period) + period) % period;

export function getOceanDay(timeSec: number, worldSeed = 0, dayOffsetSec = 0): number {
  return wrap(timeSec + Math.abs(worldSeed % 997) + dayOffsetSec, DAY_LENGTH_SEC) / DAY_LENGTH_SEC;
}

export function smoothStep(lo: number, hi: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

function roll(seed: number, slot: number, salt: number): number {
  let h = (seed | 0) ^ Math.imul(slot | 0, 0x27d4eb2d) ^ Math.imul(salt, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

export function getOceanWeather(timeSec: number, worldSeed = 0) {
  // Six-day windows force one front. Other opportunities are optional, so a
  // seed can give several sunny days without an endless run of identical weather.
  const clock = timeSec + Math.abs(worldSeed % (DAY_LENGTH_SEC * 5));
  const slot = Math.floor(clock / FRONT_SLOT_SEC);
  const local = clock - slot * FRONT_SLOT_SEC;
  const required = wrap(slot, SLOTS_PER_PERIOD) === 2;
  const hasFront = required || roll(worldSeed, slot, 1) < .42;
  const thunder = hasFront && roll(worldSeed, slot, 2) < .13;
  const start = DAY_LENGTH_SEC * (.16 + roll(worldSeed, slot, 3) * .19);
  const duration = DAY_LENGTH_SEC * (thunder
    ? .44 + roll(worldSeed, slot, 4) * .15
    : .44 + roll(worldSeed, slot, 4) * .52);
  const advance = 170 + roll(worldSeed, slot, 5) * 65;
  const heading = roll(worldSeed, slot, 6) * Math.PI * 2;
  const intensity = thunder ? .79 + roll(worldSeed, slot, 7) * .19 : .32 + roll(worldSeed, slot, 7) * .32;
  const age = local - start;
  const approach = hasFront && age > -advance && age < 0 ? (age + advance) / advance : 0;
  const wet = hasFront ? smoothStep(0, 85, age) * (1 - smoothStep(duration - 135, duration, age)) : 0;
  const clouds = hasFront ? smoothStep(-advance, 30, age)
    * (1 - smoothStep(duration - 45, duration + 125, age)) : 0;
  const swell = hasFront ? smoothStep(-35, 145, age) * (1 - smoothStep(duration - 55, duration + 175, age)) : 0;
  return {
    kind: hasFront && age >= 0 && age < duration ? (thunder ? 'storm' : 'rain') : 'clear',
    precipitation: intensity * wet, approach, heading, clouds, swell,
    thunder: thunder ? wet : 0,
    roughness: thunder ? 1 : .30 + intensity * .47,
  } as const;
}
