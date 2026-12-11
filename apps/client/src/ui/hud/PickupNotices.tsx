import { getItemDef, type PickedUpItem } from '@drift/shared';
import { useEffect, useState } from 'react';
import { getCachedItemThumbnail, hasItemThumbnailModel, requestItemThumbnail } from '../../assets/item-thumbnail.js';
import { t } from '../../i18n/language.js';
import { useAppStore } from '../../stores/app-store.js';
import { ItemBadge } from '../ItemBadge.js';

function PickupNotice({ itemId, count, dismiss }: PickedUpItem & { dismiss: () => void }) {
  const [iconReady, setIconReady] = useState(() =>
    !hasItemThumbnailModel(itemId) || getCachedItemThumbnail(itemId) !== undefined,
  );

  useEffect(() => {
    if (iconReady) return;
    let active = true;
    const start = () => { if (active) setIconReady(true); };
    // Let the shared model thumbnail load without holding the notice indefinitely.
    const timeout = window.setTimeout(start, 350);
    void requestItemThumbnail(itemId).then(start);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [iconReady, itemId]);

  return (
    <div className="toast toast--notice toast--pickup" data-icon-pending={!iconReady || undefined} onAnimationEnd={dismiss}>
      <span aria-hidden="true"><ItemBadge itemId={itemId} size={24} /></span>
      <span className="pickup-notice-name">{t(getItemDef(itemId)?.name ?? itemId)}</span>
      <span className="pickup-notice-count">×{count}</span>
    </div>
  );
}

export function PickupNotices() {
  const notices = useAppStore((state) => state.pickupNotices);
  const dismiss = useAppStore((state) => state.dismissPickupNotice);

  return (
    <div className="pickup-notices" role="status" aria-atomic="false">
      {notices.map(({ id, itemId, count }) => (
        <PickupNotice key={id} itemId={itemId} count={count} dismiss={() => dismiss(id)} />
      ))}
    </div>
  );
}
