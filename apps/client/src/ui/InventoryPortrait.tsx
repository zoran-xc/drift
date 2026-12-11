import { useEffect, useRef } from 'react';
import type { AvatarDNA } from '@drift/shared';
import type { AvatarPreviewFraming, createInventoryAvatarPreview } from '../engine/inventory-avatar-preview.js';

export function InventoryPortrait({ dna, framing, turn = 0, onTurn }: {
  dna: AvatarDNA;
  framing?: AvatarPreviewFraming;
  turn?: number;
  onTurn?: (delta: number) => void;
}) {
  const fitting = framing !== undefined;
  const hostRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<ReturnType<typeof createInventoryAvatarPreview>>(null);
  const latest = useRef({ dna, framing, turn });
  const drag = useRef<{ id: number; x: number } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let mounted = true;
    const canvas = document.createElement('canvas');
    void import('../engine/inventory-avatar-preview.js').then(({ createInventoryAvatarPreview }) => {
      if (!mounted) return;
      host.append(canvas);
      const pending = latest.current;
      previewRef.current = createInventoryAvatarPreview(canvas, pending.dna, fitting);
      if (pending.framing) previewRef.current?.setView(pending.framing, pending.turn);
    }).catch(() => { /* Leave other inventory controls usable if the preview cannot load. */ });
    return () => {
      mounted = false;
      previewRef.current?.dispose();
      previewRef.current = null;
      canvas.remove();
    };
  }, [fitting]);

  useEffect(() => {
    latest.current = { dna, framing, turn };
    previewRef.current?.update(dna);
    if (framing) previewRef.current?.setView(framing, turn);
  }, [dna, framing, turn]);

  return <div className="inventory-portrait" ref={hostRef} aria-hidden="true"
    onPointerDown={onTurn ? (event) => {
      if (event.button !== 0) return;
      drag.current = { id: event.pointerId, x: event.clientX };
      event.currentTarget.setPointerCapture(event.pointerId);
    } : undefined}
    onPointerMove={onTurn ? (event) => {
      const active = drag.current;
      if (!active || active.id !== event.pointerId) return;
      onTurn((event.clientX - active.x) * .012);
      active.x = event.clientX;
    } : undefined}
    onLostPointerCapture={() => { drag.current = null; }} />;
}
