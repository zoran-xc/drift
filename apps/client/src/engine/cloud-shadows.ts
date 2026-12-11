import * as THREE from 'three';
import { GAME_CONFIG, type GraphicsQuality } from '@drift/shared';
import { CLOUD_GLSL, CLOUD_PARAMS_GLSL } from './cloud-shader.js';

const MAP_SIZE = 96;
const WORLD_SPAN = 480;
const CENTER_STEP = 32;
const UPDATE_INTERVAL_MS = 86;

export function createCloudShadowUniforms() {
  return {
    uDriftCloudMap: { value: null as THREE.Texture | null },
    uDriftCloudMapOrigin: { value: new THREE.Vector2() },
    uDriftCloudMapInvSize: { value: 1 / WORLD_SPAN },
    uDriftCloudLightSlope: { value: new THREE.Vector2() },
    uDriftCloudStrength: { value: 0 },
  };
}

export type CloudShadowUniforms = ReturnType<typeof createCloudShadowUniforms>;

export const CLOUD_SHADOW_SAMPLE_GLSL = /* glsl */ `
  uniform sampler2D uDriftCloudMap;
  uniform vec2 uDriftCloudMapOrigin, uDriftCloudLightSlope;
  uniform float uDriftCloudMapInvSize, uDriftCloudStrength;
  float driftCloudVisibility(vec3 worldPosition) {
    if (uDriftCloudStrength < .001) return 1.;
    vec2 atSea = worldPosition.xz - uDriftCloudLightSlope * (worldPosition.y - ${GAME_CONFIG.SEA_LEVEL.toFixed(2)});
    vec2 uv = (atSea - uDriftCloudMapOrigin) * uDriftCloudMapInvSize;
    float edge = max(abs(uv.x - .5),abs(uv.y - .5));
    if (edge >= .5) return 1.;
    float opacity = 1. - texture2D(uDriftCloudMap,uv).r;
    return 1. - opacity * uDriftCloudStrength * (1. - smoothstep(.42,.5,edge));
  }
`;

export const CLOUD_SHADOW_RECEIVER_GLSL = CLOUD_SHADOW_SAMPLE_GLSL + /* glsl */ `
  uniform float uDriftCloudReceiverEnabled;
  float driftCloudReceiver(vec3 worldPosition) {
    if (uDriftCloudReceiverEnabled < .5) return 1.;
    return driftCloudVisibility(worldPosition);
  }
`;

interface CloudFieldUniforms {
  uSunDirection: THREE.IUniform<THREE.Vector3>;
  uMoonDirection: THREE.IUniform<THREE.Vector3>;
  uDaylight: THREE.IUniform<number>;
  uCloudCover: THREE.IUniform<number>;
  uCloudLayers: THREE.IUniform<number>;
  uStorm: THREE.IUniform<number>;
  uStormCeiling: THREE.IUniform<number>;
  uCloudDrift: THREE.IUniform<THREE.Vector4>;
  uHighCloudDrift: THREE.IUniform<THREE.Vector2>;
  uCloudBands: THREE.IUniform<THREE.Vector3>;
  uCloudAltitudes: THREE.IUniform<THREE.Vector4>;
  uCloudStructure: THREE.IUniform<THREE.Vector2>;
  uCloudFront: THREE.IUniform<THREE.Vector4>;
  uCloudLight: THREE.IUniform<number>;
  uCloudIndirect: THREE.IUniform<number>;
  uCloudNoise: THREE.IUniform<THREE.Data3DTexture>;
}

const FRAGMENT = /* glsl */ `
  precision highp float;
  #define DRIFT_CLOUD_QUALITY 1
  ${CLOUD_PARAMS_GLSL}
  in vec2 vUv;
  out vec4 shadowPixel;
  uniform vec2 uMapOrigin;
  uniform float uWorldSpan;
  uniform vec3 uProjectLight;
  float hash(vec2 p) { return .5; } // Shadow texels use stable ray samples, without screen grain.
  ${CLOUD_GLSL}
  void main() {
    vec2 world = uMapOrigin + vUv * uWorldSpan;
    float visibility = cloudColumnVisibility(uProjectLight, cloudWorldAnchor(world));
    shadowPixel = vec4(vec3(visibility),1.);
  }
`;

