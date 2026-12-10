import { useState } from 'react';
import { isCrouching, isPositionOverRaft } from '@drift/shared';
import { t } from '../../i18n/language.js';
import { leaveCurrentRoom, sendPlayerLife } from '../../net/room-client.js';
import type { AppState } from '../../stores/app-store.js';

export function getRescuePrompt(s: Pick<AppState, 'players' | 'user' | 'roomConstruct' | 'raftMotion'>): 'carry' | 'return' | 'revive' | null {
  const me = s.players.find(player => player.userId === s.user?.id);
  if (!me || me.life !== 'alive') return null;
  if (s.players.some(player => player.life === 'downed' && player.carriedBy === me.userId)) {
    const ship = s.roomConstruct;
    const moved = ship && s.raftMotion ? { ...ship, origin: { ...ship.origin, x: s.raftMotion.x, z: s.raftMotion.z } } : ship;
    return (me.posture === 'stand' || isCrouching(me.posture)) && isPositionOverRaft(moved, me.x, me.z, 0) ? 'revive' : 'return';
  }
  return s.players.some(player => player.life === 'downed' && !player.carriedBy &&
    Math.hypot(player.x - me.x, player.y - me.y, player.z - me.z) <= 2.2) ? 'carry' : null;
}

export function PlayerLifeHud({ downed, carried }: { downed: boolean; carried: boolean }) {
  const [leaving, setLeaving] = useState(false);
  const [requested, setRequested] = useState(false);
  return (
    <div className="hud-life-state" role="dialog" aria-modal="true" aria-label={t(downed ? '你已倒地' : '你已死亡')}>
      <section className="hud-life-panel">
        <h1>{t(downed ? '你已倒地' : '你已死亡')}</h1>
        <p>{t(downed ? (carried ? '队友正带你回甲板。' : '等待队友救援。') : '你可以在船旗旁复活。')}</p>
        {!downed && <div className="hud-life-actions">
          <button type="button" autoFocus disabled={leaving || requested} onClick={() => {
            setRequested(true); sendPlayerLife('respawn'); window.setTimeout(() => setRequested(false), 1000);
          }}>{t('复活')}</button>
          <button type="button" disabled={leaving} onClick={() => {
            setLeaving(true); void leaveCurrentRoom().finally(() => setLeaving(false));
          }}>{t('主菜单')}</button>
        </div>}
      </section>
    </div>
  );
}
