import * as THREE from 'three';
import { MALE_ANATOMY } from './humanoid-anatomy.js';

/** The wrist and palm are separate from the held item, but share its grip frame. */
export class FirstPersonGrip {
  public readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardMaterial({ color: 0xeec6aa, roughness: 0.68, metalness: 0.02 });
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly fingers: THREE.Mesh[] = [];
  private readonly thumb: THREE.Mesh;

  public constructor() {
    this.group.name = 'first-person-grip';
    // A rounded tapered forearm, pointing from the wrist down toward the lower-right edge.
    const forearm = this.mesh('forearm', new THREE.LatheGeometry([
      new THREE.Vector2(0, 0), new THREE.Vector2(0.025, 0.006),
      new THREE.Vector2(0.027, 0.035), new THREE.Vector2(0.038, 0.105),
      new THREE.Vector2(0.043, 0.194), new THREE.Vector2(0.037, MALE_ANATOMY.forearmLen),
      new THREE.Vector2(0, MALE_ANATOMY.forearmLen),
    ], 16));
    forearm.position.set(0.066, -0.010, 0.016);
    forearm.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0.16, -0.174, 0.145).normalize(),
    );

    const palm = this.mesh('palm', new THREE.SphereGeometry(1, 16, 12));
    palm.position.set(0.041, -0.004, 0.024);
    palm.scale.set(0.061, 0.040, 0.027);
    palm.rotation.z = -0.28;

    const fingerGeometry = new THREE.CapsuleGeometry(0.009, 0.025, 4, 8);
    for (let index = 0; index < 4; index++) {
      const finger = this.mesh(`finger-${index + 1}`, fingerGeometry);
      finger.scale.y = [1.03, 1.19, 1.10, 0.86][index]!;
      this.fingers.push(finger);
    }
    this.thumb = this.mesh('thumb', new THREE.CapsuleGeometry(0.013, 0.030, 4, 8));
    this.setHolding(false);
  }

  private mesh(name: string, geometry: THREE.BufferGeometry): THREE.Mesh {
    if (!this.geometries.includes(geometry)) this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  public setHolding(holding: boolean): void {
    for (const [index, finger] of this.fingers.entries()) {
      finger.position.set(holding ? 0.005 + index * 0.004 : -0.009 + index * 0.004,
        0.020 - index * 0.016, holding ? 0.025 + index * 0.001 : 0.018);
      finger.rotation.set(holding ? 0.48 : 0.15, holding ? 0.46 : 0.15, 1.27 - index * 0.10);
    }
    this.thumb.position.set(0.009, 0.033, holding ? 0.023 : 0.013);
    this.thumb.rotation.set(holding ? 0.62 : 0.30, -0.20, 0.96);
  }

  public applySkin(color: string, breadth: number, reach: number): void {
    this.material.color.set(color);
    this.group.scale.set(reach, breadth, breadth);
  }

  public dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.material.dispose();
  }
}
