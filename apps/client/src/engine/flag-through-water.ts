import * as THREE from 'three';
import type { RaftRenderer } from './raft-renderer.js';

/** Sea-plane refraction determines the two segments tested against the deck. */
export function flagEntryDistance(span: number, submerged: number, above: number): number {
  let low = 0, high = span;
  for (let i = 0; i < 9; i++) {
    const reach = (low + high) * .5;
    const left = span - reach;
    if (1.333 * reach / Math.hypot(reach, submerged) > left / Math.hypot(left, above)) high = reach;
    else low = reach;
  }
  return (low + high) * .5;
}

export class FlagThroughWater {
  private readonly uniforms = {
    uFlagThroughWater: { value: new THREE.Vector3() },
    uFlagMarkerAxis: { value: new THREE.Vector3() },
    uFlagTransmission: { value: 0 },
  };
  private readonly entry = new THREE.Vector3();

  public attach(surface: THREE.Object3D): void {
    if (surface instanceof THREE.Mesh && surface.material instanceof THREE.ShaderMaterial) {
      Object.assign(surface.material.uniforms, this.uniforms);
    }
  }

  public update(eye: THREE.Vector3, raft: RaftRenderer, waveHeight: (x: number, z: number) => number): void {
    this.uniforms.uFlagTransmission.value = 0;
    const depth = waveHeight(eye.x, eye.z) - eye.y;
    if (depth <= -.09) return;
    const center = this.uniforms.uFlagThroughWater.value;
    if (!raft.getFlagGlowPose(center, this.uniforms.uFlagMarkerAxis.value)) return;
    const distance = center.distanceTo(eye);
    if (distance > 30) return;
    const span = Math.hypot(center.x - eye.x, center.z - eye.z);
    const surface = waveHeight((center.x + eye.x) * .5, (center.z + eye.z) * .5);
    if (center.y <= surface) return;
    const reach = flagEntryDistance(span, Math.max(.02, surface - eye.y), center.y - surface);
    this.entry.copy(eye).lerp(center, span > .001 ? reach / span : 0);
    this.entry.y = surface;
    // A sail or deck between the eye and stick still wins; don't paint a beacon
    // over wood. The water mesh handles the exact, moving Snell window.
    if (!raft.obscuresFlagGlow(eye, this.entry) && !raft.obscuresFlagGlow(this.entry, center)) {
      this.uniforms.uFlagTransmission.value = 1 - THREE.MathUtils.smoothstep(distance, 18, 30);
    }
  }
}
