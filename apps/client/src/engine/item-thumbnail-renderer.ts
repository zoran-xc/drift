import * as THREE from 'three';
import { createInventoryGearDrop, isInventoryAvatarGear } from './inventory-avatar-gear.js';
import { createPlantFiberModel } from './flotsam-models.js';
import { getPixelTexturePack } from './pixel-textures.js';
import { createHeldItemVisual } from './player-gear.js';
import { createSalvageItemModel, isSalvageItem } from './salvage-item-models.js';

const SIZE = 128;
let renderer: THREE.WebGLRenderer | null = null;
let unavailable = false;

function getRenderer(): THREE.WebGLRenderer {
  if (renderer) return renderer;
  if (unavailable) throw new Error('No thumbnail WebGL context');
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power',
    });
  } catch (error) {
    unavailable = true;
    throw error;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  return renderer;
}

function frameModel(model: THREE.Group, camera: THREE.OrthographicCamera, eye: THREE.Vector3): void {
  const center = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
  camera.position.copy(eye).normalize().multiplyScalar(4).add(center);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  // Fit projected vertices, not a cube around the mesh: the thin plank stays legible in a small slot.
  const point = new THREE.Vector3();
  const projected = new THREE.Box3();
  model.traverseVisible(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    if (!positions) return;
    const matrix = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld);
    for (let i = 0; i < positions.count; i += 1) {
      projected.expandByPoint(point.fromBufferAttribute(positions, i).applyMatrix4(matrix));
    }
  });
  if (projected.isEmpty()) throw new Error('No item geometry to frame');
  const centerX = (projected.min.x + projected.max.x) * .5;
  const centerY = (projected.min.y + projected.max.y) * .5;
  const half = Math.max(projected.max.x - projected.min.x, projected.max.y - projected.min.y) * .538;
  camera.left = centerX - half;
  camera.right = centerX + half;
  camera.top = centerY + half;
  camera.bottom = centerY - half;
  camera.updateProjectionMatrix();
}

/** Render one still from the same mesh factory used by the item in the game. */
export function renderItemThumbnail(itemId: string): string {
  const target = getRenderer();
  const wearable = isInventoryAvatarGear(itemId) ? createInventoryGearDrop(itemId) : null;
  const visual = wearable ?? (isSalvageItem(itemId)
    ? createSalvageItemModel(itemId, getPixelTexturePack().raftDeckWood, 'drop', false)
    : itemId === 'palm_leaf' ? createPlantFiberModel() : createHeldItemVisual(itemId, false));
  try {
    const scene = new THREE.Scene();
    scene.add(visual.group, new THREE.HemisphereLight(0xe7f5ff, 0xb3a489, 2.2));
    const key = new THREE.DirectionalLight(0xffedcb, 2.3);
    key.position.set(-3, 5, 2);
    const rim = new THREE.DirectionalLight(0xa8dbff, 1.4);
    rim.position.set(4, 2, -3);
    scene.add(key, rim);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 12);
    const eye = wearable ? new THREE.Vector3(.6, .35, 2.5) : itemId === 'plastic' || itemId === 'palm_leaf' ? new THREE.Vector3(.78, 1.9, .92) : isSalvageItem(itemId) ? new THREE.Vector3(1.1, 1.75, 1.35) : new THREE.Vector3(1.0, .75, 2.5);
    frameModel(visual.group, camera, eye);
    target.render(scene, camera);
    return target.domElement.toDataURL('image/png');
  } finally {
    visual.dispose();
  }
}
