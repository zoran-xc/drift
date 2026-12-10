import { useId } from 'react';

import { t } from '../../i18n/language.js';

export type VitalKind = 'health' | 'thirst' | 'hunger';

const W = 150;
const H = 14;
/** 两端斜切的长六边形轨道 */
const TRACK = `M6 1 H${W - 6} L${W - 1} ${H / 2} L${W - 6} ${H - 1} H6 L1 ${H / 2} Z`;
const TICKS = Array.from({ length: 9 }, (_, i) => 6 + ((W - 12) * (i + 1)) / 10);

const ICONS: Record<VitalKind, string> = {
  // 心
  health: 'M8 13.6 C3.2 10.2 1 7.7 1 5.1 1 3 2.6 1.4 4.6 1.4 6 1.4 7.3 2.2 8 3.4 8.7 2.2 10 1.4 11.4 1.4 13.4 1.4 15 3 15 5.1 15 7.7 12.8 10.2 8 13.6Z',
  // 水滴
  thirst: 'M8 1 C8 1 2.6 7 2.6 10 A5.4 5.4 0 0 0 13.4 10 C13.4 7 8 1 8 1Z',
  // 鱼
  hunger: 'M1.5 7.5 C3.5 4 7 3 10 4.4 L14.5 1.8 13.2 7.5 14.5 13.2 10 10.6 C7 12 3.5 11 1.5 7.5Z',
};

const LABELS: Record<VitalKind, string> = { health: '生命', thirst: '水分', hunger: '饱食' };

/** value 取 0..1；≤ 0.25 进入警示态（图标与填充脉动）。 */
export function VitalBar({ kind, value }: { kind: VitalKind; value: number }) {
  const uid = useId().replace(/:/g, '');
  const v = Math.min(1, Math.max(0, value));
  const low = v <= 0.25;
  const fillW = 1 + (W - 2) * v;

  return (
    <div
      className={`vital vital--${kind}${low ? ' is-low' : ''}`}
      role="meter"
      aria-label={t(LABELS[kind])}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
    >
      <svg className="vital-icon" viewBox="0 0 16 15" aria-hidden="true">
        <path d={ICONS[kind]} />
      </svg>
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
