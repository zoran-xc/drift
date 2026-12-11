import * as THREE from 'three';
import type { GraphicsQuality } from '@drift/shared';
import type { OceanAtmosphere } from './ocean-atmosphere.js';

const LIMIT: Record<GraphicsQuality, number> = { low: 28, medium: 60, high: 96, ultra: 96 };
const LIFETIME = 0.5;
const RADIUS = 13;
const STRIDE = 5;

/** A fixed sequence per emitter; no frame-global RNG or repeating spatial lattice. */
export function rainRandom(seed: number): () => number {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

const vertex = /* glsl */ `
  attribute vec4 aDrop;
  attribute float aVariation;
  attribute float aPart;
  uniform vec2 uWind;
  uniform float uRain, uChop, uFogDensity;
  varying vec2 vUv;
  varying float vPart, vFade;
  void main() {
    vUv = position.xy;
    vPart = aPart;
    float age = aDrop.w;
    if (age >= .5 || (aPart < .5 ? age >= 0. : age < 0.)) {
      vFade = 0.;
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    float seed = aVariation;
    vec3 p = aDrop.xyz;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    float size = mix(.75, 1.24, seed) * mix(.85, 1.16, uRain);
    float envelope = 1.;
    if (aPart < .5) {
      // The last segment of the falling drop terminates at the sampled water position.
      float remaining = max(0., -age);
      float speed = mix(6.5, 15.5, uRain) * mix(.79, 1.24, seed);
      float streak = mix(.09, .39, uRain) * mix(.50, 1.5, seed);
      p.xz -= uWind * (remaining + position.y * streak / speed);
      p.y += remaining * speed + position.y * streak;
      p += right * position.x * mix(.007, .014, seed);
      envelope = smoothstep(0., .045, age + mix(.095, .205, seed)) * mix(.52, 1., seed);
    } else if (aPart < 1.5) {
      // Calm water holds a narrow ripple; rough faces break it into short arcs.
      float radius = mix(.029, .235, clamp(age * 2.2, 0., 1.)) * size;
      p.xz += position.xy * radius;
      p.y += .014;
      envelope = (1. - smoothstep(0., mix(.43, .19, uChop) * mix(.62, 1.10, seed), age)) * (1. - .63 * uChop);
    } else {
      float a = seed * 6.283 + aPart * 2.4;
      vec2 spray = vec2(cos(a), sin(a));
      p.xz += (spray * mix(.36, .74, uChop) + uWind * .42 * uChop) * age * size;
      p.y += max(0., age * (mix(.78, 1.68, uChop) + .44 * seed - age * 4.1)) * size;
      float bead = mix(.020, .038, uChop) * size * (1. - smoothstep(.04, .27, age) * .55);
      p += (right * position.x + vec3(0., position.y, 0.)) * bead;
      envelope = 1. - smoothstep(.07, mix(.19, .38, uChop), age);
    }
    vec4 mv = viewMatrix * vec4(p, 1.);
    float distanceToEye = distance(aDrop.xyz, cameraPosition);
    float fog = uFogDensity * max(0., -mv.z);
    vFade = envelope * exp(-fog * fog) * smoothstep(.38, 1.05, distanceToEye)
      * (1. - smoothstep(7.5, 14., distanceToEye));
    gl_Position = projectionMatrix * mv;
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uChop;
  varying vec2 vUv;
  varying float vPart, vFade;
  void main() {
    if (vFade < .008) discard;
    float alpha;
    if (vPart < .5) {
      alpha = (1. - smoothstep(.15, 1., abs(vUv.x))) * mix(.66, .18, vUv.y);
    } else if (vPart < 1.5) {
      float radius = length(vUv);
      float arc = abs(vUv.x + vUv.y * .44) / max(radius, .01);
      alpha = (1. - smoothstep(.055, .21, abs(radius - .73))) * (.78 - uChop * smoothstep(.05, .9, arc) * .58);
    } else {
      alpha = (1. - smoothstep(.31, 1., length(vUv))) * .91;
    }
    gl_FragColor = vec4(uColor, alpha * vFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** A fixed pool of short drop/impact pairs, sharing one draw. Distant streaks remain in WeatherEffects. */
export class RainImpacts {
  public readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly pool = new Float32Array(LIMIT.high * STRIDE);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.pool, STRIDE).setUsage(THREE.DynamicDrawUsage);
  private readonly free = new Uint8Array(LIMIT.high);
  private readonly random = rainRandom(0x18a41e3);
  private readonly forward = new THREE.Vector3();
  private readonly dayColor = new THREE.Color(0xe3f7ff);
  private readonly nightColor = new THREE.Color(0x7595b8);
  private credit = 0;
  private nextIn = 1;
  private lastX = Infinity;
  private lastZ = Infinity;

  public constructor() {
    const positions: number[] = [];
    const parts: number[] = [];
    // Streak, surface ring, three airborne beads. All share the same impact.
    for (let part = 0; part < 5; part++) {
      const bottom = part === 0 ? 0 : -1;
      positions.push(-1, bottom, 0, 1, bottom, 0, 1, 1, 0, -1, bottom, 0, 1, 1, 0, -1, 1, 0);
      for (let i = 0; i < 6; i++) parts.push(part);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));
    geometry.setAttribute('aDrop', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    geometry.setAttribute('aVariation', new THREE.InterleavedBufferAttribute(this.buffer, 1, 4));
    this.reset();
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: {
        uWind: { value: new THREE.Vector2() },
        uRain: { value: 0 },
        uChop: { value: 0 },
        uColor: { value: this.dayColor.clone() },
        uFogDensity: { value: 0 },
      },
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: false,
    }));
    this.mesh.name = 'world-weather-rain-impacts';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  public update(dt: number, sky: OceanAtmosphere, camera: THREE.Camera, quality: GraphicsQuality,
    water: (x: number, z: number) => number, visible: boolean): void {
    if (!visible) {
      if (this.mesh.visible) this.reset();
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const count = LIMIT[quality];
    this.mesh.geometry.instanceCount = count;
    const rain = sky.precipitation;
    const u = this.mesh.material.uniforms;
    (u.uWind!.value as THREE.Vector2).copy(sky.surfaceWind).multiplyScalar(.78 + .18 * rain);
    (u.uColor!.value as THREE.Color).copy(this.nightColor).lerp(this.dayColor, sky.daylight);
    u.uRain!.value = rain;
    u.uChop!.value = THREE.MathUtils.smoothstep(sky.sea.chop, .12, .95);
    u.uFogDensity!.value = sky.fogDensity;
    const origin = camera.position;
    let free = 0;
    for (let slot = 0; slot < count; slot++) {
      const i = slot * STRIDE;
      const age = this.pool[i + 3]! + dt;
      if (age >= LIFETIME) {
        this.pool[i + 3] = LIFETIME;
        this.free[free++] = slot;
      } else {
        this.pool[i + 3] = age;
        this.pool[i + 1] = water(this.pool[i]!, this.pool[i + 2]!);
      }
    }
    // Quality changes cannot resurrect old drops from hidden slots.
    for (let i = count * STRIDE + 3; i < this.pool.length; i += STRIDE) this.pool[i] = LIFETIME;

    const rate = count * 1.34 * Math.sqrt(rain);
    this.credit += dt * rate;
    if (this.credit >= this.nextIn && free > 0) {
      camera.getWorldDirection(this.forward);
      const heading = Math.atan2(this.forward.z, this.forward.x);
      do {
        this.credit -= this.nextIn;
        this.nextIn = .14 - .86 * Math.log(1 - this.random());
        const angle = heading + (this.random() - .5) * 2.6;
        const r = 1.25 + RADIUS * Math.pow(this.random(), 1.2);
        let x = origin.x + Math.cos(angle) * r;
        let z = origin.z + Math.sin(angle) * r;
        // Some closely spaced drops land in the same patch; the rest keep independent positions.
        const dx = this.lastX - origin.x, dz = this.lastZ - origin.z;
        if (this.credit < 1.7 && this.random() < .29 && dx * dx + dz * dz < 121) {
          x = this.lastX + (this.random() - .5) * 2.4;
          z = this.lastZ + (this.random() - .5) * 2.4;
        }
        this.lastX = x;
        this.lastZ = z;
        const seed = this.random();
        const i = this.free[--free]! * STRIDE;
        this.pool[i] = x;
        this.pool[i + 1] = water(x, z);
        this.pool[i + 2] = z;
        this.pool[i + 3] = -(.095 + (.205 - .095) * seed) + Math.min(dt, this.credit / rate);
        this.pool[i + 4] = seed;
      } while (this.credit >= this.nextIn && free > 0);
    }
    if (free === 0) this.credit = Math.min(this.credit, this.nextIn);
    this.buffer.needsUpdate = true;
  }

  private reset(): void {
    for (let i = 3; i < this.pool.length; i += STRIDE) this.pool[i] = LIFETIME;
    this.credit = 0;
    this.nextIn = 1;
    this.lastX = this.lastZ = Infinity;
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
