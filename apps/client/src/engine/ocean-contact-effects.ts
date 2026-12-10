import * as THREE from 'three';
import { GAME_CONFIG, getWaveHeight, type GraphicsQuality, type SeaState, type WorldDropData } from '@drift/shared';
import type { RaftRenderer } from './raft-renderer.js';
import { CONTACT_FRAGMENT, CONTACT_VERTEX, DROPLET_FRAGMENT, DROPLET_VERTEX } from './ocean-contact-shaders.js';

type RaftContact = Pick<RaftRenderer, 'group' | 'getFloorTiles'>;
type SampleSurface = (x: number, z: number) => number;
const BUDGET = {
  low: { droplets: 45, rings: 6, edges: 12, flotsam: 5, burst: 12, range: 25 },
  medium: { droplets: 100, rings: 12, edges: 24, flotsam: 10, burst: 22, range: 39 },
  high: { droplets: 180, rings: 20, edges: 38, flotsam: 16, burst: 36, range: 52 },
} as const;
const PARTICLE_COUNT = BUDGET.high.droplets;
const RING_COUNT = BUDGET.high.rings;
const STAMP_COUNT = RING_COUNT + BUDGET.high.edges + BUDGET.high.flotsam;
const TILE = GAME_CONFIG.BLOCK_SIZE;
const GRAVITY = 9.81;
const UP = new THREE.Vector3(0, 1, 0);
const EDGE_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
type Droplet = { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; size: number; ttl: number; seed: number };
type Ring = { x: number; z: number; age: number; strength: number; seed: number };
type Edge = { x: number; y: number; z: number; yaw: number; wet: number; phase: number; cooldown: number; distance: number; immersion: number };
type Drop = { x: number; z: number; height: number; strength: number };
type Demo = Drop & { y: number; vy: number; age: number; hitAge: number };

const fracHash = (i: number): number => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const clamp01 = (v: number): number => Math.max(0, Math.min(v, 1));

