import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OCEAN_VERTEX_SHADER } from '../src/engine/ocean-shaders.js';
import { OceanSpray } from '../src/engine/ocean-spray.js';
import { VERTEX } from '../src/engine/spectral-water/surface.js';

test('breaking spray shares the actual water shader and is bounded and off in calm seas', () => {
  for (const [vertex, lanes] of [[OCEAN_VERTEX_SHADER, 2], [VERTEX, 3]] as const) {
    const time = { value: 2.2 };
    const spray = new OceanSpray(vertex, { uSurfaceClock: time }, lanes);
    assert.equal(spray.material.vertexShader, vertex);
    assert.equal(spray.material.uniforms.uSurfaceClock, time);
    const positions = spray.geometry.getAttribute('position');
    const lane = spray.geometry.getAttribute('aLane');
    assert.equal(positions.count, 35 ** 2 * lanes);
    assert.equal(lane.count, positions.count);
    for (let i = 0; i < positions.count; i++) {
      assert(Math.abs(positions.getX(i)) <= 17 && Math.abs(positions.getZ(i)) <= 17);
      assert.equal(lane.getX(i), i % lanes);
    }
    spray.update(.22, 0);
    assert.equal(spray.visible, false);
    spray.update(.80, 0);
    assert.equal(spray.visible, true);
    spray.dispose();
  }
});
