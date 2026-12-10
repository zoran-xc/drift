import { findAimedShipFlag, getCompassHeading, SHIP_COMPASS_ITEM } from '@drift/shared';
import { t } from '../../i18n/language.js';
import { useAppStore, type AppState } from '../../stores/app-store.js';
import { useSettingsStore } from '../../stores/settings-store.js';
import { KeyCap } from './KeyCap.js';
import './compass-hud.css';

function compassView(s: AppState) {
  const item = s.inventory[s.selectedHotbar];
  if (item?.itemId !== SHIP_COMPASS_ITEM || !s.inRoom || !s.pointerLocked ||
      s.paused || s.inventoryOpen || s.chatOpen || s.activeModal !== 'none') return null;
  const pose = s.players.find((player) => player.userId === s.user?.id);
  if (!pose) return null;
  const raft = s.roomConstruct && s.raftMotion
    ? { ...s.roomConstruct, origin: { ...s.roomConstruct.origin, x: s.raftMotion.x, z: s.raftMotion.z } }
    : s.roomConstruct;
  return { item, pose, raft };
}

export function getCompassBindTarget(s: AppState): string | null {
  const view = compassView(s);
  if (!view?.raft || view.item.compassTarget === view.raft.id) return null;
  return findAimedShipFlag([view.raft], view.pose)?.id ?? null;
}

export function CompassHud() {
  // Scalar selectors retain referential stability when other room state changes.
  const target = useAppStore(getCompassBindTarget);
  const heading = useAppStore((s) => {
    const view = compassView(s);
    return view ? getCompassHeading(view.raft, view.item.compassTarget, view.pose) : null;
  });
  const status = useAppStore((s) => {
    const v = compassView(s);
    if (!v) return null;
    return !v.item.compassTarget ? '未绑定旗帜' : v.raft?.id === v.item.compassTarget ? '船旗' : '目标船旗不在当前海域';
  });
  const interact = useSettingsStore((s) => s.settings.keyBindings.interact);
  if (!status) return null;
  return (
    <>
      {target && <div className="hud-prompt" role="status">
        <KeyCap code={interact} /><span className="hud-prompt-verb">{t('绑定船旗')}</span>
      </div>}
      <div className="compass-readout" aria-label={t(status)}>
        <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="20" fill="#0e1a1e" stroke="#d8bb75" strokeWidth="1.25" />
          <path d="M22 5v4m0 26v4M5 22h4m26 0h4" fill="none" stroke="#a9aa9c" strokeWidth="1.4" />
          {heading !== null
            ? <g transform={`rotate(${heading * 180 / Math.PI} 22 22)`}>
                <path d="m22 10 4.2 13-4.2-2-4.2 2z" fill="#fa8877" />
                <path d="m22 34 4.2-13-4.2 2-4.2-2z" fill="#e4ddb9" />
              </g>
            : <circle cx="22" cy="22" r="2.25" fill="#d8bb75" />}
        </svg>
        <span>{t(status)}</span>
      </div>
    </>
  );
}
