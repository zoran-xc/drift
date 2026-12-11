export const RAFT_BUILD_CATEGORIES = ['foundation','roof','supports','enclosure','sloped-wall','fence','access'] as const;
export type RaftBuildCategory = typeof RAFT_BUILD_CATEGORIES[number];
export type RaftBuildMaterial = 'rough' | 'wood' | 'thatch' | 'strong' | 'rope';
export interface RaftBuildCost { item: string; count: number }
export interface RaftBuildEntry {
  id: string;
  category: RaftBuildCategory;
  shape: string;
  shapeName: string;
  material: RaftBuildMaterial;
  name: string;
  costs: readonly RaftBuildCost[];
}

const categories: Record<RaftBuildCategory,string> = {
  foundation:'基础与楼板',roof:'屋顶',supports:'柱与梁',enclosure:'墙、窗与门',
  'sloped-wall':'斜墙',fence:'栅栏与栅门',access:'楼梯与梯子',
};
export const RAFT_BUILD_CATEGORY_NAMES = categories;
export const RAFT_BUILD_MATERIAL_NAMES: Record<RaftBuildMaterial,string> = {
  rough:'旧木',wood:'普通木',thatch:'茅草',strong:'牢固木',rope:'绳索',
};
export const RAFT_BUILD_MATERIAL_STATS = {
  rough:{hp:100,color:0xbda889,weight:1},wood:{hp:100,color:0xb07d4f,weight:1},
  thatch:{hp:65,color:0xa79558,weight:.62},strong:{hp:155,color:0x957047,weight:1.25},
  rope:{hp:65,color:0xc29a68,weight:.70},
} as const;

export const RAFT_BUILD_CATALOG: readonly RaftBuildEntry[] = (() => {
  const entries: RaftBuildEntry[] = [];
  const add = (category: RaftBuildCategory,shape: string,shapeName: string,material: RaftBuildMaterial,
    wood: number, leaf = 0, nail = 0, rope = 0, id = `build_${shape}_${material}`,name?: string) => {
    const costs = ([['plank',wood],['palm_leaf',leaf],['nail',nail],['rope',rope]] as const)
      .filter(([,count])=>count>0).map(([item,count])=>({item,count}));
    entries.push({id,category,shape,shapeName,material,costs,name:name ?? RAFT_BUILD_MATERIAL_NAMES[material]+shapeName});
  };
  add('foundation','deck','甲板','rough',2,0,0,0,'old_wood_foundation','旧木甲板');
  add('foundation','deck','甲板','wood',4,0,0,0,'foundation','木甲板');
  add('foundation','deck','甲板','strong',6);
  add('foundation','tri-deck','三角甲板','wood',2);
  add('foundation','tri-deck','三角甲板','strong',3);
  for (const [shape,label,wood,strong] of [
    ['floor','楼板',4,6],['tri-floor','三角楼板',2,3],
    ['platform','地台',4,6],['tri-platform','三角地台',2,3],
  ] as const) {
    add('foundation',shape,label,'wood',wood);
    add('foundation',shape,label,'strong',strong);
  }
  function three(category: RaftBuildCategory, shape: string, label: string,
    wood: readonly [number,number], thatch: readonly [number,number,number], solid: readonly [number,number]) {
    add(category,shape,label,'wood',wood[0],0,wood[1]);
    add(category,shape,label,'thatch',...thatch);
    add(category,shape,label,'strong',solid[0],0,solid[1]);
  }
  for (const [shape,label] of [
    ['roof-slope','单坡屋顶'],['roof-outer','外角屋顶'],['roof-inner','内角屋顶'],['roof-gable','双坡屋顶'],
    ['roof-l','L 型屋顶'],['roof-t','T 型屋顶'],['roof-cross','十字屋顶'],['roof-cap','屋檐端盖'],['roof-pyramid','金字塔顶'],
  ]) three('roof',shape!,label!,[4,0],[2,3,0],[6,0]);
  for (const [shape,label,wood,n1,strong,n2] of [
    ['post','立柱',2,2,3,3],['half-post','半高立柱',1,1,2,2],
    ['beam','横梁',2,2,2,2],['half-beam','短横梁',2,2,2,2],
  ] as const) {
    add('supports',shape,label,'wood',wood,0,n1);
    add('supports',shape,label,'strong',strong,0,n2);
  }
  three('enclosure','wall','全墙',[4,0],[2,3,0],[6,0]);
  three('enclosure','half-wall','半墙',[2,0],[1,2,0],[3,0]);
  three('enclosure','window','全窗',[3,0],[2,2,0],[5,0]);
  three('enclosure','half-window','半窗',[1,0],[1,1,0],[2,0]);
  three('enclosure','door','房门',[4,3],[2,3,3],[6,3]);
  for (const [shape,label] of [['triangle-wall','三角墙'],['inverse-wall','倒三角墙'],['pyramid-wall','金字塔墙']])
    three('sloped-wall',shape!,label!,[2,0],[1,2,0],[3,0]);
  add('fence','fence','栅栏','wood',2);
  add('fence','fence','栅栏','rope',2,0,0,2);
  add('fence','fence','栅栏','strong',3);
  three('fence','gate','栅门',[2,2],[1,2,2],[3,3]);
  for (const [shape,label,wood,n1,strong,n2] of [
    ['stairs','全阶楼梯',6,3,8,6],['half-stairs','半阶楼梯',3,1,4,3],
    ['ladder','全梯',4,2,6,3],['half-ladder','半梯',2,1,3,1],
  ] as const) {
    add('access',shape,label,'wood',wood,0,n1);
    add('access',shape,label,'strong',strong,0,n2);
  }
  return entries;
})();

const byId = new Map(RAFT_BUILD_CATALOG.map(entry=>[entry.id,entry]));
export function getRaftBuildEntry(id: string | undefined): RaftBuildEntry | undefined {
  return id === 'wood_foundation' ? byId.get('foundation') : id ? byId.get(id) : undefined;
}
export function canMirrorRaftBuild(id: string | undefined): boolean {
  const shape = getRaftBuildEntry(id)?.shape;
  return !!shape && (shape.startsWith('tri-') || shape === 'roof-outer' || shape === 'roof-inner' ||
    shape === 'roof-l' || shape === 'triangle-wall' || shape === 'inverse-wall' || shape === 'door' || shape === 'gate');
}
export const RAFT_REINFORCEMENT_COSTS = [{item:'scrap',count:3},{item:'nail',count:2}] as const;
