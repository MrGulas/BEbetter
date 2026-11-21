'use client';

import React, { useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { motion } from 'framer-motion';
import { Check, FileSpreadsheet, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { FinanceRow } from '@/lib/schema';
import { cn, formatCurrency, todayISO } from '@/lib/utils';

interface ParsedCashyouRow {
  date: string;
  category: string;
  amount: number;
  currency: string;
  type: 'expense' | 'income';
  note: string | null;
}

function normalizeDateString(raw: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // Handle DD.MM.YYYY or DD/MM/YYYY
  const eu = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (eu) {
    const day = eu[1].padStart(2, '0');
    const month = eu[2].padStart(2, '0');
    const year = eu[3].length === 2 ? `20${eu[3]}` : eu[3];
    return `${year}-${month}-${day}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  return todayISO();
}

function findColumn(row: Record<string, string>, candidates: string[]): string {
  const entries = Object.entries(row);
  for (const cand of candidates) {
    const found = entries.find(
      ([k]) => k.trim().toLowerCase() === cand.toLowerCase()
    );
    if (found && found[1] != null) return String(found[1]).trim();
  }
  for (const cand of candidates) {
    const found = entries.find(([k]) =>
      k.trim().toLowerCase().includes(cand.toLowerCase())
    );
    if (found && found[1] != null) return String(found[1]).trim();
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
    (r.type || 'expense').trim().toLowerCase(),
    (r.note || '').trim().toLowerCase(),
  ].join('|');
}

export function FinancesModule() {
  const { notify } = useSync();
  const finances = useTable('finances');
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const [period, setPeriod] = useState<'month' | 'all'>('month');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  // Manual form
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('CZK');
  const [category, setCategory] = useState('Food');
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(todayISO());

  // Cashyou CSV import preview
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    totalParsed: number;
    newRows: ParsedCashyouRow[];
  } | null>(null);
  const [importing, setImporting] = useState(false);

  const currentMonth = todayISO().slice(0, 7);

  const scopedRows = useMemo(() => {
    if (period === 'all') return finances.rows;
    return finances.rows.filter((r) => r.date?.startsWith(currentMonth));
  }, [currentMonth, finances.rows, period]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    const byCategory = new Map<string, number>();

    for (const row of scopedRows) {
      const val = Math.abs(Number(row.amount) || 0);
      if (row.type === 'income') {
        income += val;
      } else {
        expense += val;
        const cat = row.category?.trim() || 'Без категории';
        byCategory.set(cat, (byCategory.get(cat) ?? 0) + val);
      }
    }

    const categories = Array.from(byCategory.entries())
      .map(([name, sum]) => ({
        name,
        sum,
        pct: expense > 0 ? Math.round((sum / expense) * 100) : 0,
      }))
      .sort((a, b) => b.sum - a.sum);

    return { income, expense, balance: income - expense, categories };
  }, [scopedRows]);

  const visibleTransactions = useMemo(() => {
    if (selectedCategory === 'ALL') return scopedRows;
    return scopedRows.filter(
      (r) => (r.category?.trim() || 'Без категории') === selectedCategory
    );
  }, [scopedRows, selectedCategory]);

  // Parse Cashyou CSV on client via papaparse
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

          const rawAmountStr = findColumn(raw, [
            'amount',
            'sum',
            'сумма',
            'value',
            'total',
          ])
            .replace(/\s+/g, '')
            .replace(',', '.');

          const numericAmount = parseFloat(rawAmountStr.replace(/[^\d.-]/g, ''));
          if (!Number.isFinite(numericAmount) || numericAmount === 0) continue;

          const rawDate = findColumn(raw, ['date', 'дата', 'created', 'time']);
          const rawCategory =
            findColumn(raw, ['category', 'категория', 'tag', 'group']) || 'Other';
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

          let txType: 'expense' | 'income' = 'expense';
          if (
            rawType.includes('inc') ||
            rawType.includes('доход') ||
            rawType.includes('приход') ||
            rawType === '+'
          ) {
            txType = 'income';
          } else if (
            rawType.includes('exp') ||
            rawType.includes('расход') ||
            rawType === '-'
          ) {
            txType = 'expense';
          } else if (numericAmount > 0 && rawType === '' && rawAmountStr.startsWith('+')) {
            txType = 'income';
          }

          const item: ParsedCashyouRow = {
            date: rawDate ? normalizeDateString(rawDate) : todayISO(),
            category: rawCategory,
            amount: Math.abs(numericAmount),
            currency: rawCurrency.slice(0, 3) || 'CZK',
            type: txType,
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

  // Batch upload new Cashyou rows straight to Cloudflare D1 (/api/db/finances)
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

      // Send in chunks of 40 directly to /api/db/finances for fast D1 batch upsert
      const chunkSize = 40;
      let sentToD1 = true;

      if (typeof navigator !== 'undefined' && navigator.onLine) {
        for (let i = 0; i < payload.length; i += chunkSize) {
          const res = await fetch('/api/db/finances', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload.slice(i, i + chunkSize)),
          });
          if (!res.ok) {
            sentToD1 = false;
            break;
          }
        }
      } else {
        sentToD1 = false;
      }

      if (sentToD1) {
        await finances.refresh();
      } else {
        // Offline fallback: enqueue through optimisticUpsert
        for (const item of payload) {
          await finances.upsert({ ...item });
        }
      }

      notify(`Импортировано новых транзакций Cashyou: ${payload.length}`, 'success');
      setImportPreview(null);
    } catch {
      notify('Ошибка при сохранении CSV в D1', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Balance Instrumentation + Period Switcher + Cashyou CSV Import */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1 shadow-gallery">
          {(
            [
              { id: 'month', label: `Месяц (${currentMonth})` },
              { id: 'all', label: 'За всё время' },
            ] as const
          ).map((p) => {
            const active = period === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  haptic(10);
                  setPeriod(p.id);
                }}
                className={cn(
                  'relative rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors',
                  active ? 'text-ink' : 'text-secondary hover:text-ink'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="fin-period-pill"
                    transition={springSnappy}
                    className="absolute inset-0 rounded-xl bg-subtle"
                  />
                )}
                <span className="relative z-10">{p.label}</span>
              </button>
            );
          })}
        </div>

        <div>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvSelect}
            className="hidden"
          />
          <motion.button
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(10);
              csvInputRef.current?.click();
            }}
            className="inline-flex items-center gap-2 rounded-pill bg-ink px-4 py-2 text-xs font-medium text-canvas shadow-gallery hover:opacity-90"
          >
            <Upload className="h-3.5 w-3.5 text-accent" />
            <span>Импорт CSV (Cashyou)</span>
          </motion.button>
        </div>
      </div>

      {/* Cashyou CSV Import Confirmation Banner */}
      {importPreview && (
        <Card className="border border-accent/30">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="mt-0.5 h-5 w-5 text-accent" />
              <div>
                <h3 className="text-sm font-medium text-ink">{importPreview.fileName}</h3>
                <p className="mt-0.5 font-mono text-xs text-secondary">
                  Распознано строк: {importPreview.totalParsed} · Новых (без дублей):{' '}
                  <strong className="text-ink">{importPreview.newRows.length}</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="rounded-pill bg-subtle px-4 py-2 text-xs font-medium text-secondary hover:text-ink"
              >
                Отмена
              </button>
              <motion.button
                whileTap={{ scale: 0.94 }}
                transition={springSnappy}
                type="button"
                disabled={importing || importPreview.newRows.length === 0}
                onClick={() => void handleConfirmCsvImport()}
                className="inline-flex items-center gap-1.5 rounded-pill bg-accent px-4 py-2 text-xs font-medium text-accent-fg disabled:opacity-50"
              >
                {importing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>Отправить в D1 ({importPreview.newRows.length})</span>
              </motion.button>
            </div>
          </div>
        </Card>
      )}

      {/* Balance Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Текущий баланс</div>
          <div className="mt-2 font-mono text-3xl font-medium tracking-tight text-ink">
            {formatCurrency(totals.balance, 'CZK')}
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Доходы</div>
          <div className="mt-2 font-mono text-3xl font-medium tracking-tight text-emerald-600 dark:text-emerald-400">
            +{formatCurrency(totals.income, 'CZK')}
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Расходы</div>
          <div className="mt-2 font-mono text-3xl font-medium tracking-tight text-accent">
            −{formatCurrency(totals.expense, 'CZK')}
          </div>
        </Card>
      </div>

      {/* Category Breakdown */}
      <Card>
        <SectionLabel
          action={
            selectedCategory !== 'ALL' ? (
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className="font-mono text-[11px] text-accent"
              >
                Сбросить фильтр ({selectedCategory})
              </button>
            ) : null
          }
        >
          Расходы по категориям
        </SectionLabel>

        {totals.categories.length === 0 ? (
          <p className="py-5 text-center text-sm text-muted">
            Расходов за выбранный период нет.
          </p>
        ) : (
          <div className="space-y-3">
            {totals.categories.map((cat) => {
              const active = selectedCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setSelectedCategory(active ? 'ALL' : cat.name);
                  }}
                  className={cn(
                    'block w-full rounded-2xl p-2.5 text-left transition-colors',
                    active ? 'bg-subtle' : 'hover:bg-subtle/50'
                  )}
                >
                  <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-ink">{cat.name}</span>
                    <span className="font-mono text-secondary">
                      {formatCurrency(cat.sum, 'CZK')} · {cat.pct}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-subtle">
                    <motion.div
                      initial={false}
                      animate={{ width: `${cat.pct}%` }}
                      transition={springSnappy}
                      className={cn(
                        'h-full rounded-full',
                        active ? 'bg-accent' : 'bg-ink'
                      )}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {/* Manual Entry + Transaction List */}
      <Card>
        <SectionLabel>Транзакции ({visibleTransactions.length})</SectionLabel>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const val = Number(amount);
            if (!Number.isFinite(val) || val <= 0) return;
            haptic(10);
            await finances.upsert({
              date: date || todayISO(),
              amount: val,
              currency,
              category: category.trim() || 'Other',
              type,
              note: note.trim() || null,
            });
            setAmount('');
            setNote('');
          }}
          className="mb-6 grid grid-cols-2 gap-2.5 sm:grid-cols-12"
        >
          <input
            type="number"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Сумма"
            className="rounded-2xl bg-subtle px-3.5 py-2.5 font-mono text-sm text-ink focus:outline-none sm:col-span-2"
          />
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
          >
            <option value="CZK">CZK</option>
            <option value="EUR">EUR</option>
            <option value="USD">USD</option>
          </select>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Категория"
            className="rounded-2xl bg-subtle px-3.5 py-2.5 text-xs text-ink focus:outline-none sm:col-span-2"
          />
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Комментарий"
            className="rounded-2xl bg-subtle px-3.5 py-2.5 text-xs text-ink focus:outline-none sm:col-span-2"
          />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-2xl bg-subtle px-2.5 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'expense' | 'income')}
            className="rounded-2xl bg-subtle px-2.5 py-2.5 text-xs text-ink focus:outline-none sm:col-span-1"
          >
            <option value="expense">−</option>
            <option value="income">+</option>
          </select>
          <button
            type="submit"
            className="col-span-2 flex items-center justify-center rounded-2xl bg-ink py-2.5 text-canvas sm:col-span-1"
            aria-label="Добавить транзакцию"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>

        {visibleTransactions.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            Транзакций пока нет. Добавьте запись вручную или импортируйте CSV из Cashyou.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {visibleTransactions.slice(0, 60).map((row) => (
              <li
                key={row.id}
                className="group flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 transition-colors hover:bg-subtle/60"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-ink">
                      {row.category || 'Без категории'}
                    </span>
                    <span className="font-mono text-[11px] text-muted">{row.date}</span>
                  </div>
                  {row.note && <p className="text-xs text-secondary">{row.note}</p>}
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      'font-mono text-sm font-medium',
                      row.type === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-ink'
                    )}
                  >
                    {row.type === 'income' ? '+' : '−'}
                    {formatCurrency(Math.abs(Number(row.amount) || 0), row.currency || 'CZK')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      void finances.remove(row.id);
                    }}
                    className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
