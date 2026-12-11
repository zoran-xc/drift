import * as THREE from 'three';
import { marineCloudTarget, type CloudForm } from './marine-weather.js';
import {
  getOceanCalendar, getOceanCloudTravel, getOceanEnvironment, getOceanSeasonMidpoint, getOceanSolar, getOceanTimeSec, getWindWaveHeading, mixSea, mixSky,
  sampleOceanWind, SEA_STATES, SKY_STATES, smoothStep, WAVE_PERIOD_SEC,
  type OceanSeason, type OceanWindVector, type SeaState, type SeaStateId, type SkyState, type SkyStateId,
} from '@drift/shared';

export interface OceanPreviewControls {
  sea: SeaStateId | 'auto' | number;
  sky: SkyStateId | 'auto' | number;
  hour: number | null;
  season?: OceanSeason | 'auto';
  playing: boolean;
  precipitation?: number | null;
  fog?: number | null;
  wind?: number | null;
  windHeading?: number | null;
  waveDirection?: number;
  waveSpeed?: number;
  hurricane?: number;
  currentSpeed?: number | null;
  currentDirection?: number;
  cloudForm?: CloudForm;
  cloudBase?: number;
  cloudDepth?: number;
  cloudMid?: number;
  cloudHigh?: number;
  sunHeading?: number;
  lightExposure?: number;
}

const DAY_HORIZON = new THREE.Color(0xa9d7eb);
const NIGHT_HORIZON = new THREE.Color(0x141e39);
const STORM_DARK = new THREE.Color(0x24333c);
const STORM_HORIZON = new THREE.Color(0x495e6c);
const SUNSET_HORIZON = new THREE.Color(0xeeb5a6);
const SUN_DAY = new THREE.Color(0xfff3dc);
const SUN_LOW = new THREE.Color(0xffb385);
const MOON_TINT = new THREE.Color(0xabc9ff);
const GROUND_DAY = new THREE.Color(0x345c67);
const GROUND_NIGHT = new THREE.Color(0x1a2540);
const CLOUD_LIGHT = new THREE.Color(0xc6d3e4);
const FILL_DAY = new THREE.Color(0x9bdcff);
const FILL_NIGHT = new THREE.Color(0x92a9e4);
const FILL_OVERCAST = new THREE.Color(0xb5c8dc);
const MIST_DAY = new THREE.Color(0xb0c0c5);
const MIST_NIGHT = new THREE.Color(0x29364d);
const MENU_HOUR = 15.4;
const wrapCloud = (value: number): number => value - Math.floor(value);

export class OceanAtmosphere {
  public readonly sunDirection = new THREE.Vector3();
  public readonly moonDirection = new THREE.Vector3();
  public readonly lightDirection = new THREE.Vector3();
  public readonly sunColor = new THREE.Color();
  public readonly horizonColor = new THREE.Color();
  public readonly fogColor = new THREE.Color();
  public seaFog = 0;
  public readonly groundColor = new THREE.Color();
  public readonly fillColor = new THREE.Color();
  public readonly cloudDrift = new THREE.Vector4();
  public readonly highCloudDrift = new THREE.Vector2();
  public readonly cloudWind = new THREE.Vector2(1.42, 0.67);
  public readonly cloudTravel = new THREE.Vector2();
  public readonly surfaceWind = new THREE.Vector2();
  public readonly windRippleDirection = new THREE.Vector2(1, 0);
  public surfaceWindSpeed = 0;
  public windWaveDirection = 0;
  public precipitation = 0;
  public waveDirection = 0;
  public readonly previewCurrent = new THREE.Vector2();
  public readonly cloudBands = new THREE.Vector3(1, 1, 1);
  public readonly cloudAltitudes = new THREE.Vector4(1, 1, 1, 1);
  public readonly cloudStructure = new THREE.Vector2();
  public readonly cloudFront = new THREE.Vector4();
  public cloudLight = 1;
  public stormCeiling = 0;
  public hurricane = 0;
  public shadowStrength = 0;
  public weatherTime = 0;
  public sea: SeaState = SEA_STATES[1];
  public sky: SkyState = SKY_STATES[1];
  public daylight = 1;
  public twilight = 0;
  public get environmentIntensity(): number {
    return (.28 + .64 * this.daylight) * (1 - .45 * this.sky.storm);
  }
  public keyIntensity = 1.9;
  public fillIntensity = 0.4;
  public hemiIntensity = 1.15;
  public airFogDensity = 0.0048;
  public fogDensity = 0.0048;
  public reflectionStrength = 1;
  public hour = MENU_HOUR;
  public waveTime = 0;
  public spectralTime = 0;