export class OceanContactEffects {
  public readonly group = new THREE.Group();
  /** World X, Z, seconds since impact, strength. Negative age marks an inactive slot. */
  public readonly rippleSources: readonly THREE.Vector4[] =
    Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -1, 0));

  private quality: GraphicsQuality;
  private readonly particles: Droplet[] = Array.from({ length: PARTICLE_COUNT }, () =>
    ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: -1, size: 0, ttl: 0, seed: 0 }));
  private readonly rings: Ring[] = Array.from({ length: RING_COUNT }, () =>
    ({ x: 0, z: 0, age: -1, strength: 0, seed: 0 }));
  private readonly renderPosition = new Float32Array(PARTICLE_COUNT * 3);
  private readonly renderDrop = new Float32Array(PARTICLE_COUNT * 3);
  private readonly contactData = new Float32Array(STAMP_COUNT * 4);
  private readonly particleGeometry = new THREE.BufferGeometry();
  private readonly contactGeometry = new THREE.PlaneGeometry(2, 2);
  private readonly particleMaterial = new THREE.ShaderMaterial({
    uniforms: { uDaylight: { value: 1 }, uPixelScale: { value: 760 } },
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
  private readonly instance = new THREE.Object3D();
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly edges: Edge[] = [];
  private readonly trackedDrops = new Map<string, { raft: boolean; frame: number }>();
  private readonly pending: Drop[] = [];
  private demo: Demo | null = null;
  private pendingDemo: Drop | null = null;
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
  private dropletCount = 0;
  private ringCount = 0;

  public constructor(quality: GraphicsQuality) {
    this.quality = quality;
    this.group.name = 'drift-ocean-contact';
    this.particleGeometry.setAttribute('position', new THREE.BufferAttribute(this.renderPosition, 3).setUsage(THREE.DynamicDrawUsage));
    this.particleGeometry.setAttribute('aDrop', new THREE.BufferAttribute(this.renderDrop, 3).setUsage(THREE.DynamicDrawUsage));
    this.particleGeometry.setDrawRange(0, 0);
    this.particlesMesh.frustumCulled = false;
    this.particlesMesh.renderOrder = 12;
    this.contactGeometry.rotateX(-Math.PI / 2);
    this.contactGeometry.setAttribute('aContact', new THREE.InstancedBufferAttribute(this.contactData, 4).setUsage(THREE.DynamicDrawUsage));
    this.stamps.frustumCulled = false;
    this.stamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stamps.count = 0;
    this.stamps.renderOrder = 10;
    this.demoMesh.name = 'drift-ocean-preview-drop';
    this.demoMesh.visible = false;
    this.demoMesh.castShadow = true;
    this.group.add(this.stamps, this.particlesMesh, this.demoMesh);
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    const cap = BUDGET[quality];
    for (let i = cap.droplets; i < this.particles.length; i += 1) this.particles[i]!.age = -1;
    for (let i = cap.rings; i < this.rings.length; i += 1) this.rings[i]!.age = -1;
  }

  public setRippleSurfaceMode(embedded: boolean): void {
    this.contactMaterial.uniforms['uRingGain']!.value = embedded ? 0.38 : 0.80;
  }

  public spawnDemoDrop(x: number, z: number, height = 2, strength = 1): void {
    if (![x, z, height, strength].every(Number.isFinite)) return;
    this.pendingDemo = { x, z, height: Math.max(0.2, Math.min(6, height)), strength: Math.max(0.1, Math.min(2, strength)) };
  }

  public triggerImpact(x: number, z: number, strength = 1): void {
    if (![x, z, strength].every(Number.isFinite) || this.pending.length >= 8) return;
    this.pending.push({ x, z, height: 0, strength: Math.max(0.08, Math.min(2, strength)) });
  }

  public getStats(): { droplets: number; ripples: number; foam: number; impacts: number; demoActive: boolean; demo: 'falling' | 'impact' | 'idle' } {
    const demo = this.demo ? this.demo.hitAge < 0 ? 'falling' : 'impact' : 'idle';
    return { droplets: this.dropletCount, ripples: this.ringCount, foam: this.foamCount, impacts: this.impactCount, demoActive: demo !== 'idle', demo };
  }

  public update(
    dt: number, waveTime: number, sea: SeaState, camera: THREE.Camera, raft?: RaftContact,
    drops?: readonly WorldDropData[], daylight = 1, sampleSurface?: SampleSurface, flotsam?: THREE.Object3D,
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
    this.frame += 1;
    camera.getWorldPosition(this.eye);
    this.contactMaterial.uniforms['uTime']!.value = this.time;
    this.contactMaterial.uniforms['uDaylight']!.value = daylight;
    this.particleMaterial.uniforms['uDaylight']!.value = daylight;
    this.trackDrops(drops, cap.range);
    this.updateDemo(step);
    this.updateRaft(step, sea, raft);
    this.updateFlotsam(step, sea, flotsam);
    this.pulse = this.pulse <= 0 ? 0.25 : this.pulse;
    for (const pending of this.pending) this.impact(pending.x, pending.z, pending.strength);
    this.pending.length = 0;
    this.updateRings(step);
    this.updateParticles(step);
    this.stamps.count = this.stampCount;
    if (this.stampCount > 0) {
      this.stamps.instanceMatrix.needsUpdate = true;
      this.contactGeometry.getAttribute('aContact').needsUpdate = true;
    }
  }

  private height(x: number, z: number): number {
    const h = this.customSurface?.(x, z);
    return h === undefined || !Number.isFinite(h) ? getWaveHeight(x, z, this.waveTime, this.waveScale) : h;
  }

  private distanceSq(x: number, z: number): number {
    return (x - this.eye.x) ** 2 + (z - this.eye.z) ** 2;
  }

  private trackDrops(drops: readonly WorldDropData[] | undefined, range: number): void {
    if (!drops) {
      this.trackedDrops.clear();
      return;
    }
    const now = Date.now();
    let accepted = 0;
    for (const d of drops) {
      const previous = this.trackedDrops.get(d.id);
      if (!d.onRaft && accepted < 4 && this.distanceSq(d.x, d.z) < range ** 2 &&
          (previous?.raft || (!previous && now - d.createdAt >= -1000 && now - d.createdAt <= 2200))) {
        this.triggerImpact(d.x, d.z, 0.68);
        accepted += 1;
      }
      if (previous) {
        previous.raft = d.onRaft;
        previous.frame = this.frame;
      } else this.trackedDrops.set(d.id, { raft: d.onRaft, frame: this.frame });
    }
    for (const [id, entry] of this.trackedDrops) {
      if (entry.frame !== this.frame) this.trackedDrops.delete(id);
    }
  }

  private updateDemo(dt: number): void {
    if (this.pendingDemo) {
      const p = this.pendingDemo;
      this.demo = { ...p, y: this.height(p.x, p.z) + p.height, vy: 0, age: 0, hitAge: -1 };
      this.pendingDemo = null;
      this.demoMesh.visible = true;
    }
    const d = this.demo;
    if (!d) return;
    d.age += dt;
    const surface = this.height(d.x, d.z);
    if (d.hitAge < 0) {
      d.y += d.vy * dt - 0.5 * GRAVITY * dt * dt;
      d.vy -= GRAVITY * dt;
      if (d.y <= surface + 0.12) {
        d.hitAge = 0;
        d.y = surface + 0.12;
        this.impact(d.x, d.z, d.strength);
      }
    } else {
      d.hitAge += dt;
      d.y = surface + 0.08 - Math.sin(d.hitAge * 6.5) * 0.075 * Math.exp(-d.hitAge * 1.9) - Math.max(0, d.hitAge - 1.0) * 0.42;
      if (d.hitAge > 1.8) {
        this.demo = null;
        this.demoMesh.visible = false;
        return;
      }
    }
    this.demoMesh.position.set(d.x, d.y, d.z);
    this.demoMesh.rotation.set(d.age * 1.62, d.age * 2.4, d.age * 0.79);
  }

  private impact(x: number, z: number, strength: number): void {
    const cap = BUDGET[this.quality];
    if (this.distanceSq(x, z) > cap.range ** 2) return;
    const r = this.rings[this.ringCursor % cap.rings]!;
    this.ringCursor += 1;
    r.x = x; r.z = z; r.age = 0; r.strength = strength; r.seed = this.serial;
    this.impactCount += 1;
    this.burst(x, this.height(x, z) + 0.06, z, strength, cap.burst);
  }

  private burst(x: number, y: number, z: number, strength: number, count: number, outward?: number): void {
    const cap = BUDGET[this.quality].droplets;
    for (let i = 0; i < count; i += 1) {
      const p = this.particles[this.particleCursor % cap]!;
      this.particleCursor += 1;
      const seed = this.serial++;
      const angle = outward === undefined ? fracHash(seed * 5) * Math.PI * 2 : outward + (fracHash(seed * 5) - 0.5) * 1.65;
      const side = (0.62 + 2.05 * fracHash(seed * 5 + 1)) * Math.sqrt(strength);
      const up = (1.8 + 3.4 * fracHash(seed * 5 + 2)) * Math.sqrt(strength);
      p.x = x + Math.cos(angle) * 0.055;
      p.y = y;
      p.z = z + Math.sin(angle) * 0.055;
      p.vx = Math.cos(angle) * side;
      p.vy = up;
      p.vz = Math.sin(angle) * side;
      p.age = 0;
      p.size = (0.021 + 0.066 * fracHash(seed * 5 + 3)) * Math.sqrt(strength);
      p.ttl = Math.min(1.2, 0.38 + up * 0.17);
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
      p.y += p.vy * dt - 0.5 * GRAVITY * dt * dt;
      p.vy -= GRAVITY * dt;
      if (p.age > p.ttl || (p.vy < 0 && p.y < this.height(p.x, p.z) - 0.025)) {
        p.age = -1;
        continue;
      }
      if (this.distanceSq(p.x, p.z) > budget.range ** 2) continue;
      const k = used++ * 3;
      this.renderPosition[k] = p.x; this.renderPosition[k + 1] = p.y; this.renderPosition[k + 2] = p.z;
      this.renderDrop[k] = p.size; this.renderDrop[k + 1] = 0.87 * (1 - (p.age / p.ttl) ** 2); this.renderDrop[k + 2] = p.seed;
    }
    this.dropletCount = used;
    this.particleGeometry.setDrawRange(0, used);
    if (used > 0) {
      this.particleGeometry.getAttribute('position').needsUpdate = true;
      this.particleGeometry.getAttribute('aDrop').needsUpdate = true;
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
      if (sourceCount < this.rippleSources.length) {
        this.rippleSources[sourceCount++]!.set(r.x, r.z, r.age, r.strength);
      }
      const rise = Math.min(1, 0.28 + r.age * 6.0);
      const radius = (0.24 + 0.92 * r.age + 0.21 * Math.sqrt(r.age)) * Math.sqrt(r.strength);
      this.stamp(r.x, r.z, radius, radius * 0.93, 0, Math.min(1, r.strength * 0.87) * fade ** 1.13 * rise,
        true, r.seed, 1 - fade);
      this.ringCount += 1;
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
          yaw: Math.atan2(dx, dz), wet: 0, phase: this.edges.length + 1, cooldown: 0, distance: 0, immersion: Number.NaN,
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
    for (let i = 0; i < Math.min(cap.edges, this.edges.length); i += 1) {
      const e = this.edges[i]!;
      this.point.set(e.x, e.y, e.z).applyMatrix4(raft.group.matrixWorld);
      const x = this.point.x, z = this.point.z;
      if (this.distanceSq(x, z) > cap.range ** 2) continue;
      const h = this.height(x, z);
      const immersed = h - this.point.y;
      const rise = Number.isFinite(e.immersion) && dt > 0 ? (immersed - e.immersion) / dt : 0;
      e.immersion = immersed;
      const touch = clamp01(1 - Math.max(0, Math.abs(immersed - 0.07) - 0.12) * 2.6);
      const pulse = 0.60 + 0.40 * Math.sin(this.time * (1.8 + sea.chop) + e.phase * 1.63);
      const target = touch * (0.16 + sea.foam * (0.28 + pulse * 0.46));
      const previous = e.wet;
      e.wet = THREE.MathUtils.lerp(e.wet, target, dt > 0 ? 1 - Math.exp(-(target > previous ? 9 : 1.7) * dt) : 0.35);
      e.cooldown = Math.max(0, e.cooldown - dt);
      if (e.wet > 0.03) {
        const angle = e.yaw + raft.group.rotation.y;
        this.stamp(x + Math.sin(angle)*0.09, z + Math.cos(angle)*0.09, TILE*0.54, 0.24 + 0.14*sea.chop, angle,
          e.wet * (0.74 + pulse * 0.26), false, e.phase, 0);
        this.foamCount += 1;
        if (dt > 0 && sea.chop > 0.53 && rise > 0.22 && immersed > 0.02 && e.wet >= 0.46 && e.cooldown === 0 && bursts < 2) {
          e.cooldown = 1.15 + fracHash(e.phase) * 1.2;
          bursts += 1;
          this.burst(x, h + 0.05, z, 0.37 + sea.chop * 0.25, this.quality === 'low' ? 4 : 7, Math.PI * 0.5 - angle);
        }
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
      this.stamp(x, z, 0.55, 0.34, child.rotation.y, contact * (0.16 + 0.52*sea.foam) * pulse, false, 12+i, 0);
      count += 1;
    }
    this.foamCount += count;
  }

  private stamp(x: number, z: number, width: number, length: number, yaw: number, alpha: number, ring: boolean, seed: number, age: number): void {
    const id = this.stampCount++;
    const radius = ring ? Math.min(0.62, width) : 0.26;
    const h = this.height(x, z);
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
    this.contactData[i] = alpha; this.contactData[i + 1] = ring ? 1 : 0;
    this.contactData[i + 2] = (seed * 1.618) % 6.283; this.contactData[i + 3] = age;
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.demoMesh.geometry.dispose();
    this.demoMesh.material.dispose();
    this.contactGeometry.dispose();
    this.contactMaterial.dispose();
    this.stamps.dispose();
    this.particleGeometry.dispose();
    this.particleMaterial.dispose();
  }
}
