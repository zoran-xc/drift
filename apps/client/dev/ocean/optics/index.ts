import type { WebGLRenderer } from 'three';
import type { OceanRenderer } from '../../../src/engine/ocean-renderer.js';
import { attachWaterOptics } from '../../../src/engine/water-optics-pass.js';
import { OPTICS_COLOR } from '../../../src/engine/water-optics.js';

export function createOpticalWater(ocean: OceanRenderer, renderer: WebGLRenderer) {
  return attachWaterOptics(ocean.mesh, renderer,
    'vec3 color=mix(glass,reflected,clamp(fresnel*.70+.10,0.,.92));', OPTICS_COLOR);
}
