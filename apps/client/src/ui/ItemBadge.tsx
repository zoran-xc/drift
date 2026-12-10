import { useEffect, useState } from 'react';
import { t } from '../i18n/language.js';
import { getItemDef } from '@drift/shared';
import { getItemPixelDataUrl } from '../assets/pixel-sprites.js';
import { getCachedItemThumbnail, hasItemThumbnailModel, requestItemThumbnail } from '../assets/item-thumbnail.js';

interface ItemBadgeProps {
  itemId: string;
  size?: number;
}

const TRANSPARENT_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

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

  const waiting = hasModel && model === undefined;
  const src = waiting ? TRANSPARENT_IMAGE : model ?? getItemPixelDataUrl(itemId);
  const art = waiting ? 'pending' : model ? 'model' : 'pixel';

  return (
    <img
      src={src}
      alt={def ? t(def.name) : itemId}
      width={size}
      height={size}
      draggable={false}
      className="pixel-item-img"
      data-item-art={art}
      style={model ? { imageRendering: 'auto' } : undefined}
    />
  );
}
