import * as THREE from 'three';
import { getRaftBuildEntry } from '@drift/shared';
import { RaftConstructionModels } from './raft-construction-geometry.js';
import { makeOldDeckWoodTexture, makeOldWoodDeck } from './old-wood-deck.js';
import { BEAM_Y, BEAM_Z_OFFSETS, ROPE_CORNERS, ROPE_Y, PLANK_X_OFFSETS, makeDeckBeam, makeDeckPlank,
  makeDeckRope, setDeckPlankPose } from './raft-deck-geometry.js';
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

function frameModel(model: THREE.Group, camera: THREE.OrthographicCamera, eye: THREE.Vector3, roll = 0): void {
  const center = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
  camera.position.copy(eye).normalize().multiplyScalar(4).add(center);
  camera.lookAt(center);
  if (roll) camera.rotateZ(roll);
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

function renderThumbnail(group: THREE.Group, eye: THREE.Vector3, roll = 0): string {
  const target = getRenderer();
  const scene = new THREE.Scene();
  scene.add(group, new THREE.HemisphereLight(0xe7f5ff, 0xb3a489, 2.2));
  const key = new THREE.DirectionalLight(0xffedcb, 2.3);
  key.position.set(-3, 5, 2);
  const rim = new THREE.DirectionalLight(0xa8dbff, 1.4);
  rim.position.set(4, 2, -3);
  scene.add(key, rim);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 12);
  frameModel(group, camera, eye, roll);
  target.render(scene, camera);
  return target.domElement.toDataURL('image/png');
}

/** Use the same geometry factories as the placed pieces, including the two legacy decks. */
export function renderBuildThumbnail(id: string): string {
  const entry = getRaftBuildEntry(id);
  if (!entry) throw new Error('Unknown construction mesh');
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  try {
    if (id === 'old_wood_foundation') {
      const geometry = makeOldWoodDeck(), map = makeOldDeckWoodTexture();
      const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: .95 });
      disposables.push(geometry, material, map);
      group.add(new THREE.Mesh(geometry, material));
    } else if (id === 'foundation') {
      const pack = getPixelTexturePack();
      const plank = makeDeckPlank(), beam = makeDeckBeam(), rope = makeDeckRope();
      const wood = new THREE.MeshStandardMaterial({ map: pack.raftDeckWood, roughness: .84 });
      const binding = new THREE.MeshStandardMaterial({ map: pack.rope, roughness: .92 });
      disposables.push(plank, beam, rope, wood, binding);
      PLANK_X_OFFSETS.forEach((_, i) => {
        const mesh = new THREE.Mesh(plank, wood);
        setDeckPlankPose(mesh, 0, 0, 0, i);
        group.add(mesh);
      });
      for (const z of BEAM_Z_OFFSETS) {
        const mesh = new THREE.Mesh(beam, wood);
        mesh.position.set(0, BEAM_Y, z);
        group.add(mesh);
      }
      for (const [x, z] of ROPE_CORNERS) {
        const mesh = new THREE.Mesh(rope, binding);
        mesh.position.set(x, ROPE_Y, z);
        group.add(mesh);
      }
    } else {
      const models = new RaftConstructionModels();
      disposables.push(models);
      group.add(new THREE.Mesh(models.geometry(entry), models.material(entry)));
    }
    const low = entry.shape.includes('deck') || entry.shape.includes('floor');
    return renderThumbnail(group, new THREE.Vector3(low ? .85 : 1, low ? 1.7 : .92, 2.25));
  } finally {
    for (const resource of disposables) resource.dispose();
  }
}

/** Render one still from the same mesh factory used by the item in the game. */
export function renderItemThumbnail(itemId: string): string {
  const visual = isSalvageItem(itemId)
    ? createSalvageItemModel(itemId, getPixelTexturePack().raftDeckWood, 'drop', false)
    : itemId === 'palm_leaf' ? createPlantFiberModel() : createHeldItemVisual(itemId, false);
  try {
    const eye = itemId === 'plastic' || itemId === 'palm_leaf' || itemId === 'rope' || itemId === 'tool_plastic_hook' ? new THREE.Vector3(.78, 1.9, .92) : isSalvageItem(itemId) ? new THREE.Vector3(1.1, 1.75, 1.35) : new THREE.Vector3(1.0, .75, 2.5);
    return renderThumbnail(visual.group, eye, itemId === 'tool_plastic_hook' ? -Math.PI / 2 : 0);
  } finally {
    visual.dispose();
  }
}
