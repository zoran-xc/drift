import { PLASTIC_HOOK_ID, type ItemCategory } from './items.js';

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
  id: 'rope',
  category: 'resource',
  output: { itemId: 'rope', count: 1 },
  ingredients: [{ itemId: 'palm_leaf', count: 3 }],
}, {
  id: 'nail',
  category: 'resource',
  output: { itemId: 'nail', count: 3 },
  ingredients: [{ itemId: 'scrap', count: 2 }],
}, {
  id: PLASTIC_HOOK_ID,
  category: 'tool',
  output: { itemId: PLASTIC_HOOK_ID, count: 1 },
  ingredients: [{ itemId: 'plank', count: 1 }, { itemId: 'plastic', count: 2 }, { itemId: 'rope', count: 1 }],
}, {
  id: 'plastic_cup', category: 'tool', output: { itemId: 'plastic_cup', count: 1 },
  ingredients: [{ itemId: 'plastic', count: 4 }],
}, {
  id: 'simple_purifier', category: 'block', output: { itemId: 'simple_purifier', count: 1 },
  ingredients: [{ itemId: 'plank', count: 6 }, { itemId: 'palm_leaf', count: 6 }, { itemId: 'plastic', count: 4 }],
}, {
  id: 'simple_grill', category: 'block', output: { itemId: 'simple_grill', count: 1 },
  ingredients: [{ itemId: 'plank', count: 6 }, { itemId: 'rope', count: 3 }, { itemId: 'plastic', count: 2 }],
}];
