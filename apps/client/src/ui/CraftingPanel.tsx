import { useId, useState } from 'react';
import { CRAFTING_RECIPES, GAME_CONFIG, getItemDef, type CraftingCategory, type CraftingIngredient, type CraftingRecipe, type InventorySlot } from '@drift/shared';
import { t } from '../i18n/language.js';
import { ItemBadge } from './ItemBadge.js';
import './crafting-panel.css';

export type { CraftingCategory, CraftingIngredient, CraftingRecipe } from '@drift/shared';

const CATEGORIES = [
  { id: 'all', label: '全部', path: 'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h6v6h-6z' },
  { id: 'tool', label: '工具', path: 'M3 4h12l4 4v5h-7l-2 9H6l2-9H3z' },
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
  const [selected, selectRecipe] = useState<string | null>(null);
  const heading = useId();
  const recipeCategories = CATEGORIES.filter(entry => entry.id !== 'all' && recipes.some(recipe => recipe.category === entry.id));
  const categories = recipeCategories.length > 1 ? [CATEGORIES[0], ...recipeCategories] : recipeCategories;
  const active = categories.find(entry => entry.id === category) ?? categories[0];
  const filtered = !active || active.id === 'all' ? recipes : recipes.filter(recipe => recipe.category === active.id);
  const recipe = filtered.find(item => item.id === selected) ?? filtered[0];
  const counts = aggregate(inventory);
  const ingredients = recipe ? [...aggregate(recipe.ingredients)] : [];
  const hasIngredients = !!recipe && ingredients.every(([id, required]) => (counts.get(id) ?? 0) >= required);
  const canCraft = !!recipe && hasIngredients && roomForRecipe(inventory, ingredients, recipe.output);
  const name = recipe ? itemName(recipe.output.itemId) : '';
  return (
    <aside className="crafting-panel" aria-labelledby={embedded ? undefined : heading} aria-label={embedded ? t('合成') : undefined}>
      {!embedded && <h2 id={heading} className="crafting-title">{t('合成')}</h2>}
      {!recipe ? <p className="crafting-empty">{t('暂无可合成的物品')}</p> :
        <div className="crafting-body">
          <div className="crafting-categories" role="group" aria-label={t('合成分类')}>
            {categories.map(entry => (
              <button key={entry.id} type="button" className="crafting-category" title={t(entry.label)}
                aria-pressed={active?.id === entry.id}
                onClick={() => { setCategory(entry.id); selectRecipe(null); }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d={entry.path} />
                </svg>
                <span>{t(entry.label)}</span>
              </button>
            ))}
          </div>
          <div className="crafting-list" role="group" aria-label={t('配方')}>
            {filtered.map(entry => (
              <button type="button" className="crafting-choice" key={entry.id}
                aria-pressed={entry.id === recipe.id} onClick={() => selectRecipe(entry.id)}>
                <ItemBadge itemId={entry.output.itemId} size={28} />
                <span>{itemName(entry.output.itemId)}</span>
              </button>
            ))}
          </div>
          <section className="crafting-detail" aria-label={name}>
            <div className="crafting-result">
              <ItemBadge itemId={recipe.output.itemId} size={46} />
              <div><h3>{name}</h3><span>{t('产出 {0} 件', recipe.output.count)}</span></div>
            </div>
            <div className="crafting-ingredients" role="group" aria-label={t('所需材料')}>
              <h4>{t('所需材料')}</h4>
              {ingredients.map(([id, required]) => {
                const have = counts.get(id) ?? 0;
                return (
                  <div key={id} className={'crafting-ingredient' + (have < required ? ' is-short' : '')}>
                    <ItemBadge itemId={id} size={25} />
                    <span>{itemName(id)}</span>
                    <span className="crafting-stock">
                      <span className="crafting-quantity">{have}/{required}</span>
                      <small>{have < required ? t('还缺 {0}', required - have) : t('足够')}</small>
                    </span>
                  </div>
                );
              })}
            </div>
            <footer className="crafting-footer">
              {hasIngredients && !canCraft && <p className="crafting-empty">{t('背包没有空位')}</p>}
              <button type="button" className="crafting-output"
                disabled={!canCraft || !onCraft} onClick={() => onCraft?.(recipe.id)}>{t('制造 {0}', name)}</button>
            </footer>
          </section>
        </div>}
    </aside>
  );
}
