import { useEffect, useId, useRef, type ReactNode } from 'react';
import { t } from '../i18n/language.js';

/** The menu owns the left column; the game canvas remains visible and interactive outside it. */
export function MenuPage({ title, onBack, wide = false, navigation, children, className }: {
  title: string;
  onBack: () => void;
  wide?: boolean;
  navigation?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  const backButton = useRef<HTMLButtonElement>(null);
  const backAction = useRef(onBack);
  useEffect(() => { backAction.current = onBack; }, [onBack]);
  useEffect(() => {
    if (document.activeElement === document.body) backButton.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.code !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      backAction.current();
    };
    // A control may consume Escape first (e.g. recording a key binding).
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);

  return (
    <section className={`dx-stage dx-stage--page${wide ? ' dx-stage--page-wide' : ''}${className ? ' ' + className : ''}`} aria-labelledby={titleId}>
      <header className={`dx-page-header${navigation ? ' dx-page-header--navigation' : ''}`}>
        <div className="dx-page-header-start">
          <span className="dx-page-brand">{t('浮木')}</span>
          <button type="button" className="dx-page-back" ref={backButton} onClick={onBack}>
            <span aria-hidden="true">‹</span> {t('返回')}
          </button>
        </div>
        {navigation}
      </header>
      <div className="dx-page-pane">
        <h2 className="dx-title dx-page-title" id={titleId}>{title}</h2>
        <div className="dx-page-scroll">{children}</div>
      </div>
    </section>
  );
}
