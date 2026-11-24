import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function todayISO(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns YYYY-MM-DD in Europe/Prague timezone for any Date or ISO timestamp.
 */
export function toPragueDateISO(input?: Date | string | null): string | null {
  if (!input) return null;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Prague',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
}

/**
 * Normalizes inbox.processed (handles 1, true, "1", "true", "TRUE" from D1 or Sheets).
 */
export function isProcessedFlag(val: unknown): boolean {
  if (val === 1 || val === true) return true;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'yes';
  }
  return false;
}

/**
 * Formats an ISO date (YYYY-MM-DD or ISO timestamp) or date range as DD.MM.YYYY.
 * Leaves free-text date ranges untouched except replacing any YYYY-MM-DD segments.
 */
export function formatDateDMY(raw?: string | null): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  const isoTimestamp = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (isoTimestamp) {
    return `${isoTimestamp[3]}.${isoTimestamp[2]}.${isoTimestamp[1]}`;
  }
  if (/\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3.$2.$1');
  }
  return trimmed;
}

/**
 * Formats an ISO date (YYYY-MM-DD) as DD.MM.
 */
export function formatDateShortDM(raw?: string | null): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return `${m[3]}.${m[2]}`;
  }
  return formatDateDMY(trimmed);
}

/**
 * Formats an ISO timestamp as DD.MM.YYYY HH:MM in 24-hour local time.
 */
export function formatDateTimeDMY(raw?: string | null): string {
  if (!raw) return '—';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return formatDateDMY(raw);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}

/**
 * Formats a Date or ISO timestamp as 24-hour HH:MM.
 */
export function formatTime24(input?: Date | string | null): string {
  if (!input) return '—';
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '—';
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

export function formatCurrency(amount: number, currency = 'CZK'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency,
      maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
    }).format(safe);
  } catch {
    return `${safe.toFixed(0)} ${currency}`;
  }
}

export function formatMinutes(totalMin: number): string {
  const m = Math.max(0, Math.round(totalMin || 0));
  const hours = Math.floor(m / 60);
  const mins = m % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatTimerSeconds(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatGrams(grams: number): string {
  const g = Math.max(0, Math.round(grams || 0));
  if (g >= 1000) {
    return `${(g / 1000).toFixed(2)} kg`;
  }
  return `${g} g`;
}
