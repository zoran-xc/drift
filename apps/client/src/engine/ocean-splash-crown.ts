import * as THREE from 'three';

import type { OceanContactLod } from './ocean-contact-lod.js';

const MAX_CROWNS = 6;
const LIFETIME = 0.42;
const VERTEX = /* glsl */ `
attribute vec4 aCrown;
attribute vec4 aShape;
varying vec2 vSheet;
varying vec3 vWorld;
varying float vProgress,vSeed,vEnergy,vDetail,vClose;

void main() {
  float angle = uv.x * 6.283185;
  float s = uv.y;
  float q = clamp(aCrown.x / ${LIFETIME}, 0.0, 1.0);
  float detail = aCrown.y;
  float seed = aShape.x;
  float direction = aShape.y;
  float bias = aShape.z;
  float lip = smoothstep(0.57, 1.0, s);
  float lobe = 0.74 + 0.17*sin(7.0*angle+seed);
  if (detail > 0.03) {
    lobe += detail * (0.10*cos(11.0*angle-seed) + 0.06*sin(19.0*angle));
  }
  float push = 1.0 + bias * cos(angle - direction);
  float grow = 0.18 + 0.82 * pow(q, 0.62);
  float rise = smoothstep(0.0, 0.30, q) * (1.0 - smoothstep(0.43, 1.0, q));
  vec2 contactDelta = (modelMatrix * instanceMatrix[3]).xz - cameraPosition.xz;
  vClose = (1.0 - smoothstep(3.75*3.75, 5.75*5.75, dot(contactDelta, contactDelta))) * detail;
  float curl = vClose * rise * lip * lip;
  float r = max(0.045, aCrown.z * grow * (0.39 + 0.48 * s + (0.24 - 0.19*curl) * lip * lobe) * push);
  float y = aCrown.w * rise * pow(s, 1.34) * lobe * mix(1.0, push, 0.78) * (1.0 - 0.14*curl);
  vec3 sheet = vec3(cos(angle)*r, y + 0.025, sin(angle)*r);
  vec4 world = modelMatrix * instanceMatrix * vec4(sheet, 1.0);
  vSheet = uv;
  vWorld = world.xyz;
  vProgress = q;
  vSeed = seed;
  vEnergy = aShape.w;
  vDetail = detail;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const FRAGMENT = /* glsl */ `
uniform float uDaylight;
varying vec2 vSheet;
varying vec3 vWorld;
varying float vProgress,vSeed,vEnergy,vDetail,vClose;

