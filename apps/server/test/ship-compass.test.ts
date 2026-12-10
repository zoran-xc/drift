import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPASS_BIND_DISTANCE, createInitialWorldSnapshot, createStarterShipConstruct, findAimedShipFlag,
  GAME_CONFIG, getCompassHeading, getShipFlagAnchor, migrateWorldSnapshot, SHIP_COMPASS_ITEM,
  type CompassObserver, type ConstructData, type InventorySlot } from '@drift/shared';
import { bindEquippedCompass } from '../src/systems/compass-system.js';
import { addItemToInventory, moveInventorySlot, normalizeInventory, removeItemFromSlot } from '../src/systems/inventory-system.js';
import { saveWorldDrop } from '../src/systems/world-drop-system.js';

function aimingAt(raft: ConstructData, distance = 3): CompassObserver {
  const anchor = getShipFlagAnchor(raft)!;
  return { x: anchor.x, y: anchor.y + 1.63 - GAME_CONFIG.PLAYER_EYE_HEIGHT, z: anchor.z + distance, yaw: 0, pitch: 0 };
}

test('holds, aims at and binds one compass only to the reachable ship flag', () => {
  const raft = createStarterShipConstruct();
  const observer = aimingAt(raft);
  const bag: (InventorySlot | null)[] = [{ itemId: SHIP_COMPASS_ITEM, count: 1 }, null, { itemId: 'plank', count: 1 }];
  assert.equal(getCompassHeading(raft, undefined, observer), null);
  assert.equal(findAimedShipFlag([raft], observer)?.id, raft.id);
  assert.equal(bindEquippedCompass(bag, 2, [raft], observer, raft.id), false);
  assert.equal(bindEquippedCompass(bag, 0, [raft], observer, 'wrong-ship'), false);
  assert.equal(bindEquippedCompass(bag, 0, [raft], { ...observer, yaw: Math.PI * .5 }, raft.id), false);
  assert.equal(bindEquippedCompass(bag, 0, [raft], aimingAt(raft, COMPASS_BIND_DISTANCE + 1), raft.id), false);
  assert.equal(bindEquippedCompass(bag, 0, [raft], observer, raft.id), true);
  assert.equal(bindEquippedCompass(bag, 0, [raft], observer, raft.id), false);
  assert.equal(moveInventorySlot(bag, 0, 1), true);
  const restored = normalizeInventory(JSON.parse(JSON.stringify(bag)));
  assert.equal(restored[1]?.compassTarget, raft.id);
  assert.equal(restored[2]?.compassTarget, undefined);
});

test('needle follows the chosen flag when the raft drifts and rotates', () => {
  const raft = createStarterShipConstruct();
  const observe = aimingAt(raft);
  assert.equal(getCompassHeading(raft, raft.id, observe), 0);
  const moved = { ...raft, yaw: Math.PI * .5, origin: { ...raft.origin, x: raft.origin.x + 8 } };
  const flag = getShipFlagAnchor(moved)!;
  assert.ok(getCompassHeading(moved, raft.id, observe)! > .9);
  assert.ok(Math.abs(getCompassHeading(moved, raft.id,
    { ...observe, yaw: -Math.atan2(flag.x - observe.x, observe.z - flag.z) })!) < 1e-8);
  assert.equal(getCompassHeading({ ...moved, id: 'other-raft' }, raft.id, observe), null);
  assert.equal(getCompassHeading(moved, raft.id, { ...observe, ...flag }), null);
});

test('solid blocks can hide a flag from the interaction ray', () => {
  const raft = createStarterShipConstruct();
  const observer = aimingAt(raft);
  // Line up the crosshair with the middle of the pole behind an elevated crate.
  observer.x = .24;
  observer.y -= .27;
  assert.equal(findAimedShipFlag([raft], observer)?.id, raft.id);
  raft.blocks['0,1,1'] = { typeId: 'crate', rotation: 0, hp: 100 };
  assert.equal(findAimedShipFlag([raft], observer), null);
});

test('compass binding survives tossing, restoring and taking the same item', () => {
  const world = createInitialWorldSnapshot({ name: 'compass fixture' });
  const target = world.constructs[0]!.id;
  const bag: (InventorySlot | null)[] = [{ itemId: SHIP_COMPASS_ITEM, count: 1, compassTarget: target }, null];
  const removed = removeItemFromSlot(bag, 0)!;
  const x = { ...removed, count: 1, phase: 'raft', onRaft: true, id: 'compass-1', createdAt: 100,
    waterImpactAt: 0, waterImpactSpeed: 0, x: 0, y: .25, z: 0, vx: 0, vy: 0, vz: 0 } as const;
  world.drops = [saveWorldDrop(x)];
  const restored = migrateWorldSnapshot(JSON.parse(JSON.stringify(world))).drops![0]!;
  assert.equal(restored.compassTarget, target);
  assert.equal(addItemToInventory(bag, restored.itemId, restored.count, restored.compassTarget).added, 1);
  assert.deepEqual(bag[0], { itemId: SHIP_COMPASS_ITEM, count: 1, compassTarget: target });
});
