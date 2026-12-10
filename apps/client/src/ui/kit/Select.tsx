import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  lang?: string;
}

interface SelectProps<T extends string> {
  id?: string;
  label?: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
}

type SelectKeyAction =
  | { type: 'highlight' | 'choose'; index: number }
  | { type: 'close'; consume: boolean };

export function selectKeyAction(key: string, active: number | null, selected: number, count: number): SelectKeyAction | null {
  if (count === 0) return null;
  switch (key) {
    case 'Tab': return active === null ? null : { type: 'close', consume: false };
    case 'Escape': return active === null ? null : { type: 'close', consume: true };
    case 'ArrowDown': return { type: 'highlight', index: active === null ? selected : Math.min(active + 1, count - 1) };
    case 'ArrowUp': return { type: 'highlight', index: active === null ? selected : Math.max(active - 1, 0) };
    case 'Home': return { type: 'highlight', index: 0 };
    case 'End': return { type: 'highlight', index: count - 1 };
    case ' ':
    case 'Enter': return active === null ? { type: 'highlight', index: selected } : { type: 'choose', index: active };
    default: return null;
  }
}

export function DxSelect<T extends string>({ id, label, value, options, onChange }: SelectProps<T>) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, maxHeight: 0 });
  const selected = Math.max(0, options.findIndex((option) => option.value === value));
  const expanded = active !== null;

  useLayoutEffect(() => {
    if (!expanded) return;
    function placeList() {
      const button = trigger.current;
      if (!button) return;
      const bounds = button.getBoundingClientRect();
      const clipping = button.closest('.dx-page-scroll')?.getBoundingClientRect();
      if (clipping && (bounds.bottom <= clipping.top || bounds.top >= clipping.bottom)) {
        setActive(null);
        return;
      }
      const gap = 6;
      const below = window.innerHeight - bounds.bottom - 2 * gap;
      const above = bounds.top - 2 * gap;
      const height = Math.min(options.length * 36 + 8, 220);
      const useAbove = below < height && above > below;
      const maxHeight = Math.min(height, Math.max(32, useAbove ? above : below));
      const width = Math.min(Math.max(bounds.width, 144), window.innerWidth - 2 * gap);
      setPosition({
        left: Math.max(gap, Math.min(bounds.left, window.innerWidth - width - gap)),
        top: useAbove ? bounds.top - maxHeight - gap : bounds.bottom + gap,
        width,
        maxHeight,
      });
    }
    function onScroll(event: Event) {
      if (event.target instanceof Node && list.current?.contains(event.target)) return;
      placeList();
    }
    placeList();
    window.addEventListener('resize', placeList);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', placeList);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [expanded, options.length]);

  useEffect(() => {
    if (!expanded) return;
    function closeOutside(event: PointerEvent) {
      if (!(event.target instanceof Node) || trigger.current?.contains(event.target) || list.current?.contains(event.target)) return;
      setActive(null);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [expanded]);

  useEffect(() => {
    if (active !== null) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function choose(index: number) {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
    setActive(null);
    trigger.current?.focus();
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const action = selectKeyAction(event.key, active, selected, options.length);
    if (!action) return;
    if (action.type === 'close') {
      setActive(null);
      if (!action.consume) return;
    } else if (action.type === 'choose') choose(action.index);
    else setActive(action.index);
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <>
      <button ref={trigger} id={id} type="button" role="combobox" className="dx-select-trigger" disabled={options.length === 0}
        aria-label={label} aria-haspopup="listbox" aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
        aria-activedescendant={active === null ? undefined : `${listId}-${active}`}
        onClick={() => setActive(expanded ? null : selected)} onBlur={() => setActive(null)} onKeyDown={handleKey}>
        <span lang={options[selected]?.lang}>{options[selected]?.label}</span>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="m3 5 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {active !== null && createPortal(
        <ul ref={list} id={listId} role="listbox" aria-label={label} className="dx-select-list" style={position}
          onMouseDown={(event) => event.preventDefault()}>
          {options.map((option, index) => (
            <li key={option.value} id={`${listId}-${index}`} role="option" aria-selected={index === selected}
              className={index === active ? 'is-highlighted' : undefined} onMouseMove={() => setActive(index)}
              lang={option.lang} onClick={() => choose(index)}>
              <span>{option.label}</span>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}
