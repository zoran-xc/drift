import {
  FLOTSAM_DRIFT_BOUND,
  GAME_CONFIG,
  getSurfaceCurrent,
  isPositionOverRaft,
  type ConstructData,
  type FlotsamPosition,
} from '@drift/shared';

interface FloatingBody extends FlotsamPosition {
  vx: number;
  vz: number;
}

interface Swimmer extends FlotsamPosition {
  y: number;
  posture: string;
}

export function stepFloatingBody(
  body: FloatingBody,
  radius: number,
  swimmers: Iterable<Swimmer>,
  construct: ConstructData | undefined,
  current: FlotsamPosition,
  dt: number,
): void {
  const drag = 1 - Math.exp(-3 * dt);
  let dx = (body.vx += (current.x - body.vx) * drag) * dt;
  let dz = (body.vz += (current.z - body.vz) * drag) * dt;
  const contactDistance = GAME_CONFIG.PLAYER_RADIUS + radius;
  let contact: Swimmer | undefined;
  for (const swimmer of swimmers) {
    if (swimmer.posture !== 'swim' ||
        swimmer.y + GAME_CONFIG.PLAYER_HEIGHT < GAME_CONFIG.SEA_LEVEL - radius ||
        swimmer.y > GAME_CONFIG.SEA_LEVEL + radius) continue;
    const offsetX = body.x + dx - swimmer.x;
    const offsetZ = body.z + dz - swimmer.z;
    const distance = Math.hypot(offsetX, offsetZ);
    if (distance >= contactDistance) continue;
    contact = swimmer;

    const normalX = distance > 1e-6 ? offsetX / distance : 1;
    const normalZ = distance > 1e-6 ? offsetZ / distance : 0;
    const separation = contactDistance - distance;
    dx += normalX * separation;
    dz += normalZ * separation;
    const pushSpeed = Math.min(separation / dt, GAME_CONFIG.SWIM_SPEED);
    const normalSpeed = body.vx * normalX + body.vz * normalZ;
    const impulse = Math.max(0, pushSpeed - normalSpeed);
    body.vx += normalX * impulse;
    body.vz += normalZ * impulse;
  }

  // Resolve the axes separately so the current and swimmers can slide debris along the hull.
  const blockedX = isPositionOverRaft(construct, body.x + dx, body.z, radius);
  if (blockedX) body.vx = 0;
  else body.x += dx;
  const blockedZ = isPositionOverRaft(construct, body.x, body.z + dz, radius);
  if (blockedZ) body.vz = 0;
  else body.z += dz;

  if (contact && (blockedX || blockedZ)) {
    slidePinnedBody(body, contact, contactDistance, radius, construct, blockedX);
  }
}

function slidePinnedBody(
  body: FloatingBody,
  swimmer: Swimmer,
  contactDistance: number,
  radius: number,
  construct: ConstructData | undefined,
  slideAlongZ: boolean,
): void {
  const x = body.x - swimmer.x;
  const z = body.z - swimmer.z;
  if (Math.hypot(x, z) >= contactDistance) return;

  const normal = slideAlongZ ? x : z;
  const along = slideAlongZ ? z : x;
  const tangent = Math.sqrt(contactDistance * contactDistance - normal * normal);
  const preferred = Math.sign(along) || 1;
  for (const side of [preferred, -preferred]) {
    const nextX = slideAlongZ ? body.x : swimmer.x + side * tangent;
    const nextZ = slideAlongZ ? swimmer.z + side * tangent : body.z;
    if (isPositionOverRaft(construct, nextX, nextZ, radius)) continue;
    body.x = nextX;
    body.z = nextZ;
    return;
  }
}

export function recycleFlotsam(
  body: FlotsamPosition,
  origin: FlotsamPosition,
): void {
  const span = FLOTSAM_DRIFT_BOUND * 2;
  if (body.x > origin.x + FLOTSAM_DRIFT_BOUND) body.x -= span;
  if (body.x < origin.x - FLOTSAM_DRIFT_BOUND) body.x += span;
  if (body.z > origin.z + FLOTSAM_DRIFT_BOUND) body.z -= span;
  if (body.z < origin.z - FLOTSAM_DRIFT_BOUND) body.z += span;
}
