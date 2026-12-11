import type { AvatarDNA } from '@drift/shared';
import * as THREE from 'three';
import { applyAvatarDNA, createStylizedPlayerMesh, disposePlayerMesh } from './player-asset.js';
import { addAvatarFittingHead } from './avatar-fitting-head.js';
import { updatePlayerIdleAnimation, type PlayerAnimRig } from './player-animation.js';

export type AvatarPreviewFraming = 'head' | 'full';

export function createInventoryAvatarPreview(canvas: HTMLCanvasElement, dna: AvatarDNA, fitting = false) {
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
  const makeAvatar = (next: AvatarDNA) => createStylizedPlayerMesh({
    avatarDna: next, previewOutfit: fitting ? next.outfit : undefined,
  });
  let avatar = makeAvatar(dna);
  let disposeHead = fitting ? addAvatarFittingHead(avatar, dna) : undefined;
  let turn = fitting ? 0 : -.23;
  avatar.rotation.y = turn;
  scene.add(avatar, hemisphere, key, rim);

  const removeAvatar = () => {
    disposeHead?.();
    avatar.removeFromParent();
    const skeletons = new Set<THREE.Skeleton>();
    avatar.traverse(part => { if (part instanceof THREE.SkinnedMesh) skeletons.add(part.skeleton); });
    skeletons.forEach(skeleton => skeleton.dispose());
    disposePlayerMesh(avatar);
  };
  let framing: AvatarPreviewFraming = 'full';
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
    const face = framing === 'head';
    const halfHeight = (face ? Math.max(.26, .15 / aspect) : Math.max(1.07, .42 / aspect)) * heightScale;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    const rig = avatar.userData.playerRig as PlayerAnimRig;
    center.set(0, (face ? rig.basePoseY + rig.headPivot.position.y + .13 : .91) * heightScale, 0);
    camera.position.set(face ? 0 : .1, center.y + (face ? .018 : .12), 3.8);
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
    update(next: AvatarDNA) {
      if (fitting) {
        if (next === dna) return;
        removeAvatar();
        avatar = makeAvatar(next);
        disposeHead = addAvatarFittingHead(avatar, next);
        avatar.rotation.y = turn;
        scene.add(avatar);
        dna = next;
      } else {
        applyAvatarDNA(avatar, next);
        if (heightScale === next.proportions.heightScale) return;
      }
      heightScale = next.proportions.heightScale;
      frameCamera();
    },
    setView(next: AvatarPreviewFraming, yaw: number) {
      turn = yaw;
      avatar.rotation.y = yaw;
      if (framing === next) return;
      framing = next;
      frameCamera();
    },
    dispose() {
      cancelAnimationFrame(frameId);
      onResize.disconnect();
      removeAvatar();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
