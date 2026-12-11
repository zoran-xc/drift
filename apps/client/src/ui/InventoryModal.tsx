import { ItemDurabilityBar } from './hud/DurabilityBar.js';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { EQUIPMENT_SLOTS, GAME_CONFIG, HOTBAR_ACTIONS, formatKeyCode, getItemDef, isWearableItem, type InventorySlot } from '@drift/shared';
import { t } from '../i18n/language.js';
import { sendCraftRecipe, sendInventoryDrop, sendInventoryEquipmentMove, sendInventoryMove } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { DEFAULT_AVATAR_DNA } from '@drift/shared';
import { useAccountCharacterStore } from '../stores/account-character-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import { InventoryPortrait } from './InventoryPortrait.js';
import { CraftingPanel } from './CraftingPanel.js';
import { CloseIcon } from './icons.js';
import { DxHints } from './kit/index.js';
import { DxMenuTabs } from './kit/MenuTabs.js';
import { ItemBadge } from './ItemBadge.js';
import { VitalBar, type VitalKind } from './hud/VitalBar.js';
import { inventoryLocationAt, inventoryLocationKey, type InventoryLocation } from './hud/inventory-transfer.js';
import '../styles/inventory.css';

type InventoryTab = 'character' | 'crafting';

type Drag = { from: InventoryLocation; item: InventorySlot; pointer: number; x: number; y: number; active: boolean };
type Ghost = { item: InventorySlot; x: number; y: number; outside: boolean; over: string | null };
type Vitals = Record<VitalKind, number>;

