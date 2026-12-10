import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const bladeSegments=[
[0.00,.011,.014],[.05,.065,.037],[.12,.139,.126],[.20,.207,.182],[.29,.251,.214],[.37,.266,.236],
[.43,.257,.242],[.45,.241,.234],[.46,.182,.168],[.47,.255,.245],[.57,.252,.227],[.63,.260,.213],
[.66,.211,.167],[.68,.237,.191],[.76,.217,.170],[.84,.156,.132],[.91,.096,.080],[.97,.039,.026],[1,.003,.001],
] as const;
function limits(u: number): [number, number] {
 let i=1;while(i<bladeSegments.length-1&&u>bladeSegments[i]![0])i++;
 const a=bladeSegments[i-1]!,b=bladeSegments[i]!,f=THREE.MathUtils.clamp((u-a[0])/(b[0]-a[0]),0,1);
 return [a[1]*(1-f)+b[1]*f,a[2]*(1-f)+b[2]*f];
}
function bladePoint(u: number, v: number, raise = 0) {
 const [left,right]=limits(u);
 const x=(u-.5)*1.34+Math.sign(v)*.037*Math.sin(u*8)*v*v;
 const z=1.34*v*(v<0?left:right)+.054*Math.sin(u*4.9-.63);
 const up=.032*Math.sin(u*8-1.35)+.036*Math.sin(u*3)*v+.156*(u-.41)*v+
   (.033+.029*Math.sin(u*10))*v*v+.052*Math.max(0,v)**3*Math.sin(u*7+.6)+
   .005*Math.sin(u*72+v*8)*Math.abs(v)**1.5;
 return new THREE.Vector3(x,up+raise,z);
}
const leafBranches=[
 [.16,.28,-1],[.21,.36,1],[.29,.43,-1],[.36,.53,1],[.45,.62,-1],[.51,.67,1],
 [.59,.75,-1],[.67,.83,1],[.76,.89,-1],[.87,.97,1],
] as const;
let leafTexture: THREE.CanvasTexture | undefined;
function greenMap() {
 if (leafTexture) return leafTexture;
 if (typeof document === 'undefined') return undefined;
 let seed = 7291;
 const rngLeaf = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
 const map=document.createElement('canvas');map.width=1024;map.height=512;
 const g=map.getContext('2d');
 if (!g) return undefined;
 const image=g.createImageData(1024,512), pix=image.data;
 for(let y=0;y<512;y++)for(let x=0;x<1024;x++){
   const u=x/1023,v=y/255.5-1, n=(rngLeaf()-.5)*7+Math.sin(x*.018+y*.042)*3.8+
     Math.sin(x*.007-y*.018+Math.sin(x*.032))*8+Math.cos(x*.027+Math.sin(y*.064))*2.7;
   const edge=Math.max(0,Math.abs(v)-.73)*3, mid=Math.exp(-Math.abs(v)*72)*10;
   const area=.52+.15*Math.sin(u*7-1)-Math.abs(v)*.10;
   const dust=Math.sqrt(edge)*1.35;
   const k=(y*1024+x)*4;
   pix[k]=74+area*36+n+mid+dust*14;
   pix[k+1]=87+area*43+n+mid-dust*7;
   pix[k+2]=45+area*27+n+mid*.38-dust*3;
   pix[k+3]=255;
 }
 g.putImageData(image,0,0);
 for(let k=0;k<1250;k++){
   const x=rngLeaf()*1024,y=rngLeaf()*512,x1=x+rngLeaf()*19;
   g.strokeStyle=k%3?'rgba(221,220,157,.070)':'rgba(28,49,27,.11)';g.lineWidth=rngLeaf()*.7+.3;
   g.beginPath();g.moveTo(x,y);g.lineTo(x1,y+(rngLeaf()-.49)*8);g.stroke();
 }
 for(const [a,b,side] of leafBranches){
   for(let j=1;j<=10;j++){
     const f=j/11,x=(a+(b-a)*f**1.47)*1024,y=256+side*256*f;
     const p=(b-a)*(.055+.125*(1-f))*(.75+rngLeaf()*.63)*1024;
     for(let h=0;h<2;h++){
       const dy=side*(13+35*(1-f))*(h?-.55:1);
       g.lineWidth=.32+rngLeaf()*.54;g.strokeStyle=h?'rgba(204,211,138,.22)':'rgba(204,211,138,.37)';
       g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+p*.69,y+dy*.42,x+p,y+dy);g.stroke();
     }
   }
 }
 const texture=new THREE.CanvasTexture(map);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8;
 leafTexture = texture;
 return texture;
}
/**
 * The approved broad torn-leaf design, fit to the existing pinched stem socket.
 * Only the held item uses this; cached textures and grouped veins keep it cheap.
 */
