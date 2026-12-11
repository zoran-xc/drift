import * as THREE from 'three';
import { OPTICS_FUNCTIONS } from './water-optics.js';

export interface OpaqueWaterCapture {
  readonly color: THREE.Texture;
  readonly depth: THREE.DepthTexture;
  readonly width: number;
  readonly height: number;
}

export interface OpticalWater {
  renderOpaque(scene: THREE.Scene, camera: THREE.Camera, omit?: readonly THREE.Object3D[]): OpaqueWaterCapture | undefined;
  dispose(): void;
}

export function attachWaterOptics(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>,
  renderer: THREE.WebGLRenderer, colorStage: string, opticalColor: string, scale = .70, shadeWater = true): OpticalWater {
  const material = mesh.material;
  const original = material.fragmentShader;
  if (shadeWater && (!original.includes(colorStage) || !original.includes('void main() {'))) {
    throw new Error('Ocean optics needs the shared water color stage');
  }
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    stencilBuffer: false,
  });
  target.texture.name = 'drift-water-scene-capture';
  const capture: OpaqueWaterCapture = {
    get color() { return target.texture; },
    get depth() { return target.depthTexture!; },
    get width() { return target.width; },
    get height() { return target.height; },
  };
  const size = new THREE.Vector2();
  const uniforms = {
    uOpticsScene: { value: target.texture },
    uOpticsDepth: { value: target.depthTexture },
    uOpticsViewport: { value: size },
    uOpticsProjection: { value: new THREE.Matrix4() },
    uOpticsInvProjection: { value: new THREE.Matrix4() },
    uOpticsCaptureSize: { value: new THREE.Vector2() },
  };
  if (shadeWater) {
    Object.assign(material.uniforms, uniforms);
    material.fragmentShader = original.replace('void main() {', OPTICS_FUNCTIONS + '\nvoid main() {').replace(colorStage, opticalColor);
    material.needsUpdate = true;
  }
  let disposed = false;
  const visibility: boolean[] = [];

  return {
    renderOpaque(scene, camera, omit = []) {
      if (disposed || !mesh.visible) return;
      renderer.getDrawingBufferSize(size);
      const width = Math.max(1, Math.round(size.x * scale));
      const height = Math.max(1, Math.round(size.y * scale));
      if (target.width !== width || target.height !== height) target.setSize(width, height);
      uniforms.uOpticsCaptureSize.value.set(width, height);

      const previous = renderer.getRenderTarget();
      const face = renderer.getActiveCubeFace();
      const mip = renderer.getActiveMipmapLevel();
      try {
        mesh.visible = false;
        for (let i = 0; i < omit.length; i++) {
          visibility[i] = omit[i]!.visible;
          omit[i]!.visible = false;
        }
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(previous, face, mip);
        for (let i = 0; i < omit.length; i++) omit[i]!.visible = visibility[i]!;
        mesh.visible = true;
      }
      uniforms.uOpticsProjection.value.copy(camera.projectionMatrix);
      uniforms.uOpticsInvProjection.value.copy(camera.projectionMatrixInverse);
      return capture;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (shadeWater) {
        material.fragmentShader = original;
        for (const key of Object.keys(uniforms)) delete material.uniforms[key];
        material.needsUpdate = true;
      }
      target.dispose();
    },
  };
}
