import { WORLD_DROP_HALF_HEIGHT } from '../config/game-config.js';
import { getItemWaterBody, isParcelResource, RESOURCE_STACK_LIMIT } from '../registries/items.js';

export const RESOURCE_PARCEL_MIN = 5;
export const RESOURCE_PARCEL_RADIUS = .31;
export const RESOURCE_PARCEL_HALF_HEIGHT = .145;

export function isResourceParcel(itemId: string, count: number): boolean {
  return isParcelResource(itemId) && count >= RESOURCE_PARCEL_MIN;
}

export function splitWorldDropCount(itemId: string, count: number): number[] {
  if (!Number.isSafeInteger(count) || count <= 0) return [];
  if (!isParcelResource(itemId) || count <= RESOURCE_STACK_LIMIT) return [count];
  const chunks: number[] = [];
  while (count > RESOURCE_STACK_LIMIT) {
    chunks.push(RESOURCE_STACK_LIMIT);
    count -= RESOURCE_STACK_LIMIT;
  }
  if (count > 0) chunks.push(count);
  return chunks;
}

export function getWorldDropBody(itemId: string, count: number) {
  const item = getItemWaterBody(itemId);
  const parcel = isResourceParcel(itemId, count);
  const quantity = Math.max(1, count);
  return {
    radius: parcel ? RESOURCE_PARCEL_RADIUS : itemId === 'rope' ? .16 : .20,
    halfHeight: parcel ? RESOURCE_PARCEL_HALF_HEIGHT : itemId === 'rope' ? .036 : WORLD_DROP_HALF_HEIGHT,
    waterBody: {
      material: item.material,
      // The carton adds a little wrapping mass and traps air, but its cargo still defines the load.
      massKg: item.massKg * quantity + (parcel ? .25 : 0),
      volumeM3: item.volumeM3 * quantity + (parcel ? .010 : 0),
    },
  };
}
