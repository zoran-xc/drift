import {
  getConstructGridSize, getShipFlagAnchor, isRaftFoundation, sampleOceanCurrent, type ConstructData,
  type FlotsamPosition,
} from '@drift/shared';

export const PASSAGE = {
  entryNear: 42,
  entryFar: 63,
  downstreamLimit: 55,
  maxPerShip: 17,
  /** World-space separation is checked separately; this measures spacing along the stream. */
  minLongitudinalSpacing: 5,
} as const;

export interface FlotsamPassage {
  shipId: string;
  center: FlotsamPosition;
  direction: FlotsamPosition;
  cross: FlotsamPosition;
  sideMin: number;
  sideMax: number;
  velocity: Readonly<FlotsamPosition>;
}

export function createFlotsamPassage(ship: ConstructData, seed: number, hullVelocity?: FlotsamPosition): FlotsamPassage | null {
  const center = getShipFlagAnchor(ship);
  if (!center) return null;
  // A stable surface drift axis lets upstream pieces actually reach the boat; the ambient
  // current still controls ordinary/rare debris, drops and the boat itself.
  const breeze = sampleOceanCurrent(seed, 0, 0);
  const magnitude = Math.hypot(breeze.x, breeze.z);
  const direction = { x: breeze.x / magnitude, z: breeze.z / magnitude };
  const cross = { x: -direction.z, z: direction.x };
  const cos = Math.cos(ship.yaw), sin = Math.sin(ship.yaw), grid = getConstructGridSize(ship);
  const extent = (Math.abs(cross.x * cos - cross.z * sin) + Math.abs(cross.x * sin + cross.z * cos)) * grid * .5;
  let sideMin = 0, sideMax = 0;
  for (const [key, block] of Object.entries(ship.blocks)) {
    if (!isRaftFoundation(block.typeId)) continue;
    const [x, y, z] = key.split(',').map(Number);
    if (y !== 0 || x === undefined || z === undefined || !Number.isFinite(x) || !Number.isFinite(z)) continue;
    const dx = ship.origin.x + (x * cos + z * sin) * grid - center.x;
    const dz = ship.origin.z + (z * cos - x * sin) * grid - center.z;
    const side = dx * cross.x + dz * cross.z;
    sideMin = Math.min(sideMin, side - extent);
    sideMax = Math.max(sideMax, side + extent);
  }
  const speed = .65;
  const vx = hullVelocity?.x ?? ship.driftVelocity?.vx ?? 0;
  const vz = hullVelocity?.z ?? ship.driftVelocity?.vz ?? 0;
  return { shipId: ship.id, center, direction, cross, sideMin, sideMax,
    velocity: { x: vx + direction.x * speed, z: vz + direction.z * speed } };
}

export function passageLongitudinal(lane: FlotsamPassage, point: FlotsamPosition): number {
  return (point.x - lane.center.x) * lane.direction.x + (point.z - lane.center.z) * lane.direction.z;
}

export function samplePassagePoint(lane: FlotsamPassage, longitudinal: number, random: () => number): FlotsamPosition {
  const positive = random() < .5;
  const clearance = .72 + random() * .66;
  const side = positive ? lane.sideMax + clearance : lane.sideMin - clearance;
  return {
    x: lane.center.x + lane.direction.x * longitudinal + lane.cross.x * side,
    z: lane.center.z + lane.direction.z * longitudinal + lane.cross.z * side,
  };
}
