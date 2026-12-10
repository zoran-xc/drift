import { RAFT_BUILD_RECIPES } from '@drift/shared';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { t } from '../../i18n/language.js';
import { sendRaftBuild } from '../../net/room-client.js';
import { useAppStore, type AppState } from '../../stores/app-store.js';
import { useRaftBuildStore } from '../../stores/raft-build-store.js';
import { ItemBadge } from '../ItemBadge.js';
import { KeyCap } from './KeyCap.js';
import { getAimedDurability, getHudRaftBuildTarget, heldBuildingItem, type HammerBuildMode } from './raft-build-target.js';
import '../../styles/raft-build.css';

type Category = 'structures' | 'maintenance';
const choices = {
  deck: { category: 'structures', type: '甲板', variant: '旧木甲板', item: 'plank', detail: '{0} 木板' },
  deck_standard: { category: 'structures', type: '甲板', variant: '木甲板', item: 'plank', detail: '{0} 木板' },
  repair: { category: 'maintenance', type: '修复', variant: '恢复耐久', item: 'tool_hammer', detail: '1 木板' },
  upgrade: { category: 'maintenance', type: '升级', variant: '双浮筒甲板', item: 'plastic', detail: '每缺一只浮筒：2 塑料' },
} as const satisfies Record<HammerBuildMode, { category: Category; type: string; variant: string; item: string; detail: string }>;

const isDeckMode = (mode: HammerBuildMode) => mode === 'deck' || mode === 'deck_standard';
const modes = (category: Category): HammerBuildMode[] => category === 'structures' ? ['deck'] : ['repair', 'upgrade'];
const available = (s: AppState) => s.inRoom && s.pointerLocked && !s.paused && !s.inventoryOpen && !s.chatOpen
  && !s.roomRecovery && s.activeModal === 'none';

