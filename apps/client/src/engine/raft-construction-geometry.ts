import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BlockData, getRaftBuildEntry } from '@drift/shared';
import { getPixelTexturePack } from './pixel-textures.js';

type Entry = NonNullable<ReturnType<typeof getRaftBuildEntry>>;
type Point = [number, number, number];
const square: [number, number][] = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]];
const triangle = square.filter((_, i) => i !== 2);

function solidPolygon(face: Point[], depth: Point): THREE.BufferGeometry {
  const coords: number[] = [];
  const uv: number[] = [];
  const back = face.map(([x,y,z]): Point => [x+depth[0], y+depth[1], z+depth[2]]);
  const vertex = (p: Point, u: number, v: number) => { coords.push(...p); uv.push(u, v); };
  const side = depth[2] !== 0;
  for (let i = 1; i + 1 < face.length; i++) {
    for (const p of [face[0]!, face[i]!, face[i+1]!, back[0]!, back[i+1]!, back[i]!])
      vertex(p, p[0]+.5, side ? p[1] : p[2]+.5);
  }
  for (let i = 0; i < face.length; i++) {
    const j = (i+1) % face.length;
    for (const [p,u,v] of [[face[j]!,1,1], [face[i]!,0,1], [back[i]!,0,0], [face[j]!,1,1], [back[i]!,0,0], [back[j]!,1,0]] as const)
      vertex(p, u, v);
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function clippedTriangle(left: number, right: number): [number, number][] {
  return [[left,-.5], [left,.5-(left+.5)], [right,.5-(right+.5)], [right,-.5]];
}

function createGeometry(entry: Entry, open: boolean, mirrored: boolean): THREE.BufferGeometry {
  const { shape, material } = entry;
  const parts: [THREE.BufferGeometry, number][] = [];
  function part(geometry: THREE.BufferGeometry, layer = 0) { parts.push([geometry, layer]); }
  function box(w: number,h: number,d: number,x: number,y: number,z: number, layer = 0) {
    const indexed = new THREE.BoxGeometry(w,h,d);
    part(indexed.toNonIndexed().translate(x,y,z), layer);
    indexed.dispose();
  }
  function poly(points: Point[], depth: Point, layer = 0) {
    part(solidPolygon(points, depth), layer);
  }
  function bar(a: Point, b: Point, width: number, layer = 1) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const axis = q.clone().sub(p);
    const indexed = new THREE.BoxGeometry(width,axis.length(),width);
    const geometry = indexed.toNonIndexed().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), axis.normalize()));
    indexed.dispose();
    part(geometry.translate(...p.add(q).multiplyScalar(.5).toArray()), layer);
  }
  function slats(x0: number,x1: number,y0: number,y1: number, z = 0) {
    const n = Math.max(1,Math.ceil((x1-x0)*6));
    const w = (x1-x0)/n;
    for(let i=0;i<n;i++) box(w-.012,y1-y0,.075,x0+(i+.5)*w,(y0+y1)/2,z,i%3===0 ? 1 : 0);
  }

  if (shape.startsWith('reinforcement')) {
    const outline = shape.endsWith('-tri') ? triangle : square;
    for (let i=0;i<outline.length;i++) {
      const [ax,az] = outline[i]!, [bx,bz] = outline[(i+1)%outline.length]!;
      bar([ax*.944,-.035,az*.944],[bx*.944,-.035,bz*.944],.079,0);
    }
  } else if (shape.includes('deck') || shape.includes('floor') || shape.includes('platform')) {
    const tri = shape.startsWith('tri-'), y = shape.includes('platform') ? .5 : 0;
    const depth = shape.includes('deck') ? .16 : .095;
    for(let i=0;i<5;i++) {
      const x0 = -.5 + i*.2 + .004, x1 = x0+.192;
      if (tri) poly(clippedTriangle(x0,x1).map(([x,z]) => [x,y,z]), [0,-depth,0], i%3===0 ? 1 : 0);
      else box(.192,depth,1,x0+.096,y-depth/2,0,i%3===0 ? 1 : 0);
    }
    if (tri) bar([-.46,y-depth,-.46],[.44,y-depth,-.46],.085);
    else for(const z of [-.35,.35]) box(.98,.10,.12,0,y-depth-.03,z,1);
    if (y) {
      for (const [x,z] of (tri ? triangle : square)) box(.10,.48,.10,x*.84,.24,z*.84,1);
    }
  } else if (shape.startsWith('roof-')) {
    const main = material==='thatch' ? 0 : 1;
    const top = (x: number,z: number): Point => [x,
      shape === 'roof-slope' ? .5-z :
      shape === 'roof-inner' ? .5-Math.min(x,z) :
      shape === 'roof-outer' ? .5-Math.max(x,z) : 1-2*Math.abs(z),z];
    const panel = (points: Point[]) => {
      poly(points,[0,-.065,0],main);
      if (material === 'thatch') {
        for (const i of [0,1]) {
          const a = points[i]!, b = points[(i+1)%points.length]!;
          bar(a,b,.047,1);
        }
      }
    };
    if (['roof-pyramid','roof-l','roof-t','roof-cross'].includes(shape)) {
      const c: Point = [0,1,0];
      const edgeMiddle: Point[] = [[0,1,-.5],[.5,1,0],[0,1,.5],[-.5,1,0]];
      const arms = shape==='roof-cross' ? [0,1,2,3] : shape==='roof-t' ? [0,1,3] : shape==='roof-l' ? [0,1] : [];
      for (let i=0;i<4;i++) {
        const [ax,az] = square[i]!, [bx,bz] = square[(i+1)%4]!;
        const a: Point = [ax,0,az], b: Point = [bx,0,bz];
        if (arms.includes(i)) { const m = edgeMiddle[i]!; panel([c,b,m]); panel([c,m,a]); }
        else panel([c,b,a]);
      }
    } else if (shape==='roof-inner' || shape==='roof-outer') {
      panel([top(-.5,-.5),top(.5,.5),top(.5,-.5)]);
      panel([top(-.5,-.5),top(-.5,.5),top(.5,.5)]);
    } else {
      const edges = shape==='roof-slope' ? [-.5,-.3,-.1,.1,.3,.5] : [-.5,0,.5];
      for (let i=0;i+1<edges.length;i++) {
        const z = edges[i]!, r = edges[i+1]!;
        panel([top(-.5,z),top(-.5,r),top(.5,r),top(.5,z)]);
      }
      if (shape==='roof-cap') poly([[.5,0,-.5],[.5,1,0],[.5,0,.5]],[-.04,0,0]);
    }
  } else if (shape==='post' || shape==='half-post') {
    const h = shape==='half-post' ? 1 : 2;
    box(.145,h,.145,0,h/2,0);
    if(material!=='strong') for (const y of [.11,h-.11]) box(.154,.075,.154,0,y,0,1);
  } else if (shape==='beam' || shape==='half-beam') {
    box(shape==='half-beam' ? .5 : 1,.13,.13,shape==='half-beam' ? -.25 : 0,-.065,0);
  } else if (shape==='triangle-wall' || shape==='inverse-wall' || shape==='pyramid-wall') {
    const points: Point[] = shape==='triangle-wall' ? [[-.5,0,.04],[.5,0,.04],[-.5,1,.04]] :
      shape==='inverse-wall' ? [[-.5,0,.04],[.5,1,.04],[-.5,1,.04]] : [[-.5,0,.04],[.5,0,.04],[0,1,.04]];
    poly(points,[0,0,-.08]);
    for (let i=0;i<3;i++) bar(points[i]!,points[(i+1)%3]!,.045);
  } else if (shape==='fence' || shape==='gate') {
    for (const x of [-.455,.455]) box(.09,.95,.09,x,.475,0,1);
    const swing = (x: number, y: number, z: number): Point => open && shape==='gate' ? [-.40-z,y,-(x+.4)] : [x,y,z];
    for(const y of [.36,.80]) bar(swing(-.40,y,0),swing(.40,y,0),material==='rope' ? .038 : .072,0);
    if(shape==='gate') bar(swing(-.40,.36,0),swing(.40,.80,0),.047);
    else if(material!=='rope') for(const x of [-.23,0,.23]) box(.055,.56,.059,x,.56,0,0);
  } else if (shape==='door') {
    for (const x of [-.45,.45]) box(.10,2,.12,x,1,0,1);
    box(.80,.14,.12,0,1.93,0,1);
    if (!open) slats(-.39,.39,.04,1.84);
    else {
      box(.075,1.8,.77,-.395,.94,-.39);
      for (const y of [.26,1.61]) box(.09,.072,.77,-.395,y,-.39,1);
    }
  } else if (shape==='stairs' || shape==='half-stairs') {
    const h = shape==='stairs' ? 2 : 1;
    const n = 8;
    for(let i=0;i<n;i++) box(.88,.068,h/n,0,(i+1)*h/n-.034,.5-(i+.5)*h/n);
    for(const x of [-.37,.37]) bar([x,0,.5],[x,h-.07,.5-h],.085);
  } else if (shape==='ladder' || shape==='half-ladder') {
    const h = shape==='ladder' ? 2 : 1;
    for(const x of [-.26,.26]) box(.073,h,.075,x,h/2,-.36,1);
    for(let y=.18;y<h;y+=.24) box(.49,.063,.071,0,y,-.36);
  } else {
    const h = shape.startsWith('half-') ? 1 : 2;
    for (const x of [-.453,.453]) box(.085,h,.12,x,h/2,0,1);
    for (const y of [.055,h-.055]) box(.90,.11,.12,0,y,0,1);
    if (shape.includes('window')) {
      const low = h*.45, high = h*.84;
      slats(-.41,.41,.075,low);
      slats(-.41,.41,high,h-.06);
      for(const [a,b] of [[-.41,-.39],[.39,.41]] as const) slats(a,b,low,high);
      for(const y of [low,high]) box(.79,.065,.13,0,y,0,1);
    } else slats(-.41,.41,.07,h-.07);
  }
  // Two material groups, irrespective of how many boards form a piece.
  const merged = mergeGeometries(parts.sort((a,b) => a[1]-b[1]).map(([geometry]) => geometry));
  let offset = 0;
  for (const layer of [0,1]) {
    const count = parts.filter(([,l]) => l===layer).reduce((n,[p]) => n+p.getAttribute('position').count,0);
    if (count) merged.addGroup(offset,count,layer);
    offset += count;
  }
  for (const [geometry] of parts) geometry.dispose();
  if (mirrored) {
    merged.scale(-1,1,1);
    for (const name of ['position','normal','uv']) {
      const attr = merged.getAttribute(name);
      for(let i=0;i<attr.count;i+=3) for(let j=0;j<attr.itemSize;j++) {
        const a=i*attr.itemSize+j, b=(i+1)*attr.itemSize+j;
        [attr.array[a],attr.array[b]] = [attr.array[b]!,attr.array[a]!];
      }
    }
  }
  merged.computeBoundingBox();
  return merged;
}

