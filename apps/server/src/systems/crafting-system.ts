import { CRAFTING_RECIPES, GAME_CONFIG, type CraftingRecipe, type InventorySlot } from '@drift/shared';
import { addItemToInventory, getSafeItemDef } from './inventory-system.js';

/** Work on a copy; no ingredients are lost if the full output cannot fit. */
export function craftInventoryRecipe(
  slots: (InventorySlot | null)[],
  recipeId: unknown,
  recipes: readonly CraftingRecipe[] = CRAFTING_RECIPES,
): boolean {
  if (typeof recipeId !== 'string') return false;
  const recipe = recipes.find((entry) => entry.id === recipeId);
  if (!recipe) return false;
  const { itemId: output, count: outputCount } = recipe.output;
  if (!getSafeItemDef(output) || !Number.isSafeInteger(outputCount) || outputCount < 1) return false;

  const remaining = new Map<string, number>();
  for (const { itemId, count } of recipe.ingredients) {
    if (!getSafeItemDef(itemId) || !Number.isSafeInteger(count) || count < 1) return false;
    remaining.set(itemId, (remaining.get(itemId) ?? 0) + count);
  }
  const draft = slots.map((slot) => {
    if (!slot) return null;
    const need = remaining.get(slot.itemId) ?? 0;
    const used = Math.min(need, slot.count);
    if (used > 0) remaining.set(slot.itemId, need - used);
    // Clone even untouched slots: adding output may merge with them.
    return used === slot.count ? null : { ...slot, count: slot.count - used };
  });
  if ([...remaining.values()].some((need) => need > 0)) return false;
  const quickCount = Math.min(draft.length, GAME_CONFIG.HOTBAR_SIZE);
  const cargo = [...draft.slice(quickCount), ...draft.slice(0, quickCount)];
  if (addItemToInventory(cargo, output, outputCount).added !== outputCount) return false;
  for (const [index, slot] of cargo.entries()) slots[(index + quickCount) % cargo.length] = slot;
  return true;
}
