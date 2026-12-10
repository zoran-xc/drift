import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../../i18n/language.js';

export function menuTabKeyIndex(key: string, index: number, count: number): number | null {
  switch (key) {
    case 'ArrowLeft': return (index + count - 1) % count;
    case 'ArrowRight': return (index + 1) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

export function DxMenuTabs<T extends string>({ id, label, value, tabs, onChange }: {
  id: string;
  label: string;
  value: T;
  tabs: readonly { value: T; label: ReactNode }[];
  onChange: (next: T) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = tabs.findIndex((tab) => tab.value === value);

  function activate(index: number) {
    onChange(tabs[index]!.value);
    // The controls remain in the same DOM when the tab content changes.
    refs.current[index]?.focus();
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    const next = menuTabKeyIndex(event.key, index, tabs.length);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    activate(next);
  }

  return (
    <div className="dx-menu-tabs-nav">
      <button type="button" className="dx-menu-tab-step" aria-label={t('上一项')}
        onClick={() => activate((selected + tabs.length - 1) % tabs.length)}>‹</button>
      <div className="dx-menu-tabs" role="tablist" aria-label={label}>
        {tabs.map((tab, index) => (
          <button key={tab.value} id={`${id}-${tab.value}`} ref={(el) => { refs.current[index] = el; }}
            type="button" role="tab" className="dx-menu-tab" aria-selected={index === selected}
            aria-controls={`${id}-panel`} tabIndex={index === selected ? 0 : -1}
            onClick={() => onChange(tab.value)} onKeyDown={(event) => onKeyDown(event, index)}>{tab.label}</button>
        ))}
      </div>
      <button type="button" className="dx-menu-tab-step" aria-label={t('下一项')}
        onClick={() => activate((selected + 1) % tabs.length)}>›</button>
    </div>
  );
}