  public seed = 0;
  public preview: OceanPreviewControls | null = null;
  private previewTime = 0;
  private previewWaveTime = 0;
  private previewHour = MENU_HOUR;
  private windSeed = 0;
  private windTime = 0;
  private windStorm = 0;
  private rainBase = 1;
  private rainDepth = 1;
  private initialized = false;

  public resetTransition(): void {
    this.initialized = false;
  }

  public getSurfaceWindAt(x: number, z: number): OceanWindVector {
    const { surface } = sampleOceanWind(this.windSeed, x, z, this.windTime, this.windStorm);
    const speed = this.preview?.wind ?? surface.speed;
    const heading = this.preview?.windHeading != null ? THREE.MathUtils.degToRad(this.preview.windHeading) : surface.heading;
    return { x: Math.cos(heading) * speed, z: Math.sin(heading) * speed, speed, heading };
  }

  public update(dt: number, elapsed: number, room: boolean, worldTimeMs = Date.now(), savedTimeMs: number | null = null,
    eyeX = 0, eyeZ = 0, dayOffsetSec = 0, seasonEpochSec?: number): void {
    const p = this.preview;
    if (p?.playing) {
      this.previewTime += dt;
      this.previewWaveTime += dt * (p.waveSpeed ?? 1);
    }
    const saved = !room && savedTimeMs !== null && !p;
    const world = room || saved;
    const time = world ? getOceanTimeSec(saved ? savedTimeMs : worldTimeMs) : elapsed;
    const autoTime = p ? this.previewTime + 25 : time;
    const environmentSeed = world && !p ? this.seed : 0;
    const env = getOceanEnvironment(autoTime, world ? this.seed : 0, dayOffsetSec);
    const seaBlend = typeof p?.sea === 'number' ? THREE.MathUtils.clamp(p.sea, 0, SEA_STATES.length - 1) : null;
    const skyBlend = typeof p?.sky === 'number' ? THREE.MathUtils.clamp(p.sky, 0, SKY_STATES.length - 1) : null;
    const sea = seaBlend !== null ? mixSea(SEA_STATES[Math.floor(seaBlend)]!, SEA_STATES[Math.ceil(seaBlend)]!, seaBlend % 1)
      : p && p.sea !== 'auto' ? SEA_STATES.find((v) => v.id === p.sea) ?? env.sea
      : world || p ? env.sea : SEA_STATES[1];
    const sky = skyBlend !== null ? mixSky(SKY_STATES[Math.floor(skyBlend)]!, SKY_STATES[Math.ceil(skyBlend)]!, skyBlend % 1)
      : p && p.sky !== 'auto' ? SKY_STATES.find((v) => v.id === p.sky) ?? env.sky
      : world || p ? env.sky : SKY_STATES[1];
    const ease = this.initialized && p?.playing !== false ? 1 - Math.exp(-2.5 * dt) : 1;
    this.initialized = true;
    this.sea = mixSea(this.sea, sea, ease);
    const naturalWeather = (world && !p) || (p?.sky === 'auto' && p.precipitation == null);
    const autoRain = naturalWeather ? env.weather.precipitation
      : smoothStep(.14, .84, (sky.storm * .86 + sky.cloudCover * .14) * .88);
    const approach = naturalWeather ? env.weather.approach : 0;
    const strength = smoothStep(0, .19, approach) * (1 - smoothStep(.70, 1, approach));
    this.cloudFront.set(Math.cos(env.weather.heading), Math.sin(env.weather.heading),
      THREE.MathUtils.lerp(3.8, -.8, approach), strength);
    const rain = p?.precipitation == null || !Number.isFinite(p.precipitation)
      ? autoRain : THREE.MathUtils.clamp(p.precipitation, 0, 1);
    const cloud = marineCloudTarget(sky, rain, p?.cloudForm ?? 'auto');
    this.sky = mixSky(this.sky, cloud.sky, ease);
    this.stormCeiling = THREE.MathUtils.lerp(this.stormCeiling, cloud.ceiling, ease);
    this.hurricane = THREE.MathUtils.lerp(this.hurricane, p?.hurricane ?? 0, ease);
    this.cloudStructure.x = THREE.MathUtils.lerp(this.cloudStructure.x, cloud.sheet, ease);
    this.cloudStructure.y = THREE.MathUtils.lerp(this.cloudStructure.y, cloud.tower, ease);
    const wet = smoothStep(0, .22, rain);
    const bands = this.cloudBands;
    const automaticClouds = !p?.cloudForm || p.cloudForm === 'auto';
    const mid = automaticClouds ? smoothStep(.51, .85, cloud.sky.cloudLayers) : cloud.layers[1];
    const high = automaticClouds ? .30 + .70 * smoothStep(.58, .88, cloud.sky.cloudLayers) : cloud.layers[2];
    bands.x = THREE.MathUtils.lerp(bands.x, Math.max(cloud.layers[0], wet), ease);
    bands.y = THREE.MathUtils.lerp(bands.y, Math.max(mid, wet * .72), ease);
    bands.z = THREE.MathUtils.lerp(bands.z, high, ease);
    this.rainBase = THREE.MathUtils.lerp(this.rainBase, cloud.loweredBase, ease);
    this.rainDepth = THREE.MathUtils.lerp(this.rainDepth, cloud.deepening, ease);
    this.cloudAltitudes.set(
      (p?.cloudBase ?? 1) * this.rainBase,
      (p?.cloudDepth ?? 1) * this.rainDepth,
      (p?.cloudMid ?? 1) * (1 - .25 * (1 - this.rainBase)),
      p?.cloudHigh ?? 1,
    );
    this.cloudLight = p?.lightExposure ?? 1;
    this.waveDirection = THREE.MathUtils.degToRad(p?.waveDirection ?? 0);
    const currentAngle = THREE.MathUtils.degToRad(p?.currentDirection ?? 0);
    const current = p?.currentSpeed ?? 0;
    this.previewCurrent.set(Math.cos(currentAngle) * current, Math.sin(currentAngle) * current);
    this.spectralTime = p ? this.previewWaveTime + 2.2 : time + (saved ? elapsed : 0);
    this.waveTime = this.spectralTime % WAVE_PERIOD_SEC;
    if (p) this.previewHour = p.hour ?? (this.previewHour + (p.playing ? dt * 0.2 : 0)) % 24;
    this.hour = p ? this.previewHour : world ? env.day * 24 : MENU_HOUR;
    const yearDay = p?.season && p.season !== 'auto' ? getOceanSeasonMidpoint(p.season)
      : world && seasonEpochSec !== undefined ? getOceanCalendar(time, seasonEpochSec).yearDay : undefined;
    const solar = getOceanSolar(this.hour, yearDay);
    this.sunDirection.set(solar.direction.x, solar.direction.y, solar.direction.z);
    const heading = THREE.MathUtils.degToRad(p?.sunHeading ?? 0);
    if (heading) {
      this.sunDirection.set(
        this.sunDirection.x * Math.cos(heading) - this.sunDirection.z * Math.sin(heading),
        this.sunDirection.y,
        this.sunDirection.x * Math.sin(heading) + this.sunDirection.z * Math.cos(heading),
      );
    }
    this.moonDirection.copy(this.sunDirection).negate();
    this.daylight = solar.daylight;
    this.twilight = solar.twilight;
    const storm = this.sky.storm;
    const cover = this.sky.cloudCover;
    this.weatherTime = p ? this.previewTime + 2.2 : saved ? time : this.spectralTime;
    this.windSeed = world ? this.seed : 0;
    this.windTime = autoTime;
    this.windStorm = Math.max(storm, rain * .68);
    const wind = this.getSurfaceWindAt(eyeX, eyeZ);
    this.surfaceWind.set(wind.x, wind.z);
    this.surfaceWindSpeed = wind.speed;
    // Base long swell and gameplay surface stay independent of local wind.
    // The procedural short-wave phase advances opposite its wavevector.
    const baseTravel = .44 + Math.PI + this.waveDirection;
    const rippleHeading = getWindWaveHeading(baseTravel, wind.heading, wind.speed);
    this.windWaveDirection = this.waveDirection + rippleHeading - baseTravel;
    this.windRippleDirection.set(Math.cos(rippleHeading), Math.sin(rippleHeading));
    const cloudAnchorX = 0, cloudAnchorZ = 0;
    const { aloft } = sampleOceanWind(this.windSeed, cloudAnchorX, cloudAnchorZ, autoTime);
    const travel = getOceanCloudTravel(this.windSeed, cloudAnchorX, cloudAnchorZ, autoTime);
    this.cloudWind.set(aloft.x, aloft.z);
    this.cloudTravel.set(travel.x, travel.z);
    // Upper advection is integrated independently of surface gusts. Wrapping
    // before uploading keeps the texture phase stable over long world sessions.
    const sx = wrapCloud(environmentSeed * .61803398875 + .13);
    const sz = wrapCloud(environmentSeed * .41421356237 + .42);
    this.cloudDrift.set(
      wrapCloud(sx - travel.x * .00082),
      wrapCloud(sz - travel.z * .00082),
      wrapCloud(sz - (travel.x * .88 + travel.z * .36) * .0011),
      wrapCloud(sx - (travel.z * .88 - travel.x * .36) * .0011),
    );
    this.highCloudDrift.set(
      wrapCloud(sx + sz - (travel.x * .56 + travel.z * .68) * .00148),
      wrapCloud(sz - sx - (travel.z * .56 - travel.x * .68) * .00148),
    );
    // The visible column stays dry until enough cloud has formed overhead.
    const ready = smoothStep(.48, .82, this.sky.cloudCover);
    this.precipitation = THREE.MathUtils.lerp(this.precipitation, rain * ready, ease);
    // Thin dawn mist, instead of a repeating heavy fog pulse every few minutes.
    const dawn = smoothStep(solar.sunrise - 1.5, solar.sunrise - .3, this.hour)
      * (1 - smoothStep(solar.sunrise + .2, solar.sunrise + 2, this.hour));
    const backgroundMist = world || p ? dawn * (.13 + .20 * env.weather.clouds) : 0;
    const rainMist = smoothStep(.37, .94, this.precipitation) * .94;
    const autoFog = Math.max(backgroundMist, rainMist);
    const fog = p?.fog == null || !Number.isFinite(p.fog) ? autoFog : THREE.MathUtils.clamp(p.fog, 0, 1);
    this.seaFog = THREE.MathUtils.lerp(this.seaFog, fog, ease);
    this.horizonColor.copy(NIGHT_HORIZON).lerp(DAY_HORIZON, this.daylight)
      .lerp(SUNSET_HORIZON, this.twilight * .19)
      .lerp(STORM_HORIZON, storm * (0.10 + this.daylight * 0.85))
      .lerp(STORM_DARK, this.stormCeiling * .82);
    this.fogColor.copy(MIST_NIGHT).lerp(MIST_DAY, this.daylight)
      .lerp(this.horizonColor, Math.max(1 - .76 * this.seaFog, this.stormCeiling * .91));
    this.groundColor.copy(GROUND_NIGHT).lerp(GROUND_DAY, this.daylight);
    const overcast = smoothStep(0.3, 0.94, Math.max(storm, cover * 0.74));
    this.sunColor.copy(MOON_TINT).lerp(SUN_DAY, this.daylight)
      .lerp(SUN_LOW, this.twilight * .85).lerp(CLOUD_LIGHT, overcast * this.daylight * 0.82);
    this.fillColor.copy(FILL_NIGHT).lerp(FILL_DAY, this.daylight)
      .lerp(FILL_OVERCAST, overcast * this.daylight);
    if (this.sunDirection.y > 0) this.lightDirection.copy(this.sunDirection);
    else this.lightDirection.copy(this.moonDirection);
    this.lightDirection.y = Math.max(0.12, this.lightDirection.y);
    this.lightDirection.normalize();
    const horizonFade = smoothStep(0, 0.20, Math.abs(this.sunDirection.y));
    // Direct contrast recedes behind cloud while the sky itself becomes the broad fill.
    this.keyIntensity = (0.13 + 1.96 * this.daylight) * (1 - overcast * 0.79) * horizonFade * this.cloudLight;
    this.reflectionStrength = (0.44 + this.daylight * 0.56) * (1 - overcast * 0.89) * horizonFade * this.cloudLight;
    this.fillIntensity = 0.15 + 0.19 * this.daylight + 0.10 * overcast * this.daylight;
    this.hemiIntensity = 0.39 + (0.76 + 0.17 * overcast) * this.daylight;
    this.keyIntensity *= 1 - this.stormCeiling * .85;
    this.reflectionStrength *= 1 - this.stormCeiling * .74;
    this.fillIntensity *= 1 - this.stormCeiling * .50;
    this.hemiIntensity *= 1 - this.stormCeiling * .51;
    this.shadowStrength = horizonFade * (0.15 + this.daylight * 0.85)
      * smoothStep(0.02, 0.27, cover) * (1 - smoothStep(0.68, 0.99, cover)) * 0.48;
    this.airFogDensity = 0.0043 + 0.001 * (1 - this.daylight);
    this.fogDensity = this.airFogDensity + .060 * this.seaFog;
  }
}