export function InventoryModal({ onClose, vitals }: { onClose: () => void; vitals: Vitals }) {
  const inventory = useAppStore((s) => s.inventory);
  const equipment = useAppStore((s) => s.equipment);
  const legacySlots = inventory.flatMap((item, slot) => item && slot >= GAME_CONFIG.INVENTORY_SIZE ? [slot] : []);
  const username = useAppStore((s) => s.user?.username);
  const userId = useAppStore((s) => s.user?.id);
  const roomAppearance = useAppStore((s) => s.players.find((p) => p.userId === userId)?.avatarDna);
  const accountAppearance = useAccountCharacterStore((s) => s.userId === userId ? s.saved : null);
  const avatar = roomAppearance ?? accountAppearance ?? DEFAULT_AVATAR_DNA;
  const selectedHotbar = useAppStore((s) => s.selectedHotbar);
  const keys = useSettingsStore((s) => s.settings.keyBindings);

  const drag = useRef<Drag | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [tab, setTab] = useState<InventoryTab>('character');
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

  function eligible(from: InventoryLocation, to: InventoryLocation): boolean {
    if ('slot' in from && 'slot' in to) return from.slot !== to.slot && to.slot < GAME_CONFIG.INVENTORY_SIZE;
    if ('gear' in from && 'slot' in to) {
      const target = current(to);
      return to.slot < GAME_CONFIG.INVENTORY_SIZE && (!target || isWearableItem(target.itemId));
    }
    if ('slot' in from && 'gear' in to) {
      const item = current(from);
      return from.slot < GAME_CONFIG.INVENTORY_SIZE && !!item && isWearableItem(item.itemId);
    }
    return false;
  }

  function transfer(from: InventoryLocation, to: InventoryLocation) {
    if (!eligible(from, to)) return;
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
      over: location && eligible(d.from, location) ? inventoryLocationKey(location) : null });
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
    if (location) transfer(d.from, location);
    else if (!safe && 'slot' in d.from) sendInventoryDrop(d.from.slot, d.item.count, 1, e.shiftKey);
  }

  function activate(location: InventoryLocation) {
    if (split !== null) {
      if ('slot' in location && eligible({ slot: split }, location) && !current(location)) sendInventoryMove(split, location.slot, true);
      setSplit(null);
    } else if (keyboard) {
      const item = current(keyboard);
      if (item) transfer(keyboard, location);
      setKeyboard(null);
    } else if (current(location)) setKeyboard(location);
  }

  function cell(location: InventoryLocation, keyLabel?: string) {
    const key = inventoryLocationKey(location);
    const holding = current(location);
    const name = holding ? t(getItemDef(holding.itemId)?.name ?? holding.itemId) : t('空槽位');
    const slotLabel = 'gear' in location ? t('装备槽 {0}', EQUIPMENT_SLOTS.indexOf(location.gear) + 1) : undefined;
    const itemLabel = holding ? `${name} ×${holding.count}` : name;
    const accessible = slotLabel ? `${slotLabel} · ${itemLabel}` : itemLabel;
    return (
      <button key={key} type="button" data-inv-location={key}
        className={`inventory-slot${ghost?.over === key ? ' is-target' : ''}${(keyLabel && key === String(selectedHotbar)) || (keyboard && inventoryLocationKey(keyboard) === key) || String(split) === key ? ' is-active' : ''}`}
        title={accessible} aria-label={accessible}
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
        {holding ? <><ItemBadge itemId={holding.itemId} size={48} /><ItemDurabilityBar item={holding} />{holding.count > 1 && <span className="inventory-count">{holding.count}</span>}</>
          : null}
      </button>
    );
  }

  return (
    <div className={`inventory-layer${ghost?.outside ? ' is-dropping' : ''}`}>
      <div className="inventory-workspace" role="dialog" aria-modal="true" aria-labelledby="inventory-title">
        <header className="inventory-header" data-inventory-safe>
          <h2 id="inventory-title" className="dx-title">{t('物品栏')}</h2>
          <button type="button" className="inventory-close" aria-label={t('关闭背包')} onClick={onClose}><CloseIcon size={23} /></button>
        </header>
        <div className="inventory-content" data-inventory-safe>
          <div className="inventory-layout">
            <section className="inventory-personal dx-panel" data-inventory-safe>
              <DxMenuTabs<InventoryTab> id="inventory-side" label={t('物品栏分类')} value={tab}
                onChange={next => { setTab(next); setKeyboard(null); setSplit(null); resetDrag(); }}
                tabs={[{ value: 'character', label: t('角色') }, { value: 'crafting', label: t('合成') }]} />
              <div id="inventory-side-panel" className="inventory-side-panel" role="tabpanel" aria-labelledby={`inventory-side-${tab}`}>
                {tab === 'character' ? <div className="inventory-player">
                  <h3>{username === '本地海员' || !username ? t('本地海员') : username}</h3>
                  <div className="inventory-character" role="group" aria-label={t('装备')}>
                    <div className="inventory-equipment">{EQUIPMENT_SLOTS.slice(0, 3).map(gear => cell({ gear }))}</div>
                    <InventoryPortrait dna={avatar} />
                    <div className="inventory-equipment">{EQUIPMENT_SLOTS.slice(3).map(gear => cell({ gear }))}</div>
                  </div>
                  <div className="inventory-vitals">
                    <VitalBar kind="health" value={vitals.health} labeled />
                    <VitalBar kind="thirst" value={vitals.thirst} labeled />
                    <VitalBar kind="hunger" value={vitals.hunger} labeled />
                  </div>
                </div> : <div className="inventory-craft-dock">
                  <CraftingPanel inventory={inventory} onCraft={sendCraftRecipe} embedded />
                </div>}
              </div>
            </section>
            <section className="inventory-items dx-panel" data-inventory-safe>
              <div className="inventory-cargo">
                <h3 className="dx-label">{t('随身物品')}</h3>
                <div className="inventory-grid inventory-grid--bag" aria-label={t('随身物品')}>
                  {Array.from({ length: GAME_CONFIG.INVENTORY_SIZE - GAME_CONFIG.HOTBAR_SIZE }, (_, i) => cell({ slot: i + GAME_CONFIG.HOTBAR_SIZE }))}
                </div>
                <h3 className="dx-label inventory-hand-label">{t('快捷栏')}</h3>
                <div className="inventory-grid inventory-grid--hotbar" aria-label={t('快捷栏')}>
                  {HOTBAR_ACTIONS.map((action, i) => cell({ slot: i }, t(formatKeyCode(keys[action]))))}
                </div>
                {legacySlots.length > 0 && <details className="inventory-legacy">
                  <summary>{t('旧存档待整理物品（{0} 格）', legacySlots.length)}</summary>
                  <div className="inventory-grid">
                    {legacySlots.map(slot => cell({ slot }))}
                  </div>
                </details>}
              </div>
            </section>
          </div>
        </div>
        <footer className="inventory-footer" data-inventory-safe>
            {split !== null ? <span>{t('选择空格放入一半')}</span> :
              <span>{t('拖到物品栏外装箱丢弃；按住 Shift 丢出原物')}</span>}
            <DxHints items={[[keys.toggleInventory, t('关闭背包')], ['Escape', t('关闭')]]} />
        </footer>
      </div>
      {ghost && <div className="inventory-ghost" style={{ left: `calc(${ghost.x}px / var(--gui-scale))`, top: `calc(${ghost.y}px / var(--gui-scale))` }} aria-hidden="true">
        <ItemBadge itemId={ghost.item.itemId} size={52} />
        {ghost.item.count > 1 && <strong>×{ghost.item.count}</strong>}
        {ghost.outside && <span>{t('松开丢弃，Shift 丢出原物')}</span>}
      </div>}
    </div>
  );
}
