import { RAFT_LANTERN_ITEM, type ItemCategory } from './items.js';

export type CraftingCategory = Exclude<ItemCategory, 'debug'>;

export interface CraftingIngredient {
  readonly itemId: string;
  readonly count: number;
}

export interface CraftingRecipe {
  readonly id: string;
  readonly category: CraftingCategory;
  readonly output: CraftingIngredient;
  readonly ingredients: readonly CraftingIngredient[];
}

// 建造仍直接消耗原料；配方只产出单独的物品。
export const CRAFTING_RECIPES: readonly CraftingRecipe[] = [{
  id: 'tool_hammer',
  category: 'tool',
  output: { itemId: 'tool_hammer', count: 1 },
  ingredients: [{ itemId: 'plank', count: 4 }],
}, {
  id: RAFT_LANTERN_ITEM,
  category: 'block',
  output: { itemId: RAFT_LANTERN_ITEM, count: 1 },
  ingredients: [{ itemId: 'plank', count: 1 }, { itemId: 'plastic', count: 2 }, { itemId: 'palm_leaf', count: 1 }],
}, {
  id: 'gear_sailor_hood',
  category: 'tool',
  output: { itemId: 'gear_sailor_hood', count: 1 },
  ingredients: [{ itemId: 'palm_leaf', count: 3 }],
}, {
  id: 'gear_deck_goggles',
  category: 'tool',
  output: { itemId: 'gear_deck_goggles', count: 1 },
  ingredients: [{ itemId: 'plastic', count: 2 }, { itemId: 'palm_leaf', count: 1 }],
}];
