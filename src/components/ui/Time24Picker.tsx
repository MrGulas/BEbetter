'use client';

import React from 'react';
import { haptic } from '@/lib/haptics';
import { cn } from '@/lib/utils';

interface Time24PickerProps {
  value: string; // "HH:MM"
  onChange: (nextHHMM: string) => void;
  minuteStep?: 1 | 5;
  className?: string;
  ariaLabel?: string;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));

/**
 * Locale-independent 24-hour time picker (00:00 – 23:59).
 * Never falls back to OS AM/PM format like native <input type="time">.
 */
export function Time24Picker({
  value,
  onChange,
  minuteStep = 5,
  className,
  ariaLabel = 'Время (24ч)',
}: Time24PickerProps) {
  const match = value?.match(/^(\d{1,2}):(\d{2})$/);
  const currentH = match ? String(Math.min(23, Math.max(0, Number(match[1])))).padStart(2, '0') : '09';
  const rawM = match ? Math.min(59, Math.max(0, Number(match[2]))) : 0;
  const currentM = String(rawM).padStart(2, '0');

  const minutes = React.useMemo(() => {
    const list: string[] = [];
    for (let m = 0; m < 60; m += minuteStep) {
      list.push(String(m).padStart(2, '0'));
    }
    if (!list.includes(currentM)) {
      list.push(currentM);
      list.sort();
    }
    return list;
  }, [currentM, minuteStep]);

  return (
    <div
      aria-label={ariaLabel}
      className={cn(
        'inline-flex h-11 items-center rounded-2xl bg-surface px-2 font-mono text-sm font-medium text-ink shadow-gallery',
        className
      )}
    >
      <select
        aria-label="Часы"
        value={currentH}
        onChange={(e) => {
          haptic(10);
          onChange(`${e.target.value}:${currentM}`);
        }}
        className="h-full cursor-pointer appearance-none bg-transparent px-1.5 text-center font-mono text-sm font-semibold text-ink focus:outline-none"
      >
        {HOURS.map((h) => (
          <option key={h} value={h} className="bg-surface text-ink">
            {h}
          </option>
        ))}
      </select>
      <span className="select-none px-0.5 text-muted">:</span>
      <select
        aria-label="Минуты"
        value={currentM}
        onChange={(e) => {
          haptic(10);
          onChange(`${currentH}:${e.target.value}`);
        }}
        className="h-full cursor-pointer appearance-none bg-transparent px-1.5 text-center font-mono text-sm font-semibold text-ink focus:outline-none"
      >
        {minutes.map((m) => (
          <option key={m} value={m} className="bg-surface text-ink">
            {m}
          </option>
        ))}
      </select>
    </div>
  );
}
