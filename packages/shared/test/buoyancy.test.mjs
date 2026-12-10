import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createStarterShipConstruct, floatsInSeawater, getBuoyancyRatio, getConstructBuoyancy, getFloatingCenterOffset,
  getItemWaterBody, getSinkingBodyY, solidWaterBody,
} from '../dist/index.js';

test('solid wood floats partly immersed; solid steel and stone sink to the bottom without bobbing', () => {
  const wood = solidWaterBody('wood', .04);
  assert.equal(floatsInSeawater(wood), true);
  const rest = getFloatingCenterOffset(wood, .16);
  assert.ok(rest < 0 && rest > -.16);

  for (const item of ['scrap_metal', 'stone']) {
    const body = getItemWaterBody(item);
    assert.equal(floatsInSeawater(body), false);
    let last = .16;
    for (let i = 1; i <= 300; i++) {
      const y = getSinkingBodyY(body, .16, -7.5, i / 60, 4.5);
      assert.ok(y <= last && y >= -7.5);
      last = y;
    }
    assert.equal(last, -7.5);
    assert.ok(getSinkingBodyY(body, .16, -7.5, .18, 4.5) < -.16);
  }
});

test('outer volume matters: a hollow wooden crate floats higher than the same material used as a solid piece', () => {
  const crate = getItemWaterBody('crate_block');
  assert.equal(crate.material, 'wood');
  assert.ok(getFloatingCenterOffset(crate, .16) > getFloatingCenterOffset(solidWaterBody('wood', crate.volumeM3), .16));
  assert.ok(getBuoyancyRatio(1000, .25) < getBuoyancyRatio(1000, .75));
});

test('adding deck cargo changes the draft of the whole constructed raft without changing its footprint', () => {
  const ship = createStarterShipConstruct();
  const bare = getConstructBuoyancy(ship);
  ship.blocks['0,1,0'] = { typeId: 'crate', rotation: 0, hp: 100 };
  const loaded = getConstructBuoyancy(ship);
  assert.ok(loaded.massKg > bare.massKg);
  assert.equal(loaded.displacementM3, bare.displacementM3);
  assert.ok(loaded.draftM > bare.draftM);
  assert.ok(loaded.visualY < 0);
  assert.equal(getConstructBuoyancy({ ...ship, kind: 'base' }).visualY, 0);
});
