import type { EquipmentClaim } from '../types/world.js';
import { solidWaterBody, type MaterialWaterBody } from './water-materials.js';

export const PLASTIC_HOOK_ID = 'tool_plastic_hook';
export const PLASTIC_HOOK_DURABILITY = 40;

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
  maxDurability?: number;
  hungerRestore?: number;
  thirstRestore?: number;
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
    colorHex: 0xe2ad37,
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
  rope: {
    id: 'rope',
    name: '绳子',
    category: 'resource',
    maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0xc39b66,
    description: '用植物纤维编成的一圈麻绳',
    waterBody: { material: 'wood', massKg: .42, volumeM3: .0006 },
  },
  scrap: {
    id: 'scrap', name: '金属碎片', category: 'resource', maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0x7c7771, description: '打捞来的破旧金属碎块，不是金属锭',
    waterBody: solidWaterBody('metal', .003),
  },
  nail: {
    id: 'nail', name: '钉子', category: 'resource', maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0x889398, description: '用金属碎片制成的钢钉',
    waterBody: solidWaterBody('metal', .000017),
  },
  stone: {
    id: 'stone', name: '石头', category: 'resource', maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0x7a807b, description: '从漂流容器中翻出的石块',
    waterBody: solidWaterBody('stone', .004),
  },
  cloth: {
    id: 'cloth', name: '布匹', category: 'resource', maxStack: RESOURCE_STACK_LIMIT,
    colorHex: 0x8e9c9c, description: '从海上漂来的旧家具拆下的布料',
    waterBody: { material: 'wood', massKg: .22, volumeM3: .00028 },
  },
  raw_potato: {
    id: 'raw_potato', name: '生土豆', category: 'consumable', maxStack: RESOURCE_STACK_LIMIT,
    hungerRestore: 10, colorHex: 0xb9955e, description: '吃下后回复 10 点饥饿值',
    waterBody: { material: 'wood', massKg: .23, volumeM3: .00021 },
  },
  raw_beet: {
    id: 'raw_beet', name: '生甜菜根', category: 'consumable', maxStack: RESOURCE_STACK_LIMIT,
    hungerRestore: 10, thirstRestore: 2, colorHex: 0xa54e64, description: '吃下后回复 10 点饥饿值',
    waterBody: { material: 'wood', massKg: .23, volumeM3: .00022 },
  },
  plastic_cup: {
    id: 'plastic_cup', name: '塑料杯（空）', category: 'tool', maxStack: 1, colorHex: 0xb59c69,
    description: '对准海面盛水，也可从净水器取淡水', waterBody: solidWaterBody('plastic', .0003),
  },
  plastic_cup_salt: {
    id: 'plastic_cup_salt', name: '塑料杯（海水）', category: 'tool', maxStack: 1, thirstRestore: -15, colorHex: 0x408b95,
    description: '倒入净水器；喝下会更渴', waterBody: solidWaterBody('plastic', .0003),
  },
  plastic_cup_fresh: {
    id: 'plastic_cup_fresh', name: '塑料杯（淡水）', category: 'tool', maxStack: 1, thirstRestore: 35, colorHex: 0x92cad3,
    description: '喝下回复 35 点口渴值', waterBody: solidWaterBody('plastic', .0003),
  },
  cooked_potato: {
    id: 'cooked_potato', name: '烤土豆', category: 'consumable', maxStack: RESOURCE_STACK_LIMIT,
    hungerRestore: 20, thirstRestore: 2, colorHex: 0xab703a, description: '烧烤后的土豆', waterBody: solidWaterBody('wood', .00021),
  },
  cooked_beet: {
    id: 'cooked_beet', name: '烤甜菜根', category: 'consumable', maxStack: RESOURCE_STACK_LIMIT,
    hungerRestore: 20, thirstRestore: 5, colorHex: 0x995b43, description: '烧烤后的甜菜根', waterBody: solidWaterBody('wood', .00022),
  },
  simple_purifier: {
    id: 'simple_purifier', name: '简易净水器', category: 'block', maxStack: 1, placeBlockId: 'simple_purifier',
    colorHex: 0x998571, description: '放在甲板上蒸馏海水', waterBody: solidWaterBody('wood', .012),
  },
  simple_grill: {
    id: 'simple_grill', name: '简易烤架', category: 'block', maxStack: 1, placeBlockId: 'simple_grill',
    colorHex: 0x6b6860, description: '放在甲板上烧烤生食', waterBody: solidWaterBody('wood', .014),
  },
  [PLASTIC_HOOK_ID]: {
    id: PLASTIC_HOOK_ID,
    name: '塑料钩',
    category: 'tool',
    maxStack: 1,
    maxDurability: PLASTIC_HOOK_DURABILITY,
    colorHex: 0xdb7840,
    description: '抛出去，把海上的漂流物收回来',
    waterBody: { material: 'plastic', massKg: .37, volumeM3: .0006 },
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
};

export function getItemDef(itemId: string): ItemDef | undefined {
  return Object.hasOwn(ITEM_REGISTRY, itemId) ? ITEM_REGISTRY[itemId] : undefined;
}

const DEFAULT_ITEM_WATER_BODY = solidWaterBody('wood', .009);

export function getItemWaterBody(itemId: string): MaterialWaterBody {
  return getItemDef(itemId)?.waterBody ?? DEFAULT_ITEM_WATER_BODY;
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
