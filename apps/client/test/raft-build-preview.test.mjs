import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createInitialWorldSnapshot, getRaftSpawnPoint } from '@drift/shared';
import { createServer } from 'vite';

test('deck aim hides occupied and detached tiles; material shortage still shows a red guide', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { getHudRaftBuildTarget } = await vite.ssrLoadModule('/src/ui/hud/raft-build-target.ts');
  const { RaftBuildPreview } = await vite.ssrLoadModule('/src/engine/raft-build-preview.ts');
  const ship = createInitialWorldSnapshot({ name: 'Preview' }).constructs[0];
  const spawn = getRaftSpawnPoint(ship);
  const player = { ...spawn, userId: 'test', x: 0, z: 0, yaw: 0, pitch: -Math.PI / 2 };
  const app = { roomConstruct: ship, raftMotion: null, players: [player], user: { id: 'test' },
    inventory: [{ itemId: 'tool_hammer', count: 1 }, { itemId: 'plank', count: 4 }], selectedHotbar: 0 };
  const preview = new RaftBuildPreview();
  t.after(() => preview.dispose());

  const sync = () => {
    const target = getHudRaftBuildTarget(app, 'deck', 0);
    preview.sync(target, 1);
    return target;
  };
  const occupied = sync();
  assert.equal(occupied.reason, 'position');
  assert.equal(occupied.ready, false);
  assert.equal(preview.group.visible, false);
  player.z = -1;
  const valid = sync();
  assert.equal(valid.ready, true);
  assert.equal(preview.group.visible, true);
  const mesh = preview.group.children[0].children[0];
  assert.equal(mesh.material.color.getHex(), 0x57d68e);
  assert.equal(mesh.material.depthTest, false, 'water depth must not erase the preview');
  assert.equal(mesh.material.depthWrite, false, 'preview must not affect world depth');
  app.inventory[1].count = 3;
  assert.equal(sync().reason, 'materials');
  assert.equal(preview.group.visible, true);
  assert.equal(mesh.material.color.getHex(), 0xf4615e);
  player.z = -2;
  assert.equal(sync().reason, 'position');
  assert.equal(preview.group.visible, false);
});
