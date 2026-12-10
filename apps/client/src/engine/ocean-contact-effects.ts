import * as THREE from 'three';
import {
  GAME_CONFIG, WATER_IMPACT_PROFILES, WORLD_GRAVITY_MPS2, floatsInSeawater, getFloatingCenterOffset, getItemWaterBody,
  getSinkingBodyY, getTerrainHeight, getWaveHeight, solidWaterBody,
  type GraphicsQuality, type MaterialWaterBody, type SeaState, type WaterImpactMaterial, type WorldDropData,
} from '@drift/shared';
import type { RaftRenderer } from './raft-renderer.js';
import { OceanContactLod } from './ocean-contact-lod.js';
import { OceanSplashCrowns } from './ocean-splash-crown.js';
import { CONTACT_FRAGMENT, CONTACT_VERTEX, DROPLET_FRAGMENT, DROPLET_VERTEX } from './ocean-contact-shaders.js';

type RaftContact = Pick<RaftRenderer, 'group' | 'getFloorTiles'>;
type SampleSurface = (x: number, z: number) => number;
const BUDGET = {
  low: { droplets: 45, crowns: 2, rings: 6, edges: 12, flotsam: 5, burst: 12, range: 25 },
  medium: { droplets: 100, crowns: 4, rings: 12, edges: 24, flotsam: 10, burst: 22, range: 39 },
  high: { droplets: 180, crowns: 6, rings: 20, edges: 38, flotsam: 16, burst: 36, range: 52 },
} as const;
const PARTICLE_COUNT = BUDGET.high.droplets;
const RING_COUNT = BUDGET.high.rings;
const STAMP_COUNT = RING_COUNT + BUDGET.high.edges + BUDGET.high.flotsam;
const TILE = GAME_CONFIG.BLOCK_SIZE;
const DEMO_HALF_HEIGHT = .16;
const EDGE_FOAM_SECONDS = 0.62;
const UP = new THREE.Vector3(0, 1, 0);
const EDGE_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
type Droplet = { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; size: number; ttl: number; seed: number };
type Ring = { x: number; z: number; age: number; strength: number; seed: number; spread: number };
type Edge = {
  x: number; y: number; z: number; yaw: number; phase: number; cooldown: number;
  distance: number; immersion: number; foamAge: number; foamPower: number; armed: boolean;
};
type Drop = { x: number; z: number; height: number; strength: number; material: WaterImpactMaterial };
type Demo = Drop & {
  body: MaterialWaterBody; floats: boolean; floorY: number; entryY: number; entrySpeed: number;
  y: number; vy: number; age: number; hitAge: number; water: number;
};

const fracHash = (i: number): number => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const clamp01 = (v: number): number => Math.max(0, Math.min(v, 1));

