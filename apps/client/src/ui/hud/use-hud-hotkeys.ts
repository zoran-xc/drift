import { survivalHint } from './survival-target.js';
import { useEffect } from 'react';
import { GAME_CONFIG, HOTBAR_ACTIONS } from '@drift/shared';
import { sendInventoryDrop, sendPickupDrop, sendPlayerLife, sendSelectHotbar, sendSurvivalInteract } from '../../net/room-client.js';
import { useAppStore, type AppState } from '../../stores/app-store.js';
import { useSettingsStore } from '../../stores/settings-store.js';
import { getRescuePrompt } from './PlayerLifeHud.js';
import { getHotbarWheelStep } from './hotbar-wheel.js';
import { createThrowCharge } from './throw-charge.js';
import { useThrowMeter } from './throw-meter-store.js';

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

    let rawThrow = false;
    let reviving: ReturnType<typeof setInterval> | undefined;
    const stopReviving = () => {
      if (reviving === undefined) return;
      clearInterval(reviving);
      reviving = undefined;
      sendPlayerLife('revive_stop');
    };
    const charge = createThrowCharge((throwStartedAt) => useThrowMeter.setState({ throwStartedAt }));
    const selection = (s: AppState) => {
      if (!s.inRoom || s.activeModal !== 'none' || s.chatOpen || s.paused || s.inventoryOpen) return null;
      const player = s.players.find((player) => player.userId === s.user?.id);
      if (player && (player.life !== 'alive' || player.hp <= 0)) return null;
      const slot = s.selectedHotbar;
      const item = s.inventory[slot];
      return item ? { slot, item } : null;
    };
    const unsubscribe = useAppStore.subscribe((s, previous) => {
      if (reviving !== undefined && (!s.pointerLocked || s.paused || s.inventoryOpen || s.chatOpen || getRescuePrompt(s) !== 'hold')) stopReviving();
      if (previous.pointerLocked && !s.pointerLocked) charge.cancel();
      else if (charge.isActive()) charge.update(selection(s));
    });

    const select = (index: number): void => {
      store().setSelectedHotbar(index);
      sendSelectHotbar(index);
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code === 'Escape' || event.metaKey || event.ctrlKey || event.altKey) charge.cancel();
      const s = store();
      const me = s.players.find(player => player.userId === s.user?.id);
      if (import.meta.env.DEV && event.code === 'KeyK' && event.altKey && event.shiftKey && !event.repeat && s.user?.id === 'drift-local-developer') {
        sendPlayerLife('debug_zero_health');
        return;
      }
      if (me && me.life !== 'alive') return;
      if (s.activeModal !== 'none' || s.chatOpen || s.paused || event.metaKey || event.ctrlKey || event.altKey) return;

      if (!event.shiftKey && (event.code === keyBindings.toggleInventory || event.code === 'KeyI')) {
        event.preventDefault();
        if (event.repeat) return;
        const next = !s.inventoryOpen;
        s.setInventoryOpen(next);
        return;
      }
      if (s.inventoryOpen) return;

      if (event.code === 'Enter') {
        event.preventDefault();
        s.setChatOpen(true);
        return;
      }
      if (event.code === keyBindings.interact) {
        const rescue = getRescuePrompt(s);
        if (rescue) {
          event.preventDefault();
          if (rescue === 'hold' && !event.repeat && s.pointerLocked && reviving === undefined) {
            sendPlayerLife('revive_start');
            reviving = setInterval(() => sendPlayerLife('revive_start'), 220);
          } else if (rescue === 'revive' && !event.repeat) sendPlayerLife('rescue');
          return;
        }
        if (event.repeat) return;
        const station = survivalHint(s);
        if (station?.action) {
          event.preventDefault();
          sendSurvivalInteract(station.action, station.key);
          return;
        }
        if (s.focusedDrop) {
          event.preventDefault();
          sendPickupDrop(s.focusedDrop.id);
        }
        return;
      }
      if (event.code === keyBindings.dropItem) {
        if (event.defaultPrevented) return;
        const held = selection(s);
        if (held) {
          event.preventDefault();
          if (!event.repeat && !charge.isActive()) {
            rawThrow = event.shiftKey;
            charge.start(held, performance.now());
          }
        }
        return;
      }
      const idx = HOTBAR_ACTIONS.findIndex((a) => keyBindings[a] === event.code);
      if (idx !== -1 && idx < GAME_CONFIG.HOTBAR_SIZE) select(idx);
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.code === keyBindings.interact) stopReviving();
      if (event.code !== keyBindings.dropItem) return;
      const thrown = charge.release(selection(store()), performance.now());
      if (thrown) sendInventoryDrop(thrown.slot, 1, thrown.level, rawThrow);
    };

    const onWheel = (event: WheelEvent): void => {
      const s = store();
      if (s.players.some(player => player.userId === s.user?.id && player.life !== 'alive')) return;
      if (s.paused || s.inventoryOpen || s.activeModal !== 'none' || s.chatOpen || event.ctrlKey || event.deltaY === 0) return;
      const dir = getHotbarWheelStep(event.deltaY, mac, invertScroll);
      const n = GAME_CONFIG.HOTBAR_SIZE;
      select((s.selectedHotbar + dir + n) % n);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', charge.cancel);
    window.addEventListener('blur', stopReviving);
    document.addEventListener('visibilitychange', charge.cancel);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe();
      charge.cancel();
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', charge.cancel);
      window.removeEventListener('blur', stopReviving);
      stopReviving();
      document.removeEventListener('visibilitychange', charge.cancel);
      window.removeEventListener('wheel', onWheel);
    };
  }, [keyBindings, invertScroll]);
}
