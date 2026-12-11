import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('fitting styles change only the preview mesh and reuse its animated head pivot', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createStylizedPlayerMesh, disposePlayerMesh } = await vite.ssrLoadModule('/src/engine/player-asset.ts');
  const { addAvatarFittingHead } = await vite.ssrLoadModule('/src/engine/avatar-fitting-head.ts');
  const { DEFAULT_AVATAR_DNA } = await vite.ssrLoadModule('@drift/shared');
  for (const gender of ['male', 'female']) {
    const dna = { ...DEFAULT_AVATAR_DNA, gender };
    const normal = createStylizedPlayerMesh({ avatarDna: dna });
    const shirt = createStylizedPlayerMesh({ avatarDna: dna, previewOutfit: dna.outfit });
    const jacket = createStylizedPlayerMesh({
      avatarDna: dna,
      previewOutfit: { ...dna.outfit, top: 'coastal_jacket', bottom: 'sailor_shorts', shoes: 'deck_sneakers' },
    });
    const mesh = player => player.getObjectByName(gender + '-skinned-body');
    const layout = player => mesh(player).geometry.groups.map(group => group.count);
    assert.notDeepEqual(layout(normal), layout(shirt), 'normal geometry retains its original paint regions');
    assert.notDeepEqual(layout(shirt), layout(jacket), 'alternate clothes change the visible coverage');
    assert.equal(mesh(shirt).material[2].color.getHexString(), dna.outfit.topColor.slice(1));
    assert.equal(mesh(shirt).skeleton.bones.length, mesh(normal).skeleton.bones.length);
    const pivot = shirt.userData.playerRig.headPivot;
    const before = pivot.children.length;
    const remove = addAvatarFittingHead(shirt, dna);
    assert.equal(pivot.children.length, before + 1);
    remove();
    assert.equal(pivot.children.length, before);
    for (const player of [normal, shirt, jacket]) disposePlayerMesh(player);
  }
});