export function RaftBuildHud() {
  const open = useRaftBuildStore((s) => s.open);
  const activeMode = useRaftBuildStore((s) => s.mode);
  const rotation = useRaftBuildStore((s) => s.rotation);
  const hud = useAppStore(useShallow((s) => {
    if (!available(s)) return null;
    const item = heldBuildingItem(s);
    const build = !open && item ? getHudRaftBuildTarget(s, activeMode, rotation) : null;
    // Keep the selector shallow: telemetry updates every frame, but these values rarely change.
    return {
      item, wear: getAimedDurability(s), reason: build?.reason,
      materialId: build?.materials?.itemId, have: build?.materials?.available, need: build?.materials?.required,
    };
  }));
  const menu = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLElement | null>(null);
  const point = useRef({ x: 0, y: 0 });
  const [category, setCategory] = useState<Category>('structures');
  const [expanded, setExpanded] = useState<HammerBuildMode>('deck');

  useEffect(() => {
    const app = useAppStore.getState;
    const state = useRaftBuildStore.getState;
    function clearHover() {
      hover.current?.removeAttribute('data-hovered');
      hover.current = null;
    }
    function close() {
      clearHover();
      if (state().open) state().show(false);
    }
    function underCursor() {
      const hit = document.elementFromPoint(point.current.x, point.current.y)?.closest<HTMLElement>('[data-build-hit]');
      return hit && menu.current?.contains(hit) ? hit : null;
    }
    function updateHover() {
      const hit = underCursor();
      if (hit === hover.current) return;
      clearHover();
      hover.current = hit;
      hit?.setAttribute('data-hovered', 'true');
      const mode = hit?.dataset.buildMode;
      if (hit?.dataset.buildHit === 'type' && (mode === 'deck' || mode === 'repair' || mode === 'upgrade')) setExpanded(mode);
    }
    function clickMenu() {
      const hit = underCursor();
      if (hit?.dataset.buildHit === 'category') {
        const next = hit.dataset.category;
        if (next === 'structures' || next === 'maintenance') {
          setCategory(next);
          setExpanded(modes(next)[0]!);
        }
        return;
      }
      if (hit?.dataset.buildHit === 'variant') {
        const mode = hit.dataset.buildMode;
        if (mode === 'deck' || mode === 'deck_standard' || mode === 'repair' || mode === 'upgrade') state().choose(mode);
      }
    }
    const down = (e: MouseEvent) => {
      const s = app();
      if (!available(s)) return;
      const item = heldBuildingItem(s);
      if (e.button === 2 && item === 'tool_hammer') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (state().open) return;
        const mode = state().mode;
        setCategory(choices[mode].category);
        setExpanded(isDeckMode(mode) ? 'deck' : mode);
        point.current = { x: window.innerWidth * .5 + 30, y: window.innerHeight * .5 };
        state().show(true);
        return;
      }
      if (e.button !== 0 || !item) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (state().open) { clickMenu(); return; }
      const b = getHudRaftBuildTarget(s, state().mode, state().rotation);
      if (b?.ready) sendRaftBuild(b.target);
    };
    const up = (e: MouseEvent) => { if (e.button === 2 && state().open) close(); };
    const move = (e: MouseEvent) => {
      if (!state().open) return;
      e.stopImmediatePropagation(); // Pointer lock stays active, but aiming stops while choosing.
      const p = point.current;
      p.x = Math.max(0, Math.min(window.innerWidth - 1, p.x + e.movementX));
      p.y = Math.max(0, Math.min(window.innerHeight - 1, p.y + e.movementY));
      if (cursor.current) cursor.current.style.transform = `translate(${p.x}px, ${p.y}px)`;
      updateHover();
    };
    const scroll = (e: WheelEvent) => {
      if (!state().open) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const list = menu.current?.querySelector<HTMLElement>('.raft-build-variants');
      if (list) list.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? list.clientHeight : 1);
      updateHover();
    };
    const toggle = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && state().open) {
        e.preventDefault(); e.stopImmediatePropagation(); close(); return;
      }
      if (e.code !== 'KeyR' || e.metaKey || e.altKey || e.ctrlKey) return;
      const s = app();
      if (!available(s) || !heldBuildingItem(s) || state().open || (!isDeckMode(state().mode) && heldBuildingItem(s) === 'tool_hammer')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) state().turn();
    };
    const context = (e: MouseEvent) => { if (available(app()) && heldBuildingItem(app()) === 'tool_hammer') e.preventDefault(); };
    const unsubscribe = useAppStore.subscribe((s) => { if (state().open && (!available(s) || heldBuildingItem(s) !== 'tool_hammer')) close(); });
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mouseup', up, true);
    window.addEventListener('mousemove', move, true);
    window.addEventListener('wheel', scroll, { capture: true, passive: false });
    window.addEventListener('keydown', toggle, true);
    window.addEventListener('contextmenu', context, true);
    window.addEventListener('blur', close);
    return () => {
      unsubscribe(); close();
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('mouseup', up, true);
      window.removeEventListener('mousemove', move, true);
      window.removeEventListener('wheel', scroll, true);
      window.removeEventListener('keydown', toggle, true);
      window.removeEventListener('contextmenu', context, true);
      window.removeEventListener('blur', close);
    };
  }, []);

  if (!hud) return null;
  const variants: HammerBuildMode[] = isDeckMode(expanded) ? ['deck', 'deck_standard'] : [expanded];
  return <>
    {!open && hud.wear !== null && <div className="raft-build-wear">
      <span>{t('耐久 {0}%', hud.wear)}</span>
      <progress max={100} value={hud.wear} aria-label={t('耐久 {0}%', hud.wear)} />
    </div>}
    {!open && hud.materialId && hud.have !== undefined && hud.need !== undefined && hud.need > 0 &&
      <div className="raft-build-material" data-short={hud.reason === 'materials'}>
        <ItemBadge itemId={hud.materialId} size={24} />
        <span className="raft-build-quantity" aria-label={t('已有 {0}，需要 {1}', hud.have, hud.need)}>{hud.have} / {hud.need}</span>
        {hud.reason === 'materials' && <span className="raft-build-warning">{t('材料不足')}</span>}
      </div>}
    {!open && hud.item && <div className="raft-build-hint">
      {hud.reason === 'position' && <span className="raft-build-warning">{t('此处不可放置')}</span>}
      <span><KeyCap code="Mouse0" size="sm" />{t(hud.item === 'tool_hammer' ? (isDeckMode(activeMode) ? choices[activeMode].variant : choices[activeMode].type) : '放置')}</span>
      {(hud.item !== 'tool_hammer' || isDeckMode(activeMode)) && <span><KeyCap code="KeyR" size="sm" />{t('转向')}</span>}
      {hud.item === 'tool_hammer' && <span><KeyCap code="Mouse2" size="sm" />{t('按住选择')}</span>}
    </div>}
    {open && <>
      <div ref={menu} className="raft-build-menu" aria-label={t('木工锤建造')}>
        <nav className="raft-build-categories" aria-label={t('建造分类')}>
          {(['structures', 'maintenance'] as const).map(c => <button key={c} type="button" data-build-hit="category" data-category={c}
            aria-pressed={c === category}>{t(c === 'structures' ? '结构' : '维护')}</button>)}
        </nav>
        <section className="raft-build-choice">
          <h2>{t('木工锤建造')}</h2>
          <div className="raft-build-types">
            {modes(category).map(mode => <button key={mode} type="button" data-build-hit="type" data-build-mode={mode}
              aria-pressed={mode === expanded}>{t(choices[mode].type)}</button>)}
          </div>
          <div className="raft-build-variants">
            {variants.map(mode => {
              const choice = choices[mode];
              return <button key={mode} type="button" data-build-hit="variant" data-build-mode={mode} aria-pressed={mode === activeMode}>
                <ItemBadge itemId={choice.item} size={35} />
                <span><strong>{t(choice.variant)}</strong><small>{t(choice.detail, RAFT_BUILD_RECIPES[mode].cost)}</small></span>
              </button>;
            })}
          </div>
          <p>{t('左键选择，右键保持按住')}</p>
        </section>
      </div>
      <div ref={cursor} className="raft-build-cursor" aria-hidden="true" style={{ transform: `translate(${point.current.x}px,${point.current.y}px)` }} />
    </>}
  </>;
}
