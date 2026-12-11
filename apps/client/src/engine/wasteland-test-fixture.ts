/** [TEST] Local, opt-in character fitting on the production player rig. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { AvatarDNA, AvatarGender } from '@drift/shared';
import { BASE_POSE_Y, MALE_ANATOMY, FEMALE_ANATOMY } from './humanoid-anatomy.js';

import { localWastelandFixture } from './avatar-test-enabled.js';
export { localWastelandFixture } from './avatar-test-enabled.js';

type Body = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material[]>;
type Fixture = {
  male: THREE.Group;
  female: THREE.Group;
  sleeves: THREE.MeshStandardMaterial;
  headCover: THREE.Group;
  oldFace: THREE.MeshStandardMaterial;
  bodyMats: THREE.MeshStandardMaterial[];
  headTint: THREE.MeshStandardMaterial[];
  hairGeometry: { geometry: THREE.BufferGeometry; original: Float32Array; min: number }[];
  hairKey?: string;
  firstPerson: boolean;
  bodies: [Body, Body];
  outfitKey?: string;
};
const fixtures = new WeakMap<THREE.Group, Fixture>();
const cached = new Map<AvatarGender, Promise<THREE.Group>>();
const dataPath = (gender: AvatarGender) => '/src/engine/__fixtures__/character-test/' +
  (gender === 'male' ? 'men' : 'women') + '-head.glb';

function loadHead(gender: AvatarGender) {
  let value = cached.get(gender);
  if (!value) {
    value = new GLTFLoader().loadAsync(dataPath(gender)).then(result => result.scene);
    cached.set(gender, value);
  }
  return value;
}

const LOOK = {
  top: { sailor_shirt: '#777e70', adventure_vest: '#637b82', coastal_jacket: '#8a705a' },
  bottom: { cargo_pants: '#554941', sailor_shorts: '#73706a', pleated_skirt: '#444e59' },
  shoes: { deck_sneakers: '#373937', leather_boots: '#3a3229' },
  hair: { short_layered: '#44372f', high_ponytail: '#231e1a', long_straight: '#302923', bob_cut: '#625038' },
};

const originals=new WeakMap<THREE.BufferGeometry, { indices: THREE.BufferAttribute; groups: typeof THREE.BufferGeometry.prototype.groups }>();

function paintBody(body: Body, firstPerson: boolean, headBase: number, outfit?: AvatarDNA['outfit']) {
  const g = body.geometry;
  let original=originals.get(g);
  if(!original){
    const indices=g.getIndex(); if(!indices)return;
    original={indices,groups:g.groups.slice()}; originals.set(g,original);
  }
  const {indices:index}=original;
  const sleeveY=outfit?.top==='coastal_jacket'?.91:outfit?.top==='adventure_vest'?1.29:1.14;
  const shoeY=outfit?.shoes==='leather_boots'?.14:.085;
  const pantY=outfit?.bottom==='sailor_shorts'?.51:.12;
  const pos = g.getAttribute('position');
  const joints = g.getAttribute('skinIndex');
  const groups = Array.from({ length: 7 }, () => [] as number[]);
  for (const group of original.groups) {
    const kind = group.materialIndex ?? 0;
    for (let i = group.start; i < group.start + group.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const avgY = tri.reduce((y, v) => y + pos.getY(v), 0) / 3;
      const avgX = tri.reduce((x, v) => x + Math.abs(pos.getX(v)), 0) / 3;
      const allHead = tri.every(v => joints.getX(v) === 2);
      const isArm = kind === 4 || tri.some(v => {
        const bone = joints.getX(v);
        return bone >= 3 && bone <= 6;
      });
      const slot = isArm ? (avgY > sleeveY && avgX < .292 ? 5 : firstPerson ? 4 : 0) :
        allHead && avgY >= headBase - .003 ? 6 :
        avgY <= shoeY || kind === 3 ? 3 :
        avgY < pantY ? 0 : avgY < 1.002 ? 2 : avgY < headBase-.055 ? 1 : 0;
      groups[slot]!.push(...tri);
    }
  }
  g.clearGroups();
  g.setIndex(groups.flat());
  let start = 0;
  groups.forEach((indices, slot) => {
    if (indices.length) g.addGroup(start, indices.length, slot);
    start += indices.length;
  });
}

export function installWastelandFixture(root: THREE.Group, neck: THREE.Group,
  male: Body, female: Body, material: THREE.MeshStandardMaterial[],
  firstPerson: boolean, makeMat: (p: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial) {
  if (!localWastelandFixture) return;
  const sleeve = makeMat({ roughness: .9, color: LOOK.top.sailor_shirt, emissive: 0x44554e, emissiveIntensity: .12 });
  const oldFace = makeMat({ roughness: .76, color: 0xeec6aa });
  const makeHead = (gender: AvatarGender) => {
    const g = new THREE.Group(); g.name = '[TEST] Quaternius ' + gender; neck.add(g); return g;
  };
  const heads = { male: makeHead('male'), female: makeHead('female') };
  const cap = new THREE.Group(); cap.name = '[TEST] Head accessory';
  if (!firstPerson) {
    const top = new THREE.Mesh(new THREE.CylinderGeometry(.091, .101, .043, 10), makeMat({color:0x424b4b,roughness:.94}));
    top.position.set(0,.191,-.004); cap.add(top);
    const bill = new THREE.Mesh(new THREE.BoxGeometry(.137,.011,.087), makeMat({color:0x303437,roughness:.92}));
    bill.position.set(0,.175,.089); cap.add(bill);
    neck.add(cap);
  }
  const fixture: Fixture = { ...heads, sleeves: sleeve, bodyMats: material, oldFace, headCover:cap, headTint:[], hairGeometry:[], firstPerson, bodies:[male,female] };
  fixtures.set(root, fixture);
  for (const [gender,body,spec] of [['male',male,MALE_ANATOMY],['female',female,FEMALE_ANATOMY]] as const) {
    paintBody(body, firstPerson, BASE_POSE_Y + spec.headPivotY);
    body.material = [material[0]!,material[1]!,material[2]!,material[3]!,material[4] ?? material[0]!,sleeve,oldFace];
    if (firstPerson) continue;
    void loadHead(gender).then(model => {
      if (!root.parent) return;
      const display = model.clone(true);
      const box = new THREE.Box3().setFromObject(display);
      const k = .249 / (box.max.y-box.min.y);
      display.scale.setScalar(k);
      display.position.set(-.5*(box.max.x+box.min.x)*k, -.016-box.min.y*k, -.028);
      display.traverse(o => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
          const mat = makeMat({ color:o.material.color, roughness:.85, flatShading:true, side:o.material.side, emissive:0x655248, emissiveIntensity:.10 });
          mat.name=o.material.name;
          fixture.headTint.push(mat); o.material=mat; o.castShadow=true;
          if(mat.name==='Hair' || mat.name==='Hair_Blond'){
            o.geometry=o.geometry.clone();
            o.geometry.computeBoundingBox();
            const pos=o.geometry.getAttribute('position');
            fixture.hairGeometry.push({geometry:o.geometry,original:Float32Array.from(pos.array),min:o.geometry.boundingBox!.min.z});
            fixture.hairKey=undefined;
          }
        }
      });
      heads[gender].add(display);
      if (heads.male.children.length && heads.female.children.length) oldFace.visible=false;
      const last = root.userData['testLook'] as AvatarDNA | undefined;
      if (last) paintWastelandLook(root,last);
    }).catch(error => console.warn('[TEST] character head did not load',error));
  }
}

export function paintWastelandLook(root: THREE.Group,dna: AvatarDNA) {
  const f=fixtures.get(root);
  if(!f) return;
  root.userData['testLook']=dna;
  f.male.visible=dna.gender==='male'; f.female.visible=dna.gender==='female';
  const spec=dna.gender==='male'?MALE_ANATOMY:FEMALE_ANATOMY;
  const height=dna.gender==='male'?1.80:1.70;
  root.scale.setScalar(height/(BASE_POSE_Y+spec.headPivotY+(.233*dna.proportions.headScale)));
  const outfitKey=[dna.outfit.top,dna.outfit.bottom,dna.outfit.shoes].join('/');
  if(f.outfitKey!==outfitKey){
    f.outfitKey=outfitKey;
    paintBody(f.bodies[0],f.firstPerson,BASE_POSE_Y+MALE_ANATOMY.headPivotY,dna.outfit);
    paintBody(f.bodies[1],f.firstPerson,BASE_POSE_Y+FEMALE_ANATOMY.headPivotY,dna.outfit);
  }
  f.sleeves.color.set(LOOK.top[dna.outfit.top]);
  f.bodyMats[1]?.color.copy(f.sleeves.color);
  f.bodyMats[2]?.color.set(LOOK.bottom[dna.outfit.bottom]);
  f.bodyMats[3]?.color.set(LOOK.shoes[dna.outfit.shoes]);
  f.oldFace.color.set(dna.face.skinTone);
  for(const mat of f.headTint) {
    if(mat.name==='Skin') mat.color.set(dna.face.skinTone);
    if(mat.name==='Hair' || mat.name==='Hair_Blond') mat.color.set(LOOK.hair[dna.hair.style]);
  }
  if(f.hairKey!==dna.hair.style) {
    f.hairKey=dna.hair.style;
    const thickness=dna.hair.style==='bob_cut'?.57:1;
    for(const {geometry,original,min} of f.hairGeometry){
      const pos=geometry.getAttribute('position');
      for(let i=0;i<pos.count;i++) pos.setZ(i,min+(original[i*3+2]!-min)*thickness);
      pos.needsUpdate=true; geometry.computeVertexNormals(); geometry.computeBoundingSphere();
    }
  }
  f.headCover.visible=!f.firstPerson && dna.hair.hat!=='none';
}
