'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useId,
  type ComponentProps,
  type KeyboardEvent,
} from 'react';
import { Check, Search } from 'lucide-react';
import { normalizeSearch, latinDigits } from '@zfr/shared';

const match = (s: string) => normalizeSearch(latinDigits(s)).toLowerCase();
type Entry = { index: number; value: string; label: string; selected: boolean; disabled: boolean };
// Keep one native form control for browser autofill, RHF and non-JS fallback.
// The popover stays inside its owning dialog, above every scroll container.
export function Choice({ children, ...props }: ComponentProps<'select'>) {
  const id = useId(),
    anchor = useRef<HTMLSelectElement | null>(null),
    popup = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState<Entry[]>([]),
    [query, setQuery] = useState(''),
    [cursor, setCursor] = useState(-1);
  const open = entries.length > 0;
  const options = entries.filter((item) => match(item.label).includes(match(query)));
  const enabled = options.filter((item) => !item.disabled);
  const active = enabled.find((item) => item.index === cursor) ?? enabled[0];
  function close() {
    setEntries([]);
    setQuery('');
  }
  function show(el: HTMLSelectElement) {
    anchor.current = el;
    el.focus({ preventScroll: true });
    setEntries(
      Array.from(el.options, (o) => ({
        index: o.index,
        value: o.value,
        label: o.label,
        selected: o.selected,
        disabled: o.disabled,
      })),
    );
    setCursor(el.selectedIndex);
  }
  function pick(item: Entry) {
    const el = anchor.current;
    if (!el || item.disabled || el.disabled) return;
    // A filtered or asynchronously refreshed list may have replaced this option.
    const option = el.options[item.index];
    if (
      option &&
      option.value === item.value &&
      !option.disabled &&
      el.selectedIndex !== item.index
    ) {
      el.selectedIndex = item.index;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    close();
    el.focus({ preventScroll: true });
  }
  function navigate(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      anchor.current?.focus({ preventScroll: true });
      return;
    }
    if (e.key === 'Tab') {
      close();
      return;
    }
    if (e.key === 'Enter' || (e.key === ' ' && e.target !== search.current)) {
      e.preventDefault();
      if (active) pick(active);
      return;
    }
    const i = enabled.findIndex((o) => o.index === active?.index);
    const position = (
      {
        ArrowDown: i + 1,
        ArrowUp: i - 1,
        PageDown: i + 7,
        PageUp: i - 7,
        Home: 0,
        End: enabled.length - 1,
      } as Record<string, number>
    )[e.key];
    if (position !== undefined) {
      e.preventDefault();
      const next = enabled[Math.min(enabled.length - 1, Math.max(0, position))];
      if (next) setCursor(next.index);
      return;
    }
    if (e.target !== search.current && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (search.current) {
        search.current.focus();
        setQuery(e.key);
      } else {
        const next = enabled.find((o) => match(o.label).startsWith(match(e.key)));
        if (next) setCursor(next.index);
      }
    }
  }
  useLayoutEffect(() => {
    const el = anchor.current,
      menu = popup.current;
    if (!open || !el || !menu) return;
    menu.showPopover();
    function place() {
      if (!el || !menu) return;
      const box = el.getBoundingClientRect(),
        screen = window.visualViewport;
      const top = screen?.offsetTop ?? 0,
        bottom = top + (screen?.height ?? window.innerHeight);
      const maxWidth = document.documentElement.clientWidth - 24;
      const width = Math.min(maxWidth, Math.max(box.width, el.closest('.rdp-root') ? 176 : 238));
      const above = box.top - top - 14,
        below = bottom - box.bottom - 14;
      const up = below < Math.min(300, menu.scrollHeight + 12) && above > below;
      const height = Math.min(340, Math.max(118, up ? above : below));
      Object.assign(menu.style, {
        width: width + 'px',
        maxHeight: height + 'px',
        left: Math.max(12, Math.min(box.right - width, maxWidth + 12 - width)) + 'px',
        top: up ? 'auto' : box.bottom + 6 + 'px',
        bottom: up ? window.innerHeight - box.top + 6 + 'px' : 'auto',
      });
    }
    place();
    const outside = (e: Event) => {
      if (e.target instanceof Node && e.target !== el && !menu.contains(e.target)) close();
    };
    const scroll = (e: Event) => {
      if (e.target instanceof Node && menu.contains(e.target)) return;
      place();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
    };
  }, [open]);
  const activeId = active ? id + '-' + active.index : undefined;
  useEffect(() => {
    if (!open || !activeId) return;
    const row = document.getElementById(activeId),
      list = row?.parentElement;
    if (row && list) list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
  }, [open, activeId, query]);

  return (
    <>
      <select
        {...props}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? activeId : undefined}
        onPointerDown={(e) => {
          if (e.button !== 0 || typeof HTMLElement.prototype.showPopover !== 'function') return;
          e.preventDefault();
          if (open) close();
          else show(e.currentTarget);
        }}
        onMouseDown={(e) => {
          if (typeof HTMLElement.prototype.showPopover === 'function') e.preventDefault();
        }}
        onKeyDown={(e) => {
          if (typeof HTMLElement.prototype.showPopover !== 'function') return;
          if (open) {
            navigate(e);
            return;
          }
          if ([' ', 'Enter', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) {
            e.preventDefault();
            show(e.currentTarget);
          }
        }}
      >
        {children}
      </select>
      {open && (
        <div className="choice-menu" ref={popup} popover="manual" dir="rtl" onKeyDown={navigate}>
          {entries.length > 9 && (
            <label className="choice-search">
              <Search size={16} />
              <input
                ref={search}
                type="search"
                autoComplete="off"
                maxLength={70}
                value={query}
                aria-label="جستجو در گزینه‌ها"
                placeholder="جستجو در گزینه‌ها"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCursor(-1);
                }}
              />
            </label>
          )}
          <div
            className="choice-options"
            role="listbox"
            id={id}
            aria-label={props['aria-label'] ?? 'گزینه‌ها'}
          >
            {options.map((o) => (
              <div
                role="option"
                key={o.index}
                id={id + '-' + o.index}
                aria-selected={o.selected}
                aria-disabled={o.disabled}
                data-active={active?.index === o.index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
              >
                <span>{o.label}</span>
                <Check size={16} />
              </div>
            ))}
            {!options.length && (
              <p className="muted" role="status">
                گزینه‌ای پیدا نشد.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
