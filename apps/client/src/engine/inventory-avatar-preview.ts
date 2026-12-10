import type { AvatarDNA, EquipmentSlots } from '@drift/shared';
import * as THREE from 'three';
import { applyAvatarDNA, createStylizedPlayerMesh, disposePlayerMesh, getPlayerHeadPivot, setPlayerHatVisible } from './player-asset.js';
import { updatePlayerIdleAnimation } from './player-animation.js';
import { createInventoryAvatarGear } from './inventory-avatar-gear.js';

export function createInventoryAvatarPreview(canvas: HTMLCanvasElement, dna: AvatarDNA, equipment?: EquipmentSlots) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera();
  const hemisphere = new THREE.HemisphereLight(0xe4f1ff, 0x90745e, 2.0);
  const key = new THREE.DirectionalLight(0xffe4c4, 2.7);
  key.position.set(-2, 4, 4);
  const rim = new THREE.DirectionalLight(0xc3dfff, 1.25);
  rim.position.set(2, 3, -3);
  const avatar = createStylizedPlayerMesh({ avatarDna: dna });
  avatar.rotation.y = -.23;
  const gear = createInventoryAvatarGear();
  getPlayerHeadPivot(avatar).add(gear.group);
  const syncEquipment = (nextDna: AvatarDNA, nextEquipment?: EquipmentSlots) => {
    const { hood } = gear.setEquipment(nextEquipment);
    setPlayerHatVisible(avatar, !hood && nextDna.hair.hat !== 'none');
  };
  syncEquipment(dna, equipment);
  scene.add(avatar, hemisphere, key, rim);

  let heightScale = dna.proportions.heightScale;
  let drawable = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const center = new THREE.Vector3();
  const frameCamera = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    drawable = width > 0 && height > 0;
    if (!drawable) return;
    const aspect = width / height;
    const halfHeight = Math.max(1.07, .42 / aspect) * heightScale;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    center.set(0, .91 * heightScale, 0);
    camera.position.set(.1, center.y + .12, 3.8);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  const onResize = new ResizeObserver(frameCamera);
  onResize.observe(canvas);
  frameCamera();

  let frameId = 0;
  let lastFrame = -Infinity;
  const paint = (ms: number) => {
    frameId = requestAnimationFrame(paint);
    if (!drawable || ms - lastFrame < 1000 / 30) return;
    const dt = Math.min((ms - lastFrame) / 1000, .075);
    lastFrame = ms;
    updatePlayerIdleAnimation(avatar, reducedMotion.matches ? 0 : ms / 1000, 0, dt);
    renderer.render(scene, camera);
  };
  frameId = requestAnimationFrame(paint);

  return {
    update(next: AvatarDNA, nextEquipment?: EquipmentSlots) {
      applyAvatarDNA(avatar, next);
      syncEquipment(next, nextEquipment);
      if (heightScale === next.proportions.heightScale) return;
      heightScale = next.proportions.heightScale;
      frameCamera();
    },
    dispose() {
      cancelAnimationFrame(frameId);
      onResize.disconnect();
      const skeletons = new Set<THREE.Skeleton>();
      avatar.traverse(part => { if (part instanceof THREE.SkinnedMesh) skeletons.add(part.skeleton); });
      skeletons.forEach(skeleton => skeleton.dispose());
      gear.dispose();
      disposePlayerMesh(avatar);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
