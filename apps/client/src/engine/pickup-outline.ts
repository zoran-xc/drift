import * as THREE from 'three';

type OutlineSource = THREE.BufferGeometry | THREE.Texture;

function spriteEdges(texture: THREE.Texture): THREE.BufferGeometry | null {
  const canvas = texture.image;
  if (!(canvas instanceof HTMLCanvasElement)) return null;
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d')?.getImageData(0, 0, width, height).data;
  if (!pixels) return null;
  const opaque = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && pixels[(y * width + x) * 4 + 3]! > 127;
  const positions: number[] = [];
  const line = (a: number, b: number, c: number, d: number) =>
    positions.push(a / width - .5, .5 - b / height, .014, c / width - .5, .5 - d / height, .014);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!opaque(x, y)) continue;
    if (!opaque(x, y - 1)) line(x, y, x + 1, y);
    if (!opaque(x, y + 1)) line(x, y + 1, x + 1, y + 1);
    if (!opaque(x - 1, y)) line(x, y, x, y + 1);
    if (!opaque(x + 1, y)) line(x + 1, y, x + 1, y + 1);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
}

/** Highlights the selected mesh itself, never a ring or rectangle on the ground. */
export class PickupOutline {
  private readonly group = new THREE.Group();
  private readonly material = new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, depthWrite: false, toneMapped: false,
  });
  private readonly outlines = new Map<OutlineSource, THREE.BufferGeometry>();
  private readonly worldToTarget = new THREE.Matrix4();
  private readonly location = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private target: THREE.Object3D | null = null;

  public get mesh(): THREE.Group { return this.group; }

  public update(target: THREE.Object3D | null, camera: THREE.Camera): void {
    if (target !== this.target) {
      this.group.removeFromParent();
      this.group.clear();
      this.target = target;
      if (target) this.attach(target);
    }
    if (!target) return;
    const distance = target.getWorldPosition(this.location).distanceTo(camera.getWorldPosition(this.eye));
    this.material.opacity = THREE.MathUtils.lerp(.92, .24, THREE.MathUtils.smoothstep(distance, 1, 4.2));
  }

  private attach(target: THREE.Object3D): void {
    target.updateWorldMatrix(true, true);
    this.worldToTarget.copy(target.matrixWorld).invert();
    const seenSprites = new Set<THREE.Texture>();
    target.traverse(object => {
      if (!(object instanceof THREE.Mesh) || object.userData['pickupOutline'] === false) return;
      const material = object.material;
      const sprite: THREE.Texture | undefined = !Array.isArray(material) && material.alphaTest > 0 ? material.map : undefined;
      if (sprite && seenSprites.has(sprite)) return;
      if (sprite) seenSprites.add(sprite);
      const key = sprite ?? object.geometry;
      let geometry = this.outlines.get(key);
      if (!geometry) {
        geometry = sprite ? spriteEdges(sprite) ?? undefined : new THREE.EdgesGeometry(object.geometry, 42);
        if (!geometry) return;
        this.outlines.set(key, geometry);
      }
      const outline = new THREE.LineSegments(geometry, this.material);
      outline.name = 'pickup-white-outline';
      outline.renderOrder = 5;
      outline.matrixAutoUpdate = false;
      outline.matrix.multiplyMatrices(this.worldToTarget, object.matrixWorld);
      if (sprite) outline.matrix.scale(new THREE.Vector3(.34, .34, 1));
      else outline.matrix.scale(new THREE.Vector3(1.012, 1.012, 1.012));
      this.group.add(outline);
    });
    target.add(this.group);
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    // The source geometry stays owned by its respective renderer/model.
    for (const geometry of this.outlines.values()) geometry.dispose();
    this.outlines.clear();
    this.material.dispose();
    this.target = null;
  }
}
