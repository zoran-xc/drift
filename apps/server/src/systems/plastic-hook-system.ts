import { PLASTIC_HOOK_DURABILITY, PLASTIC_HOOK_ID, WORLD_GRAVITY_MPS2,
  getFlotsamPickupId, getFlotsamLoot, getFlotsamPhysicalShape, getFlotsamVisualIndex, isFloatingSalvage, type SalvageStack, type PickedUpItem, getPlayerEyeHeight, RAFT_DECK_TOP_Y, isPositionOverRaft, type PlayerSaveData, type ConstructData, type Vec3 } from '@drift/shared';
import type { PlayerRoomState, WorldRoomState } from '../rooms/world-state.js';
import { planPickupInventory } from './inventory-system.js';
import { retireFlotsam } from './flotsam-system.js';

const BASE_HOOK_REEL_SPEED_MPS = 4.25;
const CAST_PITCH_OFFSET_RAD = .28;
const MAX_HOOK_REACH_METERS = 34;
// Allow small player and deck movement after the cast reaches its travel limit.
const HOOK_RANGE_GRACE_METERS = .5;

type Catch = {
  id: string; reach: number; loot(): SalvageStack[];
  x: number; z: number;
  move(x: number, z: number): void;
  remove(): void;
};

type Cast = { slotIndex: number; slot: PlayerSaveData['inventory'][number]; vx: number; vy: number; vz: number;
  age: number; reeling: boolean; caught: Set<string> };
type Context = {
  state: WorldRoomState;
  saves: Record<string, PlayerSaveData>;
  raft?: ConstructData;
  now: number;
  water(x: number, z: number): number;
  available(id: string): boolean;
  changed(id: string, pickedUp: PickedUpItem[]): void;
};

export class PlasticHooks {
  private readonly casts = new Map<string, Cast>();
  private readonly owners = new Map<string, string>();

  private clear(player: PlayerRoomState): void {
    const cast = this.casts.get(player.userId);
    if (cast) for (const id of cast.caught) this.owners.delete(id);
    this.casts.delete(player.userId);
    player.hookPhase = '';
    player.hookHasCatch = false;
  }

  cancel(player: PlayerRoomState): void { this.clear(player); }

  stopReeling(): void {
    for (const cast of this.casts.values()) cast.reeling = false;
  }

