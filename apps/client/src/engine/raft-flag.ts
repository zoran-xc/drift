import * as THREE from 'three';
import { getShipFlagLocal, type ConstructData } from '@drift/shared';

const UP = new THREE.Vector3(0, 1, 0);
const COLUMNS = 10;
const ROWS = 3;
const LENGTH = .64;

/** One small cloth marker per raft, mounted at the same deck-local anchor the server uses. */
export class RaftFlag {
  public readonly group = new THREE.Group();
  private readonly fabric = new THREE.BufferGeometry();
  private readonly clothPivot = new THREE.Group();
  private readonly positions = new THREE.Float32BufferAttribute(new Float32Array((COLUMNS + 1) * (ROWS + 1) * 3), 3);
  private readonly geometry: THREE.BufferGeometry[] = [];
  private readonly wood: THREE.MeshStandardMaterial;
  private readonly ties = new THREE.MeshStandardMaterial({ color: 0x514334, roughness: 1 });
  private readonly glow = new THREE.MeshStandardMaterial({
    color: 0x91b882, emissive: 0x80c576, emissiveIntensity: .47, roughness: .72,
  });
  private readonly red = new THREE.MeshStandardMaterial({
    color: 0xdf3828, emissive: 0x8c2118, emissiveIntensity: .12,
    vertexColors: true, roughness: .96, side: THREE.DoubleSide,
  });
  private readonly glowStick: THREE.Mesh;
  private lastTime = -Infinity;
  private lastChop = -1;
  private lastWind = -1;

  public constructor(woodTexture: THREE.Texture) {
    this.group.name = 'drift-raft-center-flag';
    this.group.visible = false;
    this.wood = new THREE.MeshStandardMaterial({ color: 0xa3815b, map: woodTexture, roughness: .93, flatShading: true });
    const foot = new THREE.Vector3(0, .009, 0);
    const fork = new THREE.Vector3(.034, .53, -.006);
    const top = new THREE.Vector3(.09, 1.98, .023);
    this.stick(foot, fork, .034, .024);
    this.stick(fork, top, .024, .012);
    this.glowStick = this.attachGlowStick(fork, top);
    const joint = new THREE.Vector3(.018, .39, -.006);
    this.brace(new THREE.Vector3(-.24, .016, .045), joint, .068);
    this.brace(new THREE.Vector3(.07, .016, -.22), joint, .055);
    this.brace(new THREE.Vector3(.15, .016, .119), joint, .061);
    for (const height of [.33, .359, .39, 1.578, 1.902]) {
      const wrap = new THREE.TorusGeometry(height > 1 ? .018 : .035, .005, 4, 8).rotateX(Math.PI / 2);
      const tie = new THREE.Mesh(wrap, this.ties);
      tie.position.set(height > 1 ? .076 : .019, height, height > 1 ? .018 : -.003);
      this.group.add(tie);
      this.geometry.push(wrap);
    }

    this.positions.setUsage(THREE.DynamicDrawUsage);
    this.fabric.setAttribute('position', this.positions);
    const colors: number[] = [], indices: number[] = [];
    const color = new THREE.Color();
    for (let x = 0; x <= COLUMNS; x++) for (let y = 0; y <= ROWS; y++) {
      const id = x * (ROWS + 1) + y;
      color.setRGB(1, .87 + .044 * y, .84 + .035 * (x % 4));
      colors.push(color.r, color.g, color.b);
      if (x && y) {
        indices.push(id - ROWS - 2, id - 1, id, id - ROWS - 2, id, id - ROWS - 1);
      }
    }
    this.fabric.setIndex(indices);
    this.fabric.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.fabric.boundingSphere = new THREE.Sphere(new THREE.Vector3(.32, 1.72, 0), .66);
    const cloth = new THREE.Mesh(this.fabric, this.red);
    cloth.name = 'red-cloth-pennant';
    cloth.castShadow = true;
    this.clothPivot.position.set(.078, 0, .022);
    this.clothPivot.add(cloth);
    this.group.add(this.clothPivot);
    this.update(0, .20);
  }

