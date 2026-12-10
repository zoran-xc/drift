import { t } from '../i18n/language.js';
import { useState, type DragEvent, type MouseEvent } from 'react';
import {
  GAME_CONFIG,
  HOTBAR_ACTIONS,
  ITEM_REGISTRY,
  formatKeyCode,
  getItemDef,
  type ItemCategory,
} from '@drift/shared';
import {
  sendDebugGiveItem,
  sendInventoryDrop,
  sendInventoryMove,
} from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import { CloseIcon } from './icons.js';
import { ItemBadge } from './ItemBadge.js';

const CATEGORY_LABELS: Record<ItemCategory, string> = {
  resource: '基础材料',
  tool: '生存工具',
  block: '建筑构件',
  consumable: '消耗品',
  debug: '测试道具',
};


interface InventoryModalProps {
  onClose: () => void;
}

export function InventoryModal({ onClose }: InventoryModalProps) {
  const inventory = useAppStore((s) => s.inventory);
  const keyBindings = useSettingsStore((s) => s.settings.keyBindings);

  const [selectedSlot, setSelectedSlot] = useState<number | null>(0);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [splitSource, setSplitSource] = useState<number | null>(null);

  const inspectedSlot = selectedSlot !== null ? inventory[selectedSlot] ?? null : null;
  const inspectedDef = inspectedSlot ? getItemDef(inspectedSlot.itemId) : undefined;

  function handleSlotClick(index: number): void {
    // 若处于右键「拆分一半」待放置态，点击任意空格即拆分
    if (splitSource !== null) {
      if (splitSource !== index) {
        sendInventoryMove(splitSource, index, true);
      }
      setSplitSource(null);
      setSelectedSlot(index);
      return;
    }

    // 双击或两步点击交换/合并：已选中一个有物品的格，点击另一格直接移动
    if (selectedSlot !== null && selectedSlot !== index && inventory[selectedSlot]) {
      sendInventoryMove(selectedSlot, index, false);
      setSelectedSlot(index);
      return;
    }

    setSelectedSlot(index);
  }

  function handleSlotContextMenu(event: MouseEvent<HTMLButtonElement>, index: number): void {
    event.preventDefault();
    const slot = inventory[index];
    if (!slot || slot.count < 2) {
      setSplitSource(null);
      return;
    }
    setSplitSource(splitSource === index ? null : index);
    setSelectedSlot(index);
  }

  function handleDragStart(event: DragEvent<HTMLButtonElement>, index: number): void {
    if (!inventory[index]) {
      event.preventDefault();
      return;
    }
    setDragFrom(index);
    setSplitSource(null);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>, targetIndex: number): void {
    event.preventDefault();
    const raw = event.dataTransfer.getData('text/plain');
    const sourceIndex = dragFrom ?? (raw ? Number(raw) : NaN);
    setDragFrom(null);
    if (!Number.isInteger(sourceIndex) || sourceIndex === targetIndex) {
      return;
    }
    sendInventoryMove(sourceIndex, targetIndex, false);
    setSelectedSlot(targetIndex);
  }

  function renderSlot(index: number, hotbarKeyLabel?: string) {
    const slot = inventory[index] ?? null;
    const def = slot ? getItemDef(slot.itemId) : undefined;
    const isSelected = selectedSlot === index;
    const isSplitSource = splitSource === index;

    return (
      <button
        key={index}
        type="button"
        draggable={Boolean(slot)}
        className={`inv-slot ${isSelected ? 'is-selected' : ''} ${
          isSplitSource ? 'is-splitting' : ''
        }`}
        onClick={() => handleSlotClick(index)}
        onContextMenu={(e) => handleSlotContextMenu(e, index)}
        onDragStart={(e) => handleDragStart(e, index)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => handleDrop(e, index)}
        title={def ? `${t(def.name)} ×${slot?.count ?? 0}` : t("空槽位")}
      >
        {hotbarKeyLabel && <span className="inv-slot-key">{hotbarKeyLabel}</span>}
        {slot ? (
          <>
            <ItemBadge itemId={slot.itemId} size={28} />
            <span className="inv-slot-count">{slot.count}</span>
          </>
        ) : (
          <span className="inv-slot-empty" aria-hidden="true" />
        )}
      </button>
    );
  }

  const backpackIndices = Array.from(
    { length: GAME_CONFIG.INVENTORY_SIZE - GAME_CONFIG.HOTBAR_SIZE },
    (_, i) => i + GAME_CONFIG.HOTBAR_SIZE,
  );

  const testItems = Object.values(ITEM_REGISTRY);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <dialog
        open
        className="game-dialog game-dialog--wide"
        aria-labelledby="inventory-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header">
          <div>
            <h2 id="inventory-modal-title" className="dialog-title">{t("随身背包")}</h2>
            <p className="dialog-subtitle">{t("拖拽或点击两格交换 / 同类堆叠 · 右键点击可拆分一半 · 按")}{' '}
              {t(formatKeyCode(keyBindings.toggleInventory))} {t("或 ESC 关闭")}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭背包")} onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="dialog-body inv-layout">
          <div className="inv-grids">
            <div className="inv-section">
              <div className="inv-section-header">
                <span>{t('背包槽位 ({0})', GAME_CONFIG.INVENTORY_SIZE - GAME_CONFIG.HOTBAR_SIZE)}</span>
                {splitSource !== null && (
                  <span className="inv-split-tip">{t("已选中拆分源格，请点击一个空格放入一半")}</span>
                )}
              </div>
              <div className="inv-grid inv-grid--bag">
                {backpackIndices.map((idx) => renderSlot(idx))}
              </div>
            </div>

            <div className="inv-section">
              <div className="inv-section-header">
                <span>{t('底部快捷栏 (1–{0})', GAME_CONFIG.HOTBAR_SIZE)}</span>
              </div>
              <div className="inv-grid inv-grid--hotbar">
                {HOTBAR_ACTIONS.map((action, idx) =>
                  renderSlot(idx, t(formatKeyCode(keyBindings[action]))),
                )}
              </div>
            </div>

            {/* Step 4 地基占位测试物资发放条 */}
            <div className="inv-test-bar">
              <span className="inv-test-label">{t("测试物资补给")}</span>
              <div className="inv-test-btns">
                {testItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="inv-test-chip"
                    onClick={() => sendDebugGiveItem(item.id, item.maxStack === 1 ? 1 : 5)}
                  >
                    <ItemBadge itemId={item.id} size={16} />
                    <span>
                      +{item.maxStack === 1 ? 1 : 5} {t(item.name)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 右侧物品详情与丢弃操作 */}
          <aside className="inv-inspector">
            {inspectedSlot && inspectedDef ? (
              <>
                <div className="inv-inspector-head">
                  <div className="inv-inspector-icon">
                    <ItemBadge itemId={inspectedSlot.itemId} size={36} />
                  </div>
                  <div>
                    <h3 className="inv-inspector-name">{t(inspectedDef.name)}</h3>
                    <span className="save-tag">{t(CATEGORY_LABELS[inspectedDef.category])}</span>
                  </div>
                </div>
                <p className="inv-inspector-desc">{t(inspectedDef.description)}</p>
                <div className="inv-inspector-stats">
                  <span>{t('数量：{0} / {1}', inspectedSlot.count, inspectedDef.maxStack)}</span>
                  <span>{t('位置：{0}', selectedSlot !== null && selectedSlot < GAME_CONFIG.HOTBAR_SIZE
                      ? t("快捷栏 {0}", selectedSlot + 1)
                      : t("背包 #{0}", (selectedSlot ?? 0) - GAME_CONFIG.HOTBAR_SIZE + 1))}
                  </span>
                </div>
                <div className="inv-inspector-actions">
                  <button
                    type="button"
                    className="game-btn game-btn--ghost game-btn--sm"
                    onClick={() => {
                      if (selectedSlot !== null) sendInventoryDrop(selectedSlot, 1);
                    }}
                  >{t("丢弃 1 个 (")}{t(formatKeyCode(keyBindings.dropItem))})
                  </button>
                  <button
                    type="button"
                    className="game-btn game-btn--ghost game-btn--sm"
                    onClick={() => {
                      if (selectedSlot !== null) {
                        sendInventoryDrop(selectedSlot, inspectedSlot.count);
                      }
                    }}
                  >{t("丢弃整组")}</button>
                </div>
              </>
            ) : (
              <div className="inv-inspector-empty">
                <p>{t("选中任意有物品的槽位查看详情，或从下方补给栏领取占位测试物品。")}</p>
                <p>{t('按 {0} 可将手持物品丢到木筏或海面，瞄准掉落物按 {1} 拾取。',
                  t(formatKeyCode(keyBindings.dropItem)), t(formatKeyCode(keyBindings.interact)))}</p>
              </div>
            )}
          </aside>
        </div>
      </dialog>
    </div>
  );
}
