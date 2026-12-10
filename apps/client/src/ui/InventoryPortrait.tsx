import { useEffect, useRef } from 'react';
import type { AvatarDNA } from '@drift/shared';
import type { createInventoryAvatarPreview } from '../engine/inventory-avatar-preview.js';

export function InventoryPortrait({ dna }: { dna: AvatarDNA }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<ReturnType<typeof createInventoryAvatarPreview>>(null);
  const latest = useRef(dna);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let mounted = true;
    const canvas = document.createElement('canvas');
    void import('../engine/inventory-avatar-preview.js').then(({ createInventoryAvatarPreview }) => {
      if (!mounted) return;
      host.append(canvas);
      previewRef.current = createInventoryAvatarPreview(canvas, latest.current);
    }).catch(() => { /* Leave other inventory controls usable if the preview cannot load. */ });
    return () => {
      mounted = false;
      previewRef.current?.dispose();
      previewRef.current = null;
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    latest.current = dna;
    previewRef.current?.update(dna);
  }, [dna]);

  return <div className="inventory-portrait" ref={hostRef} aria-hidden="true" />;
}
