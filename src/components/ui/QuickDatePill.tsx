'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { cn, formatDateShortDM, formatDateDMY, todayISO } from '@/lib/utils';
import { DateDMYPicker } from './DateDMYPicker';

function addDaysISO(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function getEndOfWeekISO(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const dow = dt.getDay(); // 0 Sun .. 6 Sat
  const diffToFri = dow <= 5 ? Math.max(2, 5 - dow) : 6;
  return addDaysISO(today, diffToFri);
}

interface QuickDatePillProps {
  value: string;
  onChange: (iso: string) => void;
  className?: string;
}

/**
 * Compact dark/light pill showing "📅 Сегодня" / "Завтра" / "25.11" / "Без даты"
 * without ever clipping text, with a quick popover for presets + specific date picker.
 */
export function QuickDatePill({ value, onChange, className }: QuickDatePillProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);
  const endOfWeek = getEndOfWeekISO(today);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const cleanVal = value ? value.slice(0, 10) : '';
  const currentYear = today.slice(0, 4);

  const pillLabel = !cleanVal
    ? 'Без даты'
    : cleanVal === today
      ? 'Сегодня'
      : cleanVal === tomorrow
        ? 'Завтра'
        : cleanVal.startsWith(currentYear)
          ? formatDateShortDM(cleanVal)
          : formatDateDMY(cleanVal);

  const selectPreset = (iso: string) => {
    haptic(6);
    onChange(iso);
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          haptic(6);
          setOpen((v) => !v);
        }}
        className={cn(
          'inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-subtle px-3 text-xs font-medium text-ink transition-colors hover:bg-surface hover:ring-1 hover:ring-hairline',
          !cleanVal && 'text-muted',
          className
        )}
      >
        <Calendar className="h-3.5 w-3.5 shrink-0 text-accent" />
        <span className="tabular-nums">{pillLabel}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-56 rounded-2xl border border-white/10 bg-[#141416] p-2.5 text-white shadow-2xl">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="font-mono text-[10px] uppercase tracking-wider text-white/45">
              Срок задачи
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-white/40 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>

          <div className="space-y-1">
            {(
              [
                { label: 'Сегодня', sub: formatDateShortDM(today), iso: today },
                { label: 'Завтра', sub: formatDateShortDM(tomorrow), iso: tomorrow },
                { label: 'На неделе', sub: formatDateShortDM(endOfWeek), iso: endOfWeek },
                { label: 'Без даты', sub: '—', iso: '' },
              ] as const
            ).map((opt) => {
              const active = cleanVal === opt.iso;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => selectPreset(opt.iso)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition-colors',
                    active
                      ? 'bg-orange-500/20 font-medium text-orange-300'
                      : 'text-white/80 hover:bg-white/10'
                  )}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] text-white/45 tabular-nums">
                    {opt.sub}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-2 border-t border-white/10 pt-2">
            <DateDMYPicker
              value={cleanVal}
              onChange={(iso) => {
                onChange(iso);
                setOpen(false);
              }}
              placeholder="Выбрать день…"
              ariaLabel="Выбрать конкретную дату"
              className="w-full rounded-xl bg-white/10 px-2.5 py-1.5 text-xs text-white ring-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
