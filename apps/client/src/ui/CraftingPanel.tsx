import { useId, useState } from 'react';
import { CRAFTING_RECIPES, GAME_CONFIG, getItemDef, type CraftingCategory, type CraftingIngredient, type CraftingRecipe, type InventorySlot } from '@drift/shared';
import { t } from '../i18n/language.js';
import { ItemBadge } from './ItemBadge.js';
import './crafting-panel.css';

export type { CraftingCategory, CraftingIngredient, CraftingRecipe } from '@drift/shared';

const CATEGORIES = [
  { id: 'all', label: '全部', path: 'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h6v6h-6z' },
  { id: 'tool', label: '生存工具', path: 'm4 20 9-9m-1-4 4-4 5 5-4 4-5-5Z' },
  { id: 'resource', label: '基础材料', path: 'm3 7 9-4 9 4-9 4-9-4Zm0 5 9 4 9-4m-18 5 9 4 9-4' },
  { id: 'block', label: '建筑构件', path: 'm3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10' },
  { id: 'consumable', label: '消耗品', path: 'M12 21c-4 0-6-3-6-6 0-4 4-6 6-11 2 5 6 7 6 11 0 3-2 6-6 6Z' },
] as const;

type CategoryFilter = CraftingCategory | 'all';

export interface CraftingPanelProps {
  inventory: readonly (InventorySlot | null)[];
  recipes?: readonly CraftingRecipe[];
  embedded?: boolean;
  /** Sends the request; the server remains responsible for crafting and inventory changes. */
  onCraft?: (recipeId: string) => void;
}

function itemName(itemId: string): string {
  const item = getItemDef(itemId);
  return item ? t(item.name) : itemId;
}

function aggregate(items: readonly (CraftingIngredient | null)[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item) counts.set(item.itemId, (counts.get(item.itemId) ?? 0) + item.count);
  }
  return counts;
}

function roomForRecipe(inventory: readonly (InventorySlot | null)[], ingredients: [string, number][], output: CraftingIngredient): boolean {
  const needed = new Map(ingredients);
  const maxStack = getItemDef(output.itemId)?.maxStack ?? 0;
  let space = 0;
  for (const item of inventory.slice(0, GAME_CONFIG.INVENTORY_SIZE)) {
    if (!item) { space += maxStack; continue; }
    const required = needed.get(item.itemId) ?? 0;
    const consumed = Math.min(required, item.count);
    if (consumed) needed.set(item.itemId, required - consumed);
    if (consumed === item.count) space += maxStack;
    else if (item.itemId === output.itemId) space += maxStack - item.count + consumed;
    if (space >= output.count) return true;
  }
  return space >= output.count;
}

export function CraftingPanel({ inventory, recipes = CRAFTING_RECIPES, onCraft, embedded = false }: CraftingPanelProps) {
  const [category, setCategory] = useState<CategoryFilter>('all');
  const heading = useId();
  const filtered = category === 'all' ? recipes : recipes.filter((recipe) => recipe.category === category);
  const counts = aggregate(inventory);
  return (
    <aside className="crafting-panel" aria-labelledby={embedded ? undefined : heading} aria-label={embedded ? t('合成') : undefined}>
      {!embedded && <h2 id={heading} className="crafting-title">{t('合成')}</h2>}
      <div className="crafting-categories" role="group" aria-label={t('合成分类')}>
        {CATEGORIES.map((entry) => (
          <button key={entry.id} type="button" className="crafting-category" title={t(entry.label)}
            aria-label={t(entry.label)} aria-pressed={category === entry.id}
            onClick={() => setCategory(entry.id)}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={entry.path} />
            </svg>
          </button>
        ))}
      </div>
      <div className="crafting-list" key={category}>
        {filtered.length === 0 && <p className="crafting-empty">{t('暂无可合成的物品')}</p>}
        {filtered.map((recipe) => {
          const ingredients = [...aggregate(recipe.ingredients)];
          const hasIngredients = ingredients.every(([id, required]) => (counts.get(id) ?? 0) >= required);
          const canCraft = hasIngredients && roomForRecipe(inventory, ingredients, recipe.output);
          const name = itemName(recipe.output.itemId);
          const label = t('合成 {0}', name);
          return (
            <article className="crafting-recipe" key={recipe.id}>
              <button type="button" className="crafting-output" aria-label={label}
                title={hasIngredients && !canCraft ? t('背包没有空位') : undefined}
                disabled={!canCraft || !onCraft} onClick={() => onCraft?.(recipe.id)}>
                <ItemBadge itemId={recipe.output.itemId} size={23} />
                <strong>{name}</strong>
                <span>×{recipe.output.count}</span>
              </button>
              {hasIngredients && !canCraft && <p className="crafting-empty">{t('背包没有空位')}</p>}
              <div className="crafting-ingredients" role="group" aria-label={t('所需材料')}>
                {ingredients.map(([id, required]) => {
                  const have = counts.get(id) ?? 0;
                  return (
                    <button type="button" key={id} title={canCraft && onCraft ? label : undefined}
                      className={'crafting-ingredient' + (have < required ? ' is-short' : '')}
                      disabled={!canCraft || !onCraft} onClick={() => onCraft?.(recipe.id)}>
                      <ItemBadge itemId={id} size={17} />
                      <span>{itemName(id)}</span>
                      <span className="crafting-quantity">{have}/{required}</span>
                    </button>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
    </aside>
  );
}
