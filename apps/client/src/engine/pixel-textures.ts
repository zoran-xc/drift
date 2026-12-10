import * as THREE from 'three';
import {
  drawBackpackCanvas,
  drawBarrelCanvas,
  drawCrateCanvas,
  drawFaceCanvas,
  drawLogBarkCanvas,
  drawPalmLeafCanvas,
  drawPlasticCanvas,
  drawRaftPlankCanvas,
  drawRaftDeckWoodCanvas,
  drawRopeCanvas,
  drawStrawHatCanvas,
  drawTorsoCanvas,
  getItemPixelCanvas,
} from '../assets/pixel-sprites.js';

function toNearestTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  useMipmaps = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = useMipmaps ? THREE.NearestMipmapLinearFilter : THREE.NearestFilter;
  tex.generateMipmaps = useMipmaps;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

export interface PixelTexturePack {
  raftPlankTop: THREE.CanvasTexture;
  raftDeckWood: THREE.CanvasTexture;
  raftLogBark: THREE.CanvasTexture;
  rope: THREE.CanvasTexture;
  crate: THREE.CanvasTexture;
  barrel: THREE.CanvasTexture;
  strawHat: THREE.CanvasTexture;
  backpack: THREE.CanvasTexture;
  palmLeaf: THREE.CanvasTexture;
  plastic: THREE.CanvasTexture;
}

let cachedPack: PixelTexturePack | null = null;
const cachedFaceTextures = new Map<string, THREE.CanvasTexture>();
const cachedTorsoTextures = new Map<string, THREE.CanvasTexture>();
const cachedItemTextures = new Map<string, THREE.CanvasTexture>();

export function getPixelTexturePack(): PixelTexturePack {
  if (cachedPack) return cachedPack;
  cachedPack = {
    raftPlankTop: toNearestTexture(drawRaftPlankCanvas(11), 1, 1, true),
    raftDeckWood: toNearestTexture(drawRaftDeckWoodCanvas(), 1, 1, true),
    raftLogBark: toNearestTexture(drawLogBarkCanvas(), 1, 1, true),
    rope: toNearestTexture(drawRopeCanvas(), 2, 1, true),
    crate: toNearestTexture(drawCrateCanvas(), 1, 1, true),
    barrel: toNearestTexture(drawBarrelCanvas(), 1, 1, true),
    strawHat: toNearestTexture(drawStrawHatCanvas()),
    backpack: toNearestTexture(drawBackpackCanvas()),
    palmLeaf: toNearestTexture(drawPalmLeafCanvas()),
    plastic: toNearestTexture(drawPlasticCanvas()),
  };
  return cachedPack;
}

export function getCharacterFaceTexture(isHost: boolean): THREE.CanvasTexture {
  const key = isHost ? 'host' : 'guest';
  const existing = cachedFaceTextures.get(key);
  if (existing) return existing;
  const tex = toNearestTexture(drawFaceCanvas(isHost));
  cachedFaceTextures.set(key, tex);
  return tex;
}

export function getCharacterTorsoTexture(
  isHost: boolean,
  accentHex?: string,
): THREE.CanvasTexture {
  const key = `${isHost ? 'host' : 'guest'}_${accentHex ?? 'default'}`;
  const existing = cachedTorsoTextures.get(key);
  if (existing) return existing;
  const tex = toNearestTexture(drawTorsoCanvas(isHost, accentHex));
  cachedTorsoTextures.set(key, tex);
  return tex;
}

export function getItemPixelTexture(itemId: string): THREE.CanvasTexture {
  const existing = cachedItemTextures.get(itemId);
  if (existing) return existing;
  const tex = toNearestTexture(getItemPixelCanvas(itemId));
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  cachedItemTextures.set(itemId, tex);
  return tex;
}
