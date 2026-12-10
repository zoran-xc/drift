import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, PerspectiveCamera } from 'three';
import { GAME_CONFIG, getRaftWaveTransform, SEA_STATES, type SeaState } from '@drift/shared';
import { OceanContactEffects } from '../src/engine/ocean-contact-effects.js';

function fixture(quality: 'low' | 'medium' | 'high') {
  const effects = new OceanContactEffects(quality);
  const raft = { group: new Group(), getFloorTiles: () => [{ x: 0, y: 0, z: 0 }] };
  const camera = new PerspectiveCamera();
  camera.position.set(2, 2, 3);
  let time = 0;
  return {
    tick(height: number, sea: SeaState = SEA_STATES[3], dt = 1 / 60) {
      time += dt;
      effects.update(dt, time, sea, camera, raft, [], 1, () => height);
      return effects.getStats().raftFoam;
    },
    dispose: () => effects.dispose(),
  };
}

for (const quality of ['low', 'medium', 'high'] as const) {
  test(`${quality}: quiet or static water leaves no white edge; one hit decays`, () => {
    const f = fixture(quality);
    try {
      for (let i = 0; i < 35; i++) assert.equal(f.tick(0), 0);
      for (let i = 0; i < 8; i++) assert.equal(f.tick(-i * 0.008), 0);

      let peak = 0;
      for (let i = 0; i < 10; i++) peak = Math.max(peak, f.tick(-0.056 + i * 0.014));
      assert.ok(peak > 0, 'a rising crest should leave transient foam');

      let remaining = peak;
      for (let i = 0; i < 44; i++) remaining = f.tick(0.07);
      assert.equal(remaining, 0, 'foam must not survive after the surface settles');
      for (let i = 0; i < 60; i++) assert.equal(f.tick(0.07), 0);
    } finally {
      f.dispose();
    }
  });
}

test('starter footprint riding the real wave has both quiet frames and isolated rough-sea hits', () => {
  const effects = new OceanContactEffects('high');
  const group = new Group();
  const camera = new PerspectiveCamera();
  camera.position.set(7, 3, 8);
  const tile = GAME_CONFIG.BLOCK_SIZE;
  const raft = { group, getFloorTiles: () => [
    { x: 0, y: 0.11, z: 0 }, { x: tile, y: 0.11, z: 0 },
    { x: 0, y: 0.11, z: tile }, { x: tile, y: 0.11, z: tile },
  ] };
  try {
    const sea = SEA_STATES[2];
    let quiet = 0;
    let foamy = 0;
    for (let frame = 0; frame < 600; frame++) {
      const time = 2.2 + frame / 60;
      const wave = getRaftWaveTransform(0, 0, time, 1.25, sea);
      group.position.y = wave.y;
      group.rotation.set(wave.pitch, 0, wave.roll, 'YXZ');
      effects.update(1 / 60, time, sea, camera, raft);
      if (effects.getStats().raftFoam === 0) quiet++;
      else foamy++;
    }
    assert.ok(quiet > 0 && foamy > 0);
  } finally {
    effects.dispose();
  }
});
