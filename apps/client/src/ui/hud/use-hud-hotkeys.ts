import { useEffect } from 'react';
import { GAME_CONFIG, HOTBAR_ACTIONS } from '@drift/shared';
import { sendInventoryDrop, sendPickupDrop, sendRaftBuild, sendSelectHotbar } from '../../net/room-client.js';
import { useAppStore } from '../../stores/app-store.js';
import { useSettingsStore } from '../../stores/settings-store.js';
import { getHudRaftBuildTarget } from './raft-build-target.js';
import { getHotbarWheelStep } from './hotbar-wheel.js';

/**
 * HUD 全局热键：背包 / 聊天 / 拾取 / 丢弃 / 快捷栏数字键与滚轮。
 * 层级优先级：设置等弹窗 > 聊天输入 > 暂停 > 背包 > 游玩。
 */
export function useHudHotkeys(): void {
  const keyBindings = useSettingsStore((s) => s.settings.keyBindings);
  const invertScroll = useSettingsStore((s) => s.settings.controls.invertHotbarScroll);

  useEffect(() => {
    const store = useAppStore.getState;
    const mac = /^Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2;

    const select = (index: number): void => {
      store().setSelectedHotbar(index);
      sendSelectHotbar(index);
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      const s = store();
      if (s.activeModal !== 'none' || s.chatOpen || s.paused || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.code === keyBindings.toggleCrafting) {
        event.preventDefault();
        if (event.repeat) return;
        if (document.pointerLockElement) document.exitPointerLock();
        s.setCraftingOpen(!s.craftingOpen);
        return;
      }

      if (!event.shiftKey && (event.code === keyBindings.toggleInventory || event.code === 'KeyI')) {
        event.preventDefault();
        if (event.repeat) return;
        const next = !s.inventoryOpen;
        if (next && document.pointerLockElement) document.exitPointerLock();
        s.setInventoryOpen(next);
        return;
      }
      if (s.inventoryOpen) return;

      if (event.code === 'Enter') {
        event.preventDefault();
        if (document.pointerLockElement) document.exitPointerLock();
        s.setChatOpen(true);
        return;
      }
      if (event.code === keyBindings.interact) {
        if (s.focusedDrop) {
          event.preventDefault();
          sendPickupDrop(s.focusedDrop.id);
        } else if (s.pointerLocked && !event.repeat) {
          const build = getHudRaftBuildTarget(s);
          if (build?.ready) {
            event.preventDefault();
            sendRaftBuild(build.target);
          }
        }
        return;
      }
      if (event.code === keyBindings.dropItem) {
        if (s.inventory[s.selectedHotbar]) {
          event.preventDefault();
          sendInventoryDrop(s.selectedHotbar, 1);
        }
        return;
      }
      const idx = HOTBAR_ACTIONS.findIndex((a) => keyBindings[a] === event.code);
      if (idx !== -1 && idx < GAME_CONFIG.HOTBAR_SIZE) select(idx);
    };

    const onWheel = (event: WheelEvent): void => {
      const s = store();
      if (s.paused || s.inventoryOpen || s.activeModal !== 'none' || s.chatOpen || event.ctrlKey || event.deltaY === 0) return;
      const dir = getHotbarWheelStep(event.deltaY, mac, invertScroll);
      const n = GAME_CONFIG.HOTBAR_SIZE;
      select((s.selectedHotbar + dir + n) % n);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, [keyBindings, invertScroll]);
}
