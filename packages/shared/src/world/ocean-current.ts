import { OCEAN_YEAR_DAYS } from './ocean-calendar.js';
import { DAY_LENGTH_SEC, smoothStep } from './ocean-weather.js';

export interface OceanCurrent {
  x: number;
  z: number;
}

/** Regional surface flow in m/s. Waves never steer the current. */
export function sampleOceanCurrent(worldSeed: number, x: number, z: number, seasonSec = 0): OceanCurrent {
  let hash = Math.imul(worldSeed ^ (worldSeed >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  const phase = ((hash ^ (hash >>> 16)) >>> 0) / 0x100000000 * Math.PI * 2;
  const season = seasonSec / (DAY_LENGTH_SEC * OCEAN_YEAR_DAYS) * Math.PI * 2;
  const region = smoothStep(2_000, 6_000, Math.hypot(x, z));
  const heading = phase + .20 * Math.sin(season) + region * (
    1.9 * Math.sin(x / 2600 + z / 3600) + 1.25 * Math.sin(z / 2100 - x / 4200));
  const speed = .70 + .045 * Math.sin(season) + region * .08 * Math.sin(x / 2300 - z / 3700 + phase);
  return { x: Math.cos(heading) * speed, z: Math.sin(heading) * speed };
}

export function sampleDebrisDrift(seed: number, x: number, z: number, seasonSec = 0): OceanCurrent {
  const current = sampleOceanCurrent(seed, x, z, seasonSec);
  return { x: current.x * .06, z: current.z * .06 };
}
