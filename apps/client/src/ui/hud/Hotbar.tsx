import { t } from '../../i18n/language.js';
import { GAME_CONFIG, formatKeyCode, getItemDef, HOTBAR_ACTIONS, type InventorySlot, type KeyBindings } from '@drift/shared';
import { ItemBadge } from '../ItemBadge.js';
import { VitalBar } from './VitalBar.js';
import { useThrowMeter } from './throw-meter-store.js';

interface HotbarProps {
  inventory: readonly (InventorySlot | null)[];
  selected: number;
  keyBindings: KeyBindings;
  onSelect: (index: number) => void;
  /** 生存数值 0..1。 */
  vitals: { health: number; thirst: number; hunger: number; oxygen: number };
}

/** 底部唯一常驻组：手持物名 → 状态条 → 9 格快捷栏，三者共享同一宽度轴线。 */
export function Hotbar({ inventory, selected, keyBindings, onSelect, vitals }: HotbarProps) {
  const throwLevel = useThrowMeter((s) => s.level);
  const held = inventory[selected] ?? null;
  const heldDef = held ? getItemDef(held.itemId) : undefined;

  return (
    <div className="hud-dock">
      {heldDef && (
        // key 变化即重播淡入淡出动画
        <div key={`${selected}:${held?.itemId}`} className="hud-held">
          {t(heldDef.name)}
        </div>
      )}

      <div className="hud-vitals">
        {vitals.oxygen < 1 && <VitalBar kind="oxygen" value={vitals.oxygen} />}
        <VitalBar kind="thirst" value={vitals.thirst} />
        <VitalBar kind="health" value={vitals.health} />
        <VitalBar kind="hunger" value={vitals.hunger} />
      </div>

      <div className="hud-hotbar" role="toolbar" aria-label={t("快捷栏")}>
        {HOTBAR_ACTIONS.slice(0, GAME_CONFIG.HOTBAR_SIZE).map((action, i) => {
          const slot = inventory[i] ?? null;
          const def = slot ? getItemDef(slot.itemId) : undefined;
          const active = i === selected;
          const shortcut = t(formatKeyCode(keyBindings[action]));
          const wear = def?.maxDurability ? `${slot?.durability ?? def.maxDurability}/${def.maxDurability}` : null;
          const label = def ? `${t(def.name)} ×${slot?.count ?? 0}${wear ? ` · ${t('耐久 {0}', wear)}` : ''}` : t("快捷栏 {0}", i + 1);
          return (
            <div key={action} className="hud-slot-cell">
              <button
                type="button"
                tabIndex={-1}
                className={`hud-slot${active ? ' is-active' : ''}${slot ? '' : ' is-empty'}`}
                onClick={() => onSelect(i)}
                aria-pressed={active}
                aria-label={`${label} · ${shortcut}`}
              >
                {slot && <ItemBadge itemId={slot.itemId} size={30} />}
                {active && throwLevel !== null && (
                  <span className="hud-throw-meter" aria-hidden="true">
                    {[1, 2, 3, 4].map((level) => <i key={level} className={level <= throwLevel ? 'is-filled' : undefined} />)}
                  </span>
                )}
                {wear && <span className="hud-slot-count" aria-hidden="true">{wear}</span>}
                {slot && slot.count > 1 && <span className="hud-slot-count">{slot.count}</span>}
              </button>
              <span className={`hud-slot-key${active ? ' is-active' : ''}`} aria-hidden="true">{shortcut}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
