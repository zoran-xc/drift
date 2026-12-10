import * as THREE from 'three';
import { FLOTSAM_SPAWN_CONFIG, GAME_CONFIG, type GraphicsQuality } from '@drift/shared';
import { hurricaneSwellPhase } from './hurricane-swell.js';
import { createCloudShadowUniforms } from './cloud-shadows.js';
import { OceanSpray } from './ocean-spray.js';
import { OCEAN_FRAGMENT_SHADER, OCEAN_VERTEX_SHADER } from './ocean-shaders.js';

const OCEAN_SIZE = 440;
const CENTER_STEP = 8;
const QUALITY_SEGMENTS: Record<GraphicsQuality, number> = {
  low: 48,
  medium: 104,
  high: 160,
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

/** Four independently tiled noise scales. Two mipmapped texture reads replace per-pixel hash octaves. */
function createSurfaceNoise(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const grid = [6, 18, 13, 35];
  const hash = (x: number, z: number, period: number, salt: number) => {
    const value = Math.sin((x % period) * 91.29 + (z % period) * 57.37 + salt * 22.91) * 47421.53;
    return value - Math.floor(value);
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    for (let c = 0; c < 4; c++) {
      const period = grid[c]!;
      const u = x * period / size, v = z * period / size;
      const x0 = Math.floor(u), z0 = Math.floor(v);
      const tx = smooth(u - x0), tz = smooth(v - z0);
      const a = THREE.MathUtils.lerp(hash(x0, z0, period, c), hash(x0 + 1, z0, period, c), tx);
      const b = THREE.MathUtils.lerp(hash(x0, z0 + 1, period, c), hash(x0 + 1, z0 + 1, period, c), tx);
      data[(z * size + x) * 4 + c] = Math.round(255 * THREE.MathUtils.lerp(a, b, tz));
    }
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export interface OceanRendererOptions {
  quality: GraphicsQuality;
  sunDirection: THREE.Vector3;
  fogColor: THREE.Color;
  fogDensity: number;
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
  private readonly surfaceNoise = createSurfaceNoise();

  public constructor(options: OceanRendererOptions) {
    this.quality = options.quality;
    this.uniforms = {
      ...createCloudShadowUniforms(),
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
      uRippleDetail: { value: options.quality === 'low' ? 0 : 1 },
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
    this.uniforms.uRippleDetail.value = quality === 'low' ? 0 : 1;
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
