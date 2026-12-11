import { canMirrorRaftBuild, getItemDef, getRaftBuildEntry, RAFT_BUILD_CATALOG, RAFT_BUILD_MATERIAL_NAMES, RAFT_BUILD_RECIPES, RAFT_REINFORCEMENT_COSTS } from '@drift/shared';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { t } from '../../i18n/language.js';
import { sendRaftBuild } from '../../net/room-client.js';
import { useAppStore, type AppState } from '../../stores/app-store.js';
import { useRaftBuildStore } from '../../stores/raft-build-store.js';
import { useSettingsStore } from '../../stores/settings-store.js';
import { ItemBadge } from '../ItemBadge.js';
import { KeyCap } from './KeyCap.js';
import { getRescuePrompt } from './PlayerLifeHud.js';
import {
  countBuildMaterial, getAimedDurability, getAimedRaftSample, getAimedRaftToggle, getHudRaftBuildTarget, heldBuildingItem,
  REFIT_MATERIALS,
} from './raft-build-target.js';
import '../../styles/raft-build.css';

const groups = {
  foundation: ['地基', 'M2 13l10-5 10 5-10 5z M2 13v3l10 5 10-5v-3 M12 18v3'],
  roof: ['屋顶', 'M2 18l10-12 10 12 M5 15v4h14v-4 M12 6v13'],
  supports: ['支撑', 'M4 20h16 M8 20V4h8v16 M8 9h8 M8 15h8'],
  enclosure: ['围护', 'M3 5h18v15H3z M3 10h18 M3 15h18 M8 5v5 M16 10v5 M12 15v5'],
  'sloped-wall': ['斜墙', 'M4 20V4l16 16z M4 10h6 M4 15h11'],
  fence: ['围栏', 'M5 20V5 M12 20V5 M19 20V5 M3 10h18 M3 16h18'],
  access: ['通行', 'M3 20h6v-5h5v-5h6V5 M5 20l15-15'],
  maintenance: ['维护', 'M4 20l10-10-2-3 3-3 5 5-3 3-3-2 M4 20l-1-1 2-2'],
} as const;
type Group = keyof typeof groups;
const groupIds = Object.keys(groups) as Group[];

type Cost = { item: string; count: number };
const operations: { id: string; name: string; detail?: string; costs?: readonly Cost[] }[] = [
  { id: 'repair', name: '修复', detail: '恢复耐久', costs: [{ item: RAFT_BUILD_RECIPES.repair.item, count: RAFT_BUILD_RECIPES.repair.cost }] },
  { id: 'upgrade', name: '双浮筒甲板', detail: '每缺一只浮筒：2 塑料' },
  { id: 'reinforce', name: '装甲加固', costs: RAFT_REINFORCEMENT_COSTS },
  ...REFIT_MATERIALS.map(material => ({ id: `refit:${material}`, name: `换材`, detail: RAFT_BUILD_MATERIAL_NAMES[material] })),
];
function modeName(mode: string) {
  const operation = operations.find(choice => choice.id === mode);
  if (operation) return operation.detail && mode.startsWith('refit:') ? `${t(operation.name)} · ${t(operation.detail)}` : t(operation.name);
  const entry = getRaftBuildEntry(mode);
  if (!entry) return t('放置');
  return entry.id === 'old_wood_foundation' || entry.id === 'foundation' ? t(entry.name)
    : `${t(entry.shapeName)} · ${t(RAFT_BUILD_MATERIAL_NAMES[entry.material])}`;
}
const itemName = (id: string) => t(getItemDef(id)?.name ?? id);
const available = (s: AppState) => s.inRoom && s.pointerLocked && !s.paused && !s.inventoryOpen && !s.chatOpen
  && !s.roomRecovery && s.activeModal === 'none';
const cancel = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };

