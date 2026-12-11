import * as THREE from 'three';
import { getPixelTexturePack } from './pixel-textures.js';
import { getSalvageSurface } from './salvage-surfaces.js';

/** A molded point on a wooden handle with a fiber wrap. The endpoint and grip axes stay fixed. */
export function createPlasticHookModel(castShadow = true) {
  const group = new THREE.Group();
  group.name = 'plastic-hook';
  const meshes: THREE.Mesh[] = [];
  function add(geometry: THREE.BufferGeometry, options: THREE.MeshStandardMaterialParameters, x = 0) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(options));
    mesh.position.x = x;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    group.add(mesh);
  }
  const wood = typeof document === 'undefined' ? null : getPixelTexturePack().raftDeckWood;
  const fibers = getSalvageSurface('cloth');
  const plastic = getSalvageSurface('plastic');
  add(new THREE.CylinderGeometry(.023,.019,.225,10).rotateZ(Math.PI/2),
    {color:0xcaa176,map:wood,roughness:.84},-.065);
  add(new THREE.CylinderGeometry(.027,.027,.075,10).rotateZ(Math.PI/2),
    {color:0x534033,map:fibers,bumpMap:fibers,bumpScale:.002,roughness:.96},-.113);
  const bend = new THREE.CatmullRomCurve3([[.026,0,0],[.098,0,0],[.162,0,.018],
    [.191,0,.076],[.157,0,.125],[.110,0,.119],[.091,0,.086]]
    .map(([x,y,z]) => new THREE.Vector3(x,y,z)));
  const blade = new THREE.TubeGeometry(bend,26,.024,8,false);
  const position = blade.getAttribute('position'), uv = blade.getAttribute('uv');
  const vertex = new THREE.Vector3(), center = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const t = uv.getX(i);
    bend.getPointAt(t,center);
    const taper = THREE.MathUtils.lerp(1,.045,THREE.MathUtils.smoothstep(t,.74,1));
    vertex.fromBufferAttribute(position,i).sub(center).multiplyScalar(taper);
    vertex.y *= .84;
    vertex.add(center);
    position.setXYZ(i,vertex.x,vertex.y,vertex.z);
  }
  blade.computeVertexNormals();
  add(blade,{color:0xe67735,map:plastic,bumpMap:plastic,bumpScale:.0028,roughness:.69});

  const centerOfModel = new THREE.Box3().setFromObject(group).getCenter(new THREE.Vector3());
  for (const mesh of meshes) mesh.position.sub(centerOfModel);
  return { group, halfHeight: .027, dispose() {
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  } };
}
