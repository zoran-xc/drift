import * as THREE from 'three';
import { GAME_CONFIG, type GraphicsQuality } from '@drift/shared';
import type { OceanAtmosphere } from './ocean-atmosphere.js';
import { RainImpacts } from './rain-impacts.js';

const RAIN_LIMIT: Record<GraphicsQuality, number> = { low: 140, medium: 360, high: 590 };
const RAIN_WIDTH = 27;
const RAIN_HEIGHT = 19;
const CLOUD_SCALE = 0.064;
const CLOUD_PERIOD = 64;

const rainVertex = /* glsl */ `
  attribute vec4 aRain;
  uniform vec2 uCenter;
  uniform vec2 uTravel;
  uniform vec2 uLean;
  uniform float uFall;
  uniform float uWidth;
  uniform float uHeight;
  uniform float uSea;
  uniform float uRain, uFogDensity;
  varying float vFade;
  void main() {
    vec2 group = fract(aRain.xy + uTravel - uCenter / uWidth);
    vec2 horizontal = uCenter + (group - 0.5) * uWidth;
    float fall = fract(aRain.z - uFall * (0.90 + 0.10 * floor(aRain.x * 3.0)));
    float dropY = max(uSea - 0.3, cameraPosition.y - 4.0) + fall * uHeight;
    vec3 head = vec3(horizontal.x, dropY, horizontal.y);
    float lengthY = mix(0.19, 0.73, uRain) * (0.8 + 0.4 * aRain.y);
    vec3 tail = head + vec3(-uLean.x * lengthY, lengthY, -uLean.y * lengthY);
    vec4 mv = viewMatrix * vec4(mix(head, tail, aRain.w), 1.0);
    float distanceToEye = length(head - cameraPosition);
    float edge = 1.0 - smoothstep(0.36, 0.49, max(abs(group.x - 0.5), abs(group.y - 0.5)));
    float fog = uFogDensity * max(0., -mv.z);
    vFade = exp(-fog * fog) * smoothstep(0.55, 2.2, distanceToEye)
      * (1.0 - smoothstep(8.0, 16.0, distanceToEye))
      * smoothstep(0.0, 0.075, fall) * (1.0 - smoothstep(0.92, 1.0, fall))
      * smoothstep(0.04, 1.5, -mv.z) * edge * mix(0.96, 0.16, aRain.w);
    gl_Position = projectionMatrix * mv;
  }
`;

const rainFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vFade;
  void main() {
    gl_FragColor = vec4(uColor, vFade * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const cloudDeclarations = /* glsl */ `
  uniform vec2 uDriftCloudOffset;
  uniform vec2 uDriftCloudProjection;
  uniform float uDriftCloudCover;
  uniform float uDriftCloudStrength;
  varying vec3 vDriftCloudWorld;
  float driftCloudHash(vec2 p) {
    p = mod(p, 64.0);
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float driftCloudNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(driftCloudHash(i), driftCloudHash(i + vec2(1.0, 0.0)), f.x),
      mix(driftCloudHash(i + vec2(0.0, 1.0)), driftCloudHash(i + 1.0), f.x), f.y);
  }
`;

interface MaterialPatch {
  before: THREE.Material['onBeforeCompile'];
  cacheKey: THREE.Material['customProgramCacheKey'];
  compile: THREE.Material['onBeforeCompile'];
}

/** Client-only precipitation and world-space attenuation of direct lighting by moving cloud cover. */
export class WeatherEffects {
  public readonly rain: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  public readonly impacts = new RainImpacts();
  private readonly roots = new Set<THREE.Object3D>();
  private readonly patched = new Map<THREE.Material, MaterialPatch>();
  private readonly scanned = new Set<THREE.Material>();
  private readonly cloudUniforms = {
    uDriftCloudOffset: { value: new THREE.Vector2() },
    uDriftCloudProjection: { value: new THREE.Vector2() },
    uDriftCloudCover: { value: 0 },
    uDriftCloudStrength: { value: 0 },
  };
  private readonly rainColor = new THREE.Color(0xc1dbf3);
  private readonly rainNightColor = new THREE.Color(0x758cba);
  private scanCooldown = 0;
  private fall = 0;

  public constructor() {
    const count = RAIN_LIMIT.high;
    const seeds = new Float32Array(count * 8);
    for (let drop = 0; drop < count; drop++) {
      const x = ((drop + 1) * 0.754877666) % 1;
      const z = ((drop + 1) * 0.569840296) % 1;
      const fall = ((drop + 1) * 0.43828901) % 1;
      seeds.set([x, z, fall, 0, x, z, fall, 1], drop * 8);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    geometry.setAttribute('aRain', new THREE.BufferAttribute(seeds, 4));
    geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uCenter: { value: new THREE.Vector2() },
        uTravel: { value: new THREE.Vector2() },
        uLean: { value: new THREE.Vector2() },
        uFall: { value: 0 },
        uWidth: { value: RAIN_WIDTH },
        uHeight: { value: RAIN_HEIGHT },
        uSea: { value: GAME_CONFIG.SEA_LEVEL },
        uRain: { value: 0 },
        uFogDensity: { value: 0 },
        uColor: { value: this.rainColor.clone() },
        uOpacity: { value: 0 },
      },
      vertexShader: rainVertex,
      fragmentShader: rainFragment,
      transparent: true,
      depthWrite: false,
    });
    this.rain = new THREE.LineSegments(geometry, material);
    this.rain.name = 'world-weather-rain';
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 5;
    this.rain.visible = false;
  }

  public addCloudShadowsTo(root: THREE.Object3D): void {
    this.roots.add(root);
    this.scanCooldown = 0;
  }

  public update(dt: number, atmosphere: OceanAtmosphere, camera: THREE.Camera, quality: GraphicsQuality,
    underwater: boolean, water: (x: number, z: number) => number, waterVisible: boolean): void {
    const rain = atmosphere.precipitation;
    this.rain.visible = !underwater && rain > 0.025;
    this.impacts.update(dt, atmosphere, camera, quality, water, this.rain.visible && waterVisible);
    if (this.rain.visible) {
      const u = this.rain.material.uniforms;
      const fallSpeed = THREE.MathUtils.lerp(6.5, 15.5, rain);
      const gust = (1.18 + 1.45 * rain) * (0.93 + 0.07 * Math.sin(atmosphere.weatherTime * 0.78));
      // Keep offsets bounded on the CPU; epoch-scale floats jitter in a vertex shader.
      const travel = u.uTravel!.value as THREE.Vector2;
      travel.x = (travel.x + atmosphere.cloudWind.x * gust * dt / RAIN_WIDTH) % 1;
      travel.y = (travel.y + atmosphere.cloudWind.y * gust * dt / RAIN_WIDTH) % 1;
      (u.uCenter!.value as THREE.Vector2).set(camera.position.x, camera.position.z);
      (u.uLean!.value as THREE.Vector2).copy(atmosphere.cloudWind).multiplyScalar(gust / fallSpeed);
      (u.uColor!.value as THREE.Color).copy(this.rainNightColor).lerp(this.rainColor, atmosphere.daylight);
      // 0.9/1.1 fall speeds repeat seamlessly over ten normalized periods.
      this.fall = (this.fall + fallSpeed * dt / RAIN_HEIGHT) % 10;
      u.uFall!.value = this.fall;
      u.uRain!.value = rain;
      u.uFogDensity!.value = atmosphere.fogDensity;
      u.uOpacity!.value = 0.20 + 0.45 * rain;
      this.rain.geometry.setDrawRange(0, Math.round(RAIN_LIMIT[quality] * Math.sqrt(rain)) * 2);
    }

    const shadow = this.cloudUniforms;
    const strength = underwater ? 0 : atmosphere.shadowStrength * (quality === 'low' ? 0.65 : 1);
    shadow.uDriftCloudStrength.value = strength;
    shadow.uDriftCloudCover.value = atmosphere.sky.cloudCover;
    shadow.uDriftCloudOffset.value.copy(atmosphere.cloudWind)
      .multiplyScalar(atmosphere.weatherTime * CLOUD_SCALE);
    shadow.uDriftCloudOffset.value.x %= CLOUD_PERIOD;
    shadow.uDriftCloudOffset.value.y %= CLOUD_PERIOD;
    const light = atmosphere.lightDirection;
    const projection = CLOUD_SCALE / Math.max(0.27, light.y);
    shadow.uDriftCloudProjection.value.set(light.x * projection, light.z * projection);

    if (strength <= 0.003) return;
    this.scanCooldown -= dt;
    if (this.scanCooldown > 0) return;
    this.scanCooldown = 0.6;
    this.scanned.clear();
    for (const root of this.roots) root.traverse(this.scanMesh);
    for (const [material, patch] of this.patched) {
      if (!this.scanned.has(material)) this.restore(material, patch);
    }
  }

  private scanMesh = (object: THREE.Object3D): void => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial
        || material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshPhongMaterial)) continue;
      this.scanned.add(material);
      if (!this.patched.has(material)) this.patchMaterial(material);
    }
  };

  private patchMaterial(material: THREE.Material): void {
    const before = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey;
    const compile: THREE.Material['onBeforeCompile'] = (shader, renderer) => {
      before.call(material, shader, renderer);
      if (!shader.vertexShader.includes('#include <worldpos_vertex>')
        || !shader.fragmentShader.includes('#include <lights_fragment_end>')) return;
      Object.assign(shader.uniforms, this.cloudUniforms);
      shader.vertexShader = 'varying vec3 vDriftCloudWorld;\n' + shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        /* glsl */ `#include <worldpos_vertex>
        vec4 driftWorld = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          driftWorld = batchingMatrix * driftWorld;
        #endif
        #ifdef USE_INSTANCING
          driftWorld = instanceMatrix * driftWorld;
        #endif
        vDriftCloudWorld = (modelMatrix * driftWorld).xyz;`,
      );
      shader.fragmentShader = cloudDeclarations + shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
        if (uDriftCloudStrength > 0.003) {
          vec2 p = vDriftCloudWorld.xz * 0.064
            + uDriftCloudProjection * (13.0 - vDriftCloudWorld.y) - uDriftCloudOffset;
          float cloud = 0.72 * driftCloudNoise(p) + 0.28 * driftCloudNoise(p * 2.0 + 19.0);
          float edge = mix(0.73, 0.32, uDriftCloudCover);
          float transmitted = 1.0 - smoothstep(edge - 0.13, edge + 0.10, cloud) * uDriftCloudStrength;
          reflectedLight.directDiffuse *= transmitted;
          reflectedLight.directSpecular *= transmitted;
        }`,
      );
    };
    material.onBeforeCompile = compile;
    material.customProgramCacheKey = () => `${cacheKey.call(material)}|drift-cloud-mask-1`;
    material.needsUpdate = true;
    this.patched.set(material, { before, cacheKey, compile });
  }

  private restore(material: THREE.Material, patch: MaterialPatch): void {
    if (material.onBeforeCompile === patch.compile) {
      material.onBeforeCompile = patch.before;
      material.customProgramCacheKey = patch.cacheKey;
      material.needsUpdate = true;
    }
    this.patched.delete(material);
  }

  public dispose(): void {
    this.impacts.dispose();
    this.rain.removeFromParent();
    this.rain.geometry.dispose();
    this.rain.material.dispose();
    for (const [material, patch] of this.patched) this.restore(material, patch);
    this.roots.clear();
    this.scanned.clear();
  }
}
