import * as THREE from 'three';
import { GAME_CONFIG } from '@drift/shared';

export const MODEL_TILE = GAME_CONFIG.LEGACY_BLOCK_SIZE;
export const PLANK_X_OFFSETS = [-.54, -.18, .18, .54] as const;
export const BEAM_Z_OFFSETS = [-.46, .46] as const;
export const ROPE_CORNERS = [[-.54, -.46], [.54, -.46], [-.54, .46], [.54, .46]] as const;
export const BEAM_Y = -.04;
export const ROPE_Y = .015;

export function makeDeckPlank(): THREE.BoxGeometry { return new THREE.BoxGeometry(.32, .125, MODEL_TILE - .04); }
export function makeDeckBeam(): THREE.BoxGeometry { return new THREE.BoxGeometry(MODEL_TILE - .06, .085, .15); }
export function makeDeckRope(): THREE.BoxGeometry { return new THREE.BoxGeometry(.145, .165, .18); }

export function hashDeckGrid(gx: number, gy: number, gz: number, salt: number): number {
  const n = Math.sin(gx * 127.1 + gy * 311.7 + gz * 74.7 + salt * 19.19) * 43758.5453;
  return n - Math.floor(n);
}

export function setDeckPlankPose(model: THREE.Object3D, gx: number, gy: number, gz: number, plank: number): void {
  const length = .96 + hashDeckGrid(gx, gy, gz, plank + 1) * .07;
  const lift = (hashDeckGrid(gx, gy, gz, plank + 11) - .5) * .012;
  const pitch = (hashDeckGrid(gx, gy, gz, plank + 23) - .5) * .016;
  model.position.set(PLANK_X_OFFSETS[plank] ?? 0, .045 + lift, 0);
  model.rotation.set(pitch, 0, 0);
  model.scale.set(1, 1, length);
}
