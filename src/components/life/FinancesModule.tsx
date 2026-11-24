'use client';

import React, { useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Bike,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gamepad2,
  Gift,
  Home,
  Plane,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  Train,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { DateDMYPicker } from '@/components/ui/DateDMYPicker';
import { useSync } from '@/components/SyncProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { FinanceRow } from '@/lib/schema';
import {
  classifyFinanceRow,
  formatMonthLabelRU,
  getCategoryVisual,
  QUICK_EXPENSE_CATEGORIES,
  shiftMonthYM,
  toCZK,
  type FinanceCategoryIconKey,
} from '@/lib/finance-utils';
import { cn, formatCurrency, formatDateDMY, todayISO } from '@/lib/utils';

interface ParsedCashyouRow {
  date: string;
  category: string;
  amount: number;
  currency: string;
  type: 'expense' | 'income' | 'transfer';
  note: string | null;
}

function CategoryIcon({
  icon,
  className = 'h-4 w-4',
}: {
  icon: FinanceCategoryIconKey;
  className?: string;
}) {
  switch (icon) {
    case 'home':
      return <Home className={className} />;
    case 'cart':
      return <ShoppingCart className={className} />;
    case 'utensils':
      return <Utensils className={className} />;
    case 'receipt':
      return <Receipt className={className} />;
    case 'bike':
      return <Bike className={className} />;
    case 'train':
      return <Train className={className} />;
    case 'bag':
      return <ShoppingBag className={className} />;
    case 'gift':
      return <Gift className={className} />;
    case 'gamepad':
      return <Gamepad2 className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'plane':
      return <Plane className={className} />;
    case 'income':
      return <TrendingUp className={className} />;
    case 'transfer':
      return <ArrowLeftRight className={className} />;
    default:
      return <Tag className={className} />;
  }
}

function normalizeDateString(raw: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
  }
  return todayISO();
}

function findColumn(row: Record<string, string>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const cand of candidates) {
    const exact = entries.find(([k]) => k.trim().toLowerCase() === cand);
    if (exact && exact[1] !== undefined) return String(exact[1]).trim();
  }
  for (const cand of candidates) {
    const partial = entries.find(([k]) => k.trim().toLowerCase().includes(cand));
    if (partial && partial[1] !== undefined) return String(partial[1]).trim();
  }
  return '';
}

function fingerprintRow(r: {
  date: string;
  amount: number;
  category?: string | null;
  type?: string | null;
  note?: string | null;
}): string {
  return [
    r.date,
    Math.round(Math.abs(Number(r.amount) || 0) * 100),
    (r.category || '').trim().toLowerCase(),
    (r.note || '').trim().toLowerCase().slice(0, 32),
  ].join('|');
}

