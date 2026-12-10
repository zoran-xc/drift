import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { EQUIPMENT_SLOTS, GAME_CONFIG, HOTBAR_ACTIONS, formatKeyCode, getItemDef, type EquipmentSlot, type InventorySlot } from '@drift/shared';
import { t } from '../i18n/language.js';
import { sendCraftRecipe, sendInventoryDrop, sendInventoryEquipmentMove, sendInventoryMove } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { useAvatarStore } from '../stores/avatar-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import { InventoryPortrait } from './InventoryPortrait.js';
import { CraftingPanel } from './CraftingPanel.js';
import { CloseIcon } from './icons.js';
import { DxHints } from './kit/index.js';
import { ItemBadge } from './ItemBadge.js';
import { VitalBar, type VitalKind } from './hud/VitalBar.js';
import { inventoryLocationAt, inventoryLocationKey, type InventoryLocation } from './hud/inventory-transfer.js';
import '../styles/inventory.css';

const gearLabels: Record<EquipmentSlot, string> = { head: '头部', body: '上身', back: '背部' };

const gearPaths: Record<EquipmentSlot, string> = {
  head: 'M3 15h18v2H3zm3-1 2-7h8l2 7',
  body: 'm8 5-4 2-2 5 4 2 1-3v9h10v-9l1 3 4-2-2-5-4-2-2 3h-4z',
  back: 'M9 7V5h6v2M6 10l2-3h8l2 3v10H6zm3 4h6v4H9z',
};

type Drag = { from: InventoryLocation; item: InventorySlot; pointer: number; x: number; y: number; active: boolean };
type Ghost = { item: InventorySlot; x: number; y: number; outside: boolean; over: string | null };
type Vitals = Record<VitalKind, number>;

