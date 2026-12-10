import { useEffect, useRef } from 'react';
import type { AvatarDNA, EquipmentSlots } from '@drift/shared';
import type { createInventoryAvatarPreview } from '../engine/inventory-avatar-preview.js';

export function InventoryPortrait({ dna, equipment }: { dna: AvatarDNA; equipment?: EquipmentSlots }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<ReturnType<typeof createInventoryAvatarPreview>>(null);
  const latest = useRef({ dna, equipment });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let mounted = true;
    const canvas = document.createElement('canvas');
    void import('../engine/inventory-avatar-preview.js').then(({ createInventoryAvatarPreview }) => {
      if (!mounted) return;
      host.append(canvas);
      previewRef.current = createInventoryAvatarPreview(canvas, latest.current.dna, latest.current.equipment);
    }).catch(() => { /* Leave other inventory controls usable if the preview cannot load. */ });
    return () => {
      mounted = false;
      previewRef.current?.dispose();
      previewRef.current = null;
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    latest.current = { dna, equipment };
    previewRef.current?.update(dna, equipment);
  }, [dna, equipment]);

  return <div className="inventory-portrait" ref={hostRef} aria-hidden="true" />;
}
