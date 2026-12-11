import * as THREE from 'three';
import { isParcelResource, isWorldDropBoxed, PLASTIC_HOOK_ID } from '@drift/shared';
import { requestItemThumbnail } from '../assets/item-thumbnail.js';
import { createPlasticHookModel } from './plastic-hook-model.js';
import { createRopeCoilModel } from './rope-coil-model.js';
import { createDropParcelModel } from './drop-parcel-model.js';
import { createPlantFiberModel } from './flotsam-models.js';
import { getItemPixelTexture, getPixelTexturePack } from './pixel-textures.js';
import { createSalvageItemModel } from './salvage-item-models.js';

function createLabeledParcel(itemId: string, wooden: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const icon = new THREE.CanvasTexture(canvas);
  icon.colorSpace = THREE.SRGBColorSpace;
  const model = createDropParcelModel(icon, wooden);
  let disposed = false;
  const fallback = () => {
    if (disposed) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(getItemPixelTexture(itemId).image, 0, 0, 128, 128);
    icon.needsUpdate = true;
  };
  void requestItemThumbnail(itemId).then(src => {
    if (disposed) return;
    if (!src) { fallback(); return; }
    const image = new Image();
    image.onload = () => {
      if (disposed) return;
      canvas.getContext('2d')?.drawImage(image, 0, 0, 128, 128);
      icon.needsUpdate = true;
    };
    image.onerror = fallback;
    image.src = src;
  }, fallback);
  return { ...model, dispose() { disposed = true; model.dispose(); icon.dispose(); } };
}

/** The persistent drop stores the resource and amount; its visible form is derived. */
export function createResourceDropModel(itemId: string, count: number, variant = 0, boxed?: boolean) {
  if (isWorldDropBoxed(itemId, count, boxed)) return createLabeledParcel(itemId, boxed === true);
  if (itemId === PLASTIC_HOOK_ID) return createPlasticHookModel();
  if (itemId === 'rope') return createRopeCoilModel();
  if (!isParcelResource(itemId)) return null;
  const quantity = Math.max(1, Math.min(4, Math.floor(count)));
  if (itemId === 'palm_leaf') return createPlantFiberModel(quantity);
  if (itemId !== 'plank' && itemId !== 'plastic') return null;

  const single = createSalvageItemModel(itemId, getPixelTexturePack().raftDeckWood, 'drop', true);
  if (quantity === 1) return single;

  const group = new THREE.Group();
  group.name = `loose-${itemId}-${quantity}`;
  const phase = Math.abs(variant % 17) * .32;
  const span = itemId === 'plastic' ? .23 : .25;
  for (let i = 0; i < quantity; i++) {
    const part = single.group.children[0]!.clone();
    const angle = i * 2.4 + phase;
    part.position.set(Math.cos(angle) * span * (.48 + i * .15), i * single.halfHeight * 1.8, Math.sin(angle) * span * .72);
    part.rotation.set(.075 * Math.sin(angle * 1.3), i === 0 ? 0 : .28 + Math.sin(angle) * .68, .09 * Math.cos(angle));
    if (i) part.scale.setScalar(1 - .075 * i);
    group.add(part);
  }
  const bounds = new THREE.Box3().setFromObject(group, true);
  const center = bounds.getCenter(new THREE.Vector3());
  for (const part of group.children) part.position.sub(center);
  return { group, halfHeight: (bounds.max.y - bounds.min.y) * .5, dispose: single.dispose };
}
