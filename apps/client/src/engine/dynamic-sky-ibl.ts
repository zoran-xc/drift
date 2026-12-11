import * as THREE from 'three';
import type { GraphicsQuality, ResolvedGraphicsProfile, ToneMappingProfile } from '@drift/shared';
import { ATMOSPHERE_SKY_GLSL, type AtmosphereUniforms } from './atmosphere-scattering.js';

const BAKE_INTERVAL_MS = 250;
const ALTITUDE_DELTA = THREE.MathUtils.degToRad(1.5);
const AZIMUTH_DELTA = THREE.MathUtils.degToRad(3);
type IblMode = ResolvedGraphicsProfile['skyIbl'];

export function skyIblSize(quality: GraphicsQuality, mode: IblMode): number {
  if (mode === 'off') return 0;
  if (mode === 'high') return quality === 'ultra' ? 256 : 128;
  return quality === 'low' ? 64 : 128;
}

const SKY_VERTEX = /* glsl */ `
  varying vec3 vIblDirection;
  void main() {
    vIblDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = ATMOSPHERE_SKY_GLSL + /* glsl */ `
  varying vec3 vIblDirection;
  void main() {
    vec3 dir = normalize(vIblDirection);
    vec3 sky = driftSkyRadiance(dir) * (1.0 - .24 * uDriftSkyState.w);
    vec3 deep = vec3(.008, .032, .055) * (.25 + .75 * uDriftSkyState.x) * uDriftSkyTone;
    gl_FragColor = vec4(mix(deep, sky, smoothstep(-.19, .02, dir.y)), 1.0);
  }
`;

/** Owns the offscreen sky, the convolution scratch state and the environment texture. */
export class DynamicSkyIbl {
  private readonly supported: boolean;
  private readonly sky = new THREE.Scene();
  private readonly geometry = new THREE.SphereGeometry(12, 12, 8);
  private readonly material: THREE.ShaderMaterial;
  private pmrem: THREE.PMREMGenerator | null = null;
  private camera: THREE.CubeCamera | null = null;
  private target: THREE.WebGLRenderTarget | null = null;
  private size = 0;
  private mode: IblMode = 'off';
  private tone: ToneMappingProfile = 'realistic';
  private lastBake = -Infinity;
  private lastAltitude = 0;
  private lastAzimuth = 0;
  private bakedMode: IblMode = 'off';
  private bakedTone: ToneMappingProfile = 'realistic';
  private readonly bakedWeather = new THREE.Vector4();

  public constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene,
    private readonly uniforms: AtmosphereUniforms) {
    this.supported = renderer.extensions.has('EXT_color_buffer_float');
    this.material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, uniforms,
      side: THREE.BackSide, depthWrite: false, toneMapped: false,
    });
    const dome = new THREE.Mesh(this.geometry, this.material);
    dome.frustumCulled = false;
    this.sky.add(dome);
  }

  public configure(quality: GraphicsQuality, mode: IblMode, tone: ToneMappingProfile): void {
    this.mode = mode;
    this.tone = tone;
    this.size = this.supported ? skyIblSize(quality, mode) : 0;
    if (this.size === 0) this.releaseTargets();
  }

  public needsBake(nowMs: number): boolean {
    if (this.size === 0 || nowMs - this.lastBake < BAKE_INTERVAL_MS) return false;
    if (!this.target || this.camera?.renderTarget.width !== this.size || this.mode !== this.bakedMode || this.tone !== this.bakedTone) return true;
    const sun = this.uniforms.uDriftSkySun.value;
    const azimuth = Math.atan2(sun.z, sun.x) - this.lastAzimuth;
    const weather = this.uniforms.uDriftSkyState.value;
    return Math.abs(Math.asin(THREE.MathUtils.clamp(sun.y, -1, 1)) - this.lastAltitude) > ALTITUDE_DELTA
      || Math.abs(Math.atan2(Math.sin(azimuth), Math.cos(azimuth))) > AZIMUTH_DELTA
      || Math.abs(weather.x - this.bakedWeather.x) > .04 || Math.abs(weather.z - this.bakedWeather.z) > .04
      || Math.abs(weather.w - this.bakedWeather.w) > .04;
  }

  public update(nowMs: number, environmentIntensity: number): void {
    if (this.needsBake(nowMs)) {
      if (!this.camera || this.camera.renderTarget.width !== this.size) {
        this.releaseTargets();
        const cube = new THREE.WebGLCubeRenderTarget(this.size, {
          type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace, depthBuffer: false, generateMipmaps: false,
        });
        this.camera = new THREE.CubeCamera(.1, 30, cube);
        this.pmrem = new THREE.PMREMGenerator(this.renderer);
      }
      this.camera.update(this.renderer, this.sky);
      // fromScene in r172 hardcodes 256. A cube target keeps the requested face size.
      this.target = this.pmrem!.fromCubemap(this.camera.renderTarget.texture, this.target ?? undefined);
      this.target.texture.name = 'drift-dynamic-sky-ibl';
      this.scene.environment = this.target.texture;
      this.lastBake = nowMs;
      const sun = this.uniforms.uDriftSkySun.value;
      this.lastAltitude = Math.asin(THREE.MathUtils.clamp(sun.y, -1, 1));
      this.lastAzimuth = Math.atan2(sun.z, sun.x);
      this.bakedWeather.copy(this.uniforms.uDriftSkyState.value);
      this.bakedMode = this.mode;
      this.bakedTone = this.tone;
    }
    this.scene.environmentIntensity = this.scene.environment ? environmentIntensity : 1;
  }

  private releaseTargets(): void {
    if (this.target && this.scene.environment === this.target.texture) this.scene.environment = null;
    this.target?.dispose();
    this.camera?.renderTarget.dispose();
    this.pmrem?.dispose();
    this.target = null;
    this.camera = null;
    this.pmrem = null;
  }

  public dispose(): void {
    this.releaseTargets();
    this.material.dispose();
    this.geometry.dispose();
  }
}