function BuildGlyph({ group, size = 24 }: { group: Group; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round"><path d={groups[group][1]} /></svg>;
}

export function RaftBuildHud() {
  const { open, mode, rotation, mirrored } = useRaftBuildStore(useShallow(s => ({
    open: s.open, mode: s.mode, rotation: s.rotation, mirrored: s.mirrored,
  })));
  const interact = useSettingsStore(s => s.settings.keyBindings.interact);
  const hud = useAppStore(useShallow(s => {
    if (!available(s)) return null;
    const item = heldBuildingItem(s);
    const build = !open && item ? getHudRaftBuildTarget(s, mode, rotation, mirrored) : null;
    const toggle = !open && !s.focusedDrop && !getRescuePrompt(s) ? getAimedRaftToggle(s) : null;
    // Telemetry updates every frame: do not hand fresh arrays back to the React selector.
    return { item, wear: getAimedDurability(s), reason: build?.reason, toggle: toggle ? toggle.open ? 'close' : 'open' : null,
      materialCounts: build?.materials.map(cost => `${cost.itemId}:${cost.available}:${cost.required}`).join(','),
      inventory: open ? s.inventory : null };
  }));
  const menu = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLElement | null>(null);
  const point = useRef({ x: 0, y: 0 });
  const [group, setGroup] = useState<Group | null>('foundation');
  const [shape, setShape] = useState<string | null>('deck');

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
    }
    function down(e: MouseEvent) {
      const s = app();
      if (!available(s)) return;
      const item = heldBuildingItem(s);
      const selection = state();
      if (e.button === 2 && item === 'tool_hammer') {
        cancel(e);
        if (selection.open) return;
        const entry = getRaftBuildEntry(selection.mode);
        setGroup(entry?.category ?? 'maintenance');
        setShape(entry?.shape ?? null);
        point.current = { x: window.innerWidth * .5 + 30, y: window.innerHeight * .5 };
        selection.show(true);
        return;
      }
      if (selection.open && e.button === 0) {
        cancel(e);
        underCursor()?.click();
        updateHover();
        return;
      }
      if (selection.open) return;
      if (e.button === 1 && item === 'tool_hammer') {
        cancel(e);
        const sample = getAimedRaftSample(s);
        if (sample) selection.sample(sample);
        return;
      }
      if (e.button !== 0 || !item) return;
      cancel(e);
      const build = getHudRaftBuildTarget(s, selection.mode, selection.rotation, selection.mirrored);
      if (build?.ready) sendRaftBuild(build.target);
    }
    function move(e: MouseEvent) {
      if (!state().open) return;
      e.stopImmediatePropagation(); // Keep pointer lock but freeze the view while choosing.
      const p = point.current;
      p.x = Math.max(0, Math.min(window.innerWidth - 1, p.x + e.movementX));
      p.y = Math.max(0, Math.min(window.innerHeight - 1, p.y + e.movementY));
      if (cursor.current) cursor.current.style.transform = `translate(${p.x}px, ${p.y}px)`;
      updateHover();
    }
    function scroll(e: WheelEvent) {
      if (!state().open) return;
      cancel(e);
      const hit = underCursor();
      const list = hit?.closest<HTMLElement>('.raft-build-categories')
        ?? menu.current?.querySelector<HTMLElement>('.raft-build-variants');
      if (list) list.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? list.clientHeight : 1);
      updateHover();
    }
    function keydown(e: KeyboardEvent) {
      const selection = state();
      if (e.code === 'Escape' && selection.open) { cancel(e); close(); return; }
      const s = app();
      if (!available(s) || selection.open || e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented) return;
      if (e.code === useSettingsStore.getState().settings.keyBindings.interact) {
        if (s.focusedDrop || getRescuePrompt(s) || e.repeat) return;
        const toggle = getAimedRaftToggle(s);
        if (toggle) { cancel(e); sendRaftBuild(toggle.target); }
        return;
      }
      const item = heldBuildingItem(s);
      if (!item || (item === 'tool_hammer' && !getRaftBuildEntry(selection.mode))) return;
      if (e.code === 'KeyR' || (e.code === 'KeyZ' && item === 'tool_hammer' && canMirrorRaftBuild(selection.mode))) {
        cancel(e);
        if (!e.repeat) (e.code === 'KeyR' ? selection.turn : selection.mirror)();
      }
    }
    const up = (e: MouseEvent) => { if (e.button === 2 && state().open) close(); };
    const context = (e: MouseEvent) => { if (available(app()) && heldBuildingItem(app()) === 'tool_hammer') e.preventDefault(); };
    const unsubscribe = useAppStore.subscribe(s => { if (state().open && (!available(s) || heldBuildingItem(s) !== 'tool_hammer')) close(); });
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mouseup', up, true);
    window.addEventListener('mousemove', move, true);
    window.addEventListener('wheel', scroll, { capture: true, passive: false });
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('contextmenu', context, true);
    window.addEventListener('blur', close);
    return () => {
      unsubscribe(); close();
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('mouseup', up, true);
      window.removeEventListener('mousemove', move, true);
      window.removeEventListener('wheel', scroll, true);
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('contextmenu', context, true);
      window.removeEventListener('blur', close);
    };
  }, []);

  if (!hud) return null;
  const entries = RAFT_BUILD_CATALOG.filter(entry => entry.category === group);
  const shapes = new Map(entries.map(entry => [entry.shape, entry.shapeName]));
  const variants = group === 'maintenance' ? operations : entries.filter(entry => entry.shape === shape)
    .map(entry => ({ id: entry.id, name: RAFT_BUILD_MATERIAL_NAMES[entry.material], detail: undefined, costs: entry.costs }));
  const materialCounts = hud.materialCounts?.split(',').filter(Boolean).map(row => row.split(':')) ?? [];
  const hammer = hud.item === 'tool_hammer';
  return <>
    {!open && hud.wear !== null && <div className="raft-build-wear">
      <span>{t('耐久 {0}%', hud.wear)}</span>
      <progress max={100} value={hud.wear} aria-label={t('耐久 {0}%', hud.wear)} />
    </div>}
    {!open && materialCounts.length > 0 && <div className="raft-build-material">
      {materialCounts.map(([id, have, need]) => <span className="raft-build-cost" data-short={Number(have) < Number(need)} key={id}>
        <ItemBadge itemId={id!} size={21} />
        <span>{itemName(id!)}</span>
        <span className="raft-build-quantity">{have} / {need}</span>
      </span>)}
      {hud.reason === 'materials' && <span className="raft-build-warning">{t('材料不足')}</span>}
    </div>}
    {!open && (hud.item || hud.toggle) && <div className="raft-build-hint">
      {hud.reason === 'position' && <span className="raft-build-warning">{t('此处无法执行')}</span>}
      {hud.toggle && <span><KeyCap code={interact} size="sm" />{t(hud.toggle === 'open' ? '打开' : '关闭')}</span>}
      {hud.item && <span><KeyCap code="Mouse0" size="sm" />{hammer ? modeName(mode) : t('放置')}</span>}
      {hud.item && (!hammer || getRaftBuildEntry(mode)) && <span><KeyCap code="KeyR" size="sm" />{t('转向')}</span>}
      {hammer && canMirrorRaftBuild(mode) && <span><KeyCap code="KeyZ" size="sm" />{t(mirrored ? '取消镜像' : '镜像')}</span>}
      {hammer && <span><KeyCap code="Mouse1" size="sm" />{t('取样')}</span>}
      {hammer && <span><KeyCap code="Mouse2" size="sm" />{t('按住选择')}</span>}
    </div>}
    {open && <>
      <div ref={menu} className="raft-build-menu" aria-label={t('木工锤建造')}>
        <header><h2>{t('木工锤建造')}</h2><span>{modeName(mode)}</span></header>
        <nav className="raft-build-categories" aria-label={t('建造分类')}>
          {groupIds.map(id => <button key={id} type="button" data-build-hit="group" aria-expanded={id === group}
            aria-controls="raft-build-variants" onClick={() => {
              setGroup(group === id ? null : id);
              setShape(getRaftBuildEntry(mode)?.category === id ? getRaftBuildEntry(mode)!.shape : RAFT_BUILD_CATALOG.find(entry => entry.category === id)?.shape ?? null);
            }}>
            <BuildGlyph group={id} size={17} /><span>{t(groups[id][0])}</span><span className="raft-build-chevron" aria-hidden="true">›</span>
          </button>)}
        </nav>
        <div key={group} id="raft-build-variants" className="raft-build-variants">
          {group && group !== 'maintenance' && <div className="raft-build-shapes">
            {[...shapes].map(([id, label]) => <button key={id} type="button" data-build-hit="shape"
              aria-expanded={shape === id} onClick={() => setShape(current => current === id ? null : id)}>{t(label)}</button>)}
          </div>}
          {group && variants.map(choice => {
            const aimed = group === 'maintenance' ? getHudRaftBuildTarget(useAppStore.getState(), choice.id, rotation, mirrored) : null;
            const materials = aimed?.ready || aimed?.reason === 'materials'
              ? aimed.materials.map(cost => ({ item: cost.itemId, count: cost.required })) : choice.costs;
            return <button key={choice.id} type="button" data-build-hit="variant" data-build-mode={choice.id}
              aria-pressed={choice.id === mode} onClick={() => useRaftBuildStore.getState().choose(choice.id)}>
              <span className="raft-build-glyph"><BuildGlyph group={group} /></span>
              <span className="raft-build-variant-text">
                <strong>{t(choice.name)}</strong>
                {choice.detail && <small>{t(choice.detail)}</small>}
                {!!materials?.length && <span className="raft-build-menu-costs">{materials.map(({ item, count }) => {
                  const have = hud.inventory ? countBuildMaterial(hud.inventory, item) : 0;
                  return <span key={item} data-short={have < count}>{itemName(item)} {have}/{count}</span>;
                })}</span>}
                {!materials && choice.id.startsWith('refit:') && <small>{t('对准现有部件查看用料')}</small>}
              </span>
            </button>;
          })}
          {!group && <p className="raft-build-empty">{t('展开一个建造分类')}</p>}
        </div>
        <p className="raft-build-controls"><KeyCap code="Mouse0" size="sm" />{t('选择')}<KeyCap code="Mouse2" size="sm" />{t('松开返回建造')}</p>
      </div>
      <div ref={cursor} className="raft-build-cursor" aria-hidden="true" style={{ transform: `translate(${point.current.x}px,${point.current.y}px)` }} />
    </>}
  </>;
}
