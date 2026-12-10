import { GAME_CONFIG } from '../config/game-config.js';
import type { WorldSnapshot } from '../types/world.js';
import { DAY_LENGTH_SEC, getOceanDay, getOceanWeather } from './ocean-weather.js';
export { DAY_LENGTH_SEC, getOceanDay, getOceanWeather, smoothStep } from './ocean-weather.js';
export { getOceanCloudTravel, getWindWaveHeading, sampleOceanWind, type OceanWindField, type OceanWindVector } from './ocean-wind.js';

export interface RaftWaveTransform {
  y: number;
  pitch: number;
  roll: number;
}

export const SEA_STATES = [
  { id: 'calm', waveScale: 0.16, chop: 0.06, foam: 0.02, maxTilt: 0.035 },
  { id: 'moderate', waveScale: 1.27, chop: 0.43, foam: 0.37, maxTilt: 0.10 },
  { id: 'rough', waveScale: 2.9, chop: 0.64, foam: 0.62, maxTilt: 0.19 },
  { id: 'extreme', waveScale: 6.1, chop: 0.96, foam: 0.94, maxTilt: 0.28 },
] as const;
export type SeaStateId = (typeof SEA_STATES)[number]['id'];
export interface SeaState {
  waveScale: number;
  chop: number;
  foam: number;
  maxTilt: number;
}

export const SKY_STATES = [
  { id: 'clear', cloudCover: 0.03, cloudLayers: 0.07, storm: 0 },
  { id: 'fair', cloudCover: 0.34, cloudLayers: 0.28, storm: 0.02 },
  { id: 'layered', cloudCover: 0.65, cloudLayers: 0.85, storm: 0.23 },
  { id: 'overcast', cloudCover: 0.96, cloudLayers: 1, storm: 0.92 },
] as const;
export type SkyStateId = (typeof SKY_STATES)[number]['id'];
export interface SkyState {
  cloudCover: number;
  cloudLayers: number;
  storm: number;
}

const OCEAN_EPOCH_MS = Date.UTC(2026, 0, 1);

export function getOceanTimeSec(worldTimeMs: number): number {
  return (worldTimeMs - OCEAN_EPOCH_MS) / 1000;
}

/** Legacy saves only have a daylight phase: map it to the prior cycle at save time. */
export function getSnapshotWorldTimeMs(snapshot: Pick<WorldSnapshot, 'dayTime' | 'worldSeed' | 'updatedAt' | 'worldTimeMs'>): number {
  if (typeof snapshot.worldTimeMs === 'number' && Number.isFinite(snapshot.worldTimeMs) && snapshot.worldTimeMs >= 0) {
    return snapshot.worldTimeMs;
  }
  const phase = Number.isFinite(snapshot.dayTime) ? Math.min(0.999999, Math.max(0, snapshot.dayTime)) : 0.25;
  // Snapshot noon is 0.25; the atmosphere uses local clock hours, where noon is 0.5.
  const target = ((phase + 0.25) % 1) * DAY_LENGTH_SEC - Math.abs(snapshot.worldSeed % 997);
  const saved = Math.max(OCEAN_EPOCH_MS, Number.isFinite(snapshot.updatedAt) ? snapshot.updatedAt : OCEAN_EPOCH_MS);
  const cycle = Math.floor((getOceanTimeSec(saved) - target) / DAY_LENGTH_SEC);
  return OCEAN_EPOCH_MS + (cycle * DAY_LENGTH_SEC + target) * 1000;
}
export const WAVE_PERIOD_SEC = 200 * Math.PI;

export function mixSea(a: SeaState, b: SeaState, t: number): SeaState {
  return {
    waveScale: a.waveScale + (b.waveScale - a.waveScale) * t,
    chop: a.chop + (b.chop - a.chop) * t,
    foam: a.foam + (b.foam - a.foam) * t,
    maxTilt: a.maxTilt + (b.maxTilt - a.maxTilt) * t,
  };
}

export function mixSky(a: SkyState, b: SkyState, t: number): SkyState {
  return {
    cloudCover: a.cloudCover + (b.cloudCover - a.cloudCover) * t,
    cloudLayers: a.cloudLayers + (b.cloudLayers - a.cloudLayers) * t,
    storm: a.storm + (b.storm - a.storm) * t,
  };
}

