import * as THREE from 'three';
import { GAME_CONFIG, type GraphicsQuality } from '@drift/shared';
import type { OceanAtmosphere } from './ocean-atmosphere.js';
import { ATMOSPHERE_VIEW_GLSL, type AtmosphereViewUniforms } from './atmosphere-scattering.js';
import { CLOUD_SHADOW_RECEIVER_GLSL } from './cloud-shadows.js';
import { RainImpacts, rainRandom } from './rain-impacts.js';

const RAIN_LIMIT: Record<GraphicsQuality, number> = { low: 140, medium: 360, high: 590, ultra: 590 };
const DOWNPOUR_LIMIT: Record<GraphicsQuality, number> = { low: 430, medium: 1250, high: 2250, ultra: 2250 };
const RAIN_WIDTH = 27;
const RESERVE_WIDTH_SCALE = .69;
const RAIN_HEIGHT = 19;
// Each speed is n / 32; 4096 falls advance an exact multiple of the 128 recycled seeds.
const RAIN_CLOCK_WRAP = 4096;

const rainVertex = /* glsl */ `
  attribute vec3 aRain;
  uniform vec2 uCenter;
  uniform vec2 uTravel, uReserveTravel;
  uniform vec2 uLean;
  uniform float uFall;
  uniform float uWidth, uReserveWidth;
  uniform float uHeight;
  uniform float uSea;
  uniform float uDensity, uQuality, uRain, uDownpour, uReserveStart, uFogDensity;
  varying float vFade;
  void main() {
    float clock = aRain.x + uFall * (25.0 + floor(aRain.y * 15.0)) / 32.0;
    float cycle = mod(floor(clock), 128.0);
    // Each drop is reborn at a new x/z only after becoming invisible at the bottom of its fall.
    vec3 p = fract(vec3(aRain.yz, aRain.x) * vec3(.1031, .1030, .0973)
      + cycle * vec3(.125, .3515625, .2890625));
    p += dot(p, p.yzx + 33.33);
    vec3 spawn = fract((p.xxy + p.yzz) * p.zyx);
    // The extra streaks concentrate in front of the player instead of disappearing at distance.
    float reserve = step(uReserveStart, aRain.z);
    float width = mix(uWidth, uReserveWidth, reserve);
    vec2 group = fract(spawn.xy + mix(uTravel, uReserveTravel, reserve) - uCenter / width);
    vec2 horizontal = uCenter + (group - 0.5) * width;
    float fall = 1.0 - fract(clock);
    float endpoint = float(gl_VertexID & 1);
    float dropY = max(uSea - 0.3, cameraPosition.y - 4.0) + fall * uHeight * mix(1., .84, reserve);
    vec3 head = vec3(horizontal.x, dropY, horizontal.y);
    float lengthY = mix(.14, .64, uRain) * mix(.48, 1.48, spawn.z);
    vec2 lean = uLean * mix(.81, 1.18, spawn.z);
    float distanceToEye = length(head - cameraPosition);
    vec3 streak = vec3(-lean.x, 1., -lean.y) * lengthY;
    if (uDownpour > 0.) {
      // Short exposure near the camera: a hard-driven drop is not a long speed line.
      float cap = min(1., .062 * distanceToEye * inversesqrt(max(.001, dot(streak,streak))));
      streak *= mix(1., cap, uDownpour);
    }
    vec4 mv = viewMatrix * vec4(head + streak * endpoint, 1.0);
    float edge = 1.0 - smoothstep(0.36, 0.49, max(abs(group.x - 0.5), abs(group.y - 0.5)));
    float fog = uFogDensity * max(0., -mv.z);
    float activation = 1.0 - smoothstep(uDensity - .17, uDensity, aRain.z * uQuality);
    vFade = mix(.38, 1.0, spawn.z) * activation * exp(-fog * fog) * smoothstep(0.55, 2.2, distanceToEye)
      * (1.0 - smoothstep(8.0 + 1.5 * uDownpour, 16.0 + 3.0 * uDownpour, distanceToEye))
      * smoothstep(0.0, 0.075, fall) * (1.0 - smoothstep(0.92, 1.0, fall))
      * smoothstep(0.04, 1.5, -mv.z) * edge * mix(0.96, 0.16, endpoint);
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

const worldVarying = 'varying vec3 vDriftAtmosphereWorld;\n';
// Three sorts the shadow-casting sun before its non-shadow-casting fill light.
// Inject before direct lighting accumulation; ambient, point lights, fill and emissives stay intact.
const cloudLightChunk = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  /* glsl */ `getDirectionalLightInfo( directionalLight, directLight );
    #if UNROLLED_LOOP_INDEX == 0
      directLight.color *= driftCloudReceiver(vDriftAtmosphereWorld);
    #endif`,
);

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
  private atmosphereUniforms: AtmosphereViewUniforms | null = null;
  private readonly receiverUniforms = { uDriftCloudReceiverEnabled: { value: 1 } };
  private readonly rainColor = new THREE.Color(0xc1dbf3);
  private readonly rainNightColor = new THREE.Color(0x758cba);
  private scanCooldown = 0;
  private fall = 0;

  public constructor() {
    const count = DOWNPOUR_LIMIT.high;
    const seeds = new Float32Array(count * 6);
    const random = rainRandom(0x571a203);
    for (let drop = 0; drop < count; drop++) {
      // Keep the original seed coordinates for the light-rain prefix of the buffer.
      const phase = random(), speed = random(), rank = drop / RAIN_LIMIT.high;
      seeds.set([phase, speed, rank, phase, speed, rank], drop * 6);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    geometry.setAttribute('aRain', new THREE.BufferAttribute(seeds, 3));
    geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uCenter: { value: new THREE.Vector2() },
        uTravel: { value: new THREE.Vector2() },
        uReserveTravel: { value: new THREE.Vector2() },
        uLean: { value: new THREE.Vector2() },
        uFall: { value: 0 },
        uWidth: { value: RAIN_WIDTH },
        uReserveWidth: { value: RAIN_WIDTH * RESERVE_WIDTH_SCALE },
        uHeight: { value: RAIN_HEIGHT },
        uSea: { value: GAME_CONFIG.SEA_LEVEL },
        uDensity: { value: 0 },
        uQuality: { value: 1 },
        uRain: { value: 0 },
        uDownpour: { value: 0 },
        uReserveStart: { value: 1 },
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

  public setAtmosphereUniforms(uniforms: AtmosphereViewUniforms): void {
    this.atmosphereUniforms = uniforms;
    this.scanCooldown = 0;
  }

  public setCloudShadowsEnabled(enabled: boolean): void {
    this.receiverUniforms.uDriftCloudReceiverEnabled.value = enabled ? 1 : 0;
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
      const windScale = .78 + .18 * rain;
      // Keep offsets bounded on the CPU; epoch-scale floats jitter in a vertex shader.
      const travel = u.uTravel!.value as THREE.Vector2;
      const reserveTravel = u.uReserveTravel!.value as THREE.Vector2;
      const dx = atmosphere.surfaceWind.x * windScale * dt / RAIN_WIDTH;
      const dz = atmosphere.surfaceWind.y * windScale * dt / RAIN_WIDTH;
      travel.x = (travel.x + dx) % 1;
      travel.y = (travel.y + dz) % 1;
      reserveTravel.x = (reserveTravel.x + dx / RESERVE_WIDTH_SCALE) % 1;
      reserveTravel.y = (reserveTravel.y + dz / RESERVE_WIDTH_SCALE) % 1;
      (u.uCenter!.value as THREE.Vector2).set(camera.position.x, camera.position.z);
      (u.uLean!.value as THREE.Vector2).copy(atmosphere.surfaceWind).multiplyScalar(windScale / fallSpeed);
      (u.uColor!.value as THREE.Color).copy(this.rainNightColor).lerp(this.rainColor, atmosphere.daylight);
      this.fall = (this.fall + fallSpeed * dt / RAIN_HEIGHT) % RAIN_CLOCK_WRAP;
      u.uFall!.value = this.fall;
      u.uRain!.value = rain;
      u.uFogDensity!.value = atmosphere.fogDensity;
      u.uOpacity!.value = 0.20 + 0.45 * rain;
      // Fade in extra streaks on the existing single draw; light rain keeps its original budget.
      const downpour = THREE.MathUtils.smoothstep(rain, .52, .87);
      const limit = THREE.MathUtils.lerp(RAIN_LIMIT[quality], DOWNPOUR_LIMIT[quality], downpour);
      const density = Math.sqrt(rain);
      const count = limit * density;
      u.uDownpour!.value = downpour;
      u.uReserveStart!.value = RAIN_LIMIT[quality] / RAIN_LIMIT.high;
      u.uDensity!.value = density;
      u.uQuality!.value = RAIN_LIMIT.high / limit;
      this.rain.geometry.setDrawRange(0, Math.ceil(count) * 2);
    }

    if (!this.atmosphereUniforms) return;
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
        || material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshPhongMaterial
        || (material instanceof THREE.MeshBasicMaterial && material.fog))) continue;
      this.scanned.add(material);
      if (!this.patched.has(material)) this.patchMaterial(material);
    }
  };

  private patchMaterial(material: THREE.Material): void {
    const before = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey;
    const compile: THREE.Material['onBeforeCompile'] = (shader, renderer) => {
      before.call(material, shader, renderer);
      const lightMarker = '#include <lights_fragment_begin>';
      const fogMarker = '#include <fog_fragment>';
      const toneMarker = '#include <tonemapping_fragment>';
      const clouds = shader.fragmentShader.includes(lightMarker);
      const aerial = 'fog' in material && material.fog && shader.fragmentShader.includes(fogMarker)
        && shader.fragmentShader.includes(toneMarker);
      if (!(clouds || aerial) || !shader.vertexShader.includes('#include <worldpos_vertex>')) return;
      Object.assign(shader.uniforms, this.atmosphereUniforms, this.receiverUniforms);
      shader.vertexShader = worldVarying + shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        /* glsl */ `#include <worldpos_vertex>
        vec4 driftWorld = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          driftWorld = batchingMatrix * driftWorld;
        #endif
        #ifdef USE_INSTANCING
          driftWorld = instanceMatrix * driftWorld;
        #endif
        vDriftAtmosphereWorld = (modelMatrix * driftWorld).xyz;`,
      );
      if (clouds) shader.fragmentShader = CLOUD_SHADOW_RECEIVER_GLSL + shader.fragmentShader.replace(lightMarker, cloudLightChunk);
      if (aerial) shader.fragmentShader = shader.fragmentShader.replace(fogMarker, '').replace(toneMarker,
        `gl_FragColor.rgb = applyAerialPerspective(gl_FragColor.rgb, cameraPosition, vDriftAtmosphereWorld, 1.0);\n${toneMarker}`);
      shader.fragmentShader = worldVarying + ATMOSPHERE_VIEW_GLSL + shader.fragmentShader;
    };
    material.onBeforeCompile = compile;
    material.customProgramCacheKey = () => `${cacheKey.call(material)}|drift-atmosphere`;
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
