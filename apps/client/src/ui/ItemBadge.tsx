import { t } from '../i18n/language.js';
import { getItemDef } from '@drift/shared';
import { getItemPixelDataUrl } from '../assets/pixel-sprites.js';

interface ItemBadgeProps {
  itemId: string;
  size?: number;
}

/**
 * 直接复用 16x16 统一像素图集渲染 2D 物品图标，确保 UI 与 3D 掉落物/手持物品 100% 像素级同源。
 */
export function ItemBadge({ itemId, size = 28 }: ItemBadgeProps) {
  const def = getItemDef(itemId);
  const src = getItemPixelDataUrl(itemId);

  return (
    <img
      src={src}
      alt={def ? t(def.name) : itemId}
      width={size}
      height={size}
      draggable={false}
      className="pixel-item-img"
    />
  );
}
