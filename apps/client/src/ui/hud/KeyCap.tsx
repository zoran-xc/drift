import { t } from '../../i18n/language.js';
import { formatKeyCode } from '@drift/shared';

/**
 * 实体键帽：顶面 + 底部厚度，宽度随文字自适应（单字方形，长键名变胶囊）。
 * 鼠标按键改画 SVG 鼠标并高亮对应按键。
 */
export function KeyCap({ code, size = 'md' }: { code: string; size?: 'sm' | 'md' }) {
  if (code === 'Mouse0' || code === 'Mouse2' || code === 'Mouse1') {
    return <MouseCap button={code} size={size} />;
  }
  const label = t(formatKeyCode(code));
  return (
    <kbd className={`keycap keycap--${size}${label.length > 2 ? ' is-wide' : ''}`}>
      <span>{label}</span>
    </kbd>
  );
}

function MouseCap({ button, size }: { button: string; size: 'sm' | 'md' }) {
  const h = size === 'sm' ? 18 : 22;
  return (
    <kbd className={`keycap-mouse keycap--${size}`} aria-label={t(formatKeyCode(button))}>
      <svg width={h * 0.72} height={h} viewBox="0 0 16 22" aria-hidden="true">
        <rect x="1" y="1" width="14" height="20" rx="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <line x1="8" y1="1.5" x2="8" y2="9" stroke="currentColor" strokeWidth="1.2" />
        <line x1="1.5" y1="9" x2="14.5" y2="9" stroke="currentColor" strokeWidth="1.2" />
        {button === 'Mouse0' && <path d="M8 1.6 A6.4 6.4 0 0 0 1.6 8 V8.4 H7.4 V1.6 Z" fill="var(--hud-accent)" />}
        {button === 'Mouse2' && <path d="M8 1.6 A6.4 6.4 0 0 1 14.4 8 V8.4 H8.6 V1.6 Z" fill="var(--hud-accent)" />}
        {button === 'Mouse1' && <rect x="7" y="3.5" width="2" height="4" rx="1" fill="var(--hud-accent)" />}
      </svg>
    </kbd>
  );
}
