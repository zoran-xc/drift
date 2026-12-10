import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStarterShipConstruct, getShipFlagLocal, RAFT_DECK_TOP_Y, findClearRaftStand } from '@drift/shared';

test('ship portrait stands in the middle of clear deck, never on the saved flag position', () => {
  const ship = createStarterShipConstruct();
  const flag = getShipFlagLocal(ship)!;
  for (const saved of [undefined, flag, { x: 3, y: 6, z: -3 }]) {
    const stand = findClearRaftStand(ship, saved);
    assert.deepEqual(stand, { x: 1, y: RAFT_DECK_TOP_Y, z: 1 });
    assert(Math.hypot(stand.x - flag.x, stand.z - flag.z) >= .85);
  }
  ship.origin = { x: 4, y: 1, z: 2 };
  ship.yaw = Math.PI / 2;
  ship.blocks['1,1,1'] = { typeId: 'crate', rotation: 0, hp: 100, meta: { deckMounted: true } };
  ship.blocks['2,0,1'] = { ...ship.blocks['1,0,1']! };
  assert.deepEqual(findClearRaftStand(ship, { x: 5, y: 1.11, z: 1 }), { x: 2, y: RAFT_DECK_TOP_Y, z: 1 });
  delete ship.blocks['2,0,1'];
  delete ship.blocks['1,0,0'];
  delete ship.blocks['0,0,1'];
  assert.equal(findClearRaftStand(ship), null, 'never use a fixture, the flag, or unsupported space');
});
