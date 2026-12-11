import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { BufferGeometry, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';

test('construction geometry opens clear holes, cuts triangles and caches shared silhouettes', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { RaftConstructionModels } = await vite.ssrLoadModule('/src/engine/raft-construction-geometry.ts');
  const models = new RaftConstructionModels();
  const material = new MeshBasicMaterial();
  t.after(() => { models.dispose(); material.dispose(); });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.geometry.dispose();
  const geometry = (shape, meta, material = 'wood') => models.geometry({ shape, material }, meta);
  const hits = (shape, rayFrom, rayToward, meta) => {
    mesh.geometry = geometry(shape, meta);
    const ray = new Raycaster(new Vector3(...rayFrom), new Vector3(...rayToward));
    return ray.intersectObject(mesh, false);
  };
  const down = [0,-1,0], forward = [0,0,-1];
  assert.equal(hits('tri-deck', [.27,2,.27], down).length, 0);
  assert.ok(hits('tri-deck', [-.27,2,-.27], down).length);
  assert.ok(hits('tri-deck', [.27,2,.27], down, { mirrored: true }).length);
  assert.equal(hits('window', [0,1.1,2], forward).length, 0);
  assert.ok(hits('window', [0,.42,2], forward).length);
  assert.ok(hits('door', [0,1,2], forward).length);
  assert.equal(hits('door', [0,1,2], forward, { open: true }).length, 0);
  assert.equal(hits('gate', [0,.80,2], forward, { open: true }).length, 0);
  assert.ok(hits('roof-slope', [0,2,-.4], down)[0].point.y > hits('roof-slope', [0,2,.4], down)[0].point.y);
  assert.ok(hits('stairs', [0,3,-.4], down)[0].point.y > hits('stairs', [0,3,.4], down)[0].point.y);
  assert.equal(geometry('stairs').boundingBox.max.y, 2);
  assert.equal(geometry('half-stairs').boundingBox.max.y, 1);
  assert.strictEqual(geometry('door', { open: true }), geometry('door', { open: true }));
  assert.notStrictEqual(geometry('door', { open: true }), geometry('door'));
  assert.ok(geometry('roof-pyramid').getAttribute('position').count <= 100);
  for (const shape of ['deck','tri-deck','floor','tri-floor','platform','tri-platform','roof-slope','roof-outer','roof-inner',
    'roof-gable','roof-l','roof-t','roof-cross','roof-cap','roof-pyramid','post','half-post','beam','half-beam','wall','half-wall',
    'window','half-window','door','triangle-wall','inverse-wall','pyramid-wall','fence','gate','stairs','half-stairs','ladder','half-ladder']) {
    const model = geometry(shape);
    const positions = model.getAttribute('position');
    assert.ok(positions.array.every(Number.isFinite), shape);
    assert.equal(model.groups.reduce((count, group) => count + group.count, 0), positions.count, shape);
  }
});

test('the ghost and mounted slot share mesh and world pose on both grid sizes', async t => {
  const { createInitialWorldSnapshot } = await import('@drift/shared');
  const { Matrix4 } = await import('three');
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { RaftRenderer } = await vite.ssrLoadModule('/src/engine/raft-renderer.ts');
  const previousDocument = globalThis.document;
  const context = { fillRect() {}, clearRect() {} };
  globalThis.document = { createElement() { return { width: 0, height: 0, getContext() { return context; } }; } };
  t.after(() => { globalThis.document = previousDocument; });
  const renderer = new RaftRenderer();
  t.after(() => renderer.dispose());
  const ship = createInitialWorldSnapshot({ name: 'Catalog' }).constructs[0];
  ship.kind = 'base';
  ship.origin = { x: 4, y: .75, z: -2 };
  ship.yaw = .48;
  const matrix = new Matrix4();
  const ghost = renderer.buildPreviewOverlay.getObjectByName('construction-preview');
  for (const gridSize of [undefined, 1]) for (const [key, blockId, rotation, meta] of [
    ['1,0,0', 'build_tri-deck_wood', 2, { mirrored: true }],
    ['1,2,0,edge-z', 'build_door_wood', 3, { open: true }],
    ['1,2,0,access', 'build_stairs_wood', 1, undefined],
    ['1,4,0,roof', 'build_roof-inner_thatch', 0, { mirrored: true }],
  ]) {
    const gy = Number(key.split(',')[1]);
    ship.gridSize = gridSize;
    ship.blocks = { [key]: { typeId: blockId, rotation, hp: 100, meta } };
    const installedBlocks = ship.blocks;
    ship.blocks = {};
    renderer.setConstruct(ship);
    renderer.setBuildPreview({ target: { kind: 'construct', gx: 1, gy, gz: 0, rotation, key },
      blockKey: key, blockId, blockRotation: rotation, gy, mirrored: meta?.mirrored, blockMeta: { open: meta?.open }, reason: null });
    ship.blocks = installedBlocks;
    renderer.setConstruct(ship);
    renderer.update(1.48);
    renderer.group.updateMatrixWorld(true);
    const installed = renderer.group.getObjectByName('construction-' + blockId);
    assert.strictEqual(ghost.geometry, installed.geometry);
    installed.getMatrixAt(0, matrix);
    matrix.premultiply(installed.matrixWorld);
    assert.ok(matrix.elements.every((entry, n) => Math.abs(ghost.matrixWorld.elements[n] - entry) < 1e-6), blockId);
  }
  for (const blockId of ['old_wood_foundation','foundation','build_tri-deck_wood']) {
    const key = '1,0,0';
    const block = { typeId: blockId, rotation: 1, hp: 100, meta: { reinforced: false, mirrored: blockId.startsWith('build_') } };
    ship.blocks = { [key]: block };
    renderer.setConstruct(ship);
    renderer.setBuildPreview({ target: { kind: 'reinforce', gx: 1, gz: 0, key, rotation: 1 },
      blockId, blockRotation: 1, gy: 0, reason: null });
    assert.equal(ghost.visible, true);
    assert.equal(renderer.buildPreviewOverlay.getObjectByName('old-deck').visible, false);
    block.meta.reinforced = true;
    renderer.setConstruct(ship);
    renderer.group.updateMatrixWorld(true);
    const installed = renderer.group.getObjectByName('construction-reinforcement');
    assert.strictEqual(ghost.geometry, installed.geometry);
    installed.getMatrixAt(0, matrix);
    matrix.premultiply(installed.matrixWorld);
    assert.ok(matrix.elements.every((entry, n) => Math.abs(ghost.matrixWorld.elements[n] - entry) < 1e-6), blockId);
  }
});
