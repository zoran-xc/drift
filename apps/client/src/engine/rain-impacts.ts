import * as THREE from 'three';
import type { GraphicsQuality } from '@drift/shared';
import type { OceanAtmosphere } from './ocean-atmosphere.js';

const LIMIT: Record<GraphicsQuality, number> = { low: 28, medium: 60, high: 96 };
const APPROACH = 0.13;
const LIFETIME = 0.5;
const RADIUS = 13;
const STRIDE = 4;

const vertex = /* glsl */ `
  attribute vec4 aDrop;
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
    float seed = fract(sin(float(gl_InstanceID) * 78.233 + 4.) * 43758.5453);
    vec3 p = aDrop.xyz;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    float size = mix(.75, 1.24, seed) * mix(.85, 1.16, uRain);
    float envelope = 1.;
    if (aPart < .5) {
      // The last segment of the falling drop terminates at the sampled water position.
      float remaining = max(0., -age);
      float speed = mix(6., 12., uRain);
      float streak = mix(.12, .44, uRain);
      p.xz -= uWind * (remaining + position.y * streak / speed);
      p.y += remaining * speed + position.y * streak;
      p += right * position.x * .012;
      envelope = smoothstep(0., .3, 1. + age / .13);
    } else if (aPart < 1.5) {
      // Calm water holds a narrow ripple; rough faces break it into short arcs.
      float radius = mix(.029, .235, clamp(age * 2.2, 0., 1.)) * size;
      p.xz += position.xy * radius;
      p.y += .014;
      envelope = (1. - smoothstep(0., mix(.43, .19, uChop), age)) * (1. - .63 * uChop);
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
  private readonly positions = new THREE.InstancedBufferAttribute(this.pool, STRIDE).setUsage(THREE.DynamicDrawUsage);
  private readonly forward = new THREE.Vector3();
  private readonly dayColor = new THREE.Color(0xe3f7ff);
  private readonly nightColor = new THREE.Color(0x7595b8);
  private next = 0;
  private credit = 0;
  private serial = 0;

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
    geometry.setAttribute('aDrop', this.positions);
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
    (u.uWind!.value as THREE.Vector2).copy(sky.cloudWind).multiplyScalar(1.18 + 1.45 * rain);
    (u.uColor!.value as THREE.Color).copy(this.nightColor).lerp(this.dayColor, sky.daylight);
    u.uRain!.value = rain;
    u.uChop!.value = THREE.MathUtils.smoothstep(sky.sea.chop, .12, .95);
    u.uFogDensity!.value = sky.fogDensity;
    this.credit += dt * count * 1.5 * Math.sqrt(rain);
    camera.getWorldDirection(this.forward);
    const heading = Math.atan2(this.forward.z, this.forward.x);
    while (this.credit >= 1) {
      this.credit--;
      const n = ++this.serial;
      const angle = heading + ((((n * .618033989) % 1) - .5) * 2.6);
      // More samples in the foreground on all quality tiers; do not spend the pool behind the camera.
      const r = 1.25 + RADIUS * Math.pow((n * .754877666) % 1, 1.2);
      const i = (this.next++ % count) * STRIDE;
      this.pool[i] = camera.position.x + Math.cos(angle) * r;
      this.pool[i + 2] = camera.position.z + Math.sin(angle) * r;
      this.pool[i + 3] = -APPROACH;
    }
    for (let i = 0; i < count * STRIDE; i += STRIDE) {
      const age = this.pool[i + 3]!;
      if (age >= LIFETIME) continue;
      this.pool[i + 3] = age + dt;
      this.pool[i + 1] = water(this.pool[i]!, this.pool[i + 2]!);
    }
    this.positions.needsUpdate = true;
  }

  private reset(): void {
    for (let i = 3; i < this.pool.length; i += STRIDE) this.pool[i] = LIFETIME;
    this.credit = 0;
    this.next = 0;
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
