import * as THREE from 'three';

/** Bottom and top of a strip on a rendered side face, in the owning group's local space. */
export interface WaterlineProbe {
  bottom: THREE.Vector3;
  top: THREE.Vector3;
  outward: THREE.Vector3;
  halfSpan: number;
}

type FaceFilter = (axis: 'x' | 'z', sign: number) => boolean;

/** Sample the actual box faces, including model rotation, scale and per-plank offsets. */
export function appendBoxWaterline(
  probes: WaterlineProbe[], geometry: THREE.BoxGeometry | Pick<THREE.BoxGeometry["parameters"], "width" | "height" | "depth">, matrix: THREE.Matrix4,
  include?: FaceFilter, shape = (point: THREE.Vector3) => point,
): void {
  const { width, height, depth } = "parameters" in geometry ? geometry.parameters : geometry;
  for (const axis of ['x', 'z'] as const) {
    const side = (axis === 'x' ? width : depth) * 0.5;
    const span = axis === 'x' ? depth : width;
    const along = new THREE.Vector3(axis === 'z' ? 1 : 0, 0, axis === 'x' ? 1 : 0)
      .applyMatrix3(new THREE.Matrix3().setFromMatrix4(matrix)).length() * span;
    const count = Math.max(1, Math.ceil(along / 0.40));
    for (const sign of [-1, 1]) {
      if (include && !include(axis, sign)) continue;
      const outward = new THREE.Vector3(axis === 'x' ? sign : 0, 0, axis === 'z' ? sign : 0).transformDirection(matrix);
      for (let i = 0; i < count; i += 1) {
        const u = span * ((i + .5) / count - .5);
        const x = axis === 'x' ? sign * side : u;
        const z = axis === 'z' ? sign * side : u;
        probes.push({
          bottom: shape(new THREE.Vector3(x, -height * .5, z)).applyMatrix4(matrix),
          top: shape(new THREE.Vector3(x, height * .5, z)).applyMatrix4(matrix),
          outward,
          halfSpan: along / (2 * count),
        });
      }
    }
  }
}
