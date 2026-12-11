import { useState } from 'react';
import { isCrouching, isPositionOverRaft } from '@drift/shared';
import { t } from '../../i18n/language.js';
import { leaveCurrentRoom, sendPlayerLife } from '../../net/room-client.js';
import type { AppState } from '../../stores/app-store.js';

export function getRescuePrompt(s: Pick<AppState, 'players' | 'user' | 'roomConstruct' | 'raftMotion'>): 'hold' | 'return' | 'revive' | null {
  const me = s.players.find(player => player.userId === s.user?.id);
  if (!me || me.life !== 'alive') return null;
  if (s.players.some(player => player.life === 'downed' && player.carriedBy === me.userId)) {
    const ship = s.roomConstruct;
    const moved = ship && s.raftMotion ? { ...ship, origin: { ...ship.origin, x: s.raftMotion.x, z: s.raftMotion.z } } : ship;
    return (me.posture === 'stand' || isCrouching(me.posture)) && isPositionOverRaft(moved, me.x, me.z, 0) ? 'revive' : 'return';
  }
  return s.players.some(player => player.life === 'downed' && !player.carriedBy &&
    Math.hypot(player.x - me.x, player.y - me.y, player.z - me.z) <= 2.5) ? 'hold' : null;
}

export function PlayerLifeHud({ downed, carried, seconds, progress }: { downed: boolean; carried: boolean; seconds: number; progress: number }) {
  const [leaving, setLeaving] = useState(false);
  const [requested, setRequested] = useState(false);
  return (
    <div className="hud-life-state" role="dialog" aria-modal="true" aria-label={t(downed ? '你已倒地' : '你已死亡')}>
      <section className="hud-life-panel">
        <h1>{t(downed ? '你已倒地' : '你已死亡')}</h1>
        <p>{t(downed ? (carried ? '队友正带你回甲板。' : '等待队友救援。') : '你可以在船旗旁复活。')}</p>
        {downed && <div className="hud-life-actions">
          <progress value={progress > 0 ? progress : seconds / 60} max={1} aria-label={t(progress > 0 ? '扶起进度' : '救援剩余时间')} />
          <button type="button" onClick={() => sendPlayerLife('give_up')}>{t('放弃等待')}</button>
        </div>}
        {!downed && <div className="hud-life-actions">
          <button type="button" autoFocus disabled={leaving || requested} onClick={() => {
            setRequested(true); sendPlayerLife('respawn'); window.setTimeout(() => setRequested(false), 1000);
          }}>{t('重新醒来')}</button>
          <button type="button" disabled={leaving} onClick={() => {
            setLeaving(true); void leaveCurrentRoom().finally(() => setLeaving(false));
          }}>{t('主菜单')}</button>
        </div>}
      </section>
    </div>
  );
}
