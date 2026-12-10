import { RAFT_LANTERN_BLOCK } from './blocks.js';
import type { EquipmentClaim } from '../types/world.js';
import { solidWaterBody, type MaterialWaterBody } from './water-materials.js';

export const RAFT_LANTERN_ITEM = 'deck_lantern_item';
export const RESOURCE_STACK_LIMIT = 20;
export const LEGACY_RESOURCE_STACK_LIMIT = 64;

export function isParcelResource(itemId: string): boolean {
  return itemId === 'plank' || itemId === 'plastic' || itemId === 'palm_leaf';
}

export type ItemCategory = 'resource' | 'tool' | 'block' | 'consumable' | 'debug';

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  maxStack: number;
  colorHex: number;
  /** 若该物品可直接放置为方块，指向对应的 BlockDef.id */
  placeBlockId?: string;
  /** Presence makes this an unstackable wearable, even when the claim list is empty. */
  equipmentClaims?: readonly EquipmentClaim[];
  /** Legacy single claim; no longer denotes a fixed inventory slot. */
  equipmentSlot?: EquipmentClaim;
  description: string;
  waterBody: MaterialWaterBody;
}

export const ITEM_REGISTRY: Record<string, ItemDef> = {
  plank: {
    id: 'plank',
    waterBody: { material: 'wood', massKg: 3, volumeM3: .0054 },
    name: '木板',
    category: 'resource',
    maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0xc28e5c,
    description: '用于铺设旧木甲板和木甲板',
  },
  plastic: {
    id: 'plastic',
    waterBody: solidWaterBody('plastic', .006),
    name: '塑料',
    category: 'resource',
    maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0x5aa9e6,
    description: '两份可在甲板底下加装一只浮筒',
  },
  palm_leaf: {
    id: 'palm_leaf',
    waterBody: { material: 'wood', massKg: .14, volumeM3: .0014 },
    name: '植物纤维',
    category: 'resource',
    maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0x6ab04c,
    description: '从海上收集的植物纤维',
  },
  foundation_block: {
    id: 'foundation_block',
    waterBody: solidWaterBody('wood', .010),
    name: '浮木甲板',
    category: 'block',
    maxStack: 64,
    colorHex: 0xb07d4f,
    description: '旧版存档物品，甲板现在用木工锤建造',
  },
  [RAFT_LANTERN_ITEM]: {
    id: RAFT_LANTERN_ITEM,
    name: '甲板灯',
    category: 'block',
    maxStack: 8,
    colorHex: 0xdb9554,
    placeBlockId: RAFT_LANTERN_BLOCK,
    description: '放在空甲板上，照亮周围。只有安装后才会发光。',
    waterBody: { material: 'wood', massKg: 1.1, volumeM3: .007 },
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
    description: '方木锤头与木柄制成的木工锤',
    waterBody: solidWaterBody('wood', .003),
  },
  tool_compass: {
    id: 'tool_compass',
    name: '指南针',
    category: 'tool',
    maxStack: 1,
    colorHex: 0xcdab60,
    description: '手持时可对准船旗绑定，指针跟随船旗',
    waterBody: { material: 'metal', massKg: .15, volumeM3: .00009 },
  },
  gear_sailor_hood: {
    id: 'gear_sailor_hood', name: '防风兜帽', category: 'tool', maxStack: 1,
    equipmentClaims: ['head', 'eyes'],
    colorHex: 0x776546, description: '同时占用头部和眼部，戴上时会卸下冲突的装备',
    waterBody: { material: 'wood', massKg: .23, volumeM3: .0007 },
  },
  gear_deck_goggles: {
    id: 'gear_deck_goggles', name: '护目镜', category: 'tool', maxStack: 1,
    equipmentClaims: ['eyes'],
    colorHex: 0x5b99a4, description: '占用眼部，不能和罩住眼睛的装备一起佩戴',
    waterBody: { material: 'plastic', massKg: .10, volumeM3: .00018 },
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

export function getEquipmentClaims(itemId: string): readonly EquipmentClaim[] | null {
  if (!Object.hasOwn(ITEM_REGISTRY, itemId)) return null;
  const item = ITEM_REGISTRY[itemId]!;
  if (item.maxStack !== 1) return null;
  return item.equipmentClaims ?? (item.equipmentSlot ? [item.equipmentSlot] : null);
}

export function isWearableItem(itemId: string): boolean {
  return getEquipmentClaims(itemId) !== null;
}