export function FinancesModule() {
  const finances = useTable('finances');
  const { notify } = useSync();
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const today = todayISO();
  const currentYM = today.slice(0, 7);

  // Period & Filters
  const [scopeMode, setScopeMode] = useState<'month' | '7d' | '14d' | '30d' | 'custom' | 'all'>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentYM);
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().slice(0, 10);
  });
  const [customTo, setCustomTo] = useState<string>(today);
  const [includeTransfers, setIncludeTransfers] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income' | 'transfer'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [dailyScaleMode, setDailyScaleMode] = useState<'smooth' | 'no-outliers' | 'linear'>('smooth');

  // Opening balance calibration offset (stored in localStorage) so cumulative Real Balance matches actual bank balance
  const [balanceOffset, setBalanceOffset] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    const saved = window.localStorage.getItem('bebetter_finance_balance_offset');
    const parsed = saved ? Number(saved) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  });
  const [calibratingBalance, setCalibratingBalance] = useState(false);
  const [calibrateInput, setCalibrateInput] = useState('');

  // Add / Edit Transaction Modal
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<FinanceRow | null>(null);
  const [txType, setTxType] = useState<'expense' | 'income' | 'transfer'>('expense');
  const [txAmount, setTxAmount] = useState('');
  const [txCurrency, setTxCurrency] = useState('CZK');
  const [txCategory, setTxCategory] = useState('Potraviny');
  const [txDate, setTxDate] = useState(today);
  const [txNote, setTxNote] = useState('');

  // Cashyou CSV Import Preview
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    totalParsed: number;
    newRows: ParsedCashyouRow[];
  } | null>(null);
  const [importing, setImporting] = useState(false);

  // Scoped rows for current period
  const scopedRows = useMemo(() => {
    if (scopeMode === 'all') return finances.rows;
    if (scopeMode === 'month') {
      return finances.rows.filter((r) => r.date?.startsWith(selectedMonth));
    }
    let fromIso: string;
    let toIso: string;
    if (scopeMode === 'custom') {
      fromIso = customFrom || '2000-01-01';
      toIso = customTo || '2999-12-31';
      if (fromIso > toIso) {
        const tmp = fromIso;
        fromIso = toIso;
        toIso = tmp;
      }
    } else {
      const days = scopeMode === '7d' ? 7 : scopeMode === '14d' ? 14 : 30;
      toIso = today;
      const d = new Date();
      d.setDate(d.getDate() - (days - 1));
      fromIso = d.toISOString().slice(0, 10);
    }
    return finances.rows.filter((r) => {
      const dt = (r.date || '').slice(0, 10);
      return dt >= fromIso && dt <= toIso;
    });
  }, [customFrom, customTo, finances.rows, scopeMode, selectedMonth, today]);

  // Previous month rows (for % comparison)
  const prevMonthYM = useMemo(() => shiftMonthYM(selectedMonth, -1), [selectedMonth]);
  const prevMonthExpense = useMemo(() => {
    if (scopeMode === 'all') return 0;
    let sum = 0;
    for (const r of finances.rows) {
      if (!r.date?.startsWith(prevMonthYM)) continue;
      const kind = classifyFinanceRow(r);
      if (kind === 'transfer' && !includeTransfers) continue;
      if (kind === 'expense' || (kind === 'transfer' && includeTransfers)) {
        sum += toCZK(Math.abs(Number(r.amount) || 0), r.currency);
      }
    }
    return Math.round(sum);
  }, [finances.rows, includeTransfers, prevMonthYM, scopeMode]);

  // Main KPI & Category Analytics
  const analytics = useMemo(() => {
    let income = 0;
    let incomeCount = 0;
    let expense = 0;
    let expenseCount = 0;
    let transfersCount = 0;

    const byCategory = new Map<string, { rawName: string; sum: number; count: number }>();

    for (const row of scopedRows) {
      const kind = classifyFinanceRow(row);
      const valCZK = toCZK(Math.abs(Number(row.amount) || 0), row.currency);

      if (kind === 'transfer') {
        transfersCount += 1;
        if (!includeTransfers) continue;
        expense += valCZK;
        expenseCount += 1;
        const cat = row.category?.trim() || 'Korekce rovnováhy';
        const prev = byCategory.get(cat);
        byCategory.set(cat, { rawName: cat, sum: (prev?.sum ?? 0) + valCZK, count: (prev?.count ?? 0) + 1 });
        continue;
      }

      if (kind === 'income') {
        income += valCZK;
        incomeCount += 1;
      } else {
        expense += valCZK;
        expenseCount += 1;
        const cat = row.category?.trim() || 'Другое';
        const prev = byCategory.get(cat);
        byCategory.set(cat, { rawName: cat, sum: (prev?.sum ?? 0) + valCZK, count: (prev?.count ?? 0) + 1 });
      }
    }

    income = Math.round(income);
    expense = Math.round(expense);
    const cashflow = income - expense;

    const categories = Array.from(byCategory.values())
      .map((entry) => {
        const vis = getCategoryVisual(entry.rawName);
        return {
          rawName: entry.rawName,
          label: vis.label,
          icon: vis.icon,
          color: vis.color,
          badgeClass: vis.badgeClass,
          sum: Math.round(entry.sum),
          count: entry.count,
          pct: expense > 0 ? Math.round((entry.sum / expense) * 100) : 0,
        };
      })
      .sort((a, b) => b.sum - a.sum);

    // Burn Rate & End-of-month Forecast
    const [selY, selM] = selectedMonth.split('-').map(Number);
    const daysInMonth = new Date(selY || 2026, selM || 11, 0).getDate();
    const isCurrentMonth = scopeMode === 'month' && selectedMonth === currentYM;
    const elapsedDays = isCurrentMonth
      ? Math.max(1, Number(today.slice(8, 10)) || 1)
      : scopeMode === 'month'
        ? daysInMonth
        : Math.max(1, new Set(scopedRows.map((r) => r.date)).size);

    const dailyBurn = Math.round(expense / elapsedDays);
    const forecastMonth = isCurrentMonth ? Math.round(dailyBurn * daysInMonth) : expense;

    const expenseDeltaPct =
      scopeMode === 'month' && prevMonthExpense > 0
        ? Math.round(((expense - prevMonthExpense) / prevMonthExpense) * 100)
        : null;

    // Daily spending bars for selectedMonth
    const dailyBars: Array<{
      day: number;
      iso: string;
      sum: number;
      count: number;
      rows: FinanceRow[];
    }> = [];
    if (scopeMode === 'month') {
      const dayMap = new Map<number, { sum: number; rows: FinanceRow[] }>();
      for (const row of scopedRows) {
        const kind = classifyFinanceRow(row);
        if (kind === 'income') continue;
        if (kind === 'transfer' && !includeTransfers) continue;
        const dNum = Number(row.date?.slice(8, 10) || 0);
        if (dNum >= 1 && dNum <= daysInMonth) {
          const prev = dayMap.get(dNum) ?? { sum: 0, rows: [] };
          prev.sum += toCZK(Math.abs(Number(row.amount) || 0), row.currency);
          prev.rows.push(row);
          dayMap.set(dNum, prev);
        }
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const entry = dayMap.get(d);
        dailyBars.push({
          day: d,
          iso: `${selectedMonth}-${String(d).padStart(2, '0')}`,
          sum: Math.round(entry?.sum ?? 0),
          count: entry?.rows.length ?? 0,
          rows: entry?.rows ?? [],
        });
      }
    }
    const nonZeroDays = dailyBars
      .map((b) => b.sum)
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    const maxDailySpend = Math.max(500, ...dailyBars.map((b) => b.sum));
    const p85Idx = Math.max(0, Math.min(nonZeroDays.length - 1, Math.floor(nonZeroDays.length * 0.85)));
    const p85Daily = nonZeroDays[p85Idx] ?? 1000;
    const outlierCap = Math.max(Math.round(p85Daily * 1.3), 1500);
    const hasOutliers = nonZeroDays.length >= 3 && maxDailySpend > outlierCap * 1.6;

    // Cumulative Real Balance up to the end of selectedMonth (or all time)
    const cutoffYM = scopeMode === 'month' ? selectedMonth : '9999-99';
    let rawCumulativeToPeriod = 0;
    let rawCumulativeAll = 0;
    for (const row of finances.rows) {
      const kind = classifyFinanceRow(row);
      if (kind === 'transfer' && !includeTransfers) continue;
      const valCZK = toCZK(Math.abs(Number(row.amount) || 0), row.currency);
      const signed = kind === 'income' ? valCZK : -valCZK;
      rawCumulativeAll += signed;
      const rowYM = (row.date || '').slice(0, 7);
      if (rowYM <= cutoffYM) {
        rawCumulativeToPeriod += signed;
      }
    }
    rawCumulativeToPeriod = Math.round(rawCumulativeToPeriod);
    rawCumulativeAll = Math.round(rawCumulativeAll);
    const realBalance = rawCumulativeToPeriod + balanceOffset;

    return {
      income,
      incomeCount,
      expense,
      expenseCount,
      cashflow,
      realBalance,
      rawCumulativeToPeriod,
      rawCumulativeAll,
      transfersCount,
      categories,
      dailyBurn,
      forecastMonth,
      isCurrentMonth,
      expenseDeltaPct,
      dailyBars,
      maxDailySpend,
      outlierCap,
      hasOutliers,
    };
  }, [balanceOffset, currentYM, finances.rows, includeTransfers, prevMonthExpense, scopeMode, scopedRows, selectedMonth, today]);

  // Donut Chart SVG segments
  const donutSegments = useMemo(() => {
    const r = 64;
    const circumference = 2 * Math.PI * r;
    const total = analytics.expense || 1;
    let offset = 0;

    return analytics.categories.slice(0, 10).map((cat) => {
      const fraction = cat.sum / total;
      const length = Math.max(2, fraction * circumference);
      const seg = {
        ...cat,
        dashArray: `${length} ${circumference - length}`,
        dashOffset: -offset,
      };
      offset += length;
      return seg;
    });
  }, [analytics.categories, analytics.expense]);

  // Filtered Transaction Feed
  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRows
      .filter((row) => {
        const kind = classifyFinanceRow(row);
        if (!includeTransfers && typeFilter !== 'transfer' && kind === 'transfer') {
          return false;
        }
        if (typeFilter !== 'all' && kind !== typeFilter) return false;
        if (selectedCategory !== 'ALL' && (row.category?.trim() || 'Другое') !== selectedCategory) {
          return false;
        }
        if (scopeMode === 'month' && selectedDay !== null) {
          const targetIso = `${selectedMonth}-${String(selectedDay).padStart(2, '0')}`;
          if (row.date !== targetIso) return false;
        }
        if (q) {
          const vis = getCategoryVisual(row.category);
          const hay = `${row.note || ''} ${row.category || ''} ${vis.label} ${row.amount}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [includeTransfers, scopeMode, scopedRows, searchQuery, selectedCategory, selectedDay, selectedMonth, typeFilter]);

  // Open Modal Helpers
  const openCreateModal = () => {
    haptic(8);
    setEditingRow(null);
    setTxType('expense');
    setTxAmount('');
    setTxCurrency('CZK');
    setTxCategory('Potraviny');
    setTxDate(today);
    setTxNote('');
    setTxModalOpen(true);
  };

  const openEditModal = (row: FinanceRow) => {
    haptic(6);
    setEditingRow(row);
    setTxType(classifyFinanceRow(row));
    setTxAmount(String(Math.abs(Number(row.amount) || 0)));
    setTxCurrency((row.currency || 'CZK').toUpperCase());
    setTxCategory(row.category || 'Potraviny');
    setTxDate(row.date ? row.date.slice(0, 10) : today);
    setTxNote(row.note || '');
    setTxModalOpen(true);
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = parseFloat(txAmount.replace(',', '.'));
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    haptic(10);

    await finances.upsert({
      ...(editingRow ? { id: editingRow.id } : {}),
      date: txDate || today,
      category:
        txType === 'income' && !txCategory.trim()
          ? 'Příjem'
          : txType === 'transfer' && !txCategory.trim()
            ? 'Korekce rovnováhy'
            : txCategory.trim() || 'Другое',
      amount: Math.round(Math.abs(numeric) * 100) / 100,
      currency: txCurrency || 'CZK',
      type: txType,
      note: txNote.trim() || null,
    });
    setTxModalOpen(false);
    notify(editingRow ? 'Операция обновлена' : 'Операция добавлена', 'success');
  };

  // Cashyou CSV Parser
  const handleCsvSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    haptic(10);

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const existingSet = new Set(finances.rows.map((r) => fingerprintRow(r)));
        const parsedAll: ParsedCashyouRow[] = [];
        const newRows: ParsedCashyouRow[] = [];

        for (const raw of results.data) {
          if (!raw || typeof raw !== 'object') continue;
          const rawAmountStr = findColumn(raw, ['amount', 'sum', 'сумма', 'value', 'total'])
            .replace(/\s+/g, '')
            .replace(',', '.');
          const numericAmount = parseFloat(rawAmountStr.replace(/[^\d.-]/g, ''));
          if (!Number.isFinite(numericAmount) || numericAmount === 0) continue;

          const rawDate = findColumn(raw, ['date', 'дата', 'created', 'time']);
          const rawCategory = findColumn(raw, ['category', 'категория', 'tag', 'group']) || 'Другое';
          const rawCurrency =
            findColumn(raw, ['currency', 'валюта', 'curr', 'cc'])
              .toUpperCase()
              .replace('KČ', 'CZK') || 'CZK';
          const rawType = findColumn(raw, ['type', 'тип', 'kind']).toLowerCase();
          const rawNote =
            findColumn(raw, [
              'note',
              'comment',
              'description',
              'title',
              'memo',
              'комментарий',
              'заметка',
              'название',
            ]) || null;

          const kind = classifyFinanceRow({
            type: rawType || (rawAmountStr.startsWith('+') ? 'income' : 'expense'),
            category: rawCategory,
            note: rawNote,
          });

          const item: ParsedCashyouRow = {
            date: rawDate ? normalizeDateString(rawDate) : today,
            category: rawCategory,
            amount: Math.round(Math.abs(numericAmount) * 100) / 100,
            currency: rawCurrency.slice(0, 3) || 'CZK',
            type: kind,
            note: rawNote,
          };

          parsedAll.push(item);
          const fp = fingerprintRow(item);
          if (!existingSet.has(fp)) {
            existingSet.add(fp);
            newRows.push(item);
          }
        }

        setImportPreview({
          fileName: file.name,
          totalParsed: parsedAll.length,
          newRows,
        });
      },
      error: () => {
        notify('Не удалось прочитать CSV-файл Cashyou', 'error');
      },
    });
    if (csvInputRef.current) csvInputRef.current.value = '';
  };

  const handleConfirmCsvImport = async () => {
    if (!importPreview || importPreview.newRows.length === 0) return;
    haptic([10, 25, 10]);
    setImporting(true);
    try {
      const payload: FinanceRow[] = importPreview.newRows.map((row) => ({
        id: crypto.randomUUID(),
        date: row.date,
        category: row.category,
        amount: row.amount,
        currency: row.currency,
        type: row.type,
        note: row.note,
      }));
      const chunkSize = 40;
      for (let i = 0; i < payload.length; i += chunkSize) {
        const chunk = payload.slice(i, i + chunkSize);
        await fetch('/api/db/finances', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk),
        });
      }
      await finances.refresh();
      notify(`Импортировано операций: ${payload.length}`, 'success');
      setImportPreview(null);
    } catch {
      notify('Ошибка при импорте CSV', 'error');
    } finally {
      setImporting(false);
    }
  };

  const activeDonutCat = useMemo(() => {
    const target = hoveredCat || (selectedCategory !== 'ALL' ? selectedCategory : null);
    if (!target) return null;
    return analytics.categories.find((c) => c.rawName === target) ?? null;
  }, [analytics.categories, hoveredCat, selectedCategory]);

  const activeDayNumber = hoveredDay ?? selectedDay;
  const activeDayBar =
    activeDayNumber !== null
      ? analytics.dailyBars.find((b) => b.day === activeDayNumber) ?? null
      : null;
  const pinnedDayBar =
    selectedDay !== null
      ? analytics.dailyBars.find((b) => b.day === selectedDay) ?? null
      : null;

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
            Cashflow &amp; Analytics · Cashyou Sync
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Финансы
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Period Switcher: Month / 7d / 14d / 30d / Custom / All */}
          <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0">
            <div className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-hairline bg-surface px-1.5">
              {scopeMode === 'month' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(6);
                      setSelectedMonth((m) => shiftMonthYM(m, -1));
                      setSelectedCategory('ALL');
                      setSelectedDay(null);
                    }}
                    aria-label="Предыдущий месяц"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-ink"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-[104px] text-center text-xs font-medium text-ink">
                    {formatMonthLabelRU(selectedMonth)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(6);
                      setSelectedMonth((m) => shiftMonthYM(m, 1));
                      setSelectedCategory('ALL');
                      setSelectedDay(null);
                    }}
                    aria-label="Следующий месяц"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-ink"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
              {(
                [
                  { id: 'month', label: 'Месяц' },
                  { id: '7d', label: '7д' },
                  { id: '14d', label: '14д' },
                  { id: '30d', label: '30д' },
                  { id: 'custom', label: '📅 Период' },
                  { id: 'all', label: 'Всё' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    haptic(8);
                    setScopeMode(opt.id);
                    setSelectedCategory('ALL');
                    setSelectedDay(null);
                  }}
                  className={cn(
                    'whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium transition-colors',
                    scopeMode === opt.id
                      ? 'bg-accent text-accent-fg'
                      : 'text-secondary hover:bg-subtle hover:text-ink'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {scopeMode === 'custom' && (
              <div className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-hairline bg-surface px-2.5 font-mono text-[11px]">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded bg-canvas px-1.5 py-0.5 text-[11px] text-ink focus:outline-none"
                />
                <span className="text-muted">—</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded bg-canvas px-1.5 py-0.5 text-[11px] text-ink focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Transfers Exclusion Toggle */}
          <button
            type="button"
            onClick={() => {
              haptic(8);
              setIncludeTransfers((v) => !v);
            }}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors',
              !includeTransfers
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                : 'border-hairline bg-surface text-secondary hover:text-ink'
            )}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>{!includeTransfers ? 'Без переводов' : 'С корректировками'}</span>
            {analytics.transfersCount > 0 && (
              <span className="font-mono text-[10px] opacity-70">({analytics.transfersCount})</span>
            )}
          </button>

          {/* CSV Import */}
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 text-xs font-medium text-secondary transition-colors hover:bg-subtle hover:text-ink"
          >
            <Upload className="h-3.5 w-3.5 text-accent" />
            <span className="hidden sm:inline">CSV</span>
          </button>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvSelect}
            className="hidden"
          />

          {/* + Add Transaction */}
          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-accent-fg shadow-gallery hover:opacity-95"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить операцию</span>
          </motion.button>
        </div>
      </header>

      {/* 4 Honest Executive KPI Cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Real Cumulative Balance (with month cashflow & 1-click calibration) */}
        <div className="rounded-2xl border border-white/10 bg-surface p-4 shadow-gallery">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Реальный остаток
            </span>
            <button
              type="button"
              onClick={() => {
                haptic(6);
                setCalibrateInput(String(analytics.realBalance));
                setCalibratingBalance((v) => !v);
              }}
              className="rounded-lg border border-hairline bg-canvas px-2 py-0.5 font-mono text-[10px] text-secondary transition-colors hover:border-accent/40 hover:text-ink"
              title="Указать фактический остаток на счёте на сегодня, чтобы откалибровать стартовый баланс"
            >
              {calibratingBalance ? 'Отмена' : 'Сверить'}
            </button>
          </div>

          {calibratingBalance ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const targetVal = Number(calibrateInput.replace(/\s+/g, '').replace(',', '.'));
                if (!Number.isFinite(targetVal)) return;
                const nextOffset = Math.round(targetVal - analytics.rawCumulativeToPeriod);
                setBalanceOffset(nextOffset);
                if (typeof window !== 'undefined') {
                  window.localStorage.setItem('bebetter_finance_balance_offset', String(nextOffset));
                }
                setCalibratingBalance(false);
                notify(`Остаток откалиброван: ${formatCurrency(Math.round(targetVal), 'CZK')}`, 'success');
              }}
              className="mt-2 flex items-center gap-1.5"
            >
              <input
                type="number"
                step="1"
                value={calibrateInput}
                onChange={(e) => setCalibrateInput(e.target.value)}
                placeholder="Напр. 1841"
                autoFocus
                className="h-8 w-full rounded-lg border border-accent/50 bg-canvas px-2.5 font-mono text-sm text-ink outline-none"
              />
              <button
                type="submit"
                className="h-8 shrink-0 rounded-lg bg-accent px-2.5 text-xs font-semibold text-accent-fg"
              >
                OK
              </button>
            </form>
          ) : (
            <div
              className={cn(
                'mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums',
                analytics.realBalance >= 0 ? 'text-emerald-400' : 'text-rose-400'
              )}
            >
              {analytics.realBalance > 0 ? '+' : ''}
              {formatCurrency(analytics.realBalance, 'CZK')}
            </div>
          )}

          <p className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
            <span>
              За период:{' '}
              <span
                className={cn(
                  'font-mono font-medium tabular-nums',
                  analytics.cashflow >= 0 ? 'text-emerald-400' : 'text-rose-400'
                )}
              >
                {analytics.cashflow > 0 ? '+' : ''}
                {formatCurrency(analytics.cashflow, 'CZK')}
              </span>
            </span>
            {balanceOffset !== 0 && !calibratingBalance && (
              <button
                type="button"
                onClick={() => {
                  setBalanceOffset(0);
                  if (typeof window !== 'undefined') {
                    window.localStorage.removeItem('bebetter_finance_balance_offset');
                  }
                }}
                className="font-mono text-[10px] text-muted/70 hover:text-ink"
                title="Сбросить калибровку стартового остатка"
              >
                сброс
              </button>
            )}
          </p>
        </div>

        {/* 2. Income */}
        <div className="rounded-2xl border border-white/10 bg-surface p-4 shadow-gallery">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Доходы
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
            {formatCurrency(analytics.income, 'CZK')}
          </div>
          <p className="mt-1 font-mono text-[11px] text-muted">
            Поступлений: {analytics.incomeCount}
          </p>
        </div>

        {/* 3. Real Expenses */}
        <div className="rounded-2xl border border-white/10 bg-surface p-4 shadow-gallery">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Реальные расходы
            </span>
            <TrendingDown className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
            {formatCurrency(analytics.expense, 'CZK')}
          </div>
          <div className="mt-1 flex items-center gap-2 font-mono text-[11px]">
            <span className="text-muted">Операций: {analytics.expenseCount}</span>
            {analytics.expenseDeltaPct !== null && (
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums',
                  analytics.expenseDeltaPct <= 0
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-rose-500/15 text-rose-400'
                )}
              >
                {analytics.expenseDeltaPct > 0 ? '+' : ''}
                {analytics.expenseDeltaPct}% vs прошл. мес.
              </span>
            )}
          </div>
        </div>

        {/* 4. Burn Rate & Forecast */}
        <div className="rounded-2xl border border-white/10 bg-surface p-4 shadow-gallery">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Темп трат (Burn Rate)
            </span>
            <Flame className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
            {formatCurrency(analytics.dailyBurn, 'CZK')}
            <span className="text-xs font-normal text-muted"> / день</span>
          </div>
          <p className="mt-1 font-mono text-[11px] text-secondary tabular-nums">
            {analytics.isCurrentMonth
              ? `Прогноз на месяц: ~${formatCurrency(analytics.forecastMonth, 'CZK')}`
              : `Итог периода: ${formatCurrency(analytics.expense, 'CZK')}`}
          </p>
        </div>
      </section>

      {/* Visual Category Dashboard: Donut Chart + Interactive Category Grid */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: SVG Donut Chart */}
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-surface p-5 shadow-gallery xl:col-span-4">
          <div className="mb-3 flex w-full items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Структура расходов
            </span>
            {selectedCategory !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className="inline-flex items-center gap-1 rounded-lg bg-subtle px-2 py-0.5 text-[10px] font-medium text-ink hover:bg-accent hover:text-accent-fg"
              >
                <X className="h-2.5 w-2.5" />
                Сбросить
              </button>
            )}
          </div>

          <div className="relative flex h-48 w-48 items-center justify-center">
            <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
              <circle
                cx="80"
                cy="80"
                r="64"
                fill="none"
                stroke="currentColor"
                className="text-subtle"
                strokeWidth="18"
              />
              {donutSegments.map((seg) => {
                const isSelected = selectedCategory === seg.rawName;
                const isDimmed =
                  (selectedCategory !== 'ALL' && !isSelected) ||
                  (hoveredCat !== null && hoveredCat !== seg.rawName);
                return (
                  <circle
                    key={seg.rawName}
                    cx="80"
                    cy="80"
                    r="64"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isSelected || hoveredCat === seg.rawName ? 22 : 18}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    opacity={isDimmed ? 0.35 : 1}
                    className="cursor-pointer transition-all duration-200"
                    onMouseEnter={() => setHoveredCat(seg.rawName)}
                    onMouseLeave={() => setHoveredCat(null)}
                    onClick={() =>
                      setSelectedCategory((prev) => (prev === seg.rawName ? 'ALL' : seg.rawName))
                    }
                  />
                );
              })}
            </svg>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <span className="line-clamp-1 font-mono text-[10px] text-muted">
                {activeDonutCat ? activeDonutCat.label : 'Всего трат'}
              </span>
              <span className="mt-0.5 font-mono text-base font-semibold text-ink tabular-nums">
                {formatCurrency(activeDonutCat ? activeDonutCat.sum : analytics.expense, 'CZK')}
              </span>
              {activeDonutCat && (
                <span className="font-mono text-[10px] font-semibold text-accent tabular-nums">
                  {activeDonutCat.pct}%
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right: Interactive Category Grid */}
        <div className="rounded-2xl border border-white/10 bg-surface p-5 shadow-gallery xl:col-span-8">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Категории расходов ({analytics.categories.length})
            </span>
            <span className="text-[11px] text-muted">Клик для фильтрации ленты</span>
          </div>

          {analytics.categories.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted">
              Нет расходов за выбранный период.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {analytics.categories.map((cat) => {
                const active = selectedCategory === cat.rawName;
                return (
                  <button
                    key={cat.rawName}
                    type="button"
                    onMouseEnter={() => setHoveredCat(cat.rawName)}
                    onMouseLeave={() => setHoveredCat(null)}
                    onClick={() => {
                      haptic(6);
                      setSelectedCategory((prev) => (prev === cat.rawName ? 'ALL' : cat.rawName));
                    }}
                    className={cn(
                      'flex flex-col gap-2 rounded-2xl border p-3 text-left transition-all',
                      active
                        ? 'border-accent bg-accent/10'
                        : 'border-hairline bg-canvas hover:border-white/20'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                            cat.badgeClass
                          )}
                        >
                          <CategoryIcon icon={cat.icon} className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-ink">{cat.label}</div>
                          <div className="font-mono text-[10px] text-muted">{cat.count} оп.</div>
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs font-semibold text-ink">
                          {formatCurrency(cat.sum, 'CZK')}
                        </div>
                        <div className="text-[10px] text-muted">{cat.pct}%</div>
                      </div>
                    </div>

                    <div className="h-1 w-full overflow-hidden rounded-full bg-subtle">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(3, cat.pct)}%`,
                          backgroundColor: cat.color,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Daily Spending Bar Chart (Month View) */}
      {scopeMode === 'month' && analytics.dailyBars.length > 0 && (() => {
        const CHART_PX = 132;
        const effectiveMode = analytics.hasOutliers ? dailyScaleMode : 'linear';
        const nonOutlierMax = Math.max(
          500,
          ...analytics.dailyBars
            .filter((b) => b.sum <= analytics.outlierCap)
            .map((b) => b.sum)
        );
        const scaleMax =
          effectiveMode === 'smooth'
            ? analytics.outlierCap
            : effectiveMode === 'no-outliers'
              ? nonOutlierMax
              : analytics.maxDailySpend;

        const formatShortAmt = (v: number) =>
          v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${v}`;

        const topDayNums = new Set(
          analytics.dailyBars
            .filter((b) => b.sum > 0)
            .slice()
            .sort((a, b) => b.sum - a.sum)
            .slice(0, 3)
            .map((b) => b.day)
        );

        return (
          <section className="rounded-2xl border border-white/10 bg-surface p-5 shadow-gallery">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                  Траты по дням ({formatMonthLabelRU(selectedMonth)})
                </span>
                {analytics.hasOutliers && (
                  <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5 font-mono text-[10px]">
                    {(
                      [
                        ['smooth', '⚡ Сгладить'],
                        ['no-outliers', 'Без пика'],
                        ['linear', 'Линейно'],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          haptic(6);
                          setDailyScaleMode(mode);
                        }}
                        className={cn(
                          'rounded-md px-2 py-0.5 transition-colors',
                          dailyScaleMode === mode
                            ? 'bg-accent font-semibold text-accent-fg'
                            : 'text-muted hover:text-ink'
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                {activeDayBar ? (
                  <span className="rounded-lg bg-accent/15 px-2.5 py-1 font-semibold text-accent">
                    {formatDateDMY(activeDayBar.iso)} · {formatCurrency(activeDayBar.sum, 'CZK')}
                    {activeDayBar.count > 0 ? ` (${activeDayBar.count} оп.)` : ' · без трат'}
                  </span>
                ) : (
                  <span className="text-secondary">
                    Наведите или нажмите на день · Пик: {formatCurrency(analytics.maxDailySpend, 'CZK')}
                  </span>
                )}
              </div>
            </div>

            <div className="relative pt-6">
              {/* Subtle reference lines */}
              <div
                className="pointer-events-none absolute inset-x-0 top-6 flex flex-col justify-between"
                style={{ height: `${CHART_PX}px` }}
              >
                <div className="flex items-center border-t border-dashed border-white/[0.07]">
                  <span className="-mt-4 font-mono text-[9px] text-muted/75 tabular-nums">
                    {effectiveMode === 'smooth' ? `≥ ${formatShortAmt(scaleMax)} Kč` : `${formatShortAmt(scaleMax)} Kč`}
                  </span>
                </div>
                <div className="flex items-center border-t border-dashed border-white/[0.05]">
                  <span className="-mt-4 font-mono text-[9px] text-muted/60 tabular-nums">
                    {formatShortAmt(Math.round(scaleMax / 2))} Kč
                  </span>
                </div>
                <div className="border-t border-white/[0.08]" />
              </div>

              {/* Bars */}
              <div className="relative z-10 flex items-end gap-[3px] sm:gap-1.5">
                {analytics.dailyBars.map((bar) => {
                  const isOutlier = analytics.hasOutliers && bar.sum > analytics.outlierCap;
                  const hiddenOutlier = effectiveMode === 'no-outliers' && isOutlier;
                  const normalCeilingPx = effectiveMode === 'smooth' ? Math.round(CHART_PX * 0.8) : CHART_PX;
                  const barPx =
                    bar.sum === 0
                      ? 3
                      : hiddenOutlier
                        ? 14
                        : effectiveMode === 'smooth' && isOutlier
                          ? CHART_PX
                          : Math.max(10, Math.round((bar.sum / Math.max(1, scaleMax)) * normalCeilingPx));
                  const isActive = activeDayNumber === bar.day;
                  const isPinned = selectedDay === bar.day;
                  const isToday = bar.iso === today;
                  const showTopValue =
                    bar.sum > 0 &&
                    (isActive ||
                      (effectiveMode === 'smooth' && isOutlier) ||
                      (effectiveMode === 'linear' && topDayNums.has(bar.day)));

                  return (
                    <button
                      key={bar.day}
                      type="button"
                      onMouseEnter={() => setHoveredDay(bar.day)}
                      onMouseLeave={() => setHoveredDay(null)}
                      onClick={() => {
                        haptic(6);
                        setSelectedDay((prev) => (prev === bar.day ? null : bar.day));
                      }}
                      title={`${formatDateDMY(bar.iso)}: ${formatCurrency(bar.sum, 'CZK')} (${bar.count} оп.)`}
                      className="group relative flex flex-1 flex-col items-center justify-end focus:outline-none"
                    >
                      <div
                        className="relative flex w-full items-end justify-center"
                        style={{ height: `${CHART_PX}px` }}
                      >
                        {showTopValue && (
                          <span
                            className={cn(
                              'pointer-events-none absolute z-20 whitespace-nowrap rounded px-1 py-0.5 font-mono text-[9px] font-semibold tabular-nums shadow-sm',
                              isActive
                                ? 'bg-ink text-canvas'
                                : isOutlier
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-surface/90 text-secondary ring-1 ring-white/10'
                            )}
                            style={{ bottom: `${Math.min(CHART_PX + 2, barPx + 4)}px` }}
                          >
                            {isOutlier ? `⚡${formatShortAmt(bar.sum)}` : formatShortAmt(bar.sum)}
                          </span>
                        )}
                        <div
                          className={cn(
                            'w-full rounded-t transition-all duration-200',
                            bar.sum === 0
                              ? 'bg-subtle/60'
                              : hiddenOutlier
                                ? 'border border-dashed border-amber-400/60 bg-amber-500/20'
                                : isOutlier
                                  ? 'bg-gradient-to-t from-orange-500 via-amber-400 to-amber-200'
                                  : isPinned || isActive
                                    ? 'bg-accent ring-1 ring-white/40'
                                    : 'bg-accent/75 group-hover:bg-accent'
                          )}
                          style={{ height: `${barPx}px` }}
                        />
                      </div>

                      <span
                        className={cn(
                          'mt-1.5 font-mono text-[9px] tabular-nums transition-colors',
                          isPinned
                            ? 'rounded bg-accent px-1 font-bold text-accent-fg'
                            : isActive
                              ? 'font-bold text-ink'
                              : isToday
                                ? 'font-bold text-accent'
                                : bar.day % 2 === 1 || bar.day === analytics.dailyBars.length
                                  ? 'text-muted'
                                  : 'hidden text-muted/60 sm:inline'
                        )}
                      >
                        {bar.day}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pinned Day Breakdown Strip */}
            {pinnedDayBar && (
              <div className="mt-4 rounded-xl border border-accent/25 bg-canvas p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-ink">
                      {formatDateDMY(pinnedDayBar.iso)}
                    </span>
                    <span className="font-mono text-xs font-semibold text-accent tabular-nums">
                      {formatCurrency(pinnedDayBar.sum, 'CZK')}
                    </span>
                    <span className="font-mono text-[10px] text-muted">
                      ({pinnedDayBar.count} оп.)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    className="inline-flex items-center gap-1 rounded-lg bg-subtle px-2 py-0.5 text-[11px] text-secondary hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                    Сбросить день
                  </button>
                </div>

                {pinnedDayBar.rows.length === 0 ? (
                  <p className="text-xs text-muted">В этот день расходов не зафиксировано.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {pinnedDayBar.rows
                      .slice()
                      .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))
                      .map((r) => {
                        const vis = getCategoryVisual(r.category);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => openEditModal(r)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-left text-xs transition-colors hover:border-accent/50"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: vis.color }}
                            />
                            <span className="font-medium text-ink">
                              {r.note?.trim() || vis.label}
                            </span>
                            <span className="font-mono text-[11px] text-secondary tabular-nums">
                              {formatCurrency(Math.abs(Number(r.amount) || 0), r.currency || 'CZK')}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })()}

      {/* Interactive Transaction Feed («За что я заплатил») */}
      <section className="rounded-2xl border border-white/10 bg-surface p-5 shadow-gallery">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-ink">
              Лента операций ({filteredTransactions.length})
            </h2>
            {selectedCategory !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className="inline-flex items-center gap-1 rounded-lg bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent"
              >
                <span>{getCategoryVisual(selectedCategory).label}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            {scopeMode === 'month' && selectedDay !== null && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="inline-flex items-center gap-1 rounded-lg bg-accent/15 px-2 py-0.5 font-mono text-[11px] font-medium text-accent"
              >
                <span>{formatDateDMY(`${selectedMonth}-${String(selectedDay).padStart(2, '0')}`)}</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-canvas p-0.5 ring-1 ring-hairline">
              {(
                [
                  { id: 'all', label: 'Все' },
                  { id: 'expense', label: 'Расходы' },
                  { id: 'income', label: 'Доходы' },
                  { id: 'transfer', label: 'Переводы' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTypeFilter(t.id)}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                    typeFilter === t.id ? 'bg-surface text-ink shadow-gallery' : 'text-muted hover:text-ink'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по заметке, сумме…"
                className="w-full rounded-xl border border-hairline bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-muted focus:border-accent/50 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted">
            Нет операций по выбранному фильтру.
          </div>
        ) : (
          <>
            <ul className="divide-y divide-hairline">
              {filteredTransactions.slice(0, visibleLimit).map((row) => {
                const kind = classifyFinanceRow(row);
                const vis = getCategoryVisual(row.category);
                const origAmount = Math.abs(Number(row.amount) || 0);
                const cur = (row.currency || 'CZK').toUpperCase();

                return (
                  <li
                    key={row.id}
                    onClick={() => openEditModal(row)}
                    className="group flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-subtle/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                          vis.badgeClass
                        )}
                      >
                        <CategoryIcon icon={vis.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">
                          {row.note?.trim() || vis.label}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted">
                          <span>{vis.label}</span>
                          <span>·</span>
                          <span className="tabular-nums">{formatDateDMY(row.date)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right font-mono tabular-nums">
                        <div
                          className={cn(
                            'text-sm font-semibold',
                            kind === 'income'
                              ? 'text-emerald-400'
                              : kind === 'transfer'
                                ? 'text-muted'
                                : 'text-ink'
                          )}
                        >
                          {kind === 'income' ? '+' : kind === 'transfer' ? '⇄ ' : '−'}
                          {formatCurrency(origAmount, cur)}
                        </div>
                        {cur !== 'CZK' && (
                          <div className="text-[10px] text-muted">
                            ≈ {formatCurrency(toCZK(origAmount, cur), 'CZK')}
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {filteredTransactions.length > visibleLimit && (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + 80)}
                  className="rounded-xl bg-subtle px-4 py-2 text-xs font-medium text-ink hover:bg-ink hover:text-canvas"
                >
                  Показать ещё ({filteredTransactions.length - visibleLimit})
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Add / Edit Transaction Modal */}
      <BottomSheet
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        maxWidthClass="sm:max-w-lg"
      >
        <form onSubmit={handleSaveTransaction} className="space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Wallet className="h-4 w-4 text-accent" />
              <span>{editingRow ? 'Редактировать операцию' : 'Новая операция'}</span>
            </h3>
            {editingRow && (
              <button
                type="button"
                onClick={async () => {
                  haptic(10);
                  await finances.remove(editingRow.id);
                  setTxModalOpen(false);
                  notify('Операция удалена', 'neutral');
                }}
                className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs text-rose-400 hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Удалить
              </button>
            )}
          </div>

          {/* Type Segmented Switcher */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-subtle p-1">
            {(
              [
                { id: 'expense', label: 'Расход' },
                { id: 'income', label: 'Доход' },
                { id: 'transfer', label: 'Перевод' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTxType(t.id);
                  if (t.id === 'income') setTxCategory('Příjem');
                  if (t.id === 'transfer') setTxCategory('Korekce rovnováhy');
                }}
                className={cn(
                  'rounded-lg py-1.5 text-xs font-medium transition-colors',
                  txType === t.id ? 'bg-accent text-accent-fg' : 'text-secondary hover:text-ink'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Amount + Currency + Date */}
          <div className="grid grid-cols-12 gap-2">
            <input
              autoFocus
              type="number"
              step="0.01"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              placeholder="Сумма"
              className="col-span-5 rounded-xl bg-subtle px-3.5 py-2.5 font-mono text-sm font-semibold text-ink focus:outline-none"
            />
            <select
              value={txCurrency}
              onChange={(e) => setTxCurrency(e.target.value)}
              className="col-span-3 rounded-xl bg-subtle px-2.5 py-2.5 font-mono text-xs text-ink focus:outline-none"
            >
              <option value="CZK">CZK</option>
              <option value="EUR">EUR</option>
              <option value="USD">USD</option>
            </select>
            <DateDMYPicker
              value={txDate}
              onChange={setTxDate}
              ariaLabel="Дата операции"
              className="col-span-4 rounded-xl bg-subtle px-2.5 py-2.5 text-xs ring-0"
            />
          </div>

          {/* Visual Category Picker (for Expenses) */}
          {txType === 'expense' && (
            <div>
              <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                Категория
              </label>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {QUICK_EXPENSE_CATEGORIES.map((c) => {
                  const active = txCategory.toLowerCase() === c.value.toLowerCase();
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => {
                        haptic(6);
                        setTxCategory(c.value);
                      }}
                      className={cn(
                        'flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-left text-[11px] font-medium transition-colors',
                        active
                          ? 'bg-accent/20 text-accent ring-1 ring-accent/50'
                          : 'bg-subtle text-secondary hover:text-ink'
                      )}
                    >
                      <span style={{ color: c.color }}>
                        <CategoryIcon icon={c.icon} className="h-3.5 w-3.5 shrink-0" />
                      </span>
                      <span className="truncate">{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Note */}
          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
              Заметка (за что заплатил / источник)
            </label>
            <input
              type="text"
              value={txNote}
              onChange={(e) => setTxNote(e.target.value)}
              placeholder="Например, Albert продукты / Домен / Зарплата…"
              className="w-full rounded-xl bg-subtle px-3.5 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setTxModalOpen(false)}
              className="rounded-xl bg-subtle px-4 py-2 text-xs text-secondary"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-accent-fg"
            >
              {editingRow ? 'Сохранить' : 'Добавить'}
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Cashyou CSV Import Preview Modal */}
      <BottomSheet
        open={Boolean(importPreview)}
        onClose={() => {
          if (!importing) setImportPreview(null);
        }}
        maxWidthClass="sm:max-w-md"
      >
        {importPreview && (
          <div className="space-y-4 p-6">
            <h3 className="text-base font-semibold text-ink">Импорт Cashyou CSV</h3>
            <p className="text-xs text-secondary">
              Файл: <strong className="text-ink">{importPreview.fileName}</strong>
              <br />
              Найдено строк: <strong>{importPreview.totalParsed}</strong> · новых:{' '}
              <strong className="text-accent">{importPreview.newRows.length}</strong>
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={importing}
                onClick={() => setImportPreview(null)}
                className="rounded-xl bg-subtle px-4 py-2 text-xs text-secondary"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={importing || importPreview.newRows.length === 0}
                onClick={() => void handleConfirmCsvImport()}
                className="rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-accent-fg disabled:opacity-50"
              >
                {importing ? 'Импорт…' : `Импортировать (${importPreview.newRows.length})`}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
