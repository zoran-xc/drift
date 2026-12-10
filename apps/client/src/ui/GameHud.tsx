import { t } from '../i18n/language.js';
import { getItemDef } from '@drift/shared';
import { sendSelectHotbar } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import { InventoryModal } from './InventoryModal.js';
import { PauseMenu } from './PauseMenu.js';
import { ChatFeed } from './hud/ChatFeed.js';
import { Hotbar } from './hud/Hotbar.js';
import { KeyCap } from './hud/KeyCap.js';
import { useShallow } from 'zustand/react/shallow';
import { getHudRaftBuildTarget } from './hud/raft-build-target.js';
import { useHudHotkeys } from './hud/use-hud-hotkeys.js';

/** 生存系统接入前的占位数值（0..1） */
const PLACEHOLDER_VITALS = { health: 1, thirst: 0.88, hunger: 0.92 } as const;

/**
 * 减法 HUD：常驻只有「状态条 + 快捷栏」；
 * 准星提示、聊天、锁定提示都按需出现，房间信息收进暂停菜单。
 */
export function GameHud() {
  const paused = useAppStore((s) => s.paused);
  const inventoryOpen = useAppStore((s) => s.inventoryOpen);
  const activeModal = useAppStore((s) => s.activeModal);
  const pointerLocked = useAppStore((s) => s.pointerLocked);
  const chatOpen = useAppStore((s) => s.chatOpen);
  const chatMessages = useAppStore((s) => s.chatMessages);
  const inventory = useAppStore((s) => s.inventory);
  const selectedHotbar = useAppStore((s) => s.selectedHotbar);
  const focusedDrop = useAppStore((s) => s.focusedDrop);
  const setSelectedHotbar = useAppStore((s) => s.setSelectedHotbar);
  const setChatOpen = useAppStore((s) => s.setChatOpen);
  const setInventoryOpen = useAppStore((s) => s.setInventoryOpen);
  const craftingOpen = useAppStore((s) => s.craftingOpen);
  const hitPoints = useAppStore((s) => {
    const id = s.user?.id;
    return id ? s.activeSnapshot?.players[id]?.hp ?? 100 : 100;
  });
  const vitals = { ...PLACEHOLDER_VITALS, health: hitPoints / 100 };
  const keyBindings = useSettingsStore((s) => s.settings.keyBindings);

  useHudHotkeys();

  const playing = !paused && !inventoryOpen && activeModal === 'none';
  const build = useAppStore(useShallow((s) => {
    if (!s.pointerLocked || s.focusedDrop) return null;
    const b = getHudRaftBuildTarget(s);
    return b && { label: b.label, cost: b.cost, ready: b.ready, kind: b.target.kind };
  }));
  const dropDef = focusedDrop ? getItemDef(focusedDrop.itemId) : undefined;

  function selectSlot(index: number): void {
    setSelectedHotbar(index);
    sendSelectHotbar(index);
  }

  return (
    <div className={`hud${playing ? '' : ' is-dimmed'}`}>
      <div className="hud-vignette" aria-hidden="true" />

      {playing && <div className={`hud-reticle${dropDef ? ' is-focus' : ''}`} aria-hidden="true" />}

      {playing && focusedDrop && dropDef && (
        <div className="hud-prompt" role="status">
          <KeyCap code={keyBindings.interact} />
          <span className="hud-prompt-verb">{t("拾取")}</span>
          <span className="hud-prompt-name">{t(dropDef.name)}</span>
          {focusedDrop.count > 1 && <span className="hud-prompt-count">×{focusedDrop.count}</span>}
        </div>
      )}

      {playing && !chatOpen && build && (
        <div className="hud-prompt" role="status">
          {build.ready && <KeyCap code={keyBindings.interact} />}
          <span className="hud-prompt-verb">{build.ready ? t(build.label) : t("材料不足")}</span>
          <span className="hud-prompt-name">{t(build.kind === 'deck' ? '木板' : '塑料')}</span>
          <span className="hud-prompt-count">×{build.cost}</span>
        </div>
      )}

      {playing && !chatOpen && !pointerLocked && (
        <div className="hud-resume-hint">
          <KeyCap code="Mouse0" />
          <span>{t("点击画面继续")}</span>
        </div>
      )}

      <ChatFeed messages={chatMessages} open={chatOpen} onClose={() => setChatOpen(false)} />

      {!inventoryOpen && <Hotbar
        inventory={inventory}
        selected={selectedHotbar}
        keyBindings={keyBindings}
        onSelect={selectSlot}
        vitals={vitals}
      />}

      {inventoryOpen && activeModal === 'none' && !paused && (
        <InventoryModal crafting={craftingOpen} vitals={vitals} onClose={() => setInventoryOpen(false)} />
      )}
      {paused && activeModal === 'none' && <PauseMenu />}
    </div>
  );
}
