import { getRaftBuildEntry, type RaftBuildEntry } from '../registries/raft-build-catalog.js';
import type { BlockData } from '../types/world.js';

export const RAFT_DECK_TOP_Y = .11;
export const RAFT_CONSTRUCTION_MAX_LAYER = 16;
export const CONSTRUCTION_SLOTS = ['surface','roof','post','beam-x','beam-z','edge-x','edge-z','access'] as const;
export type ConstructionSlot = typeof CONSTRUCTION_SLOTS[number] | `object-${number}`;
const slots = new Set<string>(CONSTRUCTION_SLOTS);
export function parseRaftConstructionKey(key: string) {
  const parts = key.split(',');
  if (parts.length !== 3 && parts.length !== 4) return null;
  const [gx,gy,gz]=parts.map(Number);
  if (![gx,gy,gz].every(Number.isSafeInteger) || `${gx},${gy},${gz}` !== parts.slice(0,3).join(',')) return null;
  const slot = parts[3];
  if (slot !== undefined && !slots.has(slot) && !/^object-(0|[1-9]\d{0,3})$/.test(slot)) return null;
  return {gx:gx!,gy:gy!,gz:gz!,slot:slot as ConstructionSlot | undefined};
}
export function isDeckShape(shape: string | undefined): boolean {
  return shape === 'deck' || shape === 'tri-deck';
}
export function getRaftConstructionKey(entry: RaftBuildEntry, gx: number, gy: number, gz: number, rotation: BlockData['rotation']): string {
  if (isDeckShape(entry.shape)) return `${gx},0,${gz}`;
  if (entry.category === 'foundation') return `${gx},${gy},${gz},surface`;
  if (entry.category === 'roof') return `${gx},${gy},${gz},roof`;
  if (entry.shape === 'post' || entry.shape === 'half-post') return `${gx},${gy},${gz},post`;
  if (entry.category === 'supports') return `${gx},${gy},${gz},beam-${rotation % 2 ? 'z' : 'x'}`;
  if (entry.category === 'access') return `${gx},${gy},${gz},access`;
  if (rotation === 2) gz++;
  if (rotation === 3) gx++;
  return `${gx},${gy},${gz},edge-${rotation % 2 ? 'z' : 'x'}`;
}
export function getRaftConstructionPose(key: string, block: BlockData, gridSize: number) {
  const address = parseRaftConstructionKey(key);
  if (!address) return null;
  const {gx,gy,gz,slot}=address;
  return {
    x:(gx-(slot==='edge-z'||slot==='post' ? .5:0))*gridSize,
    y:gy*gridSize+RAFT_DECK_TOP_Y,
    z:(gz-(slot==='edge-x'||slot==='post' ? .5:0))*gridSize,
    rotation:block.rotation,
  };
}

