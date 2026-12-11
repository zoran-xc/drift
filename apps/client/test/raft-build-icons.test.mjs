import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {RAFT_BUILD_CATALOG, RAFT_BUILD_CATEGORIES} from '@drift/shared';

test('every hammer category, shape, surface and maintenance action has a filled silhouette',async t=>{
  const vite=await createServer({
    root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,
    optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,ws:false,watch:null},
  });
  t.after(()=>vite.close());
  const {getRaftBuildIcon,RAFT_BUILD_GROUP_ICONS}=await vite.ssrLoadModule('/src/ui/hud/RaftBuildIcons.tsx');
  assert.equal(Object.keys(RAFT_BUILD_GROUP_ICONS).length,RAFT_BUILD_CATEGORIES.length+1);
  const keys=new Set([...Object.values(RAFT_BUILD_GROUP_ICONS),...RAFT_BUILD_CATALOG.flatMap(e=>[e.shape,e.material]),'repair','upgrade','reinforce','refit']);
  const paths=[...keys].map(key=>{
    const path=getRaftBuildIcon(key);
    assert.match(path??'',/^M\d/,key);
    return path;
  });
  assert.equal(new Set(paths).size,keys.size,'different choices are distinguishable without text or color');
});

test('every construction variant has finite mesh bounds for its model thumbnail', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { RaftConstructionModels } = await vite.ssrLoadModule('/src/engine/raft-construction-geometry.ts');
  const { makeOldWoodDeck } = await vite.ssrLoadModule('/src/engine/old-wood-deck.ts');
  const { makeDeckPlank } = await vite.ssrLoadModule('/src/engine/raft-deck-geometry.ts');
  const models = new RaftConstructionModels();
  t.after(() => models.dispose());
  for (const entry of RAFT_BUILD_CATALOG) {
    const legacy = entry.id === 'old_wood_foundation' ? makeOldWoodDeck()
      : entry.id === 'foundation' ? makeDeckPlank() : null;
    const geometry = legacy ?? models.geometry(entry);
    geometry.computeBoundingBox();
    assert.ok(geometry.getAttribute('position').count >= 3, entry.id);
    assert.ok(!geometry.boundingBox.isEmpty(), entry.id);
    assert.ok([...geometry.boundingBox.min, ...geometry.boundingBox.max].every(Number.isFinite), entry.id);
    legacy?.dispose();
  }
});