void main() {
  float angle = vSheet.x * 6.283185;
  float s = vSheet.y;
  float teeth = 0.70;
  if (vDetail > 0.03) {
    teeth += vDetail * (0.14 * sin(angle*7.0+vSeed) + 0.115 * cos(angle*13.0-vSeed)
      + 0.11*sin(angle*19.0+0.4*vSeed));
  }
  float torn = mix(0.94, teeth, smoothstep(0.06, 0.53, vProgress));
  float aa = max(fwidth(s), 0.012)*0.77;
  float rim = (1.0 - smoothstep(0.025, 0.12+aa, abs(s-torn))) * smoothstep(0.29, 0.56, s);
  float coverage = smoothstep(0.04, 0.16, s) * (1.0-smoothstep(torn-aa, torn+aa, s));
  if (vDetail > 0.03) {
    float gap = smoothstep(0.09, 0.33, sin(angle*11.0+vSeed) + 0.60 * sin(angle*17.0-vSeed));
    coverage *= 1.0 - gap*smoothstep(0.43, 0.89, vProgress)*smoothstep(0.18, 0.62, s)*0.83*vDetail;
  }
  float fade = 1.0 - smoothstep(0.52, 1.0, vProgress);
  float channels = 0.0;
  float sheet = mix(0.37, 0.84, rim);
  if (vClose > 0.01) {
    // Streaks pull up along the film; the thin highlight is broken into tongues
    // and shuts off before the crown finishes fading.
    if (coverage * fade * vEnergy < 0.016) discard;
    float crease = sin(angle*17.0 + vSeed + 3.1*s - 2.2*vProgress);
    float lobes = sin(angle*9.0+vSeed);
    channels = smoothstep(0.50, 0.93, crease*0.75 + lobes*0.30);
    float thin = (1.0 - smoothstep(0.002, 0.033+aa, abs(s-torn-0.008)));
    float broken = smoothstep(-0.28,0.47,lobes + 0.44*crease);
    rim = mix(rim, thin * broken * (1.0-smoothstep(0.34,0.83,vProgress)), vClose);
    float liner = 1.0-smoothstep(0.0,0.29,abs(s-0.26));
    sheet = mix(sheet, 0.23 + 0.21*channels + 0.11*liner + 0.54*rim, vClose);
  }
  float alpha = coverage * fade * sheet * vEnergy;
  if (alpha < 0.016) discard;
  float grazing = 0.16;
  if (vDetail > 0.03) {
    vec3 n = normalize(cross(dFdx(vWorld),dFdy(vWorld)));
    vec3 v = normalize(cameraPosition-vWorld);
    grazing = mix(grazing,pow(1.0-clamp(abs(dot(n,v)),0.0,1.0),3.0),vDetail);
  }
  vec3 body = mix(vec3(0.12,0.33,0.41), vec3(0.17,0.64,0.68), uDaylight);
  vec3 bright = mix(vec3(0.42,0.63,0.72), vec3(0.88,0.99,0.96), uDaylight);
  vec3 color = mix(body, bright, clamp(0.13 + grazing*0.38 + rim*0.75 + channels*vClose*0.24,0.0,1.0));
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

type Crown = { x: number; y: number; z: number; age: number; radius: number; height: number; seed: number; direction: number; bias: number; energy: number };

export class OceanSplashCrowns {
  private readonly meshGeo = new THREE.PlaneGeometry(1, 1, 32, 5);
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true,
    side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false,
    uniforms: { uDaylight: { value: 1 } },
  });
  public readonly mesh = new THREE.InstancedMesh(this.meshGeo, this.material, MAX_CROWNS);
  private readonly ages = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CROWNS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly shapes = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CROWNS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly states: Crown[] = Array.from({ length: MAX_CROWNS }, () => ({
    x: 0, y: 0, z: 0, age: -1, radius: 0, height: 0, seed: 0, direction: 0, bias: 0, energy: 0,
  }));
  private readonly matrix = new THREE.Matrix4();
  private cursor = 0;
  private capacity: number;

  public constructor(capacity: number) {
    this.capacity = capacity;
    this.meshGeo.setAttribute('aCrown', this.ages);
    this.meshGeo.setAttribute('aShape', this.shapes);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = 'drift-contact-splash-crown';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.mesh.count = 0;
  }

  public setCapacity(capacity: number): void {
    this.capacity = capacity;
    for (let i = capacity; i < MAX_CROWNS; i += 1) this.states[i]!.age = -1;
  }

  public spawn(x: number, y: number, z: number, radius: number, height: number, seed: number, direction: number, bias: number, energy: number): void {
    const state = this.states[this.cursor++ % this.capacity]!;
    state.x = x; state.y = y; state.z = z; state.age = 0;
    state.radius = radius; state.height = height; state.seed = seed;
    state.direction = direction; state.bias = bias; state.energy = energy;
  }

  public update(dt: number, daylight: number, view: OceanContactLod): void {
    let count = 0;
    this.material.uniforms['uDaylight']!.value = daylight;
    for (let i = 0; i < this.capacity; i += 1) {
      const state = this.states[i]!;
      if (state.age < 0) continue;
      state.age += dt;
      if (state.age >= LIFETIME) { state.age = -1; continue; }
      const pixels = view.pixels(state.x, state.y, state.z, Math.min(state.radius * 2, state.height));
      const rangeGain = view.distanceGain(state.x, state.z);
      const visibility = THREE.MathUtils.smoothstep(pixels, 3.0, 25) * rangeGain;
      if (visibility <= 0.008) continue;
      const detail = THREE.MathUtils.smoothstep(pixels, 12, 55) * rangeGain;
      this.mesh.setMatrixAt(count, this.matrix.makeTranslation(state.x, state.y, state.z));
      this.ages.setXYZW(count, state.age, detail, state.radius, state.height);
      this.shapes.setXYZW(count, state.seed, state.direction, state.bias, state.energy * visibility);
      count += 1;
    }
    this.mesh.count = count;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.ages.needsUpdate = true;
      this.shapes.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.mesh.dispose();
    this.meshGeo.dispose();
    this.material.dispose();
  }
}
