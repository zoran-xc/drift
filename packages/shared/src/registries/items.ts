export type ItemCategory = 'resource' | 'tool' | 'block' | 'consumable' | 'debug';

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  maxStack: number;
  colorHex: number;
  /** 若该物品可直接放置为方块，指向对应的 BlockDef.id */
  placeBlockId?: string;
  description: string;
}

export const ITEM_REGISTRY: Record<string, ItemDef> = {
  plank: {
    id: 'plank',
    name: '木板',
    category: 'resource',
    maxStack: 64,
    colorHex: 0xc28e5c,
    description: '基础漂流木材（地基占位资源）',
  },
  plastic: {
    id: 'plastic',
    name: '塑料',
    category: 'resource',
    maxStack: 64,
    colorHex: 0x5aa9e6,
    description: '海面回收聚合物（地基占位资源）',
  },
  palm_leaf: {
    id: 'palm_leaf',
    name: '棕榈叶',
    category: 'resource',
    maxStack: 64,
    colorHex: 0x6ab04c,
    description: '植物纤维（地基占位资源）',
  },
  foundation_block: {
    id: 'foundation_block',
    name: '浮木甲板',
    category: 'block',
    maxStack: 64,
    colorHex: 0xb07d4f,
    placeBlockId: 'foundation',
    description: '用于在核心建造范围内扩展甲板',
  },
  crate_block: {
    id: 'crate_block',
    name: '木箱',
    category: 'block',
    maxStack: 16,
    colorHex: 0x8d5b32,
    placeBlockId: 'crate',
    description: '基础方块容器占位',
  },
  pillar_block: {
    id: 'pillar_block',
    name: '木柱',
    category: 'block',
    maxStack: 64,
    colorHex: 0x7c4d2b,
    placeBlockId: 'pillar',
    description: '垂直支撑结构占位',
  },
  debug_wand: {
    id: 'debug_wand',
    name: '调试手杖',
    category: 'debug',
    maxStack: 1,
    colorHex: 0x9b59b6,
    description: '开发调试占位道具',
  },
};

export function getItemDef(itemId: string): ItemDef | undefined {
  return ITEM_REGISTRY[itemId];
}