export function createHeldPlantFiberModel(castShadow: boolean, firstPerson = false) {
 const g = new THREE.Group(), tex = greenMap();
  g.name = 'held-plant-fiber';
  const paleVeins: THREE.TubeGeometry[] = [], darkVeins: THREE.TubeGeometry[] = [];
 const surface = new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : 0x647342, map: tex ?? null, bumpMap: tex ?? null,
    bumpScale: .00085, roughness: .73, side: THREE.DoubleSide });
 const mat=new THREE.MeshStandardMaterial({color:0x7d8a4a,roughness:.83});
 const mat2=new THREE.MeshStandardMaterial({color:0x9b9b58,roughness:.87});
 const w=120,h=16, pts=[], uvs=[], idx=[];
 for(let i=0;i<=w;i++)for(let j=0;j<=h;j++){
   const u=i/w,v=j/h*2-1;pts.push(...bladePoint(u,v).toArray());uvs.push(u,j/h);
 }
 for(let i=0;i<w;i++)for(let j=0;j<h;j++){
   const a=i*(h+1)+j,b=a+h+1,c=a+1,d=b+1;idx.push(a,c,b,b,c,d);
 }
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));
 geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geo.setIndex(idx);geo.computeVertexNormals();
 geo.name = 'folded-leaf-sheet';
  g.add(new THREE.Mesh(geo, surface));
 function vein(a: number, b: number, side: number, k: number, rad: number, bucket: THREE.TubeGeometry[]) {
   const points=[];
   for(let j=0;j<=32;j++){const f=j/32;points.push(bladePoint(a+(b-a)*(side?f**1.47:f),side*f*k,.0037-.002*f));}
   bucket.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, rad, 5));
 }
 vein(.00,.72,0,1,.0056,paleVeins); vein(.71,.96,0,1,.0027,paleVeins);
 for(let i=0;i<leafBranches.length;i++){
   const [a,b,side]=leafBranches[i]!;
   vein(a,b,side,.96-.08*Math.sin(i*3),.0027-i*.00010,i % 3 ? darkVeins : paleVeins);
 }
 // A short torn stem and a handful of fine exposed strands, rather than separate spikes.
 const mid=bladePoint(0,0,.002);
 const stemTip = new THREE.Vector3(mid.x - .069, mid.y - .014, mid.z - .024);
  paleVeins.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([mid, new THREE.Vector3(mid.x - .047, mid.y - .008, mid.z - .011), stemTip]), 14, .0084, 6));
 for(const [u,side,count] of [[.456,-1,5],[.463,1,4],[.663,-1,5],[.958,1,4]] as const)for(let j=0;j<count;j++){
   const point=bladePoint(u+(j-2)*.0028,side,.0014), d=.010+.017*Math.sin(j*1.3+1)**2;
   const tip=point.clone().add(new THREE.Vector3(-d*.5+(j-2)*.0016,.002+Math.sin(j*5)*.006,side*d));
   const center=point.clone().lerp(tip,.41).add(new THREE.Vector3(.003,.003,0));
   (j % 2 ? paleVeins : darkVeins).push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([point, center, tip]), 6, .00065 + .0003 * (j % 2), 4));
 }
 for (const [parts, material] of [[darkVeins, mat], [paleVeins, mat2]] as const) {
    g.add(new THREE.Mesh(mergeGeometries(parts), material));
    parts.forEach(geometry => geometry.dispose());
  }
  const mount = new THREE.Vector3(.077, -.014, -.169);
  const pivot = stemTip.clone().lerp(mid, .48);
  // Present the broad face within the viewport without moving the pinched stem.
  const presentation = new THREE.Matrix4().makeRotationFromEuler(firstPerson ? new THREE.Euler(-2.1, -.6, 0) : new THREE.Euler(0, -.08, .04));
  for (const child of g.children) {
    const mesh = child as THREE.Mesh<THREE.BufferGeometry>;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.geometry.translate(-pivot.x, -pivot.y, -pivot.z)
      .rotateY(-Math.PI / 2).scale(.28, .28, .28).applyMatrix4(presentation).translate(mount.x, mount.y, mount.z);
  }
  const stem = new THREE.Object3D();
  stem.name = 'held-leaf-grip';
  stem.position.copy(mount);
  g.add(stem);
  return { group: g, dispose: () => {
    for (const child of g.children) if (child instanceof THREE.Mesh) child.geometry.dispose();
    surface.dispose();
    mat.dispose();
    mat2.dispose();
  } };
}
