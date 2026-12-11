import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Color, LinearMipmapLinearFilter, RepeatWrapping, Vector3 } from 'three';
import { createServer } from 'vite';

test('analytic ocean preserves its dense center and reuses a seamless mipmapped slope texture across presets', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { OceanRenderer } = await vite.ssrLoadModule('/src/engine/ocean-renderer.ts');
  const ocean = new OceanRenderer({
    quality: 'low', fogColor: new Color(), fogDensity: .01, sunDirection: new Vector3(0, 1, 0), maxAnisotropy: 16,
  });
  const low = ocean.mesh.geometry;
  const positions = low.getAttribute('position');
  assert.equal(low.parameters.widthSegments, 88);
  assert.ok(positions.getX(45) - positions.getX(44) < positions.getX(1) - positions.getX(0));

  const noise = ocean.mesh.material.uniforms.uSurfaceNoise.value;
  const { data, width, height } = noise.image;
  assert.equal(width, 256);
  assert.equal(height, 256);
  assert.equal(noise.wrapS, RepeatWrapping);
  assert.equal(noise.wrapT, RepeatWrapping);
  assert.equal(noise.minFilter, LinearMipmapLinearFilter);
  assert.equal(noise.generateMipmaps, true);
  assert.equal(noise.anisotropy, 4);
  for (const channel of [0, 1]) {
    const at = (x, z) => data[(z * width + x) * 4 + channel];
    let mean = 0, wrapX = 0, wrapZ = 0;
    for (let i = 0; i < width; i++) {
      wrapX += Math.abs(at(0, i) - at(width - 1, i));
      wrapZ += Math.abs(at(i, 0) - at(i, height - 1));
      for (let j = 0; j < height; j++) mean += at(i, j);
    }
    assert.ok(Math.abs(mean / (width * height) - 127.5) < 2, 'mipmaps preserve a neutral slope');
    assert.ok(Math.max(wrapX, wrapZ) / width < 12, 'slopes are continuous across wrapped edges');
  }

  let oldDisposed = false, noiseDisposed = false;
  low.addEventListener('dispose', () => { oldDisposed = true; });
  noise.addEventListener('dispose', () => { noiseDisposed = true; });
  ocean.setQuality('medium');
  assert.equal(ocean.mesh.geometry.parameters.widthSegments, 112);
  assert.equal(oldDisposed, true);
  assert.equal(ocean.mesh.material.uniforms.uSurfaceNoise.value, noise);
  assert.equal(noiseDisposed, false);
  ocean.setQuality('high');
  assert.equal(ocean.mesh.geometry.parameters.widthSegments, 160);
  ocean.setQuality('ultra');
  assert.equal(ocean.mesh.geometry.parameters.widthSegments, 184);
  ocean.dispose();
  assert.equal(noiseDisposed, true);
});
