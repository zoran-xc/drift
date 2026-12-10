export interface BlockDef {
  id: string;
  name: string;
  maxHp: number;
  solid: boolean;
  colorHex: number;
  heightScale: number;
  widthScale?: number;
  installedMassKg?: number;
  /** 是否为核心方块（不可随意拆除） */
  isCore?: boolean;
}

export const OLD_WOOD_DECK = 'old_wood_foundation';
export const RAFT_LANTERN_BLOCK = 'deck_lantern';
export const RAFT_LANTERN_LIGHT = { color: 0xffa764, intensity: 8.5, range: 6.5, height: .205 } as const;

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
  [RAFT_LANTERN_BLOCK]: {
    id: RAFT_LANTERN_BLOCK,
    name: '甲板灯',
    installedMassKg: 1.1,
    maxHp: 40,
    solid: true,
    colorHex: 0xdb9554,
    heightScale: .45,
    widthScale: .30,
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

export function getBlockDef(blockId: string): BlockDef | undefined {
  return BLOCK_REGISTRY[blockId];
}