  public sync(raft: ConstructData): void {
    const anchor = getShipFlagLocal(raft);
    this.group.visible = anchor !== null;
    if (anchor) this.group.position.set(anchor.x, anchor.y, anchor.z);
  }

  private attach(geometry: THREE.BufferGeometry, start: THREE.Vector3, end: THREE.Vector3): void {
    const mesh = new THREE.Mesh(geometry, this.wood);
    mesh.position.copy(start).lerp(end, .5);
    mesh.quaternion.setFromUnitVectors(UP, end.clone().sub(start).normalize());
    mesh.castShadow = true;
    this.geometry.push(geometry);
    this.group.add(mesh);
  }

  private attachGlowStick(fork: THREE.Vector3, top: THREE.Vector3): THREE.Mesh {
    const axis = top.clone().sub(fork).normalize();
    const rotation = new THREE.Quaternion().setFromUnitVectors(UP, axis);
    const offset = new THREE.Vector3(-.021, 0, 0).applyQuaternion(rotation);

    // A steady marker, not a lamp: no point light, halo, or shadow allocation.
    const tube = new THREE.CylinderGeometry(.010, .010, .24, 8);
    const rod = new THREE.Mesh(tube, this.glow);
    rod.name = 'flagpole-glow-stick';
    rod.position.copy(top).add(offset).addScaledVector(axis, -.044);
    rod.quaternion.copy(rotation);
    this.group.add(rod);

    const wrap = new THREE.TorusGeometry(.017, .0027, 4, 12).rotateX(Math.PI / 2).scale(1.32,1,1);
    for (const belowTip of [.065, .121]) {
      const tie = new THREE.Mesh(wrap, this.ties);
      tie.position.copy(top).addScaledVector(offset, .5).addScaledVector(axis, -belowTip);
      tie.quaternion.copy(rotation);
      this.group.add(tie);
    }
    this.geometry.push(tube, wrap);
    return rod;
  }

  private stick(start: THREE.Vector3, end: THREE.Vector3, base: number, tip: number): void {
    this.attach(new THREE.CylinderGeometry(tip, base, start.distanceTo(end), 7), start, end);
  }

  private brace(start: THREE.Vector3, end: THREE.Vector3, width: number): void {
    this.attach(new THREE.BoxGeometry(width, start.distanceTo(end), .026), start, end);
  }

  public getGlowPose(center: THREE.Vector3, axis: THREE.Vector3): boolean {
    if (!this.group.visible) return false;
    this.glowStick.getWorldPosition(center);
    axis.set(0, 1, 0).transformDirection(this.glowStick.matrixWorld);
    return true;
  }

  public update(time: number, chop: number, localHeading = 0, windSpeed = 5): void {
    // World X/Z heading becomes a local Y rotation. The narrow sleeve at the pole stays fixed.
    this.clothPivot.rotation.y = -localHeading;
    const wind = THREE.MathUtils.clamp(windSpeed / 13, 0, 1);
    if (time === this.lastTime && chop === this.lastChop && wind === this.lastWind) return;
    this.lastTime = time;
    this.lastChop = chop;
    this.lastWind = wind;
    const strength = .026 + wind * .075 + chop * .018;
    for (let x = 0; x <= COLUMNS; x++) {
      const u = x / COLUMNS;
      for (let y = 0; y <= ROWS; y++) {
        const v = y / ROWS - .5;
        const taper = 1 - .985 * u;
        const wave = x === 0 ? 0 : (Math.sin(u * 10 - time * (3.5 + chop * 2)) * .75 +
          Math.sin(u * 19 - time * 7.2) * .25) * strength * u;
        const clothX = u * LENGTH * (.48 + .52 * wind) + v * (1 - u) * .015;
        this.positions.setXYZ(x * (ROWS + 1) + y, clothX, 1.742 + v * .342 * taper - (.22 - wind * .18) * u * u + .24 * wave, wave);
      }
    }
    this.positions.needsUpdate = true;
    this.fabric.computeVertexNormals();
  }

  public dispose(): void {
    this.fabric.dispose();
    for (const geometry of this.geometry) geometry.dispose();
    this.wood.dispose();
    this.ties.dispose();
    this.red.dispose();
    this.glow.dispose();
  }
}
