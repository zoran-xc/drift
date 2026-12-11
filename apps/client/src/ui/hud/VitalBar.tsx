import { useId } from 'react';

import { t } from '../../i18n/language.js';

export type VitalKind = 'health' | 'thirst' | 'hunger' | 'oxygen';

const W = 150;
const H = 14;
/** 两端斜切的长六边形轨道 */
const TRACK = `M6 1 H${W - 6} L${W - 1} ${H / 2} L${W - 6} ${H - 1} H6 L1 ${H / 2} Z`;
const TICKS = Array.from({ length: 9 }, (_, i) => 6 + ((W - 12) * (i + 1)) / 10);

const ICONS: Record<VitalKind, string> = {
  oxygen: 'M6.5 3.8 A4.8 4.8 0 1 0 6.5 13.4 A4.8 4.8 0 1 0 6.5 3.8Z M12.4 1 A2.2 2.2 0 1 0 12.4 5.4 A2.2 2.2 0 1 0 12.4 1Z',
  // 心
  health: 'M8 13.6 C3.2 10.2 1 7.7 1 5.1 1 3 2.6 1.4 4.6 1.4 6 1.4 7.3 2.2 8 3.4 8.7 2.2 10 1.4 11.4 1.4 13.4 1.4 15 3 15 5.1 15 7.7 12.8 10.2 8 13.6Z',
  // 水滴
  thirst: 'M8 1 C8 1 2.6 7 2.6 10 A5.4 5.4 0 0 0 13.4 10 C13.4 7 8 1 8 1Z',
  // 烤鸡腿：浅色骨柄向左下，饱满的肉端朝右上。
  hunger: 'M5.9 8.9 C4.2 7.1 5.1 4.7 7 3.6 C8.4 2.9 9 1.5 11.1 1.6 C13.1 1.6 14.6 3 14.7 5 C14.9 6.9 13.4 7.8 12.2 9 C10.2 11 8.2 10.9 6.9 9.7Z',
};

const LABELS: Record<VitalKind, string> = { health: '生命', thirst: '水分', hunger: '饱食', oxygen: '氧气' };

/** value 取 0..1；数值进入警戒线后显示红色警示。 */
export function VitalBar({ kind, value, labeled = false }: { kind: VitalKind; value: number; labeled?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const v = Math.min(1, Math.max(0, value));
  const low = kind !== 'oxygen' && v <= (kind === 'health' ? 0.25 : 0.15);
  const warning = (kind === 'thirst' || kind === 'hunger') && v <= .30;
  const fillW = 1 + (W - 2) * v;

  return (
    <div
      className={`vital vital--${kind}${low ? ' is-low' : ''}${warning ? ' is-survival-warning' : ''}`}
      role="meter"
      aria-label={t(LABELS[kind])}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
    >
      <svg className="vital-icon" viewBox="0 0 16 15" aria-hidden="true">
        {kind === 'hunger' && <path fill="#fff1cf" d="M6.7 8 L3.5 10.6 C2.2 9.9 1 10.8 1.3 11.8 C1.4 12.3 1.9 12.8 2.5 12.8 C2.5 13.6 3.2 14.1 4 13.9 C4.8 13.7 5 13 4.9 12.4 L8 9.2 Z" />}
        <path d={ICONS[kind]} />
        {kind === 'oxygen' && <circle cx="5.1" cy="7.1" r="1.1" fill="white" stroke="none" opacity=".8" />}
      </svg>
      {labeled && <span className="vital-label" aria-hidden="true">{t(LABELS[kind])}</span>}
      <svg className="vital-bar" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <clipPath id={`c${uid}`}>
            <path d={TRACK} />
          </clipPath>
          <linearGradient id={`g${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--vital-hi)" />
            <stop offset="1" stopColor="var(--vital-lo)" />
          </linearGradient>
        </defs>
        <path d={TRACK} className="vital-track" />
        <g clipPath={`url(#c${uid})`}>
          <rect className="vital-fill" x="0" y="0" width={fillW} height={H} fill={`url(#g${uid})`} />
          <rect x="0" y="2" width={fillW} height="1.2" className="vital-gloss" />
          {TICKS.map((x) => (
            <line key={x} x1={x} x2={x} y1="3" y2={H - 3} className="vital-tick" />
          ))}
        </g>
        <path d={TRACK} className="vital-edge" />
      </svg>
    </div>
  );
}