export interface RaftSolidVolume { minX:number;maxX:number;minY:number;maxY:number;minZ:number;maxZ:number }
type Box = readonly [x0:number,y0:number,z0:number,x1:number,y1:number,z1:number];
function shapeVolumes(shape: string, open: boolean): Box[] {
  const square: Box = [-.5,-.18,-.5,.5,0,.5];
  const wall: Box = [-.5,0,-.065,.5,2,.065];
  const thin = (height:number): Box => [-.5,0,-.065,.5,height,.065];
  if (shape === 'deck' || shape === 'floor') return [square];
  if (shape === 'platform') return [[-.49,0,-.49,.49,.50,.49]];
  if (shape === 'tri-deck' || shape === 'tri-floor' || shape === 'tri-platform') {
    const platform = shape === 'tri-platform';
    return Array.from({length:8},(_,i) => [-.5,platform ? 0:-.18,-.5+i/8,.5-(i+.45)/8,platform ? .5:0,-.5+(i+1)/8]);
  }
  if (shape === 'wall') return [wall];
  if (shape === 'half-wall') return [thin(1)];
  if (shape === 'triangle-wall' || shape === 'inverse-wall' || shape === 'pyramid-wall') {
    return Array.from({length:4},(_,i) => {
      const low = i / 4, high = (i+1) / 4;
      const y = shape === 'inverse-wall' ? 1-low : high;
      const bottom = shape === 'inverse-wall' ? 1-high : low;
      return [shape === 'pyramid-wall' ? -.5+low/2 : -.5,bottom,-.064,.5-low,y,.064];
    });
  }
  if (shape === 'door' || shape === 'gate' || shape === 'window' || shape === 'half-window') {
    const height = shape === 'door' || shape === 'window' ? 2 : 1;
    const jambs: Box[] = [[-.5,0,-.075,-.39,height,.075],[.39,0,-.075,.5,height,.075]];
    if (shape === 'door') return open ? [...jambs,[-.39,1.84,-.075,.39,height,.075]] : [wall];
    if (shape === 'gate') return open ? jambs : [thin(1)];
    return [...jambs,[-.39,0,-.065,.39,height*.45,.065],[-.39,height*.84,-.065,.39,height,.065]];
  }
  if (shape === 'fence') return [thin(1)];
  if (shape === 'post' || shape === 'half-post') return [[-.13,0,-.13,.13,shape==='post'?2:1,.13]];
  if (shape === 'beam' || shape === 'half-beam') return [[-.5,-.16,-.11,shape==='beam'?.5:0,0,.11]];
  if (shape === 'stairs' || shape === 'half-stairs') {
    const height=shape==='stairs'?2:1, length=shape==='stairs'?2:1;
    return Array.from({length:8},(_,i) => [-.44,0,.5-length*(i+1)/8,.44,height*(i+1)/8,.5-length*i/8]);
  }
  if (shape === 'ladder' || shape === 'half-ladder') return [];
  if (shape.startsWith('roof-')) {
    return Array.from({length:16},(_,i) => {
      const x = i%4*.25-.5, z = Math.floor(i/4)*.25-.5;
      const a=x+.125,b=z+.125;
      const g=1-2*Math.abs(a), h=1-2*Math.abs(b);
      let r=.5-b;
      if (shape==='roof-outer') r=Math.min(.5-a,.5-b);
      else if (shape==='roof-inner') r=Math.max(.5-a,.5-b);
      else if (shape==='roof-gable' || shape==='roof-cap') r=h;
      else if (['roof-pyramid','roof-l','roof-t','roof-cross'].includes(shape)) {
        const towardZ=Math.abs(b)>=Math.abs(a);
        const arm=towardZ?(b<0?0:2):(a>0?1:3);
        const enabled=shape==='roof-cross'||shape==='roof-t'&&arm!==2||shape==='roof-l'&&(arm===0||arm===1);
        r=enabled?(towardZ?g:h):Math.min(g,h);
      }
      return [x,r-.105,z,x+.25,r+.035,z+.25];
    });
  }
  return [];
}

export function getRaftStructureVolumes(key: string, block: BlockData, size: number, forAim = false): RaftSolidVolume[] | undefined {
  const entry = getRaftBuildEntry(block.typeId);
  const pose = getRaftConstructionPose(key,block,size);
  if (!entry || !pose || (entry.shape==='deck' && !block.typeId.startsWith('build_'))) return undefined;
  const isLadder = entry.shape==='ladder'||entry.shape==='half-ladder';
  const volumes = isLadder && forAim
    ? [[-.27,0,-.44,.27,entry.shape==='ladder'?2:1,-.28] as const]
    : shapeVolumes(entry.shape,!forAim && block.meta?.open===true);
  const mirror = block.meta?.mirrored === true;
  const transform = (x:number,z:number) => {
    if (mirror) x=-x;
    if(pose.rotation===1) return [z,-x];
    if(pose.rotation===2) return [-x,-z];
    if(pose.rotation===3) return [-z,x];
    return [x,z];
  };
  return volumes.map(([x0,y0,z0,x1,y1,z1]) => {
    const [a,b]=transform(x0,z0),[c,d]=transform(x1,z1);
    return {minX:pose.x+Math.min(a!,c!)*size,maxX:pose.x+Math.max(a!,c!)*size,
      minZ:pose.z+Math.min(b!,d!)*size,maxZ:pose.z+Math.max(b!,d!)*size,
      minY:pose.y+y0*size,maxY:pose.y+y1*size};
  });
}
