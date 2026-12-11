import * as THREE from 'three';

type Surface = 'plastic' | 'metal' | 'cloth' | 'bark' | 'stone' | 'produce' | 'leaf';
const surfaces = new Map<Surface, THREE.DataTexture>();
const size = 128;
const clamp = THREE.MathUtils.clamp;

function noise(x: number, y: number, seed: number): number {
  let h = Math.imul(x + 53 * seed, 374761393) + Math.imul(y, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function grain(u: number, v: number, nx: number, ny: number, seed: number): number {
  const x = Math.floor(u * nx), y = Math.floor(v * ny);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const f = smooth(u * nx - x), g = smooth(v * ny - y);
  const n = (a: number, b: number) => noise(a % nx,b % ny,seed);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(n(x,y),n(x+1,y),f),
    THREE.MathUtils.lerp(n(x,y+1),n(x+1,y+1),f),g);
}

/** Shared, tileable color textures. Microstructure costs no geometry or per-frame work. */
export function getSalvageSurface(kind: Surface): THREE.DataTexture {
  const cached = surfaces.get(kind);
  if (cached) return cached;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const cloud = grain(u,v,6,7,4), chips = grain(u,v,33,33,28);
    const grit = noise(x,y,8) - .5;
    const streak = grain(u,v,8,89,14);
    let r: number, g: number, b: number;
    if (kind === 'metal') {
      const oxide = clamp((.64 * cloud + .36 * chips - .49) * 4,0,1);
      const worn = 169 + 46 * cloud + 20 * grit + 54 * Math.max(0, streak - .59);
      r = worn - 24 * oxide; g = worn - 76 * oxide; b = worn + 3 - 105 * oxide;
    } else if (kind === 'plastic') {
      const scratches = Math.max(0,grain(u,v,9,92,3) - .67) * 139;
      const smudge = Math.max(0,cloud - .46) * 69 + Math.max(0,chips - .64) * 36;
      r = 241 - smudge + scratches; g = 234 - smudge + scratches; b = 217 - smudge + scratches * 1.5;
    } else if (kind === 'cloth') {
      const weave = ((x + y) % 2 ? x % 4 : y % 4) * 10;
      r = g = b = 171 + weave + cloud * 36 + 16 * grit;
    } else if (kind === 'bark') {
      const furrows = grain(u,v,27,4,17);
      r = 88 + 112 * furrows + 18 * chips; g = r * .90; b = r * .78;
    } else if (kind === 'leaf') {
      const midrib = Math.max(0,1 - Math.abs(v-.5) * 39);
      const vein = Math.max(0,Math.cos((u + Math.abs(v-.5) * .65) * Math.PI * 18) - .89) * 111;
      r = 185 + cloud * 31 + midrib * 24 + vein;
      g = r + 8; b = r - 19;
    } else {
      const flecks = Math.max(0,chips - .58) * (kind === 'stone' ? 121 : 85);
      r = g = b = 188 + cloud * 48 - flecks + grit * 23;
    }
    const i = (y * size + x) * 4;
    data[i]=clamp(r,0,255); data[i+1]=clamp(g,0,255); data[i+2]=clamp(b,0,255); data[i+3]=255;
  }
  const map = new THREE.DataTexture(data,size,size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  surfaces.set(kind,map);
  return map;
}
