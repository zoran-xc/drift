import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, Group, PerspectiveCamera, Sprite, SpriteMaterial, Vector3 } from 'three';
import { SolarGlare } from '../src/engine/solar-glare.js';

test('a sprite on the raft does not break or block morning glare', () => {
  const sunDirection = new Vector3(0, .7, -1).normalize();
  const camera = new PerspectiveCamera(70, 1, .1, 80);
  camera.lookAt(sunDirection);
  camera.updateMatrixWorld(true);
  const raft = new Group();
  const sprite = new Sprite(new SpriteMaterial());
  sprite.position.copy(sunDirection).multiplyScalar(3);
  raft.add(sprite);
  raft.updateMatrixWorld(true);
  const glare = new SolarGlare();
  glare.update(camera, { sunDirection, sunColor: new Color('white'), cloudTransmission: 1,
    underwater: false, dtSec: .1, occluders: [raft] });
  assert.equal(glare.mesh.visible, true);
  glare.dispose();
  sprite.material.dispose();
});
