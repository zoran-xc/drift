import * as THREE from 'three';
import { FLOTSAM_SPAWN_CONFIG, GAME_CONFIG, type GraphicsQuality } from '@drift/shared';
import { hurricaneSwellPhase } from './hurricane-swell.js';
import { OceanSpray } from './ocean-spray.js';
import { OCEAN_FRAGMENT_SHADER, OCEAN_VERTEX_SHADER } from './ocean-shaders.js';

const OCEAN_SIZE = 440;
const CENTER_STEP = 8;
const QUALITY_SEGMENTS = {
  low: 88,
  medium: 112,
  high: 160,
  ultra: 184,
};

function createGeometry(quality: GraphicsQuality): THREE.PlaneGeometry {
  const segments = QUALITY_SEGMENTS[quality];
  const geometry = new THREE.PlaneGeometry(OCEAN_SIZE, OCEAN_SIZE, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  // Spend vertices near the player. Beyond the horizon fog a coarse mesh is enough.
  const positions = geometry.attributes['position'];
  if (positions) {
    const half = OCEAN_SIZE * 0.5;
    const redistribute = (coordinate: number): number => {
      const at = coordinate * (0.27 + 0.73 * Math.pow(Math.abs(coordinate / half), 1.65));
      const far = FLOTSAM_SPAWN_CONFIG.previewMaxRadius + 24;
      return Math.sign(at) * (Math.abs(at) + Math.max(0, Math.abs(at) - 135) * (far - half) / (half - 135));
    };
    for (let index = 0; index < positions.count; index += 1) {
      positions.setX(index, redistribute(positions.getX(index)));
      positions.setZ(index, redistribute(positions.getZ(index)));
    }
  }
  return geometry;
}

function gradientNoise(period: number, salt: number) {
  const directions = Array.from({ length: period * period }, (_, index) => {
    const hash = Math.sin((index % period) * 91.29 + Math.floor(index / period) * 57.37 + salt * 22.91) * 47421.53;
    const angle = (hash - Math.floor(hash)) * 2 * Math.PI;
    return [Math.cos(angle), Math.sin(angle)] as const;
  });
  const at = (x: number, z: number) => directions[(z % period) * period + x % period]!;
  const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
  const slope = (t: number) => 30 * t * t * (1 - t) * (1 - t);
  const lerp = THREE.MathUtils.lerp;
  return (u: number, v: number) => {
    const x = Math.floor(u * period), z = Math.floor(v * period);
    const dx = u * period - x, dz = v * period - z;
    const a = at(x, z), b = at(x + 1, z), c = at(x, z + 1), d = at(x + 1, z + 1);
    const av = a[0] * dx + a[1] * dz, bv = b[0] * (dx - 1) + b[1] * dz;
    const cv = c[0] * dx + c[1] * (dz - 1), dv = d[0] * (dx - 1) + d[1] * (dz - 1);
    const tx = ease(dx), tz = ease(dz), sx = slope(dx), sz = slope(dz);
    const lo = lerp(av, bv, tx), hi = lerp(cv, dv, tx);
    return [lerp(lo, hi, tz),
      lerp(lerp(a[0], b[0], tx) + sx * (bv - av), lerp(c[0], d[0], tx) + sx * (dv - cv), tz),
      lerp(lerp(a[1], b[1], tx), lerp(c[1], d[1], tx), tz) + sz * (hi - lo)] as const;
  };
}

/** Tileable Perlin slopes (RG), broad color patches (B) and fine foam breakup (A). */
function createSurfaceNoise(maxAnisotropy: number): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const ripples = gradientNoise(13, 1), patches = gradientNoise(5, 2), foam = gradientNoise(37, 3);
  const encode = (value: number) => Math.round(255 * THREE.MathUtils.clamp(.5 + value, 0, 1));
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const u = (x + .5) / size, v = (z + .5) / size;
    const [, dx, dz] = ripples(u, v);
    const i = (z * size + x) * 4;
    data[i] = encode(-.34 * dx);
    data[i + 1] = encode(-.34 * dz);
    data[i + 2] = encode(.78 * patches(u, v)[0]);
    data[i + 3] = encode(.78 * foam(u, v)[0]);
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = Math.min(4, maxAnisotropy);
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export interface OceanRendererOptions {
  quality: GraphicsQuality;
  sunDirection: THREE.Vector3;
  fogColor: THREE.Color;
  fogDensity: number;
  maxAnisotropy: number;
}

export interface OceanVisualState {
  waveScale: number;
  chop: number;
  foam: number;
}

export interface OceanVisualLight {
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  skyColor: THREE.Color;
  night: number;
  lightStrength?: number;
  storm?: number;
}

export class OceanRenderer {
  public readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private quality: GraphicsQuality;
  private readonly uniforms;
  private readonly spray: OceanSpray;
  private foamEpoch: number | undefined;
  private readonly surfaceNoise: THREE.DataTexture;

  public constructor(options: OceanRendererOptions) {
    this.quality = options.quality;
    this.surfaceNoise = createSurfaceNoise(options.maxAnisotropy);
    this.uniforms = {
      uTime: { value: 0 },
      uFoamClock: { value: 0 },
      uWaveRotation: { value: new THREE.Vector2(1, 0) },
      uCrossCurrent: { value: new THREE.Vector2() },
      uSurfaceNoise: { value: this.surfaceNoise },
      uSeaLevel: { value: GAME_CONFIG.SEA_LEVEL },
      uWaveScale: { value: 1 },
      uHurricane: { value: 0 },
      uStormSwell: { value: new THREE.Vector4(1, 0, 0, 0) },
      uStormRaft: { value: new THREE.Vector2() },
      uChop: { value: 0.32 },
      uFoam: { value: 0.20 },
      uNight: { value: 0 },
      uStorm: { value: 0 },
      uLightStrength: { value: 1 },
      uSunDirection: { value: options.sunDirection.clone().normalize() },
      uSunColor: { value: new THREE.Color(0xffeed7) },
      uSkyReflectionColor: { value: new THREE.Color(0xa4d8e7) },
      uFogColor: { value: options.fogColor.clone() },
      uFogDensity: { value: options.fogDensity },
      uSeaFog: { value: 0 },
      uShallowColor: { value: new THREE.Color(0x257f89) },
      uDeepColor: { value: new THREE.Color(0x082c40) },
    };

    const material = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERTEX_SHADER,
      fragmentShader: OCEAN_FRAGMENT_SHADER,
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      depthWrite: true,
    });

    this.mesh = new THREE.Mesh(createGeometry(this.quality), material);
    this.mesh.name = 'drift-ocean';
    this.mesh.frustumCulled = false;
    this.spray = new OceanSpray(OCEAN_VERTEX_SHADER, this.uniforms, 2);
    this.mesh.add(this.spray);
  }

  public update(elapsedSec: number, foamTime = elapsedSec): void {
    this.uniforms.uTime.value = elapsedSec;
    this.foamEpoch ??= Math.floor(foamTime / 4096) * 4096;
    this.uniforms.uFoamClock.value = foamTime - this.foamEpoch;
    this.spray.update(this.uniforms.uChop.value, this.uniforms.uNight.value);
  }

  public setWaveDirection(radians: number): void {
    this.uniforms.uWaveRotation.value.set(Math.cos(radians), Math.sin(radians));
  }

  public setHurricaneSwell(amount: number, time: number, direction: number, raftX: number, raftZ: number): void {
    this.uniforms.uHurricane.value = THREE.MathUtils.clamp(amount, 0, 1);
    this.uniforms.uStormRaft.value.set(raftX, raftZ);
    if (amount <= .001) return;
    this.uniforms.uStormSwell.value.set(Math.cos(direction), Math.sin(direction), ...hurricaneSwellPhase(time));
  }

  public setCurrent(x: number, z: number): void {
    this.uniforms.uCrossCurrent.value.set(x, z);
  }

  public setViewCenter(x: number, z: number): void {
    // Move the sampling grid, never the world-space wave phase.
    this.mesh.position.x = Math.round(x / CENTER_STEP) * CENTER_STEP;
    this.mesh.position.z = Math.round(z / CENTER_STEP) * CENTER_STEP;
  }

  public setQuality(quality: GraphicsQuality): void {
    if (this.quality === quality) return;
    this.quality = quality;
    const oldGeometry = this.mesh.geometry;
    this.mesh.geometry = createGeometry(quality);
    oldGeometry.dispose();
  }

  public setSeaState(state: OceanVisualState, light?: OceanVisualLight): void {
    this.uniforms.uWaveScale.value = Math.max(0, state.waveScale);
    this.uniforms.uChop.value = THREE.MathUtils.clamp(state.chop, 0, 1);
    this.uniforms.uFoam.value = THREE.MathUtils.clamp(state.foam, 0, 1);
    if (light) {
      this.setSunDirection(light.sunDirection);
      this.uniforms.uSunColor.value.copy(light.sunColor);
      this.uniforms.uSkyReflectionColor.value.copy(light.skyColor);
      this.uniforms.uLightStrength.value = light.lightStrength ?? 1;
      this.uniforms.uStorm.value = light.storm ?? 0;
      this.uniforms.uNight.value = THREE.MathUtils.clamp(light.night, 0, 1);
    }
  }

  public setSunDirection(direction: THREE.Vector3): void {
    this.uniforms.uSunDirection.value.copy(direction).normalize();
  }

  public setFog(color: THREE.Color, density: number, seaFog = 0): void {
    this.uniforms.uFogColor.value.copy(color);
    this.uniforms.uFogDensity.value = density;
    this.uniforms.uSeaFog.value = seaFog;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.spray.dispose();
    this.surfaceNoise.dispose();
  }
}
