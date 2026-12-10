import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { createStarterShipConstruct, GAME_CONFIG, getConstructBuoyancy, getRaftWaveTransform, SEA_STATES, type SeaState } from '@drift/shared';
import { appendBoxWaterline, type WaterlineProbe } from '../src/engine/waterline-probes.js';
import { OceanContactEffects } from '../src/engine/ocean-contact-effects.js';

function testProbes(tiles: {x: number; z: number}[]): WaterlineProbe[] {
  const g = new BoxGeometry(GAME_CONFIG.BLOCK_SIZE, .125, GAME_CONFIG.BLOCK_SIZE);
  const probes: WaterlineProbe[] = [];
  for (const { x, z } of tiles) {
    appendBoxWaterline(probes, g, new Matrix4().makeTranslation(x, .045, z), (axis, sign) =>
      !tiles.some(t => t.x === x + (axis === 'x' ? sign * GAME_CONFIG.BLOCK_SIZE : 0)
        && t.z === z + (axis === 'z' ? sign * GAME_CONFIG.BLOCK_SIZE : 0)));
  }
  g.dispose();
  return probes;
}

function fixture(quality: 'low' | 'medium' | 'high') {
  const effects = new OceanContactEffects(quality);
  const probes = testProbes([{x: 0, z: 0}]);
  const raft = { group: new Group(), getWaterlineProbes: () => probes };
  const camera = new PerspectiveCamera();
  camera.position.set(2, 2, 3);
  camera.lookAt(0, 0, 0);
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

test('starter footprint riding the real wave does not show a persistent halo', () => {
  const effects = new OceanContactEffects('high');
  const group = new Group();
  const camera = new PerspectiveCamera();
  camera.position.set(7, 3, 8);
  camera.lookAt(0, 0, 0);
  const tile = GAME_CONFIG.BLOCK_SIZE;
  const probes = testProbes([{ x: 0, z: 0 }, { x: tile, z: 0 }, { x: 0, z: tile }, { x: tile, z: tile }]);
  const raft = { group, getWaterlineProbes: () => probes };
  try {
    const sea = SEA_STATES[2];
    const ship = createStarterShipConstruct();
    const draft = getConstructBuoyancy(ship).visualY;
    let quiet = 0;
    let foamy = 0;
    for (let frame = 0; frame < 600; frame++) {
      const time = 2.2 + frame / 60;
      const wave = getRaftWaveTransform(0, 0, time, 1.25, sea);
      group.position.y = ship.origin.y + wave.y + draft;
      group.rotation.set(wave.pitch, 0, wave.roll, 'YXZ');
      effects.update(1 / 60, time, sea, camera, raft);
      if (effects.getStats().raftFoam === 0) quiet++;
      else foamy++;
    }
    assert.ok(quiet > foamy, `quiet=${quiet}, foamy=${foamy}`);
  } finally {
    effects.dispose();
  }
});


test('a rotated and offset board emits on its modeled face, not an enclosing box', () => {
  const g = new BoxGeometry(.32, .125, 1.4);
  const transform = new Matrix4().makeRotationY(Math.PI * .5).setPosition(2, .05, 4);
  const probes: WaterlineProbe[] = [];
  appendBoxWaterline(probes, g, transform, (axis, sign) => axis === 'z' && sign === 1);
  assert.equal(probes.length, 1);
  const p = probes[0]!;
  assert.ok(p.bottom.distanceTo(new Vector3(2.7, -.0125, 4)) < 1e-6);
  assert.ok(p.top.distanceTo(new Vector3(2.7, .1125, 4)) < 1e-6);
  assert.ok(p.outward.distanceTo(new Vector3(1, 0, 0)) < 1e-6);
  g.dispose();
});

test('floating prop produces no static halo and only emits when the water hits its modeled side', () => {
  const effects = new OceanContactEffects('high');
  const flot = new Group();
  const prop = new Group();
  const g = new BoxGeometry(.9, .12, .25);
  const material = new MeshBasicMaterial();
  prop.add(new Mesh(g, material));
  flot.add(prop);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 2, 2);
  camera.lookAt(0, 0, 0);
  let frame = 0;
  const tick = (surface: number) => {
    effects.update(1/60, ++frame / 60, SEA_STATES[3], camera, undefined, [], 1, () => surface, flot);
    return effects.getStats().foam;
  };
  try {
    for (let i = 0; i < 20; i++) assert.equal(tick(0), 0);
    assert.equal(tick(-.13), 0);
    assert.equal(tick(-.10), 0, 'fast movement below the model must not emit');
    assert.ok(tick(-.047) > 0, 'water reaches the actual side surface');
    for (let i = 0; i < 45; i++) tick(-.047);
    assert.equal(tick(-.047), 0);
  } finally {
    g.dispose();
    material.dispose();
    effects.dispose();
  }
});
