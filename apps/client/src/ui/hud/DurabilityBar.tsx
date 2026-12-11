import { getItemDef, type InventorySlot } from '@drift/shared';
import { t } from '../../i18n/language.js';
import './durability-bar.css';

export function DurabilityBar({ value, max }: { value: number; max: number }) {
  return <progress className="durability-bar" max={max} value={value} aria-label={t('耐久')} />;
}

export function ItemDurabilityBar({ item }: { item: InventorySlot }) {
  const max = getItemDef(item.itemId)?.maxDurability;
  return max ? <DurabilityBar value={item.durability ?? max} max={max} /> : null;
}
