export interface OceanCurrent {
  x: number;
  z: number;
}

/** Steady world-space surface flow in m/s. Weather and wave time do not drive it. */
export function sampleOceanCurrent(worldSeed: number, x: number, z: number): OceanCurrent {
  let hash = Math.imul(worldSeed ^ (worldSeed >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  const phase = ((hash ^ (hash >>> 16)) >>> 0) / 0x100000000 * Math.PI * 2;
  const heading = phase + 2.5 * Math.sin(x / 125 + z / 210 + phase)
    + 1.2 * Math.sin(z / 96 - x / 230 - phase);
  const speed = 0.52 + 0.24 * Math.sin(x / 130 - z / 174 + phase * 2)
    + 0.09 * Math.sin(z / 57 + x / 104 + phase);
  return { x: Math.cos(heading) * speed, z: Math.sin(heading) * speed };
}
