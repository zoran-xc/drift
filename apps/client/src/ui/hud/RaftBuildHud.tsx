import { survivalHint } from './survival-target.js';
import { DurabilityBar } from './DurabilityBar.js';
import { canMirrorRaftBuild, getItemDef, getRaftBuildEntry, RAFT_BUILD_CATALOG, RAFT_BUILD_MATERIAL_NAMES, RAFT_BUILD_RECIPES, RAFT_REINFORCEMENT_COSTS } from '@drift/shared';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { getCachedItemThumbnail, requestBuildThumbnail } from '../../assets/item-thumbnail.js';
import { useShallow } from 'zustand/react/shallow';
import { t } from '../../i18n/language.js';
import { sendRaftBuild } from '../../net/room-client.js';
import { useAppStore, type AppState } from '../../stores/app-store.js';
import { useRaftBuildStore } from '../../stores/raft-build-store.js';
import { useSettingsStore } from '../../stores/settings-store.js';
import { ItemBadge } from '../ItemBadge.js';
import { KeyCap } from './KeyCap.js';
import { RaftBuildIcon, RAFT_BUILD_GROUP_ICONS } from './RaftBuildIcons.js';
import { getRescuePrompt } from './PlayerLifeHud.js';
import {
  countBuildMaterial, getAimedDurability, getAimedRaftRecovery, getAimedRaftSample, getAimedRaftToggle, getHudRaftBuildTarget, heldBuildingItem,
  REFIT_MATERIALS,
} from './raft-build-target.js';
import '../../styles/raft-build.css';

const groups = {
  foundation:'地基',roof:'屋顶',supports:'支撑',enclosure:'围护',
  'sloped-wall':'斜墙',fence:'围栏',access:'通行',maintenance:'维护',
} as const;
type Group = keyof typeof groups;
const groupIds = Object.keys(groups) as Group[];

type Cost = { item: string; count: number };
const operations: { id: string; name: string; icon: string; detail?: string; overlay?: string; costs?: readonly Cost[] }[] = [
  { id: 'repair', name: '修复', icon:'repair', detail: '恢复耐久', costs: [{ item: RAFT_BUILD_RECIPES.repair.item, count: RAFT_BUILD_RECIPES.repair.cost }] },
  { id: 'upgrade', name: '双浮筒甲板', icon:'upgrade', detail: '每缺一只浮筒：2 塑料' },
  { id: 'reinforce', name: '装甲加固', icon:'reinforce', costs: RAFT_REINFORCEMENT_COSTS },
  ...REFIT_MATERIALS.map(material => ({ id: `refit:${material}`, name: '换材', icon:'refit', overlay:material, detail: RAFT_BUILD_MATERIAL_NAMES[material] })),
];
function modeName(mode: string) {
  const operation = operations.find(choice => choice.id === mode);
  if (operation) return operation.detail && mode.startsWith('refit:') ? `${t(operation.name)} · ${t(operation.detail)}` : t(operation.name);
  const entry = getRaftBuildEntry(mode);
  if (!entry) return t('放置');
  return entry.id === 'old_wood_foundation' || entry.id === 'foundation' ? t(entry.name)
    : `${t(entry.shapeName)} · ${t(RAFT_BUILD_MATERIAL_NAMES[entry.material])}`;
}
function BuildThumbnail({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<{ id: string; src: string | null }>();
  const src = loaded?.id === id ? loaded.src : getCachedItemThumbnail(`build:${id}`);
  useEffect(() => {
    if (src !== undefined) return;
    let active = true;
    void requestBuildThumbnail(id).then(src => { if (active) setLoaded({ id, src }); });
    return () => { active = false; };
  }, [id, src]);
  return src ? <img src={src} alt="" draggable={false} data-build-art={id} /> : null;
}

function representative(category: Group, shape?: string) {
  const choices = RAFT_BUILD_CATALOG.filter(entry => entry.category === category && entry.shape === (shape ?? RAFT_BUILD_GROUP_ICONS[category]));
  return choices.find(entry => entry.material === 'wood') ?? choices[0];
}

const itemName = (id: string) => t(getItemDef(id)?.name ?? id);
// Hit-testing stays in real viewport pixels; only the displayed cursor is scaled.
const cursorTransform = ({ x, y }: { x: number; y: number }) =>
  `translate(calc(${x}px / var(--gui-scale)), calc(${y}px / var(--gui-scale)))`;

const RECOVER_HOLD_MS = 850;
const available = (s: AppState) => s.inRoom && s.pointerLocked && !s.paused && !s.inventoryOpen && !s.chatOpen
  && !s.roomRecovery && s.activeModal === 'none';
const cancel = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };

export function RaftBuildHud() {
  const { open, mode, rotation, mirrored, furnitureAngle, furnitureMirrored } = useRaftBuildStore(useShallow(s => ({
    open: s.open, mode: s.mode, rotation: s.rotation, mirrored: s.mirrored, furnitureAngle: s.furnitureAngle, furnitureMirrored: s.furnitureMirrored,
  })));
  const remove = useSettingsStore(s => s.settings.keyBindings.remove);
  const [holdingRecovery, setHoldingRecovery] = useState(false);
  const recoveryProgress = useRef<HTMLProgressElement>(null);
  const interact = useSettingsStore(s => s.settings.keyBindings.interact);
  const hud = useAppStore(useShallow(s => {
    if (!available(s)) return null;
    const item = heldBuildingItem(s);
    const build = !open && item ? getHudRaftBuildTarget(s, mode, rotation, mirrored, furnitureAngle, furnitureMirrored) : null;
    const toggle = !open && !s.focusedDrop && !getRescuePrompt(s) ? getAimedRaftToggle(s) : null;
    // Telemetry updates every frame: do not hand fresh arrays back to the React selector.
    return { item, recover: !open && !!getAimedRaftRecovery(s), wear: getAimedDurability(s), reason: build?.reason, toggle: toggle ? toggle.open ? 'close' : 'open' : null,
      materialCounts: build?.materials.map(cost => `${cost.itemId}:${cost.available}:${cost.required}`).join(','),
      inventory: open ? s.inventory : null };
  }));
  const menu = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLElement | null>(null);
  const point = useRef({ x: 0, y: 0 });
  const [group, setGroup] = useState<Group | null>('foundation');
  const [shape, setShape] = useState<string | null>('deck');
  const [peek, setPeek] = useState<string | null>(null);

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
      hit?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      setPeek(hit?.dataset.buildMode ?? null);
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
        setPeek(null);
        point.current = { x: window.innerWidth * .5, y: window.innerHeight * .5 };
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
      const build = getHudRaftBuildTarget(s, selection.mode, selection.rotation, selection.mirrored, selection.furnitureAngle, selection.furnitureMirrored);
      if (build?.ready) sendRaftBuild(build.target);
    }
    let rotating = false;
    function move(e: MouseEvent) {
      if (!state().open) {
        const s = app(), item = heldBuildingItem(s);
        if (rotating && available(s) && item && item !== 'tool_hammer') {
          cancel(e);
          state().turnFurniture(e.movementX * .012);
        }
        return;
      }
      e.stopImmediatePropagation(); // Keep pointer lock but freeze the view while choosing.
      const p = point.current;
      p.x = Math.max(0, Math.min(window.innerWidth - 1, p.x + e.movementX));
      p.y = Math.max(0, Math.min(window.innerHeight - 1, p.y + e.movementY));
      if (cursor.current) cursor.current.style.transform = cursorTransform(p);
      updateHover();
    }
    function scroll(e: WheelEvent) {
      if (!state().open) return;
      cancel(e);
      const rail = menu.current?.querySelector<HTMLElement>('.raft-build-shapes');
      if (!rail || !document.elementFromPoint(point.current.x, point.current.y)?.closest('.raft-build-shapes')) return;
      rail.scrollLeft += (e.deltaX || e.deltaY) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rail.clientWidth : 1);
      updateHover();
    }
    let recoveryFrame = 0;
    let recoveryKey = '';
    function cancelRecovery() {
      if (!recoveryKey) return;
      cancelAnimationFrame(recoveryFrame);
      recoveryKey = '';
      setHoldingRecovery(false);
    }
    function keydown(e: KeyboardEvent) {
      const selection = state();
      if (e.code === 'Escape' && selection.open) { cancel(e); close(); return; }
      const s = app();
      if (!available(s) || selection.open || e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented) return;
      if (e.code === useSettingsStore.getState().settings.keyBindings.remove) {
        const target = getAimedRaftRecovery(s);
        if (!target) return;
        cancel(e);
        if (e.repeat || recoveryKey) return;
        recoveryKey = e.code;
        const start = performance.now();
        setHoldingRecovery(true);
        const update = (now: number) => {
          const current = app();
          if (!available(current) || state().open || getAimedRaftRecovery(current)?.key !== target.key) {
            cancelRecovery();
            return;
          }
          if (now - start >= RECOVER_HOLD_MS) {
            cancelRecovery();
            sendRaftBuild(target);
            return;
          }
          if (recoveryProgress.current) recoveryProgress.current.value = (now - start) / RECOVER_HOLD_MS;
          recoveryFrame = requestAnimationFrame(update);
        };
        recoveryFrame = requestAnimationFrame(update);
        return;
      }
      if (e.code === useSettingsStore.getState().settings.keyBindings.interact) {
        if (s.focusedDrop || getRescuePrompt(s) || survivalHint(s)?.action || e.repeat) return;
        const toggle = getAimedRaftToggle(s);
        if (toggle) { cancel(e); sendRaftBuild(toggle.target); }
        return;
      }
      const item = heldBuildingItem(s);
      if (!item || (item === 'tool_hammer' && !getRaftBuildEntry(selection.mode))) return;
      if (item !== 'tool_hammer' && (e.code === 'KeyR' || e.code === 'KeyZ')) {
        cancel(e);
        if (!e.repeat) {
          if (e.code === 'KeyR') rotating = true;
          else selection.mirrorFurniture();
        }
        return;
      }
      if (e.code === 'KeyR' || (e.code === 'KeyZ' && item === 'tool_hammer' && canMirrorRaftBuild(selection.mode))) {
        cancel(e);
        if (!e.repeat) (e.code === 'KeyR' ? selection.turn : selection.mirror)();
      }
    }
    const release = (e: KeyboardEvent) => { if (e.code === 'KeyR') rotating = false; if (e.code === recoveryKey) cancelRecovery(); };
    const blur = () => { rotating = false; cancelRecovery(); close(); };
    const up = (e: MouseEvent) => { if (e.button === 2 && state().open) close(); };
    const context = (e: MouseEvent) => { if (available(app()) && heldBuildingItem(app()) === 'tool_hammer') e.preventDefault(); };
    const unsubscribe = useAppStore.subscribe(s => {
      if (!available(s) || !heldBuildingItem(s) || heldBuildingItem(s) === 'tool_hammer') rotating = false;
      if (state().open && (!available(s) || heldBuildingItem(s) !== 'tool_hammer')) close();
    });
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mouseup', up, true);
    window.addEventListener('mousemove', move, true);
    window.addEventListener('wheel', scroll, { capture: true, passive: false });
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('contextmenu', context, true);
    window.addEventListener('keyup', release, true);
    window.addEventListener('blur', blur);
    return () => {
      unsubscribe(); cancelRecovery(); close();
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('mouseup', up, true);
      window.removeEventListener('mousemove', move, true);
      window.removeEventListener('wheel', scroll, true);
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('contextmenu', context, true);
      window.removeEventListener('keyup', release, true);
      window.removeEventListener('blur', blur);
    };
  }, []);

  if (!hud) return null;
  const entries = RAFT_BUILD_CATALOG.filter(entry => entry.category === group);
  const shapes = new Map(entries.map(entry => [entry.shape, entry.shapeName]));
  const variants = group === 'maintenance' ? operations : entries.filter(entry => entry.shape === shape)
    .map(entry => ({ id:entry.id, name:modeName(entry.id), icon:entry.shape, costs:entry.costs, overlay:undefined }));
  const materialCounts = hud.materialCounts?.split(',').filter(Boolean).map(row => row.split(':')) ?? [];
  const hammer = hud.item === 'tool_hammer';
  const featured = variants.find(choice => choice.id === peek) ?? variants.find(choice => choice.id === mode) ?? variants[0];
  const model = featured && getRaftBuildEntry(featured.id);
  const aimed = open && featured && group === 'maintenance'
    ? getHudRaftBuildTarget(useAppStore.getState(), featured.id, rotation, mirrored) : null;
  const costs = aimed?.ready || aimed?.reason === 'materials'
    ? aimed.materials.map(cost => ({ item:cost.itemId, count:cost.required }))
    : featured?.id === 'upgrade' ? [{ item:RAFT_BUILD_RECIPES.upgrade.item, count:RAFT_BUILD_RECIPES.upgrade.cost }] : featured?.costs;
  function browseCategory(id: Group) {
    if (group === id) return;
    const selected = getRaftBuildEntry(mode);
    setGroup(id);
    setShape(selected?.category === id ? selected.shape : RAFT_BUILD_CATALOG.find(entry => entry.category === id)?.shape ?? null);
    setPeek(null);
  }
  const variantButtons = variants.map(choice => <button key={choice.id} type="button" data-build-hit="variant" data-build-mode={choice.id}
    aria-label={modeName(choice.id)} aria-pressed={choice.id === mode}
    onFocus={() => setPeek(choice.id)} onClick={() => useRaftBuildStore.getState().choose(choice.id)}>
    {getRaftBuildEntry(choice.id) ? <BuildThumbnail id={choice.id} /> : <>
      <RaftBuildIcon icon={choice.icon} />
      {choice.overlay && <span className="raft-build-material-glyph"><RaftBuildIcon icon={choice.overlay} size={13} /></span>}
    </>}
  </button>);
  return <>
    {!open && hud.wear !== null && <div className="raft-build-wear">
      <DurabilityBar max={100} value={hud.wear} />
    </div>}
    {!open && materialCounts.length > 0 && <div className="raft-build-material">
      {materialCounts.map(([id, have, need]) => <span className="raft-build-cost" data-short={Number(have) < Number(need)} key={id}>
        <ItemBadge itemId={id!} size={25} />
        <span>{itemName(id!)}</span>
        <span className="raft-build-quantity">{have} / {need}</span>
      </span>)}
      {hud.reason === 'materials' && <span className="raft-build-warning">{t('材料不足')}</span>}
    </div>}
    {!open && (hud.item || hud.toggle || hud.recover) && <div className="hud-prompt raft-build-hint">
      {hud.reason === 'position' && <span className="raft-build-warning">{t('此处无法执行')}</span>}
      {hud.recover && <span><KeyCap code={remove} size="sm" />{t('长按收起')}
        {holdingRecovery && <progress className="raft-recovery-progress" ref={recoveryProgress} max={1} value={0} aria-label={t('收起进度')} />}
      </span>}
      {hud.toggle && <span><KeyCap code={interact} size="sm" />{t(hud.toggle === 'open' ? '打开' : '关闭')}</span>}
      {hud.item && <span><KeyCap code="Mouse0" size="sm" />{hammer ? modeName(mode) : t('放置')}</span>}
      {hud.item && (!hammer || getRaftBuildEntry(mode)) && <span><KeyCap code="KeyR" size="sm" />{t(hammer ? '转向' : '按住并拖动旋转')}</span>}
      {(!hammer && hud.item || hammer && canMirrorRaftBuild(mode)) && <span><KeyCap code="KeyZ" size="sm" />{t((hammer ? mirrored : furnitureMirrored) ? '取消镜像' : '左右翻转')}</span>}
      {hammer && <span><KeyCap code="Mouse1" size="sm" />{t('取样')}</span>}
      {hammer && <span><KeyCap code="Mouse2" size="sm" />{t('按住选择')}</span>}
    </div>}
    {open && <>
      <div ref={menu} className="raft-build-menu" aria-label={t('木工锤建造')}
        style={{ '--build-row': group ? groupIds.indexOf(group) : 0 } as CSSProperties}>
        <section className="raft-build-inspect" aria-label={featured ? modeName(featured.id) : t('木工锤建造')}>
          <div className="raft-build-large-art">
            {model ? <BuildThumbnail id={model.id} /> : featured && <RaftBuildIcon icon={featured.icon} size={48} />}
          </div>
          <div className="raft-build-menu-costs">
            {costs?.map(({item, count}) => {
              const have = hud.inventory ? countBuildMaterial(hud.inventory, item) : 0;
              return <span className="raft-build-menu-cost" key={item} data-short={have < count} data-material={item}
                aria-label={`${itemName(item)} ${have}/${count}`}><ItemBadge itemId={item} size={31} /><span>{have}/{count}</span></span>;
            })}
          </div>
        </section>
        <nav className="raft-build-categories" aria-label={t('建造分类')}>
          {groupIds.map(id => {
            const entry = representative(id);
            return <button key={id} type="button" data-build-hit="group" data-build-group={id}
              aria-label={t(groups[id])} aria-expanded={id === group} aria-controls="raft-build-variants"
              onMouseOver={() => browseCategory(id)} onClick={() => browseCategory(id)}>
              {entry ? <BuildThumbnail id={entry.id} /> : <RaftBuildIcon icon={RAFT_BUILD_GROUP_ICONS[id]} />}
            </button>;
          })}
        </nav>
        <div key={group} id="raft-build-variants" className="raft-build-variants">
          {group === 'maintenance'
            ? <div className="raft-build-options" role="group" aria-label={t('选择')}>{variantButtons}</div>
            : <div className="raft-build-shapes" role="group" aria-label={t(groups[group ?? 'foundation'])}>
              {[...shapes].map(([id, label]) => {
                const entry = group && representative(group, id);
                return <div className="raft-build-shape-column" key={id}>
                  <button type="button" data-build-hit="shape" data-build-shape={id}
                    aria-label={t(label)} aria-expanded={shape === id}
                    onMouseOver={() => setShape(id)} onClick={() => setShape(id)}>
                    {entry && <BuildThumbnail id={entry.id} />}
                  </button>
                  {shape === id && <div className="raft-build-options raft-build-options--column" role="group" aria-label={t(label)}>
                    {variantButtons}
                  </div>}
                </div>;
              })}
            </div>}
        </div>
      </div>
      <div ref={cursor} className="raft-build-cursor" aria-hidden="true" style={{ transform: cursorTransform(point.current) }} />
    </>}
  </>;
}