export function InventoryModal({ onClose, crafting, vitals }: { onClose: () => void; crafting: boolean; vitals: Vitals }) {
  const inventory = useAppStore((s) => s.inventory);
  const equipment = useAppStore((s) => s.equipment);
  const username = useAppStore((s) => s.user?.username);
  const avatar = useAvatarStore((s) => s.dna);
  const selectedHotbar = useAppStore((s) => s.selectedHotbar);
  const keys = useSettingsStore((s) => s.settings.keyBindings);

  const drag = useRef<Drag | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [split, setSplit] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState<InventoryLocation | null>(null);

  function resetDrag() { drag.current = null; setGhost(null); }
  useEffect(() => {
    window.addEventListener('blur', resetDrag);
    return () => window.removeEventListener('blur', resetDrag);
  }, []);

  function current(location: InventoryLocation): InventorySlot | null {
    return ('slot' in location ? inventory[location.slot] : equipment[location.gear]) ?? null;
  }

  function eligible(from: InventoryLocation, to: InventoryLocation, item: InventorySlot): boolean {
    if ('slot' in from && 'slot' in to) return from.slot !== to.slot;
    if ('gear' in from && 'slot' in to) {
      const there = current(to);
      return !there || getItemDef(there.itemId)?.equipmentSlot === from.gear;
    }
    return 'slot' in from && 'gear' in to && getItemDef(item.itemId)?.equipmentSlot === to.gear;
  }

  function transfer(from: InventoryLocation, to: InventoryLocation, item: InventorySlot) {
    if (!eligible(from, to, item)) return;
    if ('slot' in from && 'slot' in to) sendInventoryMove(from.slot, to.slot, false);
    else if ('slot' in from && 'gear' in to) sendInventoryEquipmentMove({ direction: 'equip', inventorySlot: from.slot, equipmentSlot: to.gear });
    else if ('gear' in from && 'slot' in to) sendInventoryEquipmentMove({ direction: 'unequip', inventorySlot: to.slot, equipmentSlot: from.gear });
  }

  function start(e: PointerEvent<HTMLButtonElement>, from: InventoryLocation) {
    const item = current(from);
    if (e.button !== 0 || !e.isPrimary || !item || split !== null) return;
    drag.current = { from, item: { ...item }, pointer: e.pointerId, x: e.clientX, y: e.clientY, active: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.active && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    d.active = true;
    const { location, safe } = inventoryLocationAt(document.elementFromPoint(e.clientX, e.clientY));
    setGhost({ item: d.item, x: e.clientX, y: e.clientY, outside: !safe && 'slot' in d.from,
      over: location && eligible(d.from, location, d.item) ? inventoryLocationKey(location) : null });
  }

  function finish(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    resetDrag();
    if (!d?.active || d.pointer !== e.pointerId) return;
    const slot = current(d.from);
    if (!slot || slot.itemId !== d.item.itemId || slot.count !== d.item.count || slot.durability !== d.item.durability) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    if (!hit) return;
    const { location, safe } = inventoryLocationAt(hit);
    if (location) transfer(d.from, location, d.item);
    else if (!safe && 'slot' in d.from) sendInventoryDrop(d.from.slot, d.item.count);
  }

  function activate(location: InventoryLocation) {
    if (split !== null) {
      if ('slot' in location && location.slot !== split && !current(location)) sendInventoryMove(split, location.slot, true);
      setSplit(null);
    } else if (keyboard) {
      const item = current(keyboard);
      if (item) transfer(keyboard, location, item);
      setKeyboard(null);
    } else if (current(location)) setKeyboard(location);
  }

  function cell(location: InventoryLocation, keyLabel?: string) {
    const key = inventoryLocationKey(location);
    const holding = current(location);
    const gear = 'gear' in location ? location.gear : null;
    const name = holding ? t(getItemDef(holding.itemId)?.name ?? holding.itemId) : t('空槽位');
    const prefix = gear ? t(gearLabels[gear]) : '';
    const accessible = holding ? `${name} ×${holding.count}` : name;
    return (
      <button key={key} type="button" data-inv-location={key}
        className={`inventory-slot${ghost?.over === key ? ' is-target' : ''}${(keyLabel && key === String(selectedHotbar)) || (keyboard && inventoryLocationKey(keyboard) === key) || String(split) === key ? ' is-active' : ''}`}
        title={prefix ? `${prefix} · ${accessible}` : accessible} aria-label={prefix ? `${prefix} · ${accessible}` : accessible}
        onPointerDown={e => start(e, location)} onPointerMove={move} onPointerUp={finish}
        onPointerCancel={resetDrag} onLostPointerCapture={resetDrag}
        onClick={e => { if (e.detail === 0 || split !== null) activate(location); }}
        onContextMenu={e => {
          e.preventDefault();
          if ('slot' in location && (holding?.count ?? 0) > 1) setSplit(split === location.slot ? null : location.slot);
          else setSplit(null);
          setKeyboard(null);
        }}
      >
        {keyLabel && <span className="inventory-slot-key">{keyLabel}</span>}
        {holding ? <><ItemBadge itemId={holding.itemId} size={48} />{holding.count > 1 && <span className="inventory-count">{holding.count}</span>}</>
          : gear ? <svg viewBox="0 0 24 24" width="25" height="25" className="inventory-gear-icon" aria-hidden="true"><path d={gearPaths[gear]} /></svg> : null}
      </button>
    );
  }

  return (
    <div className={`inventory-layer${crafting ? ' has-crafting' : ''}${ghost?.outside ? ' is-dropping' : ''}`}>
      <div className="inventory-workspace" role="dialog" aria-modal="true" aria-labelledby="inventory-title">
        <header className="inventory-header" data-inventory-safe>
          <h2 id="inventory-title" className="dx-title">{t('物品栏')}</h2>
          <button type="button" className="inventory-close" aria-label={t('关闭背包')} onClick={onClose}><CloseIcon size={23} /></button>
        </header>
        <div className="inventory-content" data-inventory-safe>
          {crafting && <div className="inventory-craft-dock" data-inventory-safe><CraftingPanel inventory={inventory} onCraft={sendCraftRecipe} /></div>}
          <div className="inventory-layout">
            <section className="inventory-player dx-panel" data-inventory-safe>
              <h3>{username === '本地海员' || !username ? t('本地海员') : username}</h3>
              <div className="inventory-character"><InventoryPortrait dna={avatar} />
                <div className="inventory-equipment" role="group" aria-label={t('装备')}>
                  {EQUIPMENT_SLOTS.map(gear => cell({ gear }))}
                </div>
              </div>
              <div className="inventory-vitals">
                <VitalBar kind="health" value={vitals.health} labeled />
                <VitalBar kind="thirst" value={vitals.thirst} labeled />
                <VitalBar kind="hunger" value={vitals.hunger} labeled />
              </div>
            </section>
            <section className="inventory-items dx-panel" data-inventory-safe>
              <h3 className="dx-label">{t('随身物品')}</h3>
              <div className="inventory-grid" aria-label={t('随身物品')}>
                {Array.from({ length: GAME_CONFIG.INVENTORY_SIZE - GAME_CONFIG.HOTBAR_SIZE }, (_, i) => cell({ slot: i + GAME_CONFIG.HOTBAR_SIZE }))}
              </div>
              <h3 className="dx-label inventory-hand-label">{t('快捷栏')}</h3>
              <div className="inventory-grid" aria-label={t('快捷栏')}>
                {HOTBAR_ACTIONS.map((action, i) => cell({ slot: i }, t(formatKeyCode(keys[action]))))}
              </div>
            </section>
          </div>
        </div>
        <footer className="inventory-footer" data-inventory-safe>
            {split !== null ? <span>{t('选择空格放入一半')}</span> :
              <span>{t('拖到物品栏外丢弃整组')}</span>}
            <DxHints items={[[keys.toggleCrafting, t(crafting ? '关闭合成' : '合成')], ['Escape', t('关闭')]]} />
        </footer>
      </div>
      {ghost && <div className="inventory-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
        <ItemBadge itemId={ghost.item.itemId} size={43} />
        {ghost.item.count > 1 && <strong>×{ghost.item.count}</strong>}
        {ghost.outside && <span>{t('松开丢弃')}</span>}
      </div>}
    </div>
  );
}
