import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GAME_CONFIG, WEAK_MOVEMENT_FACTOR, createInitialPlayerSave, createInitialWorldSnapshot,
  createStarterShipConstruct, getRaftSpawnPoint, migrateWorldSnapshot, type WorldDifficulty,
} from '@drift/shared';
import { PlayerRoomState } from '../src/rooms/world-state.js';
import { advancePlayerLife, loadPlayerLife, respawnPlayer, savePlayerLife } from '../src/systems/player-life-system.js';
import { advancePlayerSurvival } from '../src/systems/player-survival-system.js';
import { applyValidatedMovement } from '../src/systems/movement-system.js';

test('difficulty scales metabolism and empty-meter damage; peaceful consumes none', () => {
  for (const [mode, multiplier] of [['chill', 0], ['easy', .6], ['standard', 1], ['hard', 1.5]] as const) {
    const player = new PlayerRoomState();
    advancePlayerSurvival(player, mode, 60, 0);
    assert.ok(Math.abs(player.hunger - (100 - 60 * multiplier / 27)) < 1e-7);
    assert.ok(Math.abs(player.thirst - (100 - 60 * multiplier / 18)) < 1e-7);
    assert.equal(player.hp, 100);
    player.thirst = 0;
    advancePlayerSurvival(player, mode, 2, 0);
    assert.equal(player.hp, 100 - multiplier);
    player.hunger = 0;
    player.thirst = 0;
    advancePlayerSurvival(player, mode, 2, 0);
    assert.ok(Math.abs(player.hp - (100 - 3 * multiplier)) < 1e-10);
    if (!multiplier) {
      player.y = -10;
      advancePlayerSurvival(player, mode, 120, 0);
      assert.equal(player.oxygen, 100);
      assert.equal(player.hp, 100);
    }
  }
});

test('a submerged head gets one minute; resurfacing refills in four seconds', () => {
  const player = new PlayerRoomState();
  player.y = -2;
  player.posture = 'swim';
  player.eyeHeight = 20; // The submerged check ignores this client-supplied camera hint.
  for (let i = 0; i < 240; i++) advancePlayerSurvival(player, 'standard', .25, 0);
  assert.ok(player.oxygen < 1e-8);
  assert.equal(player.hp, 100);
  advancePlayerSurvival(player, 'standard', 2, 0);
  assert.ok(Math.abs(player.hp - 97) < 1e-8);
  player.y = -0.5; // Feet wet, head above water.
  advancePlayerSurvival(player, 'standard', 2, 0);
  assert.equal(player.oxygen, 50);
  advancePlayerSurvival(player, 'standard', 2, 0);
  assert.equal(player.oxygen, 100);
  assert.ok(Math.abs(player.hp - 97) < 1e-8);
});

test('surfacing and oxygen use the authoritative swim eye rather than the taller standing eye', () => {
  const player = new PlayerRoomState();
  player.posture = 'swim';
  player.y = -1.42;
  player.eyeHeight = 1.62;
  advancePlayerSurvival(player, 'standard', 1, 0);
  assert.ok(player.headUnderwater);
  assert.ok(player.oxygen < 100);
  player.y = -1.12;
  advancePlayerSurvival(player, 'standard', 1, 0);
  assert.equal(player.headUnderwater, false);
  assert.equal(player.oxygen, 100);
});

test('15% blocks sprint and caps reported movement, while death uses the existing respawn and save path', () => {
  const player = new PlayerRoomState();
  player.userId = 'survivor';
  const ship = createStarterShipConstruct();
  Object.assign(player, getRaftSpawnPoint(ship));
  player.thirst = 15;
  player.sprinting = true;
  const before = { x: player.x, z: player.z };
  applyValidatedMovement(player, {
    x: before.x + .6, y: player.y, z: player.z, yaw: 0, pitch: 0, posture: 'stand',
    moving: true, sprinting: true, seq: 1,
  }, .05, ship);
  assert.equal(player.sprinting, false);
  assert.ok(Math.hypot(player.x - before.x, player.z - before.z) <= (GAME_CONFIG.WALK_SPEED * WEAK_MOVEMENT_FACTOR + .251) * .05);
  player.thirst = 0;
  player.hunger = 0;
  player.hp = .5;
  advancePlayerSurvival(player, 'standard', .5, 0);
  advancePlayerLife([player], new Set([player.userId]), () => {});
  assert.equal(player.life, 'dead');
  assert.ok(respawnPlayer(player, ship));
  assert.deepEqual([player.hp, player.hunger, player.thirst, player.oxygen], [100, 100, 100, 100]);
});

test('old saves get full vitals and a partially depleted hard save round-trips', () => {
  for (const mode of ['chill', 'easy', 'standard', 'hard'] satisfies WorldDifficulty[]) {
    const snapshot = createInitialWorldSnapshot({ name: 'Health fixture', mode });
    const save = createInitialPlayerSave('id', 'Sailor');
    delete save.hunger; delete save.thirst; delete save.oxygen;
    snapshot.players.id = save;
    const player = new PlayerRoomState();
    loadPlayerLife(player, save);
    assert.deepEqual([player.hunger, player.thirst, player.oxygen], [100, 100, 100]);
    player.hunger = 38.2; player.oxygen = 16.5;
    savePlayerLife(player, save);
    const recovered = migrateWorldSnapshot(JSON.parse(JSON.stringify(snapshot)));
    assert.equal(recovered.mode, mode);
    assert.equal(recovered.players.id!.hunger, 38.2);
    assert.equal(recovered.players.id!.oxygen, 16.5);
  }
});
