import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useI18n } from '../i18n';

export interface SelectOption {
  value: string;
  label: string;
  badge?: string;
  dot?: 'live' | 'idle';
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  ariaLabel?: string;
  fullWidth?: boolean;
  align?: 'left' | 'right';
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  options,
  onChange,
  placeholder,
  searchable = true,
  ariaLabel,
  fullWidth = false,
  align = 'left'
}) => {
  const { t } = useI18n();
  const resolvedPlaceholder = placeholder ?? t('select.placeholder');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    minWidth: number;
    maxWidth: number;
    maxHeight: number;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(() => options.find((o) => o.value === value) || null, [options, value]);

  const showSearch = searchable && options.length > 6;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q) || (o.badge && o.badge.toLowerCase().includes(q)));
  }, [options, query]);

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    const availH = Math.max(140, Math.min(300, openUp ? spaceAbove : spaceBelow));

    const maxWidth = Math.min(Math.max(rect.width, 380), vw - 16);
    const minWidth = Math.min(maxWidth, Math.max(rect.width, 200));
    let left = align === 'right' ? rect.right - minWidth : rect.left;
    if (left + minWidth > vw - 8) left = vw - minWidth - 8;
    if (left < 8) left = 8;

    setCoords({
      ...(openUp ? { bottom: vh - rect.top + gap } : { top: rect.bottom + gap }),
      left,
      minWidth,
      maxWidth,
      maxHeight: availH
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, align]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.clearTimeout(t);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={`cselect ${open ? 'is-open' : ''}`}
      style={{ width: fullWidth ? '100%' : undefined }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="cselect-trigger"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="cselect-value">
          {selected?.dot === 'live' && <span className="live-dot" style={{ flexShrink: 0 }} />}
          <span className="cselect-text">{selected ? selected.label : resolvedPlaceholder}</span>
          {selected?.badge && <span className="cselect-badge">{selected.badge}</span>}
        </span>
        <ChevronDown size={14} className="cselect-arrow" />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            className="cselect-popover"
            role="listbox"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.minWidth,
              minWidth: coords.minWidth,
              maxWidth: coords.maxWidth
            }}
          >
            {showSearch && (
              <div className="cselect-search-wrap">
                <Search size={12} className="faint" />
                <input
                  ref={inputRef}
                  type="text"
                  className="cselect-search"
                  placeholder={t('select.search')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}

            <div className="cselect-list" style={{ maxHeight: Math.max(100, coords.maxHeight - (showSearch ? 48 : 12)) }}>
              {filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`cselect-option ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    <span className="cselect-opt-main">
                      {opt.dot === 'live' && <span className="live-dot" style={{ flexShrink: 0 }} />}
                      <span className="cselect-opt-label" title={opt.label}>
                        {opt.label}
                      </span>
                      {opt.badge && <span className="cselect-badge">{opt.badge}</span>}
                    </span>
                    {isSelected && <Check size={13} color="var(--accent)" style={{ flexShrink: 0 }} />}
                  </button>
                );
              })}
              {!filtered.length && <div className="cselect-empty">{t('select.empty')}</div>}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
