import type { AvatarDNA } from '@drift/shared';
import * as THREE from 'three';
import type { PlayerAnimRig } from './player-animation.js';

/** Starter fitting-room features. Mounted to the same head pivot as the game model. */
export function addAvatarFittingHead(avatar: THREE.Group, dna: AvatarDNA): () => void {
  const group = new THREE.Group();
  const rig = avatar.userData.playerRig as PlayerAnimRig;
  rig.headPivot.add(group);
  const scale = dna.gender === 'female' ? .94 : 1;
  group.scale.setScalar(scale);
  const hair = new THREE.MeshStandardMaterial({ color: dna.hair.color, roughness: .89, side: THREE.DoubleSide });
  const iris = new THREE.MeshStandardMaterial({ color: dna.face.eyeColor, roughness: .47 });
  const white = new THREE.MeshStandardMaterial({ color: '#e4d9cd', roughness: .56 });
  const brow = new THREE.MeshStandardMaterial({ color: new THREE.Color(dna.hair.color).multiplyScalar(.72) });
  const lip = new THREE.MeshStandardMaterial({ color: new THREE.Color(dna.face.skinTone).multiplyScalar(.60) });
  const sphere = new THREE.SphereGeometry(1, 12, 8);
  function oval(mat: THREE.Material, at: [number, number, number], size: [number, number, number], angle = 0) {
    const mesh = new THREE.Mesh(sphere, mat);
    mesh.position.set(...at); mesh.scale.set(...size); mesh.rotation.z = angle;
    group.add(mesh);
  }

  const shell = new THREE.SphereGeometry(1, 32, 16);
  const position = shell.attributes.position!;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const azimuth = Math.atan2(x, z);
    const depth = dna.hair.style === 'short_layered' ? 2.14 : 2.35;
    const boundary = THREE.MathUtils.lerp(depth, 1.06 + .10 * Math.sin(azimuth * 2), Math.max(0, Math.cos(azimuth)) ** 2.5);
    const polar = Math.acos(THREE.MathUtils.clamp(y, -1, 1)) / Math.PI * boundary;
    const ridge = 1 + .018 * Math.sin(azimuth * 9 + polar);
    position.setXYZ(i, Math.sin(polar) * Math.sin(azimuth) * .096 * ridge,
      .134 + Math.cos(polar) * .125, Math.sin(polar) * Math.cos(azimuth) * .111 * ridge - .008);
  }
  shell.computeVertexNormals();
  group.add(new THREE.Mesh(shell, hair));
  if (dna.hair.style === 'long_straight' || dna.hair.style === 'bob_cut') {
    const long = dna.hair.style === 'long_straight';
    oval(hair, [0, long ? -.012 : .037, -.074], [.092, long ? .150 : .085, .049]);
    for (const side of [-1, 1]) oval(hair, [side * .079, long ? .008 : .06, -.028],
      [.026, long ? .14 : .080, .046], side * .08);
  } else if (dna.hair.style === 'high_ponytail') {
    oval(hair, [0, .179, -.102], [.045, .049, .041]);
    oval(hair, [.019, .092, -.128], [.041, .114, .043], .24);
  } else {
    for (const side of [-1, 1]) oval(hair, [side * .038, .208, .052], [.051, .022, .052], side * .21);
  }

  const eye = { bright: [.017, .0072, .04], sharp: [.016, .0043, .16], gentle: [.015, .0062, -.16], cat: [.017, .0052, .24] }[dna.face.eyeStyle]!;
  const browTilt = { natural: 0, bold: .14, soft: -.13, arched: .27 }[dna.face.browStyle];
  for (const side of [-1, 1]) {
    oval(white, [side * .034, .120, .096], [eye[0]!, eye[1]!, .0048], side * eye[2]!);
    oval(iris, [side * .034, .120, .100], [.0055, Math.min(.0054, eye[1]!), .0028]);
    oval(brow, [side * .034, .138, .095], [.018, dna.face.browStyle === 'bold' ? .0036 : .0021, .0035], side * browTilt);
  }
  const smile = { smile: .004, calm: 0, smirk: .0025, cheerful: .006 }[dna.face.mouthStyle];
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-.016, .066 + smile, .104),
    new THREE.Vector3(0, .064 - smile, .109),
    new THREE.Vector3(.016, .066 + (dna.face.mouthStyle === 'smirk' ? smile * 2.3 : smile), .104),
  );
  const mouth = new THREE.TubeGeometry(curve, 12, dna.face.mouthStyle === 'cheerful' ? .0026 : .0016, 5, false);
  group.add(new THREE.Mesh(mouth, lip));
  return () => {
    group.removeFromParent();
    [shell, sphere, mouth, hair, iris, white, brow, lip].forEach(resource => resource.dispose());
  };
}
