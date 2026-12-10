import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('authored locomotion and pickup come from clip tracks, blend, and return to the grip', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { ViewHandMotion } = await vite.ssrLoadModule('/src/engine/view-hand-motion.ts');
  const player = new ViewHandMotion();
  t.after(() => player.dispose());
  for (let i = 0; i < 14; i++) player.update(1 / 60, false, false, false, false);
  const idle = player.group.position.clone();
  for (let i = 0; i < 28; i++) player.update(1 / 60, true, false, false, false);
  assert.ok(player.group.position.distanceTo(idle) > .003);
  player.play('pickup');
  let reach = 0;
  for (let i = 0; i < 61; i++) {
    player.update(1 / 60, false, false, false, false);
    reach = Math.max(reach, player.actionMount.position.length());
  }
  assert.ok(reach > .065 && reach <= .141);
  assert.ok(player.actionMount.position.length() < .001);
  player.play('interact');
  for (let i = 0; i < 14; i++) player.update(1 / 60, false, false, true, false);
  assert.ok(player.actionMount.position.length() > .035);
});
