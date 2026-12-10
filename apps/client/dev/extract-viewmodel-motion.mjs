// Usage: node apps/client/dev/extract-viewmodel-motion.mjs <extracted KinemIQ GLB folder>
// The JSON retains only sampled right-wrist deltas (no mesh or root motion).
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const input = process.argv[2];
if (!input) throw new Error('Pass the extracted KinemIQ GLB directory');
const SOURCES = [
  ['idle', 'Idle_relaxed', .30, .31, .011, .035, true],
  ['walk', 'Walk_forwards', .14, .21, .028, .105, true],
  ['carry', 'Walk_carrying', .35, .30, .027, .11, true],
  ['sprint', 'Run_sprint', .14, .20, .048, .16, true],
  ['pickup', 'Action_pick_up_from_a_table', .43, .28, .14, .29, false],
  ['interact', 'Action_interact', .43, .29, .14, .29, false],
];
const fps = 30;
const id = new THREE.Quaternion();
const rounded = (n) => +n.toFixed(5);
const data = {};

for (const [name, file, positionScale, rotationScale, maxPosition, maxTilt, loop] of SOURCES) {
  const bytes = await readFile(resolve(input, file + '.glb'));
  const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '',
  );
  const bone = (id) => {
    const value = scene.getObjectByName(id);
    if (!value) throw new Error(`${file} lacks ${id}`);
    return value;
  };
  // The two interaction clips lead with the left arm. Mirror that motion
  // into Drift's shared right-hand view (no finger or grip offsets are replaced).
  const mirror = !loop;
  const wrist = bone(mirror ? 'hand_l' : 'hand_r');
  const shoulder = bone('upperarm_r'), leftShoulder = bone('upperarm_l'), head = bone('Head');
  const mixer = new THREE.AnimationMixer(scene), clip = animations[0];
  mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
  const frames = Math.round(clip.duration * fps);
  const time = [], positions = [], rotations = [];
  for (let i = 0; i <= frames; i++) {
    mixer.setTime(Math.min(i / fps, clip.duration - 1e-6));
    scene.updateMatrixWorld(true);
    const r = shoulder.getWorldPosition(new THREE.Vector3());
    const l = leftShoulder.getWorldPosition(new THREE.Vector3());
    const x = r.clone().sub(l).normalize();
    const y = head.getWorldPosition(new THREE.Vector3()).sub(r.clone().lerp(l, .5));
    y.addScaledVector(x, -y.dot(x)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    const inverse = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).invert();
    const wristPosition = wrist.getWorldPosition(new THREE.Vector3()).sub(mirror ? l : r).applyQuaternion(inverse);
    const wristRotation = inverse.clone().multiply(wrist.getWorldQuaternion(new THREE.Quaternion())).normalize();
    if (mirror) {
      wristPosition.x = -wristPosition.x;
      wristRotation.set(wristRotation.x, -wristRotation.y, -wristRotation.z, wristRotation.w);
    }
    positions.push(wristPosition);
    rotations.push(wristRotation);
    time.push(i / fps);
  }
  const origin = loop ? positions.slice(0, -1).reduce((sum, v) => sum.add(v), new THREE.Vector3()).divideScalar(frames)
    : positions[0];
  const inverseInitial = rotations[0].clone().invert();
  const p = [], q = [];
  for (let i = 0; i <= frames; i++) {
    const j = loop && i === frames ? 0 : i;
    // An additive one-shot blends back to the existing grip at both edges.
    const envelope = loop ? 1 : Math.min(1, i / 2, (frames - i) / 4);
    const offset = positions[j].clone().sub(origin).multiplyScalar(positionScale * envelope).clampLength(0, maxPosition);
    const delta = rotations[j].clone().multiply(inverseInitial);
    if (delta.w < 0) delta.set(-delta.x,-delta.y,-delta.z,-delta.w);
    const angle = delta.angleTo(id);
    const small = id.clone().slerp(delta, Math.min(rotationScale, maxTilt / Math.max(angle, 1e-6)) * envelope);
    p.push(...offset.toArray().map(rounded));
    q.push(...small.toArray().map(rounded));
  }
  data[name] = { source: file, time: time.map(rounded), position: p, quaternion: q };
}
await writeFile(fileURLToPath(new URL('../src/assets/first-person-motion.json', import.meta.url)), JSON.stringify(data) + '\n');
