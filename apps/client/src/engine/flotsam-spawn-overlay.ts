import * as THREE from 'three';
import {
  createFlotsamSpawnRules, FLOTSAM_SPAWN_CONFIG, getFlotsamCellKey,
  type ConstructData, type FlotsamBody, type FlotsamObserver, type FlotsamPosition, type WorldDropData,
} from '@drift/shared';

export interface FlotsamSpawnPreview {
  enabled: boolean;
  flight: boolean;
  radius: number;
}

const MAP_SIZE = 168;
const PIXEL = 4;
const NEAR: readonly number[] = [250, 169, 18, 132];
const CANDIDATE: readonly number[] = [26, 195, 89, 114];

export const FLOTSAM_SPAWN_TINT = /* glsl */ `
uniform sampler2D uFlotsamSpawnMap;
uniform vec4 uFlotsamSpawnBounds;
vec3 tintFlotsamSpawnZone(vec3 base, vec2 worldXZ) {
  if (uFlotsamSpawnBounds.z <= 0.) return base;
  vec2 uv = (worldXZ - uFlotsamSpawnBounds.xy) * uFlotsamSpawnBounds.z;
  if (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) >= 1.) return base;
  vec4 tint = texture2D(uFlotsamSpawnMap, uv);
  vec2 local = fract(worldXZ / uFlotsamSpawnBounds.w);
  float edge = smoothstep(.003, .012, min(min(local.x, local.y), 1. - max(local.x, local.y)));
  return mix(base, tint.rgb, tint.a * mix(.69, 1., edge));
}
`;

/** Texture is sampled by the real wave surfaces, so the tints do not draw over the raft or objects. */
export class FlotsamSpawnOverlay {
  private readonly pixels = new Uint8Array(MAP_SIZE * MAP_SIZE * PIXEL);
  private readonly texture = new THREE.DataTexture(this.pixels, MAP_SIZE, MAP_SIZE);
  private readonly bounds = new THREE.Vector4(0, 0, 0, FLOTSAM_SPAWN_CONFIG.cellSize);
  private readonly angle = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly position = new THREE.Vector3();
  private readonly uniforms = {
    uFlotsamSpawnMap: { value: this.texture },
    uFlotsamSpawnBounds: { value: this.bounds },
  };
  private lastUpdate = -Infinity;
  private readonly cells = new Map<string, FlotsamPosition[]>();

  public constructor() {
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.needsUpdate = true;
  }

  public bind(material: THREE.ShaderMaterial): void {
    Object.assign(material.uniforms, this.uniforms);
  }

  public hide(): void {
    this.bounds.z = 0;
    this.lastUpdate = -Infinity;
  }

  public update(nowMs: number, radius: number, camera: THREE.PerspectiveCamera,
    ships: readonly ConstructData[], players: readonly FlotsamObserver[], bodies: readonly FlotsamBody[],
    drops: readonly WorldDropData[] = []): void {
    if (nowMs - this.lastUpdate < 120) return;
    this.lastUpdate = nowMs;
    camera.getWorldPosition(this.position);
    this.angle.setFromQuaternion(camera.quaternion);
    const observer: FlotsamObserver = {
      x: this.position.x, y: this.position.y, z: this.position.z, yaw: this.angle.y, pitch: this.angle.x,
      eyeHeight: 0, fov: camera.getEffectiveFOV(), aspect: camera.aspect,
    };
    const rules = createFlotsamSpawnRules({ ships, observers: [...players, observer], radius });
    const tile = Math.max(1.5, radius * 2.4 / MAP_SIZE);
    // Snap the map to the world grid, so stepping around does not swim the edges.
    const x0 = Math.floor(this.position.x / tile) * tile - tile * MAP_SIZE / 2;
    const z0 = Math.floor(this.position.z / tile) * tile - tile * MAP_SIZE / 2;
    this.cells.clear();
    let live = 0;
    const countAt = (body: { x: number; z: number }) => {
      live++;
      const key = getFlotsamCellKey(body);
      const bucket = this.cells.get(key);
      if (bucket) bucket.push(body);
      else this.cells.set(key, [body]);
    };
    for (const body of bodies) if (body.active) countAt(body);
    for (const body of drops) if (body.phase === 'floating') countAt(body);
    const roomFull = live >= FLOTSAM_SPAWN_CONFIG.roomCap;
    const point = { x: x0, z: z0 };
    for (let z = 0; z < MAP_SIZE; z++) {
      point.z = z0 + (z + .5) * tile;
      for (let x = 0; x < MAP_SIZE; x++) {
        point.x = x0 + (x + .5) * tile;
        const offset = (z * MAP_SIZE + x) * PIXEL;
        const zone = rules.zone(point);
        if (zone === 'outside') {
          this.pixels[offset + 3] = 0;
          continue;
        }
        this.pixels.set(zone === 'candidate' && !roomFull && !this.isCrowded(point) ? CANDIDATE : NEAR, offset);
      }
    }
    this.bounds.set(x0, z0, 1 / (tile * MAP_SIZE), FLOTSAM_SPAWN_CONFIG.cellSize);
    this.texture.needsUpdate = true;
  }

  private isCrowded(point: FlotsamPosition): boolean {
    if (!this.cells.size) return false;
    const { cellSize, cellCap, minSpawnSpacing: spacing } = FLOTSAM_SPAWN_CONFIG;
    if ((this.cells.get(getFlotsamCellKey(point))?.length ?? 0) >= cellCap) return true;
    const lastX = Math.floor((point.x + spacing) / cellSize);
    const lastZ = Math.floor((point.z + spacing) / cellSize);
    for (let z = Math.floor((point.z - spacing) / cellSize); z <= lastZ; z++) {
      for (let x = Math.floor((point.x - spacing) / cellSize); x <= lastX; x++) {
        const rows = this.cells.get(`${x},${z}`);
        if (rows?.some(body => (body.x - point.x) ** 2 + (body.z - point.z) ** 2 < spacing ** 2)) return true;
      }
    }
    return false;
  }

  public dispose(): void { this.texture.dispose(); }
}
