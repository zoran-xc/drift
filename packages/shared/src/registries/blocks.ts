import { RAFT_BUILD_CATALOG, RAFT_BUILD_MATERIAL_STATS } from './raft-build-catalog.js';

export interface BlockDef {
  id: string;
  name: string;
  maxHp: number;
  solid: boolean;
  colorHex: number;
  heightScale: number;
  widthScale?: number;
  depthScale?: number;
  installedMassKg?: number;
  /** 是否为核心方块（不可随意拆除） */
  isCore?: boolean;
}

export const OLD_WOOD_DECK = 'old_wood_foundation';

export const BLOCK_REGISTRY: Record<string, BlockDef> = {
  ship_core: {
    id: 'ship_core',
    installedMassKg: 105,
    name: '船只核心',
    maxHp: 500,
    solid: true,
    colorHex: 0x2980b9,
    heightScale: 0.45,
    isCore: true,
  },
  base_core: {
    id: 'base_core',
    installedMassKg: 260,
    name: '基地核心',
    maxHp: 1000,
    solid: true,
    colorHex: 0xe67e22,
    heightScale: 0.85,
    isCore: true,
  },
  foundation: {
    id: 'foundation',
    name: '木甲板',
    maxHp: 100,
    solid: true,
    colorHex: 0xb07d4f,
    heightScale: 0.28,
  },
  [OLD_WOOD_DECK]: {
    id: OLD_WOOD_DECK,
    name: '旧木甲板',
    maxHp: 100,
    solid: true,
    colorHex: 0xbda889,
    heightScale: 0.28,
  },
  pillar: {
    id: 'pillar',
    installedMassKg: 33,
    name: '木柱',
    maxHp: 80,
    solid: true,
    colorHex: 0x7c4d2b,
    heightScale: 1.0,
  },
  simple_purifier: {
    id: 'simple_purifier', name: '简易净水器', maxHp: 80, solid: true, colorHex: 0x998571,
    heightScale: .40, widthScale: .64, depthScale: .55, installedMassKg: 18,
  },
  simple_grill: {
    id: 'simple_grill', name: '简易烤架', maxHp: 80, solid: true, colorHex: 0x6b6860,
    heightScale: .44, widthScale: .63, depthScale: .54, installedMassKg: 20,
  },
  crate: {
    id: 'crate',
    installedMassKg: 58,
    name: '木箱',
    maxHp: 100,
    solid: true,
    colorHex: 0x8d5b32,
    heightScale: 0.72,
  },
};

for (const entry of RAFT_BUILD_CATALOG) {
  if (BLOCK_REGISTRY[entry.id]) continue;
  const material = RAFT_BUILD_MATERIAL_STATS[entry.material];
  BLOCK_REGISTRY[entry.id] = {
    id:entry.id,name:entry.name,maxHp:material.hp,solid:true,colorHex:material.color,
    heightScale:1,installedMassKg:Math.max(2,entry.costs.reduce((mass,c)=>mass+(c.item==='plank'?3:c.item==='nail'?.15:.5)*c.count,0)*material.weight),
  };
}

export function getBlockDef(blockId: string): BlockDef | undefined {
  return BLOCK_REGISTRY[blockId];
}
