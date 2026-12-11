import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { OLD_WOOD_DECK, createInitialWorldSnapshot, getRaftSpawnPoint } from '@drift/shared';
import { createServer } from 'vite';

test('deck aim hides occupied and detached tiles; material shortage still shows a red guide', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { getAimedDurability, getHudRaftBuildTarget } = await vite.ssrLoadModule('/src/ui/hud/raft-build-target.ts');
  const { RaftBuildPreview } = await vite.ssrLoadModule('/src/engine/raft-build-preview.ts');
  const ship = createInitialWorldSnapshot({ name: 'Preview' }).constructs[0];
  const spawn = getRaftSpawnPoint(ship);
  const player = { ...spawn, userId: 'test', x: 0, z: 0, yaw: 0, pitch: -Math.PI / 2 };
  const app = { roomConstruct: ship, raftMotion: null, players: [player], user: { id: 'test' },
    inventory: [{ itemId: 'tool_hammer', count: 1 }, { itemId: 'plank', count: 4 }], selectedHotbar: 0 };
  const preview = new RaftBuildPreview();
  t.after(() => preview.dispose());

  const sync = () => {
    const target = getHudRaftBuildTarget(app, OLD_WOOD_DECK, 0);
    preview.sync(target, 1);
    return target;
  };
  const occupied = sync();
  assert.equal(occupied.reason, 'position');
  assert.equal(occupied.ready, false);
  assert.deepEqual(occupied.materials, []);
  assert.equal(preview.group.visible, false);
  player.z = -1;
  const valid = sync();
  assert.equal(valid.ready, true);
  assert.deepEqual(valid.materials, [{ itemId: 'plank', available: 4, required: 2 }]);
  assert.equal(preview.group.visible, true);
  const mesh = preview.group.getObjectByName('old-deck');
  assert.equal(mesh.visible, true);
  assert.equal(valid.blockId, OLD_WOOD_DECK);
  assert.equal(mesh.material.color.getHex(), 0x57d68e);
  assert.equal(mesh.material.depthTest, false, 'water depth must not erase the preview');
  assert.equal(mesh.material.depthWrite, false, 'preview must not affect world depth');
  app.inventory[1].count = 2;
  assert.equal(sync().ready, true);
  const standard = getHudRaftBuildTarget(app, 'foundation', 0);
  assert.equal(standard.reason, 'materials');
  assert.deepEqual(standard.materials, [{ itemId: 'plank', available: 2, required: 4 }]);
  app.inventory[1].count = 1;
  assert.equal(sync().reason, 'materials');
  assert.equal(preview.group.visible, true);
  assert.equal(mesh.material.color.getHex(), 0xf4615e);
  player.z = -2;
  assert.equal(sync().reason, 'position');
  assert.equal(preview.group.visible, false);
  player.x = 1;
  player.z = 1;
  const block = ship.blocks['1,0,1'] = { typeId: OLD_WOOD_DECK, hp: 20, rotation: 0 };
  assert.notEqual(getAimedDurability(app), null);
  app.selectedHotbar = 2;
  assert.notEqual(getAimedDurability(app), null, 'damaged block health is independent of the held item');
  assert.equal(getHudRaftBuildTarget(app, 'repair', 0), null);
  app.selectedHotbar = 0;
  assert.deepEqual(getHudRaftBuildTarget(app, 'repair', 0).materials, [{ itemId: 'plank', available: 1, required: 1 }]);
  app.inventory[1] = null;
  const missing = getHudRaftBuildTarget(app, 'repair', 0);
  assert.equal(missing.reason, 'materials');
  assert.deepEqual(missing.materials, [{ itemId: 'plank', available: 0, required: 1 }]);
  block.hp = 100;
  assert.deepEqual(getHudRaftBuildTarget(app, 'repair', 0).materials, []);
  assert.equal(getAimedDurability(app), null);
});

