import { useEffect, useState } from 'react';
import { t } from '../i18n/language.js';
import { getItemDef } from '@drift/shared';
import { getCachedItemThumbnail, hasItemThumbnailModel, requestItemThumbnail } from '../assets/item-thumbnail.js';

interface ItemBadgeProps {
  itemId: string;
  size?: number;
}

export function ItemBadge({ itemId, size = 28 }: ItemBadgeProps) {
  const def = getItemDef(itemId);
  const hasModel = hasItemThumbnailModel(itemId);
  const [resolved, setResolved] = useState<{ id: string; src: string | null }>();
  const model = resolved?.id === itemId ? resolved.src : getCachedItemThumbnail(itemId);

  useEffect(() => {
    if (!hasModel) return;
    let current = true;
    void requestItemThumbnail(itemId).then(src => { if (current) setResolved({ id: itemId, src }); });
    return () => { current = false; };
  }, [hasModel, itemId]);

  const label = def ? t(def.name) : itemId;
  if (!model) return <span role="img" aria-label={label} data-item-art={hasModel && model === undefined ? 'pending' : 'unavailable'}
    style={{ display: 'inline-block', width: size, height: size }} />;

  return (
    <img
      src={model}
      alt={label}
      width={size}
      height={size}
      draggable={false}
      className="pixel-item-img"
      data-item-art="model"
      style={{ imageRendering: 'auto' }}
    />
  );
}
