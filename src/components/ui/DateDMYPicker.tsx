'use client';

import React, { useRef } from 'react';
import { Calendar, X } from 'lucide-react';
import { cn, formatDateDMY } from '@/lib/utils';

interface DateDMYPickerProps {
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  allowClear?: boolean;
}

/**
 * Always renders the selected date in DD.MM.YYYY format regardless of OS/browser locale,
 * while delegating picking to the native calendar input (ISO YYYY-MM-DD value).
 */
export function DateDMYPicker({
  value,
  onChange,
  placeholder = 'ДД.ММ.ГГГГ',
  className,
  ariaLabel = 'Выбрать дату',
  allowClear = false,
}: DateDMYPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isoValue = value ? value.slice(0, 10) : '';
  const display = isoValue ? formatDateDMY(isoValue) : '';

  const openPicker = () => {
    const el = inputRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
      } else {
        el.focus();
        el.click();
      }
    } catch {
      el.focus();
    }
  };

  return (
    <div
      onClick={openPicker}
      className={cn(
        'relative inline-flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-canvas px-3 py-2 text-xs text-ink ring-1 ring-hairline transition-colors focus-within:ring-accent',
        className
      )}
    >
      <span
        className={cn(
          'pointer-events-none truncate font-mono tabular-nums',
          display ? 'text-ink' : 'text-muted'
        )}
      >
        {display || placeholder}
      </span>

      <span className="flex shrink-0 items-center gap-1">
        {allowClear && isoValue && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            aria-label="Очистить дату"
            className="relative z-20 flex h-4 w-4 items-center justify-center rounded-full text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <X className="h-3 w-3" />
          </button>
        )}
        <Calendar className="pointer-events-none h-3.5 w-3.5 text-muted" />
      </span>

      <input
        ref={inputRef}
        type="date"
        aria-label={ariaLabel}
        value={isoValue}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
}
