import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CasterShadows } from '../src/engine/caster-shadows.js';

test('caster toggles partition nested entities without disabling shadow receivers', () => {
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), camera = new THREE.Camera();
  const raft = new THREE.Group(), passengers = new THREE.Group();
  const deck = new THREE.Mesh(), player = new THREE.Mesh();
  for (const mesh of [deck, player]) mesh.castShadow = mesh.receiveShadow = true;
  raft.add(deck, passengers);
  passengers.add(player);
  scene.add(raft, sun, sun.target);
  const passes: [boolean, boolean][] = [];
  const depths: (THREE.WebGLRenderTarget | null)[] = [];
  const finished: string[] = [];
  let active: THREE.WebGLRenderTarget | null = null;
  const map = {
    enabled: true, autoUpdate: true, needsUpdate: false,
    render(lights: THREE.Light[], _scene: THREE.Scene, _camera: THREE.Camera) {
      if (!lights.length || (!this.autoUpdate && !this.needsUpdate)) return;
      passes.push([deck.castShadow, player.castShadow]);
      depths.push(sun.shadow.map);
      this.needsUpdate = sun.shadow.needsUpdate = false;
    },
  };
  const render = map.render;
  const renderer = {
    shadowMap: map,
    capabilities: { maxTextureSize: 2048 }, autoClear: true,
    getRenderTarget: () => active, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget: (target: THREE.WebGLRenderTarget | null) => { active = target; },
    render: () => finished.push('merge'),
  } as unknown as THREE.WebGLRenderer;
  const controller = new CasterShadows(renderer, scene, sun, [raft], [passengers]);
  controller.configure({ quality: 'high', shadowQuality: 'high', raftShadows: true, entityShadows: true });
  map.render([sun], scene, camera);
  assert.deepEqual(passes.splice(0), [[true, false], [false, true]]);
  assert.equal(finished.length, 1);
  assert.equal(depths[0]?.width, 1536);
  assert.notEqual(depths[0], depths[1]);
  assert.ok(!depths.includes(sun.shadow.map));
  assert.ok(deck.castShadow && player.castShadow && deck.receiveShadow && player.receiveShadow);

  for (const [raftShadows, entityShadows] of [[true, false], [false, true]] as const) {
    controller.configure({ quality: 'medium', shadowQuality: 'medium', raftShadows, entityShadows });
    map.render([sun], scene, camera);
    assert.deepEqual(passes.splice(0), [[raftShadows, entityShadows]]);
    assert.equal(sun.shadow.map?.width, 1024);
  }
  player.visible = false;
  controller.configure({ quality: 'ultra', shadowQuality: 'high', raftShadows: true, entityShadows: true });
  map.render([sun], scene, camera);
  assert.equal(passes.splice(0).length, 1);
  assert.equal(finished.length, 1);
  assert.equal(sun.shadow.map?.width, 2048);
  player.visible = true;
  controller.configure({ quality: 'low', shadowQuality: 'low', raftShadows: true, entityShadows: false });
  map.render([sun], scene, camera);
  assert.deepEqual(passes.splice(0), [[true, false]]);
  assert.equal(sun.shadow.map?.width, 512);
  controller.configure({ quality: 'low', shadowQuality: 'off', raftShadows: true, entityShadows: true });
  assert.equal(sun.castShadow, false);
  controller.dispose();
  assert.equal(map.render, render);
});
