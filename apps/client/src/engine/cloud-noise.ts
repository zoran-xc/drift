import * as THREE from 'three';

function makeCloudTexture(bytes: Uint8Array<ArrayBuffer>, size: number): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(bytes, size, size, size);
  texture.name = 'drift-cloud-spectral-noise';
  texture.format = THREE.RGFormat;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** One RG volume with hardware-filtered mips; fine volume rays sample level zero. */
export function createCloudNoise(): THREE.Data3DTexture {
  const size = 40;
  const octaves = [5, 11, 21].map((cells, index) => {
    let seed = 0x7d19c237 ^ ((index + 1) * 0x1247611);
    const values = new Float32Array(cells ** 3);
    for (let i = 0; i < values.length; i += 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      values[i] = (seed >>> 0) / 0xffffffff;
    }
    const valueAt = (x: number, y: number, z: number) =>
      values[((z % cells) * cells + y % cells) * cells + x % cells]!;
    const fade = (t: number) => t * t * (3 - 2 * t);
    const lerp = THREE.MathUtils.lerp;
    return (x: number, y: number, z: number) => {
      const px = x * cells / size, py = y * cells / size, pz = z * cells / size;
      const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
      const u = fade(px - ix), v = fade(py - iy), w = fade(pz - iz);
      const slice = (k: number) => lerp(
        lerp(valueAt(ix, iy, k), valueAt(ix + 1, iy, k), u),
        lerp(valueAt(ix, iy + 1, k), valueAt(ix + 1, iy + 1, k), u),
        v,
      );
      return lerp(slice(iz), slice(iz + 1), w);
    };
  });

  const bytes = new Uint8Array(size ** 3 * 2);
  for (let z = 0; z < size; z += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const coarse = octaves[0]!(x, y, z);
        const mids = octaves[1]!(x, y, z);
        const fine = octaves[2]!(x, y, z);
        const i = ((z * size + y) * size + x) * 2;
        bytes[i] = Math.round(255 * (0.61 * coarse + 0.27 * mids + 0.12 * fine));
        bytes[i + 1] = Math.round(255 * (0.45 * coarse + 0.55 * fine));
      }
    }
  }

  return makeCloudTexture(bytes, size);
}