test('rotated preview matches every actual deck piece across grid and wave transforms; upgrades only show missing GLB parts', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { RaftRenderer } = await vite.ssrLoadModule('/src/engine/raft-renderer.ts');
  const { Matrix4, Vector3, BoxGeometry, MeshBasicMaterial, InstancedMesh } = await import('three');
  const { RaftBuildPreview } = await vite.ssrLoadModule('/src/engine/raft-build-preview.ts');
  const previousDocument = globalThis.document;
  const context = { fillRect() {}, clearRect() {} };
  globalThis.document = { createElement() { return { width: 0, height: 0, getContext() { return context; } }; } };
  t.after(() => { globalThis.document = previousDocument; });
  const renderer = new RaftRenderer();
  t.after(() => renderer.dispose());
  const ship = createInitialWorldSnapshot({ name: 'Alignment' }).constructs[0];
  ship.kind = 'base'; // Avoid asset loading in this matrix-only test, actual pontoon pose is tested separately below.
  ship.origin = { x: 4, y: .75, z: -2 };
  ship.yaw = .48;
  const target = { target: { kind: 'deck_standard', gx: 3, gz: 2, rotation: 3 }, reason: null,
    blockId: 'foundation', gy: 0, blockRotation: 3 };
  ship.blocks = { '3,0,2': { typeId: 'foundation', rotation: 3, hp: 100 } };
  const matrix = new Matrix4();
  const normalizedBounds = (obj) => obj.geometry.attributes.position.array;
  for (const gridSize of [1, 1.5]) {
    ship.gridSize = gridSize;
    renderer.setConstruct(ship);
    renderer.setBuildPreview(target);
    renderer.update(1.48);
    renderer.group.updateMatrixWorld(true);
    const deck = renderer.buildPreviewOverlay.getObjectByName('deck');
    const [beam, plank, rope] = renderer.group.children.filter(child => child.isInstancedMesh && child.name !== 'old-wood-deck');
    const groups = [[plank, 4], [beam, 2], [rope, 4]];
    let ghost = 0;
    for (const [mounted, count] of groups) for (let i = 0; i < count; i++) {
      const piece = deck.children[ghost++];
      mounted.getMatrixAt(i, matrix);
      matrix.premultiply(mounted.matrixWorld);
      assert.deepEqual(normalizedBounds(piece), normalizedBounds(mounted));
      assert.ok(matrix.elements.every((entry, n) => Math.abs(piece.matrixWorld.elements[n] - entry) < 1e-6));
    }
  }

  for (const gridSize of [1, 1.5]) {
    ship.gridSize = gridSize;
    ship.blocks['3,0,2'].typeId = OLD_WOOD_DECK;
    renderer.setConstruct(ship);
    renderer.setBuildPreview({ ...target, target: { ...target.target, kind: 'deck' }, blockId: OLD_WOOD_DECK });
    renderer.group.updateMatrixWorld(true);
    const installed = renderer.group.getObjectByName('old-wood-deck');
    const ghost = renderer.buildPreviewOverlay.getObjectByName('old-deck');
    assert.equal(installed.count, 1);
    assert.equal(ghost.visible, true);
    assert.deepEqual(normalizedBounds(ghost), normalizedBounds(installed));
    installed.getMatrixAt(0, matrix);
    matrix.premultiply(installed.matrixWorld);
    assert.ok(matrix.elements.every((entry, n) => Math.abs(ghost.matrixWorld.elements[n] - entry) < 1e-6));
  }

  const geometry = new BoxGeometry(.8, .4, .4);
  const material = new MeshBasicMaterial();
  t.after(() => { geometry.dispose(); material.dispose(); });
  const model = new InstancedMesh(geometry, material, 2);
  t.after(() => model.dispose());
  const preview = new RaftBuildPreview();
  t.after(() => preview.dispose());
  preview.setPontoonModel([model]);
  preview.sync({ ...target, target: { ...target.target, kind: 'upgrade' } }, 1, 0, 2);
  const deck = preview.group.getObjectByName('deck');
  const left = preview.group.getObjectByName('left-pontoon');
  const right = preview.group.getObjectByName('right-pontoon');
  assert.equal(deck.visible, false, 'upgrade does not show the already built deck');
  assert.equal(left.visible, false, 'already present pontoon is not overlaid');
  assert.equal(right.visible, true);
  assert.equal(right.children[0].geometry, geometry, 'preview reuses installed pontoon geometry');
  assert.deepEqual(right.position.toArray(), [.25, -.29, 0]);
  assert.equal(right.rotation.y, Math.PI / 2);
  for (const [layers, opacity] of [[0, .64], [1, .32], [2, .13], [3, 0]]) {
    preview.setPontoonOcclusion((center) => { assert.ok(center.equals(new Vector3(.25, -.29, 0))); return layers; });
    assert.equal(right.children[0].material.opacity, opacity);
    assert.equal(right.visible, opacity > 0);
    assert.equal(left.visible, false);
  }
});
