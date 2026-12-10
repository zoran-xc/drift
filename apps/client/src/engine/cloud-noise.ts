import * as THREE from 'three';

function makeCloudTexture(bytes: Uint8Array<ArrayBuffer>, size: number): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(bytes, size, size, size);
  texture.name = 'drift-cloud-spectral-noise';
  texture.format = THREE.RGBAFormat;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

const CLOUD_NOISE_SIZE = 40;
let cachedCloudBytes: Uint8Array<ArrayBuffer> | undefined;

function makeBillowField(cells: number, size: number) {
  const points = new Float32Array(cells ** 3 * 3);
  let state = 0x137c921d;
  for (let i = 0; i < points.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    points[i] = .12 + .76 * ((state >>> 0) / 0x100000000);
  }
  const wrap = (n: number) => (n + cells) % cells;
  return (x: number, y: number, z: number) => {
    const px = x * cells / size, py = y * cells / size, pz = z * cells / size;
    const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    let nearest = 3;
    for (let k = iz - 1; k <= iz + 1; k++)
      for (let j = iy - 1; j <= iy + 1; j++)
        for (let i = ix - 1; i <= ix + 1; i++) {
          const sample = ((wrap(k) * cells + wrap(j)) * cells + wrap(i)) * 3;
          const dx = i + points[sample]! - px;
          const dy = j + points[sample + 1]! - py;
          const dz = k + points[sample + 2]! - pz;
          nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz);
        }
    return Math.max(0, 1 - Math.sqrt(nearest) * .93);
  };
}

/** One cached RGBA volume: low frequencies shape the mass, cellular billows break up the contours. */
export function createCloudNoise(): THREE.Data3DTexture {
  const size = CLOUD_NOISE_SIZE;
  if (cachedCloudBytes) return makeCloudTexture(cachedCloudBytes, size);
  const billowField = makeBillowField(7, size);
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

  const bytes = new Uint8Array(size ** 3 * 4);
  for (let z = 0; z < size; z += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const coarse = octaves[0]!(x, y, z);
        const mids = octaves[1]!(x, y, z);
        const fine = octaves[2]!(x, y, z);
        const billow = billowField(x, y, z);
        const i = ((z * size + y) * size + x) * 4;
        bytes[i] = Math.round(255 * (.46 * coarse + .20 * mids + .10 * fine + .24 * billow));
        bytes[i + 1] = Math.round(255 * (.31 * coarse + .49 * fine + .20 * billow));
        // Independent erosion detail; leave the R/G macro shape and star fields intact.
        bytes[i + 2] = Math.round(255 * (.40 * mids + .27 * fine + .33 * billow));
        bytes[i + 3] = 255;
      }
    }
  }

  cachedCloudBytes = bytes;
  return makeCloudTexture(bytes, size);
}
