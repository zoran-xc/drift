import { useEffect } from 'react';
import { PLASTIC_HOOK_ID } from '@drift/shared';
import { sendPlasticHook } from '../../net/room-client.js';
import { useAppStore, type AppState } from '../../stores/app-store.js';
import { t } from '../../i18n/language.js';
import { KeyCap } from './KeyCap.js';
import { useThrowMeter } from './throw-meter-store.js';

const me = (s: AppState) => s.players.find(p => p.userId === s.user?.id);
const holdsHook = (s: AppState) => s.inventory[s.selectedHotbar]?.itemId === PLASTIC_HOOK_ID;
const canUse = (s: AppState) => s.inRoom && s.pointerLocked && !s.inventoryOpen && !s.chatOpen
  && !s.paused && !s.roomRecovery && s.activeModal === 'none' && holdsHook(s)
  && me(s)?.life === 'alive' && me(s)?.posture !== 'swim';

export function PlasticHookHud() {
  const visible = useAppStore(canUse);
  const phase = useAppStore(s => me(s)?.hookPhase);
  useEffect(() => {
    let held: 'charge' | 'reel' | undefined;
    let since = 0;
    let frame = 0;
    const tick = (time: number) => {
      if (held !== 'charge') return;
      const level = Math.min(4, 1 + Math.floor((time - since) / 275)) as 1 | 2 | 3 | 4;
      if (useThrowMeter.getState().level !== level) useThrowMeter.setState({ level });
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (held === 'reel') sendPlasticHook({ kind: 'reel', active: false });
      if (held === 'charge') useThrowMeter.setState({ level: null });
      cancelAnimationFrame(frame);
      held = undefined;
    };
    const down = (event: MouseEvent) => {
      const state = useAppStore.getState();
      if (!canUse(state) || (event.button !== 0 && event.button !== 2)) return;
      event.preventDefault();
      const active = Boolean(me(state)?.hookPhase);
      if (event.button === 2) {
        stop();
        if (active) sendPlasticHook({ kind: 'cancel' });
        return;
      }
      if (held) return;
      if (active) {
        held = 'reel';
        sendPlasticHook({ kind: 'reel', active: true });
      } else {
        held = 'charge';
        since = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const up = (event: MouseEvent) => {
      if (event.button !== 0 || !held) return;
      const shouldCast = held === 'charge' && canUse(useAppStore.getState());
      const charge = Math.min(1, (performance.now() - since) / 1100);
      stop();
      if (shouldCast) sendPlasticHook({ kind: 'cast', charge });
    };
    const context = (event: MouseEvent) => {
      if (canUse(useAppStore.getState())) event.preventDefault();
    };
    const unsubscribe = useAppStore.subscribe(state => {
      if (!canUse(state) || (held === 'reel' && !me(state)?.hookPhase)) stop();
    });
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mouseup', up, true);
    window.addEventListener('contextmenu', context, true);
    window.addEventListener('blur', stop);
    return () => {
      unsubscribe();
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('mouseup', up, true);
      window.removeEventListener('contextmenu', context, true);
      window.removeEventListener('blur', stop);
      stop();
    };
  }, []);

  if (!visible) return null;
  return <div className="hud-prompt" aria-label={t('塑料钩')}>
    <KeyCap code="Mouse0" /><span>{t(phase ? '按住收线' : '按住蓄力，松开抛钩')}</span>
    {phase && <><KeyCap code="Mouse2" /><span>{t('收回空钩')}</span></>}
  </div>;
}