/** Upgrade daylight without changing the save clock used by drops, waves and cooldowns. */
export function getSnapshotDayOffsetSec(snapshot: Pick<WorldSnapshot, 'dayTime' | 'worldSeed' | 'worldTimeMs' | 'dayOffsetSec'>): number {
  if (typeof snapshot.dayOffsetSec === 'number' && Number.isFinite(snapshot.dayOffsetSec)) return snapshot.dayOffsetSec;
  if (typeof snapshot.worldTimeMs !== 'number' || !Number.isFinite(snapshot.worldTimeMs)) return 0;
  const savedPhase = ((snapshot.dayTime + .25) % 1 + 1) % 1;
  return (savedPhase - getOceanDay(getOceanTimeSec(snapshot.worldTimeMs), snapshot.worldSeed)) * DAY_LENGTH_SEC;
}

/** Anchor on the saved day's midnight, keeping its in-game hour and simulation clock. */
export function getSnapshotSeasonEpochSec(snapshot: Pick<WorldSnapshot, 'dayTime' | 'dayOffsetSec' | 'worldSeed' | 'updatedAt' | 'worldTimeMs' | 'seasonEpochSec'>): number {
  if (typeof snapshot.seasonEpochSec === 'number' && Number.isFinite(snapshot.seasonEpochSec)) return snapshot.seasonEpochSec;
  const sec = getOceanTimeSec(getSnapshotWorldTimeMs(snapshot));
  return sec - getOceanDay(sec, snapshot.worldSeed, getSnapshotDayOffsetSec(snapshot)) * DAY_LENGTH_SEC;
}

/** Deterministic environmental clock; room, replay and save sample the same forecast. */
export function getOceanEnvironment(timeSec: number, worldSeed = 0, dayOffsetSec = 0) {
  const weather = getOceanWeather(timeSec, worldSeed);
  const drySky = mixSky(SKY_STATES[0], SKY_STATES[1], .75);
  const wetSky = { cloudCover: .93 + weather.thunder * .06, cloudLayers: .92 + weather.thunder * .08,
    storm: .33 + weather.thunder * .61 };
  const baseSea = mixSea(SEA_STATES[0], SEA_STATES[1], .39);
  const nextSea = mixSea(SEA_STATES[1], SEA_STATES[3], weather.roughness * .69);
  return {
    sea: mixSea(baseSea, nextSea, weather.swell),
    sky: mixSky(drySky, wetSky, weather.clouds),
    day: getOceanDay(timeSec, worldSeed, dayOffsetSec),
    weather,
  };
}

/** Low-frequency gameplay surface only. Small crests, foam and capillary normals are render-only. */
export function getWaveHeight(x: number, z: number, timeSec: number, waveScale = 1): number {
  const w1 = Math.sin(x * 0.14 + timeSec * 1.05) * 0.22;
  const w2 = Math.cos(z * 0.11 - timeSec * 0.82) * 0.18;
  const w3 = Math.sin((x * 0.08 + z * 0.09) + timeSec * 1.45) * 0.09;
  const w4 = Math.cos((x * 0.21 - z * 0.17) + timeSec * 1.9) * 0.04;
  return GAME_CONFIG.SEA_LEVEL + (w1 + w2 + w3 + w4) * waveScale;
}

/** Sample five buoyancy points, yielding a rigid platform rather than per-vertex collision. */
export function getRaftWaveTransform(
  centerX: number,
  centerZ: number,
  timeSec: number,
  sampleSpan = 2.4,
  sea: SeaState = SEA_STATES[1],
  yaw = 0,
): RaftWaveTransform {
  const cos = Math.cos(yaw) * sampleSpan;
  const sin = Math.sin(yaw) * sampleSpan;
  const h = (dx: number, dz: number) =>
    getWaveHeight(centerX + dx, centerZ + dz, timeSec, sea.waveScale);
  const center = h(0, 0);
  const front = h(-sin, -cos);
  const back = h(sin, cos);
  const left = h(-cos, sin);
  const right = h(cos, -sin);
  const span = sampleSpan * 2;
  const tilt = (slope: number) => Math.max(-sea.maxTilt, Math.min(sea.maxTilt, Math.atan(slope)));
  return {
    y: (center * 2 + front + back + left + right) / 6,
    pitch: tilt((front - back) / span),
    roll: tilt((right - left) / span),
  };
}

/** Vertical world offset at a point on the same rigid, yawed platform used by the renderer. */
export function getRaftDeckOffset(
  x: number,
  z: number,
  originX: number,
  originZ: number,
  yaw: number,
  deckY: number,
  wave: RaftWaveTransform,
): number {
  const dx = x - originX;
  const dz = z - originZ;
  const localX = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const localZ = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  const normalX = -Math.sin(wave.roll);
  const normalY = Math.cos(wave.pitch) * Math.cos(wave.roll);
  const normalZ = Math.sin(wave.pitch) * Math.cos(wave.roll);
  return wave.y + (deckY - normalX * localX - normalZ * localZ) / normalY - deckY;
}