export function constructionGeometryKey(entry: Entry, meta?: BlockData['meta']): string {
  return `${entry.shape}|${entry.material}|${meta?.open === true}|${meta?.mirrored === true}`;
}

function makeThatchTexture(): THREE.DataTexture {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const shade = 195 + ((x * 117 + ((x * x + y * 7) % 19)) % 55) - (y % 8 === (x % 5) ? 25 : 0);
    pixels.set([shade,shade,shade,255], (y * size + x) * 4);
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.repeat.set(2, 2);
  texture.needsUpdate = true;
  return texture;
}

export class RaftConstructionModels {
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial[]>();
  private thatchTexture?: THREE.DataTexture;
  public readonly reinforcementMaterial = new THREE.MeshStandardMaterial({ color: 0x808e91, metalness: .42, roughness: .76 });

  public geometry(entry: Entry, meta?: BlockData['meta']): THREE.BufferGeometry {
    const key = constructionGeometryKey(entry, meta);
    let geometry = this.geometries.get(key);
    if (!geometry) {
      geometry = createGeometry(entry, meta?.open === true, meta?.mirrored === true);
      this.geometries.set(key,geometry);
    }
    return geometry;
  }

  public reinforcement(entry: Entry, meta?: BlockData['meta']): THREE.BufferGeometry {
    return this.geometry({ ...entry, shape: entry.shape === 'tri-deck' ? 'reinforcement-tri' : 'reinforcement' }, meta);
  }

  public material(entry: Entry): THREE.MeshStandardMaterial[] {
    const key = entry.material;
    let materials = this.materials.get(key);
    if (!materials) {
      const pack = getPixelTexturePack();
      const colors = { rough:[0xc8a275,0xb6966c], wood:[0xf3d3a3,0xc9a77c], strong:[0xb3a398,0x777d7e],
        thatch:[0xa98b46,0xb59a58], rope:[0xddc399,0xb9a17f] }[entry.material];
      materials = colors.map((color, index) => new THREE.MeshStandardMaterial({
        color,
        roughness: .93,
        map: entry.material==='rope' && index===0 ? pack.rope :
          entry.material==='thatch' && index===0 ? (this.thatchTexture ??= makeThatchTexture()) : pack.raftDeckWood,
      }));
      this.materials.set(key,materials);
    }
    return materials;
  }

  public dispose(): void {
    this.thatchTexture?.dispose();
    this.reinforcementMaterial.dispose();
    for (const geometry of this.geometries.values()) geometry.dispose();
    for (const pair of this.materials.values()) for(const material of pair) material.dispose();
  }
}