/** Camera-centered light visibility buffer. Drift's sky and map share density and cloud phases. */
export class CloudShadows {
  public readonly uniforms = createCloudShadowUniforms();
  private readonly target = new THREE.WebGLRenderTarget(MAP_SIZE, MAP_SIZE, {
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  private readonly mapOrigin = new THREE.Vector2();
  private readonly mapLight = new THREE.Vector3();
  private readonly light = new THREE.Vector3();
  private readonly viewport = new THREE.Vector4();
  private readonly scissor = new THREE.Vector4();
  private readonly camera = new THREE.Camera();
  private readonly draw: THREE.Mesh<THREE.PlaneGeometry, THREE.RawShaderMaterial>;
  private nextUpdate = 0;
  private lastCover = -1;
  private lastCeiling = -1;

  public constructor(private readonly field: CloudFieldUniforms) {
    this.target.texture.name = 'drift-cloud-visibility';
    this.uniforms.uDriftCloudMap.value = this.target.texture;
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...field,
        uMapOrigin: { value: this.mapOrigin },
        uProjectLight: { value: this.mapLight },
        uWorldSpan: { value: WORLD_SPAN },
      },
      vertexShader: /* glsl */ `
        in vec3 position;
        out vec2 vUv;
        void main() {
          vUv = position.xy * .5 + .5;
          gl_Position = vec4(position.xy, 0., 1.);
        }`,
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      toneMapped: false,
    });
    this.draw = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    this.draw.frustumCulled = false;
  }

  public invalidate(): void {
    this.nextUpdate = 0;
  }

  public update(renderer: THREE.WebGLRenderer, eye: THREE.Vector3, enabled: boolean, quality: GraphicsQuality): void {
    const cover = this.field.uCloudCover.value;
    const ceiling = this.field.uStormCeiling.value;
    // Match the scene's dominant sun/moon; the map has no reason to run near the horizon.
    this.light.copy((this.field.uSunDirection.value.y > 0 ? this.field.uSunDirection : this.field.uMoonDirection).value).normalize();
    if (!enabled || cover <= .018 || this.light.y <= .04) {
      this.uniforms.uDriftCloudStrength.value = 0;
      this.nextUpdate = 0;
      return;
    }
    const x = Math.round(eye.x / CENTER_STEP) * CENTER_STEP - WORLD_SPAN * .5;
    const z = Math.round(eye.z / CENTER_STEP) * CENTER_STEP - WORLD_SPAN * .5;
    const now = performance.now();
    const changed = this.mapOrigin.x !== x || this.mapOrigin.y !== z ||
      this.mapLight.distanceToSquared(this.light) > .003 ||
      Math.abs(this.lastCover - cover) > .035 || Math.abs(this.lastCeiling - ceiling) > .055;
    if (!changed && now < this.nextUpdate) return;
    this.nextUpdate = now + (quality === 'low' ? 135 : UPDATE_INTERVAL_MS);
    this.lastCover = cover;
    this.lastCeiling = ceiling;
    this.mapOrigin.set(x, z);
    this.mapLight.copy(this.light);

    const target = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    const scissorTest = renderer.getScissorTest();
    renderer.getViewport(this.viewport);
    renderer.getScissor(this.scissor);
    try {
      renderer.setScissorTest(false);
      renderer.setRenderTarget(this.target);
      renderer.render(this.draw, this.camera);
    } finally {
      renderer.setViewport(this.viewport);
      renderer.setScissor(this.scissor);
      renderer.setRenderTarget(target, face, mip);
      renderer.setScissorTest(scissorTest);
    }
    this.uniforms.uDriftCloudMapOrigin.value.copy(this.mapOrigin);
    this.uniforms.uDriftCloudLightSlope.value.set(this.mapLight.x / this.mapLight.y, this.mapLight.z / this.mapLight.y);
    this.uniforms.uDriftCloudStrength.value = THREE.MathUtils.smoothstep(this.mapLight.y, .04, .20);
  }

  public dispose(): void {
    this.draw.geometry.dispose();
    this.draw.material.dispose();
    this.target.dispose();
  }
}
