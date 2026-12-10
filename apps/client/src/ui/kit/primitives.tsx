import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { KeyCap as KeyCapInner } from '../hud/KeyCap.js';

/** UI 套件：只负责结构与 dx- 类名，不含业务状态。样式见 styles/ui-v2.css。 */

export { KeyCap } from '../hud/KeyCap.js';

export function DxRule() {
  return (
    <div className="dx-rule" aria-hidden="true">
      <i />
    </div>
  );
}

export function DxPanel({
  title,
  eyebrow,
  children,
}: {
  title?: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  return (
    <section className="dx-panel">
      {eyebrow && <div className="dx-label">{eyebrow}</div>}
      {title && <h2 className="dx-title">{title}</h2>}
      {(title || eyebrow) && <DxRule />}
      {children}
    </section>
  );
}

export function DxMenu({ children }: { children: ReactNode }) {
  return <nav className="dx-menu">{children}</nav>;
}

export function DxMenuItem({ active, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return <button type="button" className={`dx-menu-item${active ? ' is-active' : ''}`} {...rest} />;
}

/** items: [按键 code, 说明]，按键 code 与 keyBindings 同格式（如 'KeyE'、'Escape'）。 */
export function DxHints({ items }: { items: readonly [string, string][] }) {
  return (
    <div className="dx-hints">
      {items.map(([code, text]) => (
        <span key={code}>
          <KeyCapInner code={code} size="sm" />
          {text}
        </span>
      ))}
    </div>
  );
}
