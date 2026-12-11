import * as THREE from 'three';
import { GAME_CONFIG, type GraphicsQuality, type ResolvedGraphicsProfile } from '@drift/shared';
import { createCloudNoise } from './cloud-noise.js';
import { CLOUD_GLSL, CLOUD_PARAMS_GLSL } from './cloud-shader.js';
import { CloudShadows } from './cloud-shadows.js';
import { MARINE_MIST } from './marine-mist.js';

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vSkyDirection;

  void main() {
    // The sky rotates with view direction but never translates or clips when sailing.
    vSkyDirection = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  ${CLOUD_PARAMS_GLSL}
  uniform vec3 uHorizonColor;
  uniform vec3 uMistColor;
  uniform float uSeaFog, uMistLightStrength;
  uniform vec3 uMistLightDirection, uMistLightColor;
  uniform float uUseHorizonColor, uTwilight;
  varying vec3 vSkyDirection;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 w = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), w.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), w.x),
      w.y
    );
  }

  ${CLOUD_GLSL}
  ${MARINE_MIST}

  // Seen from below, a dense continuous storm ceiling hides the broken
  // fair-weather layers. Broad density variation keeps the base from looking
  // like a flat color, without sampling little alpha-blended cloud sheets.
  vec3 stormCeiling(vec3 dir, vec3 horizon, float mip) {
    float elevation = max(.034, dir.y);
    vec2 p = dir.xz * (.24 * uCloudAltitudes.x / (elevation + .095));
    vec2 uv = p + uCloudDrift.xy;
    vec2 body = filteredVolumeField(vec3(uv, .31), mip + .35);
    vec2 beneath = filteredVolumeField(vec3(uv * 1.86 + .23, .59), mip + .42);
    float weight = smoothstep(.30,.74,body.r * .71 + beneath.g * .29);
    vec3 underside = mix(vec3(.009,.014,.020), vec3(.14,.19,.224), (1.-weight) * (1.-weight) * uDaylight);
    return mix(horizon, underside, smoothstep(.016,.20,elevation));
  }

  float starField(vec3 dir) {
    vec2 pos = vec2(atan(dir.x, dir.z), asin(clamp(dir.y, -1.0, 1.0))) * 112.0;
    vec2 cell = floor(pos);
    vec2 offset = vec2(hash(cell + 31.0), hash(cell - 19.0)) * 0.58 + 0.21;
    float seed = hash(cell);
    float rad = mix(0.055, 0.145, hash(cell + 7.0));
    return smoothstep(0.965, 0.9999, seed) * (1.0 - smoothstep(0.025, rad, length(fract(pos) - offset)));
  }

  void main() {
    vec3 dir = normalize(vSkyDirection);
    vec3 sun = normalize(uSunDirection);
    vec3 moon = normalize(uMoonDirection);
    float elev = max(dir.y, 0.0);
    vec2 cloudProjection = bankProjection(dir);
    vec2 seaOrigin = cameraPosition.xz
      - dir.xz * ((cameraPosition.y - ${GAME_CONFIG.SEA_LEVEL.toFixed(2)}) / max(dir.y,.04));
    vec2 cloudAnchor = cloudWorldAnchor(seaOrigin);
    // Derivatives must run before the sky/horizon branches diverge.
    float cloudMip = cloudPixelMip(cloudProjection);
    float warmBand = uTwilight;
    float sunAlign = max(dot(sun, dir), 0.0);
    float moonAlign = max(dot(moon, dir), 0.0);

    vec3 dayHorizon = vec3(0.57, 0.78, 0.87);
    vec3 nightHorizon = vec3(0.029, 0.050, 0.089);
    vec3 horizon = mix(nightHorizon, dayHorizon, uDaylight);
    horizon = mix(horizon, mix(vec3(0.08, 0.11, 0.16), vec3(0.34, 0.42, 0.47), uDaylight), uStorm * 0.85);
    horizon = mix(horizon, uHorizonColor, uUseHorizonColor);
    vec3 zenith = mix(vec3(0.006, 0.014, 0.040), vec3(0.064, 0.31, 0.62), uDaylight);
    zenith = mix(zenith, mix(vec3(0.025, 0.038, 0.062), vec3(0.15, 0.225, 0.31), uDaylight), uStorm * 0.9);
    vec3 sky = mix(horizon, zenith, smoothstep(0.0, 0.68, pow(elev, 0.74)));

    // Warm light stays near the rising/setting sun, leaving the opposite horizon cool.
    vec3 sunset = vec3(0.64, 0.31, 0.20);
    sky += sunset * (warmBand * exp(-elev * 6.0) * pow(sunAlign, 2.8) * (1.0 - 0.65 * uStorm));
    sky += vec3(0.38, 0.18, 0.26) * warmBand * exp(-elev * 3.7) * 0.24 * (1.0 - 0.75 * uStorm);

    float sunAbove = smoothstep(-0.022, 0.035, sun.y);
    float sunDisc = smoothstep(0.99950, 0.99968, sunAlign);
    float sunHaze = pow(sunAlign, 14.0) * 0.15 + pow(sunAlign, 96.0) * 0.23;
    vec3 sunColor = mix(vec3(1.0, 0.43, 0.16), vec3(1.0, 0.90, 0.68), smoothstep(0.0, 0.48, sun.y));
    float frontTransmission = (1. - .93 * uCloudStructure.x) * (1. - .85 * uCloudStructure.y);
    sky += sunColor * sunAbove * (sunDisc * 2.3 + sunHaze) * (1.0 - 0.82 * uStorm) * frontTransmission;

    float moonAbove = smoothstep(-0.025, 0.06, moon.y);
    float moonDisc = smoothstep(0.99957, 0.99968, moonAlign);
    float moonTexture = 0.78 + 0.22 * noise(dir.xz * 260.0);
    sky += vec3(0.62, 0.77, 1.0) * (moonDisc * moonTexture + pow(moonAlign, 100.0) * 0.078)
      * moonAbove * (1.0 - uDaylight) * (1.0 - 0.65 * uStorm) * frontTransmission;
    if (uDaylight < 0.65 && dir.y > 0.025) {
      float clearNight = 1. - smoothstep(.035,.65,uDaylight);
      float starVis = smoothstep(.025,.25,elev) * clearNight * (1.-moonDisc)
        * (1.-smoothstep(.18,.94,uStorm));
      float moonGlare = moonAbove * pow(moonAlign,25.) * .55;
      sky += vec3(.55,.71,1.) * starField(dir) * starVis * (1.-moonGlare);
      sky += galacticLight(dir, starVis * (1. - moonAbove * .34) * (1.-moonGlare));
    }

    // Composite from farther to nearer. Cloud transmittance also obscures the stars.
    if (uCloudCover > .018 && dir.y > .008 && uStormCeiling < .985) {
      if (uCloudLayers > .18 && uCloudBands.z > .005) {
        vec4 cirrus = upperClouds(dir, cloudMip, cloudAnchor);
        sky = mix(sky, cirrus.rgb, cirrus.a * uCloudBands.z);
      }
      if (uCloudLayers > .34 && uCloudBands.y > .005) {
        vec4 middle = middleClouds(dir, cloudMip, cloudAnchor);
        sky = mix(sky, middle.rgb, middle.a * uCloudBands.y);
      }
      CloudPalette palette = cloudPalette(sunAlign, sunColor, warmBand);
      if (uCloudBands.x > .005 && uCloudStructure.x < .999) {
        vec4 towers = convectiveClouds(dir, cloudProjection, cloudMip, mix(moon, sun, uDaylight), palette, cloudAnchor);
        sky = mix(sky, towers.rgb, towers.a * uCloudBands.x * (1. - uCloudStructure.x));
      }
      if ((uCloudCover > .34 || uCloudFront.w > .01) && uCloudBands.x > .005) {
        vec4 deck = marineDeck(dir, cloudMip, palette, cloudAnchor);
        sky = mix(sky, deck.rgb, deck.a * uCloudBands.x * (1. - .8 * uCloudStructure.y));
      }
      float closing = smoothstep(.62,.92,uStorm) * smoothstep(.015,.21,elev);
      sky = mix(sky, mix(horizon,zenith,.49), closing * mix(.22, .40, uCloudStructure.y));
    }

    if (uStormCeiling > .001 && dir.y > 0.) {
      sky = mix(sky, stormCeiling(dir, horizon, cloudMip), uStormCeiling * smoothstep(.001,.055,elev));
    }

    if (dir.y < 0.0) sky = mix(sky, horizon, smoothstep(0.0, 0.05, -dir.y));
    sky = marineMist(sky, cameraPosition, dir, 220., uSeaFog, uMistColor,
      uMistLightDirection, uMistLightColor, uMistLightStrength);
    gl_FragColor = vec4(max(sky, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface SkyAtmosphere {
  cloudCover: number;
  cloudLayers: number;
  storm: number;
  sunDirection: THREE.Vector3;
  moonDirection: THREE.Vector3;
  daylight: number;
  twilight?: number;
  horizonColor?: THREE.Color;
  fogColor?: THREE.Color;
  seaFog?: number;
  lightDirection?: THREE.Vector3;
  lightColor?: THREE.Color;
  lightStrength?: number;
  cloudDrift?: THREE.Vector4;
  highCloudDrift?: THREE.Vector2;
  cloudBands?: THREE.Vector3;
  cloudAltitudes?: THREE.Vector4;
  cloudStructure?: THREE.Vector2;
  cloudFront?: THREE.Vector4;
  cloudLight?: number;
  stormCeiling?: number;
}

const CLOUD_QUALITY: Record<ResolvedGraphicsProfile['cloudQuality'], number> = { off: 0, fast: 0, medium: 1, high: 2, ultra: 3 };

export class SkyDome {
  public readonly group = new THREE.Group();
  public readonly sunDirection = new THREE.Vector3(0.55, 0.42, -0.72).normalize();

  private readonly cloudNoise = createCloudNoise();
  private quality: ResolvedGraphicsProfile['cloudQuality'] = 'medium';
  private layers: ResolvedGraphicsProfile['cloudLayers'] = 'multi';
  private readonly uniforms = {
    uSunDirection: { value: this.sunDirection },
    uCloudNoise: { value: this.cloudNoise },
    uMoonDirection: { value: new THREE.Vector3(-0.55, -0.42, 0.72).normalize() },
    uHorizonColor: { value: new THREE.Color() },
    uMistColor: { value: new THREE.Color() },
    uSeaFog: { value: 0 },
    uMistLightStrength: { value: 0 },
    uMistLightDirection: { value: new THREE.Vector3(0, 1, 0) },
    uMistLightColor: { value: new THREE.Color() },
    uUseHorizonColor: { value: 0 },
    uDaylight: { value: 1 },
    uTwilight: { value: 0 },
    uCloudCover: { value: 0.42 },
    uCloudLayers: { value: 0.2 },
    uStorm: { value: 0 },
    uCloudBands: { value: new THREE.Vector3(1, 1, 1) },
    uCloudAltitudes: { value: new THREE.Vector4(1, 1, 1, 1) },
    uCloudStructure: { value: new THREE.Vector2() },
    uCloudFront: { value: new THREE.Vector4() },
    uCloudLight: { value: 1 },
    uCloudIndirect: { value: 0 },
    uStormCeiling: { value: 0 },
    uCloudDrift: { value: new THREE.Vector4() },
    uHighCloudDrift: { value: new THREE.Vector2() },
  };
  public readonly cloudShadows = new CloudShadows(this.uniforms);
  private readonly domeMesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;

  public constructor() {
    this.group.name = 'drift-sky-dome';

    this.domeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(260, 32, 20),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        uniforms: this.uniforms,
        defines: { DRIFT_CLOUD_QUALITY: CLOUD_QUALITY[this.quality] },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.domeMesh.renderOrder = -10;
    this.domeMesh.frustumCulled = false;
    this.group.add(this.domeMesh);
  }

  public setIndirectLighting(enabled: boolean): void {
    this.uniforms.uCloudIndirect.value = enabled ? 1 : 0;
  }

  public setCloudProfile(quality: ResolvedGraphicsProfile['cloudQuality'], layers: ResolvedGraphicsProfile['cloudLayers']): void {
    if (quality === this.quality && layers === this.layers) return;
    this.layers = layers;
    this.quality = quality;
    this.cloudShadows.invalidate();
    if (this.domeMesh.material.defines['DRIFT_CLOUD_QUALITY'] !== CLOUD_QUALITY[quality]) {
      this.domeMesh.material.defines['DRIFT_CLOUD_QUALITY'] = CLOUD_QUALITY[quality];
      this.domeMesh.material.needsUpdate = true;
    }
  }

  public setAtmosphere(state: SkyAtmosphere): void {
    this.sunDirection.copy(state.sunDirection);
    this.uniforms.uMoonDirection.value.copy(state.moonDirection);
    this.uniforms.uDaylight.value = state.daylight;
    this.uniforms.uTwilight.value = state.twilight ?? 0;
    this.uniforms.uCloudCover.value = this.quality === 'off' ? 0 : state.cloudCover;
    this.uniforms.uCloudLayers.value = this.layers === 'single' ? 0 : state.cloudLayers;
    this.uniforms.uStorm.value = state.storm;
    this.uniforms.uUseHorizonColor.value = state.horizonColor ? 1 : 0;
    if (state.horizonColor) this.uniforms.uHorizonColor.value.copy(state.horizonColor);
    this.uniforms.uSeaFog.value = state.seaFog ?? 0;
    this.uniforms.uMistLightStrength.value = state.lightStrength ?? 0;
    if (state.lightDirection) this.uniforms.uMistLightDirection.value.copy(state.lightDirection);
    if (state.lightColor) this.uniforms.uMistLightColor.value.copy(state.lightColor);
    if (state.fogColor) this.uniforms.uMistColor.value.copy(state.fogColor);
    if (state.cloudDrift) this.uniforms.uCloudDrift.value.copy(state.cloudDrift);
    if (state.cloudBands) this.uniforms.uCloudBands.value.copy(state.cloudBands);
    if (state.cloudAltitudes) this.uniforms.uCloudAltitudes.value.copy(state.cloudAltitudes);
    if (state.cloudStructure) this.uniforms.uCloudStructure.value.copy(state.cloudStructure);
    if (state.cloudFront) this.uniforms.uCloudFront.value.copy(state.cloudFront);
    else this.uniforms.uCloudFront.value.set(0, 0, 0, 0);
    this.uniforms.uCloudLight.value = state.cloudLight ?? 1;
    this.uniforms.uStormCeiling.value = this.quality === 'off' ? 0 : state.stormCeiling ?? 0;
    if (state.highCloudDrift) this.uniforms.uHighCloudDrift.value.copy(state.highCloudDrift);
  }

  public updateCloudShadows(renderer: THREE.WebGLRenderer, eye: THREE.Vector3, enabled: boolean, quality: GraphicsQuality): void {
    this.cloudShadows.update(renderer, eye, enabled, quality);
  }

  public dispose(): void {
    this.cloudShadows.dispose();
    this.domeMesh.geometry.dispose();
    this.domeMesh.material.dispose();
    this.cloudNoise.dispose();
  }
}
