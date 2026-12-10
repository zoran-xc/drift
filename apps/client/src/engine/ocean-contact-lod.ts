import { MathUtils, type Camera } from 'three';

/** CSS-pixel projection keeps effect importance stable across renderer quality/DPR. */
export class OceanContactLod {
  private viewZx = 0;
  private viewZy = 0;
  private viewZz = 1;
  private viewZw = 0;
  private perspective = true;
  private x = 0;
  private z = 0;
  private range = 52;
  public pixelsPerMeterAtUnitDepth = 640;

  public update(camera: Camera, cssHeight: number, range: number): void {
    camera.updateWorldMatrix(true, false);
    const projection = camera.projectionMatrix.elements;
    const model = camera.matrixWorld.elements;
    const inverse = camera.matrixWorldInverse.elements;
    this.x = model[12]!;
    this.z = model[14]!;
    this.viewZx = inverse[2]!;
    this.viewZy = inverse[6]!;
    this.viewZz = inverse[10]!;
    this.viewZw = inverse[14]!;
    this.perspective = projection[11] !== 0;
    this.range = range;
    this.pixelsPerMeterAtUnitDepth = 0.5 * Math.max(1, cssHeight) * Math.abs(projection[5]!);
  }

  public pixels(x: number, y: number, z: number, sizeMeters: number): number {
    const depth = -(x * this.viewZx + y * this.viewZy + z * this.viewZz + this.viewZw);
    if (depth < -sizeMeters * 0.5) return 0;
    return sizeMeters * this.pixelsPerMeterAtUnitDepth / (this.perspective ? Math.max(0.38, depth) : 1);
  }

  public distanceGain(x: number, z: number): number {
    const ratioSq = ((x - this.x) ** 2 + (z - this.z) ** 2) / (this.range * this.range);
    return 1 - MathUtils.smoothstep(ratioSq, 0.36, 1);
  }
}
