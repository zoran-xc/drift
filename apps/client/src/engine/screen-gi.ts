import * as THREE from 'three';
import type { OpaqueWaterCapture } from './water-optics-pass.js';
import { SCREEN_GI_FRAGMENT, SCREEN_GI_RECEIVER_DECLARATIONS } from './screen-gi-shader.js';

type GiQuality = 'medium' | 'high';
type Patched = {
  previous: THREE.Material['onBeforeCompile'];
  cacheKey: THREE.Material['customProgramCacheKey'];
  compile: THREE.Material['onBeforeCompile'];
  onDispose: () => void;
};

/** One diffuse bounce from the current screen only. No capture of an already GI-lit frame. */
export class ScreenGi {
  private readonly target: THREE.WebGLRenderTarget | null;
  private readonly material: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly triangle = new THREE.BufferGeometry();
  private readonly patched = new Map<THREE.Material, Patched>();
  private readonly receiver = {
    uDriftGiEnabled: { value: false },
    uDriftGiResult: { value: null as THREE.Texture | null },
    uDriftGiProjection: { value: new THREE.Matrix4() },
    uDriftGiSize: { value: new THREE.Vector2(1, 1) },
  };
  private quality: GiQuality | null = null;
  private scanIn = 0;
  private previousRoot: THREE.Scene | null = null;

  public constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target = renderer.extensions.has('EXT_color_buffer_float')
      ? new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
        depthBuffer: false, stencilBuffer: false,
      })
      : null;
    if (this.target) this.target.texture.name = 'drift-screen-diffuse-bounce';
    this.receiver.uDriftGiResult.value = this.target?.texture ?? null;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uSceneColor: { value: null },
        uSceneDepth: { value: null },
        uDepthTexel: { value: new THREE.Vector2() },
        uProjection: this.receiver.uDriftGiProjection,
        uInverseProjection: { value: new THREE.Matrix4() },
        uSamples: { value: 8 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = position.xy * .5 + .5;
          gl_Position = vec4(position.xy, 0., 1.);
        }`,
      fragmentShader: SCREEN_GI_FRAGMENT,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    });
    this.triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const quad = new THREE.Mesh(this.triangle, this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Before rendering the reused opaque color/depth capture: no GI feedback or history. */
  public prepare(scene: THREE.Scene, quality: GiQuality | null): void {
    this.receiver.uDriftGiEnabled.value = false;
    if (!this.target || !quality) {
      this.quality = null;
      this.scanIn = 0;
      return;
    }
    this.quality = quality;
    if (this.previousRoot === scene && --this.scanIn > 0) return;
    this.previousRoot = scene;
    this.scanIn = 25;
    scene.traverse(this.scan);
  }

  /** Enables sampling for this frame only when a fresh opaque capture was produced. */
  public compute(capture: OpaqueWaterCapture | undefined, camera: THREE.Camera): void {
    const quality = this.quality;
    const target = this.target;
    if (!target || !capture || !quality || capture.width < 4 || capture.height < 4) return;
    const width = Math.max(2, Math.ceil(capture.width * .5));
    const height = Math.max(2, Math.ceil(capture.height * .5));
    if (target.width !== width || target.height !== height) target.setSize(width, height);
    const u = this.material.uniforms;
    u.uSceneColor!.value = capture.color;
    u.uSceneDepth!.value = capture.depth;
    u.uDepthTexel!.value.set(1 / capture.width, 1 / capture.height);
    u.uProjection!.value.copy(camera.projectionMatrix);
    u.uInverseProjection!.value.copy(camera.projectionMatrixInverse);
    u.uSamples!.value = quality === 'high' ? 16 : 8;

    const previous = this.renderer.getRenderTarget();
    const face = this.renderer.getActiveCubeFace();
    const mip = this.renderer.getActiveMipmapLevel();
    try {
      this.renderer.setRenderTarget(target);
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(previous, face, mip);
    }
    this.receiver.uDriftGiSize.value.set(width, height);
    this.receiver.uDriftGiEnabled.value = true;
  }

  private scan = (object: THREE.Object3D): void => {
    if (!(object instanceof THREE.Mesh)) return;
    if (Array.isArray(object.material)) {
      for (const material of object.material) this.patch(material);
    } else this.patch(object.material);
  };

  private patch(material: THREE.Material): void {
    if (!(material instanceof THREE.MeshStandardMaterial) || material.transparent || !material.depthWrite
      || this.patched.has(material)) return;
    const previous = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey;
    const compile: THREE.Material['onBeforeCompile'] = (shader, renderer) => {
      previous.call(material, shader, renderer);
      const marker = '#include <lights_fragment_end>';
      if (!shader.fragmentShader.includes(marker)) return;
      Object.assign(shader.uniforms, this.receiver);
      shader.fragmentShader = SCREEN_GI_RECEIVER_DECLARATIONS + shader.fragmentShader.replace(marker,
        marker + /* glsl */ `
        if (uDriftGiEnabled) {
          reflectedLight.indirectDiffuse += material.diffuseColor * driftBounce(-vViewPosition);
        }`);
    };
    const onDispose = () => this.unpatch(material);
    material.onBeforeCompile = compile;
    material.customProgramCacheKey = () => `${cacheKey.call(material)}|drift-diffuse-bounce-1`;
    material.addEventListener('dispose', onDispose);
    material.needsUpdate = true;
    this.patched.set(material, { previous, cacheKey, compile, onDispose });
  }

  private unpatch(material: THREE.Material): void {
    const patch = this.patched.get(material);
    if (!patch) return;
    material.removeEventListener('dispose', patch.onDispose);
    if (material.onBeforeCompile === patch.compile) {
      material.onBeforeCompile = patch.previous;
      material.customProgramCacheKey = patch.cacheKey;
      material.needsUpdate = true;
    }
    this.patched.delete(material);
  }

  public dispose(): void {
    this.receiver.uDriftGiEnabled.value = false;
    this.receiver.uDriftGiResult.value = null;
    for (const material of this.patched.keys()) this.unpatch(material);
    this.target?.dispose();
    this.triangle.dispose();
    this.material.dispose();
  }
}
