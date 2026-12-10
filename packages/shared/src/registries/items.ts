import type { EquipmentSlot } from '../types/world.js';
import { solidWaterBody, type MaterialWaterBody } from './water-materials.js';

export type ItemCategory = 'resource' | 'tool' | 'block' | 'consumable' | 'debug';

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  maxStack: number;
  colorHex: number;
  /** 若该物品可直接放置为方块，指向对应的 BlockDef.id */
  placeBlockId?: string;
  /** Wearable inventory items are unstackable and fit only this equipment slot. */
  equipmentSlot?: EquipmentSlot;
  description: string;
  waterBody: MaterialWaterBody;
}

export const ITEM_REGISTRY: Record<string, ItemDef> = {
  plank: {
    id: 'plank',
    waterBody: { material: 'wood', massKg: 3, volumeM3: .0054 },
    name: '木板',
    category: 'resource',
    maxStack: 64,
    colorHex: 0xc28e5c,
    description: '四块可铺一格木甲板',
  },
  plastic: {
    id: 'plastic',
    waterBody: solidWaterBody('plastic', .006),
    name: '塑料',
    category: 'resource',
    maxStack: 64,
    colorHex: 0x5aa9e6,
    description: '两份可在甲板底下加装一只浮筒',
  },
  palm_leaf: {
    id: 'palm_leaf',
    waterBody: { material: 'wood', massKg: .14, volumeM3: .0014 },
    name: '棕榈叶',
    category: 'resource',
    maxStack: 64,
    colorHex: 0x6ab04c,
    description: '植物纤维（地基占位资源）',
  },
  foundation_block: {
    id: 'foundation_block',
    waterBody: solidWaterBody('wood', .010),
    name: '浮木甲板',
    category: 'block',
    maxStack: 64,
    colorHex: 0xb07d4f,
    placeBlockId: 'foundation',
    description: '用于在核心建造范围内扩展甲板',
  },
  crate_block: {
    id: 'crate_block',
    waterBody: { material: 'wood', massKg: 1.9, volumeM3: .0138 },
    name: '木箱',
    category: 'block',
    maxStack: 16,
    colorHex: 0x8d5b32,
    placeBlockId: 'crate',
    description: '基础方块容器占位',
  },
  pillar_block: {
    id: 'pillar_block',
    waterBody: solidWaterBody('wood', .007),
    name: '木柱',
    category: 'block',
    maxStack: 64,
    colorHex: 0x7c4d2b,
    placeBlockId: 'pillar',
    description: '垂直支撑结构占位',
  },
  scrap_metal: {
    id: 'scrap_metal',
    name: '实心金属块',
    category: 'resource',
    maxStack: 32,
    colorHex: 0x909ba8,
    description: '沉水材质，当前可在测试物品中领取',
    waterBody: solidWaterBody('metal', .006),
  },
  stone: {
    id: 'stone',
    name: '石块',
    category: 'resource',
    maxStack: 64,
    colorHex: 0x827c6d,
    description: '沉水材质，当前可在测试物品中领取',
    waterBody: solidWaterBody('stone', .007),
  },
  tool_hammer: {
    id: 'tool_hammer',
    name: '木工锤',
    category: 'tool',
    maxStack: 1,
    colorHex: 0xb78b62,
    description: '木柄铁头的木工锤',
    waterBody: { material: 'metal', massKg: .85, volumeM3: .00022 },
  },
  debug_wand: {
    id: 'debug_wand',
    waterBody: solidWaterBody('wood', .005),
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

const DEFAULT_ITEM_WATER_BODY = solidWaterBody('wood', .009);

export function getItemWaterBody(itemId: string): MaterialWaterBody {
  return ITEM_REGISTRY[itemId]?.waterBody ?? DEFAULT_ITEM_WATER_BODY;
}
