import type { Camera, Mesh, Object3D, Scene, Vector3, Vector4, WebGLRenderer } from 'three';
import type { GraphicsQuality, SeaState } from '@drift/shared';
import type { AtmosphereViewUniforms } from '../atmosphere-scattering.js';
import type { OceanAtmosphere } from '../ocean-atmosphere.js';
import type { OpaqueWaterCapture } from '../water-optics-pass.js';

export function createFftWater(renderer: WebGLRenderer, withOptics: boolean, quality: GraphicsQuality,
  captureForIndirect: boolean, atmosphere: AtmosphereViewUniforms): {
  mesh: Mesh;
  renderOpaque?: (scene: Scene, camera: Camera, omit?: readonly Object3D[]) => OpaqueWaterCapture | undefined;
  setCurrent(x: number, z: number): void;
  setImpacts(sources: readonly Vector4[]): void;
  update(dt: number, waveTime: number, sea: SeaState, environment: OceanAtmosphere, camera: Camera, raft: Vector3): void;
  dispose(): void;
};
