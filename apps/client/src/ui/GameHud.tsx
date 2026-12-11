import { useShallow } from 'zustand/react/shallow';
import { survivalHint, SURVIVAL_PROMPT } from './hud/survival-target.js';
import { useEffect } from 'react';
import { t } from '../i18n/language.js';
import { CUP, getItemDef } from '@drift/shared';
import { sendEatHeldItem, sendSelectHotbar } from '../net/room-client.js';
import { useAppStore, type AppState } from '../stores/app-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import { ItemBadge } from './ItemBadge.js';
import { InventoryModal } from './InventoryModal.js';
import { PauseMenu } from './PauseMenu.js';
import { ChatFeed } from './hud/ChatFeed.js';
import { Hotbar } from './hud/Hotbar.js';
import { AimReticle } from './hud/AimReticle.js';
import { KeyCap } from './hud/KeyCap.js';
import { PlasticHookHud } from './hud/PlasticHookHud.js';
import { RaftBuildHud } from './hud/RaftBuildHud.js';
import { PlayerLifeHud, getRescuePrompt } from './hud/PlayerLifeHud.js';
import { useHudHotkeys } from './hud/use-hud-hotkeys.js';

function edibleHeldItem(s: AppState): string | undefined {
  if (!s.inRoom || !s.pointerLocked || s.paused || s.roomRecovery || s.inventoryOpen || s.chatOpen || s.activeModal !== 'none') return;
  const player = s.players.find(p => p.userId === s.user?.id);
  const item = s.inventory[s.selectedHotbar]?.itemId;
  if (!item || player?.life !== 'alive') return;
  const def = getItemDef(item);
  if (def?.hungerRestore && player.hunger < 100 || (def?.thirstRestore ?? 0) > 0 && player.thirst < 100 ||
      item === CUP.salt) return item;
}

/**
 * 减法 HUD：常驻只有「状态条 + 快捷栏」；
 * 快捷栏上方并排显示当前操作，准星只用于瞄准和蓄力。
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
  const player = useAppStore((s) => s.players.find(item => item.userId === s.user?.id));
  const rescue = useAppStore(getRescuePrompt);
  const rescueProgress = useAppStore(s => Math.max(0, ...s.players.map(p => p.reviveProgress ?? 0)));
  const vitals = {
    health: (player?.hp ?? 100) / 100,
    thirst: (player?.thirst ?? 100) / 100,
    hunger: (player?.hunger ?? 100) / 100,
    oxygen: (player?.oxygen ?? 100) / 100,
  };
  const keyBindings = useSettingsStore((s) => s.settings.keyBindings);

  const food = useAppStore(edibleHeldItem);
  const station = useAppStore(useShallow(survivalHint));
  useHudHotkeys();

  useEffect(() => {
    function eat(event: MouseEvent) {
      if (event.button !== 0) return;
      const item = edibleHeldItem(useAppStore.getState());
      if (!item) return;
      event.preventDefault();
      sendEatHeldItem(item);
    }
    window.addEventListener('mousedown', eat, true);
    return () => window.removeEventListener('mousedown', eat, true);
  }, []);

  if (player && player.life !== 'alive') {
    return <PlayerLifeHud downed={player.life === 'downed'} carried={!!player.carriedBy} seconds={player.downedSeconds ?? 0} progress={player.reviveProgress ?? 0} />;
  }

  const playing = !paused && !inventoryOpen && activeModal === 'none';
  const focusedItem = focusedDrop && !focusedDrop.salvageName ? getItemDef(focusedDrop.itemId) : undefined;
  const focusedTitle = focusedDrop?.salvageName ?? focusedItem?.name;

  function selectSlot(index: number): void {
    setSelectedHotbar(index);
    sendSelectHotbar(index);
  }

  return (
    <div className={`hud${playing ? '' : ' is-dimmed'}${Math.min(vitals.thirst,vitals.hunger) <= .15 ? ' is-survival-weakened' : ''}`}>
      <div className="hud-vignette" aria-hidden="true" />

      {playing && pointerLocked && !chatOpen && <AimReticle />}
      <ChatFeed messages={chatMessages} open={chatOpen} onClose={() => setChatOpen(false)} />

      {!inventoryOpen && <Hotbar
        inventory={inventory}
        selected={selectedHotbar}
        keyBindings={keyBindings}
        onSelect={selectSlot}
        vitals={vitals}
        prompts={<>
          {playing && pointerLocked && !chatOpen && rescue && (
            <div className="hud-prompt" role="status"><span>
              {rescue !== 'return' && <KeyCap code={keyBindings.interact} />}
              {t(rescue === 'hold' ? '按住扶起队友' : rescue === 'revive' ? '救起队友' : '把队友带回甲板')}
              {rescue === 'hold' && <progress max={1} value={rescueProgress} aria-label={t('扶起进度')} />}
            </span></div>
          )}

          {playing && pointerLocked && !chatOpen && !rescue && !station?.action && focusedDrop && focusedTitle && (
            <div className="hud-prompt hud-pickup-preview" role="status"><span>
              <KeyCap code={keyBindings.interact} />
              {focusedItem && <ItemBadge itemId={focusedItem.id} size={34} />}
              <span className="hud-prompt-name">{t(focusedTitle)}</span>
              {focusedItem && focusedDrop.count > 1 && <span className="hud-prompt-count">×{focusedDrop.count}</span>}
            </span></div>
          )}

          {station && !rescue && <div className="hud-prompt" role="status"><span>
            {station.action && <KeyCap code={keyBindings.interact} />}
            {t(station.action ? SURVIVAL_PROMPT[station.action] : station.status ?? '')}
          </span></div>}
          {food && !rescue && !focusedTitle && (
            <div className="hud-prompt"><span><KeyCap code="Mouse0" />{t(food === CUP.fresh ? '饮用淡水' : food === CUP.salt ? '饮用海水会更渴' : '食用')}</span></div>
          )}

          <RaftBuildHud />
          <PlasticHookHud />

          {playing && !chatOpen && !pointerLocked && (
            <div className="hud-prompt"><span><KeyCap code="Mouse0" />{t('点击画面继续')}</span></div>
          )}
        </>}
      />}

      {inventoryOpen && activeModal === 'none' && !paused && (
        <InventoryModal vitals={vitals} onClose={() => setInventoryOpen(false)} />
      )}
      {paused && activeModal === 'none' && <PauseMenu />}
    </div>
  );
}
