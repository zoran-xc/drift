import * as THREE from 'three';
import {
  getFlotsamPhysicalShape, RESOURCE_STACK_LIMIT, WATER_IMPACT_PROFILES, WORLD_GRAVITY_MPS2,
  floatsInSeawater, getFloatingCenterOffset, getSinkingBodyY, getTerrainHeight, getWorldDropBody, sampleOceanCurrent,
  solidWaterBody, type FlotsamKind, type MaterialWaterBody, type WaterImpactMaterial,
} from '@drift/shared';
import { createFlotsamModel } from './flotsam-models.js';
import { getPixelTexturePack } from './pixel-textures.js';
import { createResourceDropModel } from './resource-drop-model.js';

export type DemoResourceId = 'plank' | 'plastic' | 'palm_leaf';
export type OceanDemoDrop =
  | { kind: 'block'; material: WaterImpactMaterial }
  | { kind: 'debris'; variant: FlotsamKind }
  | { kind: 'resource'; itemId: DemoResourceId; count: number };

const LIFETIME = 60;
const MAX_DEMOS = 24;
const HEIGHT = 2.4;

type DemoVisual = { group: THREE.Object3D; halfHeight: number; dispose(): void };
type DemoBody = {
  model: DemoVisual; body: MaterialWaterBody; seed: number; floorY: number; yaw: number; weight: number;
  x: number; y: number; z: number; vy: number; age: number; water: number; hitAge: number;
  entryY: number; entrySpeed: number; floats: boolean;
};
type SampleWater = (x: number, z: number) => number;
type HitWater = (x: number, z: number, power: number, material: WaterImpactMaterial, speed: number, surface: number) => void;