export class OceanContactEffects {
  public readonly group = new THREE.Group();
  public readonly splashGeometry = new THREE.Group();
  /** World X, Z, seconds since impact, strength. Negative age marks an inactive slot. */
  public readonly rippleSources: readonly THREE.Vector4[] =
    Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -1, 0));

  private quality: GraphicsQuality;
  private readonly particles: Droplet[] = Array.from({ length: PARTICLE_COUNT }, () =>
    ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: -1, size: 0, ttl: 0, seed: 0 }));
  private readonly rings: Ring[] = Array.from({ length: RING_COUNT }, () =>
    ({ x: 0, z: 0, age: -1, strength: 0, seed: 0, spread: 1 }));
  private readonly renderPosition = new Float32Array(PARTICLE_COUNT * 3);
  private readonly renderDrop = new Float32Array(PARTICLE_COUNT * 3);
  private readonly renderVelocity = new Float32Array(PARTICLE_COUNT * 3);
  private readonly crowns: OceanSplashCrowns;
  private readonly contactData = new Float32Array(STAMP_COUNT * 4);
  private readonly contactDetails = new Float32Array(STAMP_COUNT);
  private readonly effectView = new OceanContactLod();
  private readonly viewport = new THREE.Vector4();
  private viewCssHeight = 720;
  private readonly particleGeometry = new THREE.BufferGeometry();
  private readonly contactGeometry = new THREE.PlaneGeometry(2, 2);
  private readonly particleMaterial = new THREE.ShaderMaterial({
    uniforms: { uDaylight: { value: 1 }, uPixelScale: { value: 865 } },
    vertexShader: DROPLET_VERTEX, fragmentShader: DROPLET_FRAGMENT,
    transparent: true, depthWrite: false,
  });
  private readonly contactMaterial = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDaylight: { value: 1 }, uRingGain: { value: 0.80 } },
    vertexShader: CONTACT_VERTEX, fragmentShader: CONTACT_FRAGMENT,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  private readonly particlesMesh = new THREE.Points(this.particleGeometry, this.particleMaterial);
  private readonly stamps = new THREE.InstancedMesh(this.contactGeometry, this.contactMaterial, STAMP_COUNT);
  private readonly demoMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.32, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x9a6237, roughness: 0.90, flatShading: true }),
  );
  private readonly dryTint = new THREE.Color();
  private readonly wetTint = new THREE.Color();
  private readonly instance = new THREE.Object3D();
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly edges: Edge[] = [];
  private readonly trackedDrops = new Map<string, { raft: boolean; frame: number; waterImpactAt: number }>();
  private readonly pending: Drop[] = [];
  private demo: Demo | null = null;
  private pendingDemo: (Drop & { floorY: number }) | null = null;
  private customSurface: SampleSurface | undefined;
  private waveTime = 0;
  private waveScale = 1;
  private time = 0;
  private frame = 0;
  private pulse = 0;
  private layoutHash = 0;
  private raftRoot: THREE.Object3D | undefined;
  private impactCount = 0;
  private ringCursor = 0;
  private particleCursor = 0;
  private serial = 1;
  private stampCount = 0;
  private foamCount = 0;
  private raftFoamCount = 0;
  private dropletCount = 0;
  private ringCount = 0;

  public constructor(quality: GraphicsQuality) {
    this.quality = quality;
    this.crowns = new OceanSplashCrowns(BUDGET[quality].crowns);
    this.group.name = 'drift-ocean-contact';
    this.particleGeometry.setAttribute('position', new THREE.BufferAttribute(this.renderPosition, 3).setUsage(THREE.DynamicDrawUsage));
    this.particleGeometry.setAttribute('aDrop', new THREE.BufferAttribute(this.renderDrop, 3).setUsage(THREE.DynamicDrawUsage));
    this.particleGeometry.setAttribute('aVelocity', new THREE.BufferAttribute(this.renderVelocity, 3).setUsage(THREE.DynamicDrawUsage));
    this.particleGeometry.setDrawRange(0, 0);
    this.particlesMesh.frustumCulled = false;
    this.particlesMesh.renderOrder = 12;
    this.particlesMesh.onBeforeRender = (renderer) => {
      const viewportPixels = renderer.getCurrentViewport(this.viewport).w;
      this.particleMaterial.uniforms['uPixelScale']!.value =
        this.effectView.pixelsPerMeterAtUnitDepth * (viewportPixels / this.viewCssHeight);
    };
    this.contactGeometry.rotateX(-Math.PI / 2);
    this.contactGeometry.setAttribute('aContact', new THREE.InstancedBufferAttribute(this.contactData, 4).setUsage(THREE.DynamicDrawUsage));
    this.contactGeometry.setAttribute('aDetail', new THREE.InstancedBufferAttribute(this.contactDetails, 1).setUsage(THREE.DynamicDrawUsage));
    this.stamps.frustumCulled = false;
    this.stamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stamps.count = 0;
    this.stamps.renderOrder = 10;
    this.demoMesh.name = 'drift-ocean-preview-drop';
    this.demoMesh.visible = false;
    this.demoMesh.castShadow = true;
    this.splashGeometry.add(this.stamps, this.crowns.mesh, this.particlesMesh);
    this.group.add(this.splashGeometry, this.demoMesh);
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    const cap = BUDGET[quality];
    this.crowns.setCapacity(cap.crowns);
    for (let i = cap.droplets; i < this.particles.length; i += 1) this.particles[i]!.age = -1;
    for (let i = cap.rings; i < this.rings.length; i += 1) this.rings[i]!.age = -1;
  }

  public setRippleSurfaceMode(embedded: boolean): void {
    this.contactMaterial.uniforms['uRingGain']!.value = embedded ? 0.38 : 0.80;
  }

  public spawnDemoDrop(x: number, z: number, height = 2, strength = 1, material: WaterImpactMaterial = 'wood', worldSeed = 0): void {
    if (![x, z, height, strength].every(Number.isFinite)) return;
    this.pendingDemo = { x, z, height: Math.max(0.2, Math.min(6, height)), strength: Math.max(0.1, Math.min(2, strength)), material, floorY: getTerrainHeight(worldSeed, x, z) + DEMO_HALF_HEIGHT };
  }

  public clearDemoDrop(): void {
    this.pendingDemo = null;
    this.demo = null;
    this.demoMesh.visible = false;
  }

  public triggerImpact(x: number, z: number, strength = 1, material: WaterImpactMaterial = 'wood'): void {
    if (![x, z, strength].every(Number.isFinite) || this.pending.length >= 8) return;
    this.pending.push({ x, z, height: 0, strength: Math.max(0.08, Math.min(2, strength)), material });
  }

  public getStats(): { droplets: number; crowns: number; ripples: number; foam: number; raftFoam: number; impacts: number; demoActive: boolean; demo: 'falling' | 'impact' | 'idle' } {
    const demo = this.demo ? this.demo.hitAge < 0 ? 'falling' : 'impact' : 'idle';
    return { droplets: this.dropletCount, crowns: this.crowns.mesh.count, ripples: this.ringCount, foam: this.foamCount, raftFoam: this.raftFoamCount, impacts: this.impactCount, demoActive: demo !== 'idle', demo };
  }

  public update(
    dt: number, waveTime: number, sea: SeaState, camera: THREE.Camera, raft?: RaftContact,
    drops?: readonly WorldDropData[], daylight = 1, sampleSurface?: SampleSurface, flotsam?: THREE.Object3D, worldTimeMs = Date.now(),
    viewportHeightCssPx = typeof window === 'undefined' ? 720 : window.innerHeight,
  ): void {
    const step = Math.max(0, Math.min(dt, 0.1));
    const cap = BUDGET[this.quality];
    this.customSurface = sampleSurface;
    this.waveTime = waveTime;
    this.waveScale = sea.waveScale;
    this.time += step;
    this.pulse -= step;
    this.stampCount = 0;
    this.foamCount = 0;
    this.raftFoamCount = 0;
    this.frame += 1;
    camera.getWorldPosition(this.eye);
    this.viewCssHeight = Math.max(1, viewportHeightCssPx);
    this.effectView.update(camera, this.viewCssHeight, cap.range);
    this.contactMaterial.uniforms['uTime']!.value = this.time;
    this.contactMaterial.uniforms['uDaylight']!.value = daylight;
    this.particleMaterial.uniforms['uDaylight']!.value = daylight;
    this.trackDrops(drops, cap.range, worldTimeMs);
    this.updateDemo(step);
    this.updateRaft(step, sea, raft);
    this.updateFlotsam(step, sea, flotsam);
    this.pulse = this.pulse <= 0 ? 0.25 : this.pulse;
    for (const pending of this.pending) this.impact(pending.x, pending.z, pending.strength, pending.material);
    this.pending.length = 0;
    this.updateRings(step);
    this.crowns.update(step, daylight, this.effectView);
    this.updateParticles(step);
    this.stamps.count = this.stampCount;
    if (this.stampCount > 0) {
      this.stamps.instanceMatrix.needsUpdate = true;
      this.contactGeometry.getAttribute('aContact').needsUpdate = true;
      this.contactGeometry.getAttribute('aDetail').needsUpdate = true;
    }
  }

  private height(x: number, z: number): number {
    const h = this.customSurface?.(x, z);
    return h === undefined || !Number.isFinite(h) ? getWaveHeight(x, z, this.waveTime, this.waveScale) : h;
  }

  private distanceSq(x: number, z: number): number {
    return (x - this.eye.x) ** 2 + (z - this.eye.z) ** 2;
  }

  private trackDrops(drops: readonly WorldDropData[] | undefined, range: number, now: number): void {
    if (!drops) {
      this.trackedDrops.clear();
      return;
    }
    let accepted = 0;
    for (const d of drops) {
      const previous = this.trackedDrops.get(d.id);
      const impactAt = d.waterImpactAt ?? 0;
      const age = now - impactAt;
      const nearby = accepted < 4 && this.distanceSq(d.x, d.z) < range ** 2;
      if (d.phase) {
        if (nearby && impactAt > 0 && impactAt !== previous?.waterImpactAt &&
            age >= -500 && age <= 500) {
          this.impact(d.x, d.z, 0.68, getItemWaterBody(d.itemId).material, d.waterImpactSpeed ?? 0);
          accepted += 1;
        }
      } else if (nearby && !d.onRaft &&
          (previous?.raft || (!previous && now - d.createdAt >= -1000 && now - d.createdAt <= 2200))) {
        this.triggerImpact(d.x, d.z, 0.68, getItemWaterBody(d.itemId).material);
        accepted += 1;
      }
      if (previous) {
        previous.raft = d.onRaft;
        previous.frame = this.frame;
        previous.waterImpactAt = impactAt;
      } else this.trackedDrops.set(d.id, { raft: d.onRaft, frame: this.frame, waterImpactAt: impactAt });
    }
    for (const [id, entry] of this.trackedDrops) {
      if (entry.frame !== this.frame) this.trackedDrops.delete(id);
    }
  }

  private updateDemo(dt: number): void {
    if (this.pendingDemo) {
      const p = this.pendingDemo;
      const water = this.height(p.x, p.z);
      const body = solidWaterBody(p.material, .36 * .32 * .34);
      this.demo = { ...p, body, floats: floatsInSeawater(body), entryY: 0, entrySpeed: 0,
        y: water + p.height, water, vy: 0, age: 0, hitAge: -1 };
      this.pendingDemo = null;
      this.demoMesh.visible = true;
      const profile = WATER_IMPACT_PROFILES[p.material];
      this.dryTint.setHex(profile.color);
      this.wetTint.copy(this.dryTint).multiplyScalar(profile.wetTint);
      this.demoMesh.material.color.copy(this.dryTint);
      this.demoMesh.material.roughness = profile.roughness;
      this.demoMesh.material.metalness = profile.metalness;
    }
    const d = this.demo;
    if (!d) return;
    d.age += dt;
    const surface = this.height(d.x, d.z);
    if (d.hitAge < 0) {
      const before = d.y - d.water - DEMO_HALF_HEIGHT;
      const oldVelocity = d.vy;
      const waterVelocity = dt > 0 ? (surface - d.water) / dt : 0;
      d.y += d.vy * dt - 0.5 * WORLD_GRAVITY_MPS2 * dt * dt;
      d.vy -= WORLD_GRAVITY_MPS2 * dt;
      const after = d.y - surface - DEMO_HALF_HEIGHT;
      if (after <= 0) {
        const fraction = clamp01(before / Math.max(0.001, before - after));
        const hitSurface = THREE.MathUtils.lerp(d.water, surface, fraction);
        const speed = Math.max(0.2, waterVelocity - (oldVelocity - WORLD_GRAVITY_MPS2 * dt * fraction));
        d.hitAge = dt * (1 - fraction);
        d.entryY = hitSurface + DEMO_HALF_HEIGHT;
        d.entrySpeed = speed * 0.68;
        d.y = d.floats ? d.entryY : getSinkingBodyY(d.body, d.entryY, d.floorY, d.hitAge, d.entrySpeed);
        this.impact(d.x, d.z, d.strength, d.material, speed, hitSurface);
      }
      d.water = surface;
    } else {
      d.hitAge += dt;
      if (d.floats) {
        const rest = getFloatingCenterOffset(d.body, DEMO_HALF_HEIGHT);
        const settling = (DEMO_HALF_HEIGHT - rest) * Math.exp(-3.8 * d.hitAge) * Math.cos(7.5 * d.hitAge);
        d.y = surface + rest + settling;
      } else {
        d.y = getSinkingBodyY(d.body, d.entryY, d.floorY, d.hitAge, d.entrySpeed);
      }
      if (d.hitAge > (d.floats ? 2.8 : 8.0)) {
        this.demo = null;
        this.demoMesh.visible = false;
        return;
      }
    }
    if (d.hitAge >= 0) {
      const profile = WATER_IMPACT_PROFILES[d.material];
      const wetness = 1 - THREE.MathUtils.smoothstep(d.hitAge, profile.wetSeconds * 0.28, profile.wetSeconds);
      this.demoMesh.material.color.copy(this.dryTint).lerp(this.wetTint, wetness);
      this.demoMesh.material.roughness = THREE.MathUtils.lerp(profile.roughness, profile.wetRoughness, wetness);
    }
    this.demoMesh.position.set(d.x, d.y, d.z);
    this.demoMesh.rotation.set(d.age * 1.62, d.age * 2.4, d.age * 0.79);
  }

  private impact(x: number, z: number, strength: number, material: WaterImpactMaterial, speed = 4.25, hitSurface?: number): void {
    const cap = BUDGET[this.quality];
    if (this.distanceSq(x, z) > cap.range ** 2) return;
    const profile = WATER_IMPACT_PROFILES[material];
    const energy = THREE.MathUtils.clamp(strength * profile.force * (0.58 + 0.10 * Math.min(speed, 11)), 0.07, 3.2);
    const width = profile.width;
    const lift = profile.lift;
    const y = hitSurface ?? this.height(x, z);
    const slopeX = this.height(x + 0.27, z) - this.height(x - 0.27, z);
    const slopeZ = this.height(x, z + 0.27) - this.height(x, z - 0.27);
    const orientation = Math.atan2(-slopeZ, -slopeX);
    const bias = Math.min(0.35, Math.hypot(slopeX, slopeZ) * 1.18);
    const r = this.rings[this.ringCursor % cap.rings]!;
    this.ringCursor += 1;
    r.x = x; r.z = z; r.age = 0; r.strength = energy; r.seed = this.serial; r.spread = width;
    this.impactCount += 1;
    if (energy >= 0.17) {
      const root = Math.sqrt(energy);
      this.crowns.spawn(x, y, z, (0.43 + 0.58 * root) * width, (0.20 + 0.59 * root) * lift,
        fracHash(this.serial) * Math.PI * 2, orientation, bias, Math.min(1.0, 0.48 + root * 0.42));
    }
    this.burst(x, y + 0.037, z, energy, cap.burst, undefined, width, lift, orientation, bias);
  }

  private burst(
    x: number, y: number, z: number, strength: number, count: number, outward?: number,
    width = 1, lift = 1, direction = 0, bias = 0,
  ): void {
    const cap = BUDGET[this.quality].droplets;
    const force = Math.sqrt(strength);
    // Budget per event, not per camera frame: a moving eye never respawns beads.
    const eventPixels = this.effectView.pixels(x, y, z, 1.12 * force * Math.max(width, lift));
    const eventLod = THREE.MathUtils.smoothstep(eventPixels, 7, 89) * this.effectView.distanceGain(x, z);
    const amount = Math.round(count * eventLod);
    for (let i = 0; i < amount; i += 1) {
      const p = this.particles[this.particleCursor % cap]!;
      this.particleCursor += 1;
      const seed = this.serial++;
      const angle = outward === undefined ? fracHash(seed * 5) * Math.PI * 2 : outward + (fracHash(seed * 5) - 0.5) * 1.65;
      const lead = i % 5 === 0;
      const side = (0.38 + 1.86 * fracHash(seed * 5 + 1)) * force * width;
      const up = (1.42 + 3.25 * fracHash(seed * 5 + 2) + (lead ? 0.53 : 0)) * force * lift;
      const startOffset = 0.045 + 0.047 * width;
      p.x = x + Math.cos(angle) * startOffset;
      p.y = y;
      p.z = z + Math.sin(angle) * startOffset;
      p.vx = Math.cos(angle) * side + Math.cos(direction) * side * bias;
      p.vy = up;
      p.vz = Math.sin(angle) * side + Math.sin(direction) * side * bias;
      p.age = 0;
      p.size = (0.022 + (lead ? 0.045 : 0) + 0.044 * fracHash(seed * 5 + 3)) * Math.min(1.65, Math.max(0.62, force));
      p.ttl = Math.min(1.25, 0.29 + up * 0.16);
      p.seed = fracHash(seed * 5 + 4);
    }
  }

  private updateParticles(dt: number): void {
    let used = 0;
    const budget = BUDGET[this.quality];
    for (let i = 0; i < budget.droplets; i += 1) {
      const p = this.particles[i]!;
      if (p.age < 0) continue;
      p.age += dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += p.vy * dt - 0.5 * WORLD_GRAVITY_MPS2 * dt * dt;
      p.vy -= WORLD_GRAVITY_MPS2 * dt;
      if (p.age > p.ttl || (p.vy < 0 && p.y < this.height(p.x, p.z) - 0.025)) {
        p.age = -1;
        continue;
      }
      const pixels = this.effectView.pixels(p.x, p.y, p.z, p.size);
      const visibility = THREE.MathUtils.smoothstep(pixels, 0.75, 3.6) * this.effectView.distanceGain(p.x, p.z);
      if (visibility <= 0.008) continue;
      const k = used++ * 3;
      this.renderPosition[k] = p.x; this.renderPosition[k + 1] = p.y; this.renderPosition[k + 2] = p.z;
      this.renderDrop[k] = p.size;
      this.renderDrop[k + 1] = 0.94 * (1 - THREE.MathUtils.smoothstep(p.age / p.ttl, 0.68, 1)) * visibility;
      this.renderDrop[k + 2] = p.seed;
      this.renderVelocity[k] = p.vx; this.renderVelocity[k + 1] = p.vy; this.renderVelocity[k + 2] = p.vz;
    }
    this.dropletCount = used;
    this.particleGeometry.setDrawRange(0, used);
    if (used > 0) {
      this.particleGeometry.getAttribute('position').needsUpdate = true;
      this.particleGeometry.getAttribute('aDrop').needsUpdate = true;
      this.particleGeometry.getAttribute('aVelocity').needsUpdate = true;
    }
  }

  private updateRings(dt: number): void {
    const cap = BUDGET[this.quality];
    this.ringCount = 0;
    let sourceCount = 0;
    for (let n = 0; n < Math.min(this.ringCursor, cap.rings); n += 1) {
      const r = this.rings[(this.ringCursor + cap.rings - 1 - n) % cap.rings]!;
      if (r.age < 0) continue;
      r.age += dt;
      const fade = clamp01(1 - r.age / 3.0);
      if (fade === 0) { r.age = -1; continue; }
      if (this.distanceSq(r.x, r.z) > cap.range ** 2) continue;
      const rise = Math.min(1, 0.28 + r.age * 6.0);
      const radius = (0.24 + 0.92 * r.age + 0.21 * Math.sqrt(r.age)) * Math.sqrt(r.strength) * r.spread;
      const height = this.height(r.x, r.z);
      const rangeGain = this.effectView.distanceGain(r.x, r.z);
      const sourcePixels = this.effectView.pixels(r.x, height, r.z, radius * 2.0);
      const normalGain = THREE.MathUtils.smoothstep(sourcePixels, 4, 21) * rangeGain;
      if (sourceCount < this.rippleSources.length && normalGain > 0.008) {
        this.rippleSources[sourceCount++]!.set(r.x, r.z, r.age, r.strength * normalGain);
      }
      if (this.stamp(r.x, r.z, radius, radius * 0.93, 0, Math.min(1, r.strength * 0.87) * fade ** 1.13 * rise,
        true, r.seed, 1 - fade, height)) this.ringCount += 1;
    }
    for (let i = sourceCount; i < this.rippleSources.length; i += 1) this.rippleSources[i]!.set(0, 0, -1, 0);
  }

  private refreshEdges(raft: RaftContact): void {
    const tiles = raft.getFloorTiles();
    let hash = 2166136261;
    for (const t of tiles) {
      hash = Math.imul(hash ^ Math.round(t.x / TILE), 16777619);
      hash = Math.imul(hash ^ Math.round(t.y / TILE), 16777619);
      hash = Math.imul(hash ^ Math.round(t.z / TILE), 16777619);
    }
    if (hash === this.layoutHash && this.raftRoot === raft.group) return;
    this.layoutHash = hash;
    this.raftRoot = raft.group;
    this.edges.length = 0;
    const tilesAtHeight = new Set<string>();
    for (const t of tiles) tilesAtHeight.add(`${Math.round(t.x / TILE)},${Math.round(t.y / TILE)},${Math.round(t.z / TILE)}`);
    for (const t of tiles) {
      const x = Math.round(t.x / TILE), y = Math.round(t.y / TILE), z = Math.round(t.z / TILE);
      for (const [dx, dz] of EDGE_DIRS) {
        if (tilesAtHeight.has(`${x + dx},${y},${z + dz}`)) continue;
        this.edges.push({
          x: t.x + dx * (TILE * 0.5 + 0.06), y: t.y - 0.19, z: t.z + dz * (TILE * 0.5 + 0.06),
          yaw: Math.atan2(dx, dz), phase: this.edges.length + 1, cooldown: 0,
          distance: 0, immersion: Number.NaN, foamAge: EDGE_FOAM_SECONDS, foamPower: 0, armed: true,
        });
      }
    }
  }

  private updateRaft(dt: number, sea: SeaState, raft?: RaftContact): void {
    if (!raft) return;
    const cap = BUDGET[this.quality];
    raft.group.updateWorldMatrix(true, false);
    if (this.pulse <= 0 || this.raftRoot !== raft.group) {
      this.refreshEdges(raft);
      for (const edge of this.edges) {
        this.point.set(edge.x, edge.y, edge.z).applyMatrix4(raft.group.matrixWorld);
        edge.distance = this.distanceSq(this.point.x, this.point.z);
      }
      this.edges.sort((a, b) => a.distance - b.distance);
    }
    let bursts = 0;
    const rough = THREE.MathUtils.smoothstep(sea.chop, 0.18, 0.85);
    for (let i = 0; i < Math.min(cap.edges, this.edges.length); i += 1) {
      const e = this.edges[i]!;
      this.point.set(e.x, e.y, e.z).applyMatrix4(raft.group.matrixWorld);
      const x = this.point.x, z = this.point.z;
      if (this.distanceSq(x, z) > cap.range ** 2) {
        e.immersion = Number.NaN;
        e.foamAge = EDGE_FOAM_SECONDS;
        continue;
      }
      const h = this.height(x, z);
      const immersed = h - this.point.y;
      const rise = Number.isFinite(e.immersion) && dt > 0 ? (immersed - e.immersion) / dt : 0;
      e.immersion = immersed;
      e.foamAge += dt;
      e.cooldown = Math.max(0, e.cooldown - dt);
      const angle = e.yaw + raft.group.rotation.y;
      const normalX = Math.sin(angle), normalZ = Math.cos(angle);

      // A floating edge is not itself a source of foam. The surface must run
      // up the side; one hit then sheds an independent, short-lived patch.
      // Only the water's motion relative to the already-bobbing raft counts.
      const onset = THREE.MathUtils.lerp(0.044, 0.018, rough) + fracHash(e.phase) * 0.010;
      if (rise < onset * 0.45) e.armed = true;
      if (dt > 0 && rough > 0.02 && e.armed && e.cooldown === 0 && rise > onset && immersed > 0.015 && immersed < 0.48) {
        const upFace = this.height(x + normalX * 0.48, z + normalZ * 0.48) - h;
        const force = rise + Math.max(0, upFace) * 0.38;
        e.foamAge = 0;
        e.armed = false;
        e.foamPower = THREE.MathUtils.clamp(0.18 + force * 2.1 + rough * 0.27, 0.20, 0.84);
        e.cooldown = 0.90 + fracHash(e.phase + 107) * 0.62;
        if (rough > 0.48 && force > 0.09 && bursts < 2) {
          bursts += 1;
          this.burst(x, h + 0.05, z, 0.24 + Math.min(0.42, force), this.quality === 'low' ? 4 : 7, Math.PI * 0.5 - angle);
        }
      }
      if (e.foamAge >= EDGE_FOAM_SECONDS) continue;

      const age = e.foamAge / EDGE_FOAM_SECONDS;
      const envelope = THREE.MathUtils.smoothstep(age, -0.04, 0.13)
        * (1 - THREE.MathUtils.smoothstep(age, 0.19, 1));
      const alpha = envelope * e.foamPower;
      if (alpha < 0.025) continue;
      const drift = 0.055 + age * 0.24;
      const shift = (fracHash(e.phase + 69) - 0.5) * TILE * 0.36;
      if (this.stamp(x + normalX * drift + normalZ * shift, z + normalZ * drift - normalX * shift,
        TILE * (0.22 + 0.13 * age), 0.13 + 0.16 * age, angle, alpha, false, e.phase, age)) {
        this.foamCount += 1;
        this.raftFoamCount += 1;
      }
    }
  }

  private updateFlotsam(dt: number, sea: SeaState, flotsam?: THREE.Object3D): void {
    if (!flotsam || !flotsam.visible) return;
    const cap = BUDGET[this.quality];
    flotsam.updateWorldMatrix(true, false);
    let count = 0;
    for (let i = 0; i < flotsam.children.length && count < cap.flotsam; i += 1) {
      const child = flotsam.children[i]!;
      if (!child.visible) continue;
      this.point.copy(child.position).applyMatrix4(flotsam.matrixWorld);
      const x = this.point.x, z = this.point.z;
      if (this.distanceSq(x, z) > cap.range ** 2) continue;
      const contact = clamp01(1 - Math.max(0, Math.abs(this.point.y - this.height(x, z)) - 0.09) * 2.8);
      if (contact < 0.12) continue;
      const pulse = 0.75 + 0.25 * Math.sin((this.time + dt) * 2.2 + i * 1.17);
      if (this.stamp(x, z, 0.55, 0.34, child.rotation.y,
        contact * (0.16 + 0.52*sea.foam) * pulse, false, 12+i, 0)) count += 1;
    }
    this.foamCount += count;
  }

  private stamp(
    x: number, z: number, width: number, length: number, yaw: number, alpha: number,
    ring: boolean, seed: number, age: number, height?: number,
  ): boolean {
    const rangeGain = this.effectView.distanceGain(x, z);
    if (rangeGain <= 0.008) return false;
    const h = height ?? this.height(x, z);
    const pixels = this.effectView.pixels(x, h, z, 2 * Math.min(width, length));
    const visibility = THREE.MathUtils.smoothstep(pixels, ring ? 5 : 2.0, ring ? 31 : 14) * rangeGain;
    if (alpha * visibility <= 0.009) return false;
    const id = this.stampCount++;
    const radius = ring ? Math.min(0.62, width) : 0.26;
    const dx = this.height(x + radius, z) - h;
    const dz = this.height(x, z + radius) - h;
    this.normal.set(-dx / radius, 1, -dz / radius).normalize();
    this.instance.position.set(x, h + 0.033 + (ring ? Math.min(0.11, width * 0.035) : 0.003), z);
    this.instance.quaternion.setFromUnitVectors(UP, this.normal);
    this.instance.rotateY(yaw);
    this.instance.scale.set(width, 1, length);
    this.instance.updateMatrix();
    this.stamps.setMatrixAt(id, this.instance.matrix);
    const i = id * 4;
    this.contactData[i] = alpha * visibility; this.contactData[i + 1] = ring ? 1 : 0;
    this.contactData[i + 2] = (seed * 1.618) % 6.283; this.contactData[i + 3] = age;
    this.contactDetails[id] = THREE.MathUtils.smoothstep(pixels, ring ? 16 : 7, ring ? 58 : 27) * rangeGain;
    return true;
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.crowns.dispose();
    this.demoMesh.geometry.dispose();
    this.demoMesh.material.dispose();
    this.contactGeometry.dispose();
    this.contactMaterial.dispose();
    this.stamps.dispose();
    this.particleGeometry.dispose();
    this.particleMaterial.dispose();
  }
}