  // True means the room should checkpoint the cast's durable changes.
  input(player: PlayerRoomState, save: PlayerSaveData, raw: unknown, velocity?: Vec3): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const { kind, charge, active } = raw as Record<string, unknown>;
    const current = this.casts.get(player.userId);
    if (current) {
      if (kind === 'cancel') {
        this.clear(player); // Releases ownership only; loot stays at its current world position.
        return true;
      }
      if (kind === 'reel' && typeof active === 'boolean') current.reeling = active;
      return false;
    }
    const slotIndex = save.selectedHotbar;
    const slot = save.inventory[slotIndex];
    const remaining = slot?.durability ?? PLASTIC_HOOK_DURABILITY;
    if (kind !== 'cast' || !slot || slot.itemId !== PLASTIC_HOOK_ID || player.posture === 'swim'
      || remaining <= 0 || typeof charge !== 'number' || !Number.isFinite(charge)) return false;
    const strength = Math.max(0, Math.min(1, charge));
    const pitch = Math.max(-.42, Math.min(.60, player.pitch + CAST_PITCH_OFFSET_RAD));
    const speed = 4.5 + 11.5 * strength;
    const dx = -Math.sin(player.yaw);
    const dz = -Math.cos(player.yaw);
    player.hookX = player.x + dx * .48;
    player.hookY = player.y + getPlayerEyeHeight(player.posture) - .26;
    player.hookZ = player.z + dz * .48;
    player.hookPhase = 'air';
    // The last cast can finish even though the spent tool has left the inventory.
    slot.durability = remaining - 1;
    if (slot.durability === 0) save.inventory[slotIndex] = null;
    const horizontalSpeed = Math.cos(pitch) * speed;
    this.casts.set(player.userId, {
      slotIndex, slot: slot.durability === 0 ? null : slot,
      vx: dx * horizontalSpeed + (velocity?.x ?? 0),
      vy: Math.sin(pitch) * speed + (velocity?.y ?? 0),
      vz: dz * horizontalSpeed + (velocity?.z ?? 0),
      age: 0, reeling: false, caught: new Set(),
    });
    return true;
  }

  step(dt: number, ctx: Context): void {
    if (!this.casts.size) return;
    const targets = new Map<string, Catch>();
    ctx.state.flotsam.forEach((body, i) => {
      if (!body.active || body.emerging) return;
      const id = getFlotsamPickupId(i, body.generation);
      const { radius } = getFlotsamPhysicalShape(body.kind, getFlotsamVisualIndex(i, body.generation));
      targets.set(id, { id, reach: isFloatingSalvage(body.kind) ? Math.max(.54, radius + .20) : .54, x: body.x, z: body.z,
        loot: () => getFlotsamLoot(body.kind, ctx.state.worldSeed, id),
        move(x, z) { body.x = x; body.z = z; body.vx = body.vz = 0; },
        remove() { retireFlotsam(body, ctx.now); } });
    });
    ctx.state.drops.forEach(drop => {
      if (drop.phase !== 'floating') return;
      targets.set(drop.id, { id: drop.id, reach: .54,
        loot: () => [{ itemId: drop.itemId, count: drop.count, durability: drop.durability }],
        x: drop.x, z: drop.z,
        move(x, z) { drop.x = x; drop.z = z; drop.vx = drop.vz = 0; },
        remove() { ctx.state.drops.delete(drop.id); } });
    });

    for (const [id, cast] of this.casts) {
      const player = ctx.state.players.get(id);
      const save = ctx.saves[id];
      cast.age += dt;
      if (!player) {
        for (const target of cast.caught) this.owners.delete(target);
        this.casts.delete(id);
        continue;
      }
      if (cast.age > 90 || Math.hypot(player.x - player.hookX, player.z - player.hookZ) > MAX_HOOK_REACH_METERS + HOOK_RANGE_GRACE_METERS || !ctx.available(id) || player.posture === 'swim' || !save
        || save.selectedHotbar !== cast.slotIndex || save.inventory[cast.slotIndex] !== cast.slot) { this.clear(player); continue; }

      if (player.hookPhase === 'air') {
        const nextX = player.hookX + cast.vx * dt;
        const nextZ = player.hookZ + cast.vz * dt;
        const distance = Math.hypot(nextX - player.x, nextZ - player.z);
        if (distance > MAX_HOOK_REACH_METERS) {
          const scale = MAX_HOOK_REACH_METERS / distance;
          player.hookX = player.x + (nextX - player.x) * scale;
          player.hookZ = player.z + (nextZ - player.z) * scale;
          cast.vx = cast.vz = 0;
        } else {
          player.hookX = nextX;
          player.hookZ = nextZ;
        }
        cast.vy -= WORLD_GRAVITY_MPS2 * dt;
        player.hookY += cast.vy * dt;
        const surface = ctx.water(player.hookX, player.hookZ);
        const deck = ctx.raft && isPositionOverRaft(ctx.raft, player.hookX, player.hookZ, .02)
          ? ctx.raft.origin.y + RAFT_DECK_TOP_Y : -Infinity;
        if (player.hookY > Math.max(surface, deck)) continue;
        player.hookPhase = deck > surface ? 'deck' : 'water';
      }

      if (cast.reeling) {
        const dx = player.x - player.hookX, dz = player.z - player.hookZ;
        const length = Math.hypot(dx, dz);
        if (length > .75) {
          const t = Math.min(1, BASE_HOOK_REEL_SPEED_MPS * dt / length);
          player.hookX += dx * t;
          player.hookZ += dz * t;
        }
      }
      if (player.hookPhase === 'water') {
        player.hookY = ctx.water(player.hookX, player.hookZ) + .035;
        for (const target of targets.values()) {
          if (this.owners.has(target.id) || Math.hypot(target.x - player.hookX, target.z - player.hookZ) > target.reach) continue;
          cast.caught.add(target.id);
          this.owners.set(target.id, id);
        }
        let hasCatch = false;
        for (const targetId of cast.caught) {
          const target = targets.get(targetId);
          if (!target) continue;
          target.move(player.hookX, player.hookZ);
          hasCatch = true;
        }
        player.hookHasCatch = hasCatch;
      } else if (ctx.raft) {
        player.hookY = ctx.raft.origin.y + RAFT_DECK_TOP_Y + .03;
      }
      if (!cast.reeling || Math.hypot(player.x - player.hookX, player.z - player.hookZ) > .85) continue;

      const pickedUp = new Map<string, number>();
      for (const targetId of cast.caught) {
        const target = targets.get(targetId);
        if (!target) continue;
        const loot = target.loot();
        const inventory = planPickupInventory(save.inventory, loot);
        if (!inventory) continue;
        // Pickup resources may merge into other slots; retain the exact tool object until this cast is complete.
        if (cast.slot) inventory[cast.slotIndex] = cast.slot;
        save.inventory = inventory;
        target.remove();
        targets.delete(targetId);
        for (const { itemId, count } of loot) {
          pickedUp.set(itemId, (pickedUp.get(itemId) ?? 0) + count);
        }
      }
      if (pickedUp.size) ctx.changed(id, Array.from(pickedUp, ([itemId, count]) => ({ itemId, count })));
      this.clear(player);
    }
  }
}