function modelFor(drop: OceanDemoDrop, variant: number): { model: DemoVisual; body: MaterialWaterBody } | null {
  if (drop.kind === 'debris') {
    const model = createFlotsamModel(drop.variant, getPixelTexturePack().raftDeckWood, variant);
    return { model, body: getFlotsamPhysicalShape(drop.variant, variant).waterBody };
  }
  if (drop.kind === 'resource') {
    const count = Math.max(1, Math.min(RESOURCE_STACK_LIMIT, Math.floor(drop.count)));
    const model = createResourceDropModel(drop.itemId, count, variant);
    return model ? { model, body: getWorldDropBody(drop.itemId, count).waterBody } : null;
  }
  const profile = WATER_IMPACT_PROFILES[drop.material];
  const geometry = new THREE.BoxGeometry(.36, .32, .34);
  const material = new THREE.MeshStandardMaterial({ color: profile.color, roughness: profile.roughness,
    metalness: profile.metalness, flatShading: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return {
    model: { group: mesh, halfHeight: .16, dispose() { geometry.dispose(); material.dispose(); } },
    body: solidWaterBody(drop.material, .36 * .32 * .34),
  };
}

/** Independent local-only props: queued clicks never replace an earlier live drop. */
export class OceanDemoDrops {
  public readonly group = new THREE.Group();
  private readonly bodies: DemoBody[] = [];
  private next = 0;

  public constructor() { this.group.name = 'drift-ocean-preview-drops'; }

  public get count(): number { return this.bodies.length; }
  public get state(): 'falling' | 'impact' | 'idle' {
    return this.bodies.some(d => d.hitAge < 0) ? 'falling' : this.bodies.length ? 'impact' : 'idle';
  }

  public spawn(drop: OceanDemoDrop, seed: number, x: number, z: number, height: SampleWater): boolean {
    if (this.bodies.length >= MAX_DEMOS || ![x, z].every(Number.isFinite)) return false;
    const serial = this.next++;
    const result = modelFor(drop, serial);
    if (!result) return false;
    const { model, body } = result;
    const yaw = serial * 2.39996323;
    const radius = serial === 0 ? 0 : .38 + .24 * (serial % 6);
    x += Math.cos(yaw) * radius;
    z += Math.sin(yaw) * radius;
    const water = height(x, z);
    const y = water + HEIGHT + model.halfHeight;
    model.group.position.set(x, y, z);
    this.group.add(model.group);
    this.bodies.push({ model, body, seed, yaw, x, y, z, water,
      floorY: getTerrainHeight(seed, x, z) + model.halfHeight,
      weight: THREE.MathUtils.clamp(Math.sqrt(body.massKg / 4), .16, 1.45),
      vy: 0, age: 0, hitAge: -1, entryY: 0, entrySpeed: 0, floats: floatsInSeawater(body),
    });
    return true;
  }

  public update(dt: number, height: SampleWater, impact: HitWater): void {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const d = this.bodies[i]!;
      d.age += dt;
      if (d.age >= LIFETIME) {
        this.remove(i);
        continue;
      }
      const half = d.model.halfHeight;
      if (d.hitAge < 0) {
        const surface = height(d.x, d.z);
        const before = d.y - d.water - half;
        const oldVelocity = d.vy;
        const waterVelocity = dt > 0 ? (surface - d.water) / dt : 0;
        d.y += d.vy * dt - .5 * WORLD_GRAVITY_MPS2 * dt * dt;
        d.vy -= WORLD_GRAVITY_MPS2 * dt;
        const after = d.y - surface - half;
        if (after <= 0) {
          const fraction = THREE.MathUtils.clamp(before / Math.max(.001, before - after), 0, 1);
          const hitSurface = THREE.MathUtils.lerp(d.water, surface, fraction);
          const speed = Math.max(.2, waterVelocity - (oldVelocity - WORLD_GRAVITY_MPS2 * dt * fraction));
          d.hitAge = dt * (1 - fraction);
          d.entryY = hitSurface + half;
          d.entrySpeed = speed * .68;
          d.y = d.floats ? d.entryY : getSinkingBodyY(d.body, d.entryY, d.floorY, d.hitAge, d.entrySpeed);
          impact(d.x, d.z, d.weight, d.body.material, speed, hitSurface);
        }
        d.water = surface;
        d.model.group.rotation.set(d.age * 1.62, d.yaw + d.age * .8, d.age * .79);
      } else {
        d.hitAge += dt;
        if (d.floats) {
          const current = sampleOceanCurrent(d.seed, d.x, d.z);
          const gain = THREE.MathUtils.clamp(.60 + (1 - d.body.massKg / (d.body.volumeM3 * 1025)) * .48, .45, 1);
          const x = d.x + current.x * dt * gain, z = d.z + current.z * dt * gain;
          if (getTerrainHeight(d.seed, x, z) < height(x, z) - half) { d.x = x; d.z = z; }
          const rest = getFloatingCenterOffset(d.body, half);
          d.y = height(d.x, d.z) + rest + (half - rest) * Math.exp(-3.8 * d.hitAge) * Math.cos(7.5 * d.hitAge);
          const span = .21;
          const pitch = Math.atan2(height(d.x, d.z + span) - height(d.x, d.z - span), span * 2);
          const roll = Math.atan2(height(d.x + span, d.z) - height(d.x - span, d.z), span * 2);
          const angle = d.model.group.rotation;
          angle.set(THREE.MathUtils.damp(angle.x, pitch, 7, dt), d.yaw + .05 * d.hitAge,
            THREE.MathUtils.damp(angle.z, roll, 7, dt), 'YXZ');
        } else {
          d.y = getSinkingBodyY(d.body, d.entryY, d.floorY, d.hitAge, d.entrySpeed);
        }
      }
      d.model.group.position.set(d.x, d.y, d.z);
    }
  }

  private remove(i: number): void {
    const { model } = this.bodies.splice(i, 1)[0]!;
    model.group.removeFromParent();
    model.dispose();
  }

  public clear(): void {
    for (let i = this.bodies.length - 1; i >= 0; i--) this.remove(i);
    this.next = 0;
  }
}
