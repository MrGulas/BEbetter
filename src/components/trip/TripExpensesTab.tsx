'use client';

import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRight,
  Camera,
  Check,
  Copy,
  Loader2,
  Plus,
  QrCode,
  Trash2,
  X,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import type { TripExpenseRow } from '@/lib/schema';
import {
  buildSpaydPayload,
  calculateMinimalSettlements,
  type SettlementTransfer,
  type TripMetadataEnvelope,
} from '@/lib/trip-utils';
import { cn, formatCurrency, todayISO } from '@/lib/utils';

interface TripExpensesTabProps {
  tripTitle: string;
  expenses: TripExpenseRow[];
  meta: TripMetadataEnvelope;
  ownerIban: string | null;
  onAddExpense: (payload: {
    title: string;
    paid_by: string;
    amount: number;
    currency: string;
    category: string;
    split_between: string;
    date: string;
  }) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onSaveMeta: (next: TripMetadataEnvelope) => Promise<void>;
}

export function TripExpensesTab({
  tripTitle,
  expenses,
  meta,
  ownerIban,
  onAddExpense,
  onDeleteExpense,
  onSaveMeta,
}: TripExpensesTabProps) {
  const participants = meta.participants.length > 0 ? meta.participants : ['Vanya'];
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Add Expense form
  const [title, setTitle] = useState('');
  const [paidBy, setPaidBy] = useState(participants[0] || 'Vanya');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('CZK');
  const [category, setCategory] = useState('Food');
  const [date, setDate] = useState(todayISO());
  const [splitMembers, setSplitMembers] = useState<string[]>([]); // empty = all
  const [submitting, setSubmitting] = useState(false);

  // Receipt scanner state
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState<string | null>(null);

  // QR Modal state
  const [qrTransfer, setQrTransfer] = useState<SettlementTransfer | null>(null);
  const [ibanInput, setIbanInput] = useState('');
  const [copiedIban, setCopiedIban] = useState(false);

  const settlement = useMemo(
    () => calculateMinimalSettlements(expenses, participants),
    [expenses, participants]
  );

  const toggleSplitMember = (name: string) => {
    haptic(10);
    setSplitMembers((prev) =>
      prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name]
    );
  };

  const handleReceiptScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    haptic(10);
    setScanning(true);
    setScanStatus('Gemini Vision распознаёт чек...');

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/scan-receipt', {
        method: 'POST',
        body: formData,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        receipt?: {
          merchant: string;
          amount: number;
          currency: string;
          category: string;
          date: string | null;
        };
        error?: string;
      };

      if (!res.ok || !json.ok || !json.receipt) {
        setScanStatus(json.error || 'Не удалось распознать чек');
        return;
      }

      const r = json.receipt;
      if (r.merchant) setTitle(r.merchant);
      if (r.amount > 0) setAmount(String(r.amount));
      if (r.currency) setCurrency(r.currency);
      if (r.category) setCategory(r.category);
      if (r.date) setDate(r.date);
      haptic([10, 25, 10]);
      setScanStatus(`Распознано: ${r.merchant} · ${r.amount} ${r.currency}`);
    } catch {
      setScanStatus('Ошибка сети при сканировании чека');
    } finally {
      setScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(amount);
    if (!paidBy.trim() || !Number.isFinite(val) || val <= 0) return;

    haptic(10);
    setSubmitting(true);
    try {
      await onAddExpense({
        title: title.trim() || category || 'Расход',
        paid_by: paidBy.trim(),
        amount: val,
        currency,
        category,
        split_between: splitMembers.length > 0 ? splitMembers.join(', ') : 'all',
        date: date || todayISO(),
      });
      setTitle('');
      setAmount('');
      setScanStatus(null);
    } finally {
      setSubmitting(false);
    }
  };

  const openQrForTransfer = (transfer: SettlementTransfer) => {
    haptic(10);
    const savedIban =
      meta.memberIbans[transfer.to] ||
      (transfer.to === participants[0] ? ownerIban || '' : '') ||
      ownerIban ||
      '';
    setIbanInput(savedIban);
    setQrTransfer(transfer);
    setCopiedIban(false);
  };

  const saveRecipientIban = async () => {
    if (!qrTransfer || !ibanInput.trim()) return;
    haptic(10);
    await onSaveMeta({
      ...meta,
      memberIbans: {
        ...meta.memberIbans,
        [qrTransfer.to]: ibanInput.trim().toUpperCase(),
      },
    });
  };

  const spaydString = qrTransfer
    ? buildSpaydPayload({
        iban: ibanInput || ownerIban || 'CZ0000000000000000000000',
        amount: qrTransfer.amount,
        currency: qrTransfer.currency || 'CZK',
        message: `${tripTitle} ${qrTransfer.from}`,
      })
    : '';

  return (
    <div className="space-y-6">
      {/* Totals + Minimal Transfers ("Кто кому сколько должен") */}
      <Card>
        <SectionLabel
          action={
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-ink">
              {Object.entries(settlement.totalsByCurrency).length === 0 ? (
                <span className="text-muted">0 CZK</span>
              ) : (
                Object.entries(settlement.totalsByCurrency).map(([cur, tot]) => (
                  <span key={cur} className="rounded-pill bg-subtle px-2.5 py-0.5">
                    Итого: {formatCurrency(tot, cur)}
                  </span>
                ))
              )}
            </div>
          }
        >
          Минимальные переводы — Кто кому должен
        </SectionLabel>

        {settlement.transfers.length === 0 ? (
          <p className="py-5 text-center text-sm text-muted">
            Все в расчёте — долгов нет.
          </p>
        ) : (
          <div className="space-y-2.5">
            {settlement.transfers.map((tr, idx) => (
              <div
                key={`${tr.from}-${tr.to}-${tr.currency}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-subtle/60 px-4 py-3"
              >
                <div className="flex items-center gap-2.5 text-sm">
                  <span className="font-medium text-ink">{tr.from}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-accent" />
                  <span className="font-medium text-ink">{tr.to}</span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono text-base font-medium text-ink">
                    {formatCurrency(tr.amount, tr.currency)}
                  </span>
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => openQrForTransfer(tr)}
                    className="inline-flex items-center gap-1.5 rounded-pill bg-ink px-3.5 py-1.5 text-xs font-medium text-canvas shadow-gallery hover:opacity-90"
                  >
                    <QrCode className="h-3.5 w-3.5 text-accent" />
                    <span>Оплатить по QR</span>
                  </motion.button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Add Expense + Gemini Vision Receipt Scanner */}
      <Card>
        <SectionLabel
          action={
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleReceiptScan}
                className="hidden"
              />
              <motion.button
                whileTap={{ scale: 0.94 }}
                transition={springSnappy}
                type="button"
                disabled={scanning}
                onClick={() => {
                  haptic(10);
                  fileInputRef.current?.click();
                }}
                className="inline-flex items-center gap-1.5 rounded-pill bg-accent px-3.5 py-1.5 text-xs font-medium text-accent-fg shadow-gallery disabled:opacity-60"
              >
                {scanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                <span>{scanning ? 'Сканирую...' : 'Сканировать чек'}</span>
              </motion.button>
            </div>
          }
        >
          Новая трата
        </SectionLabel>

        {scanStatus && (
          <div className="mb-4 rounded-2xl bg-subtle px-3.5 py-2 font-mono text-xs text-ink">
            {scanStatus}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Место / за что (напр. Luční bouda)"
              className="rounded-2xl bg-subtle px-3.5 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none sm:col-span-4"
            />
            <input
              type="number"
              step="any"
              inputMode="decimal"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Сумма"
              className="rounded-2xl bg-subtle px-3.5 py-2.5 font-mono text-sm text-ink placeholder:text-muted focus:outline-none sm:col-span-2"
            />
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
            >
              <option value="CZK">CZK</option>
              <option value="EUR">EUR</option>
              <option value="PLN">PLN</option>
              <option value="USD">USD</option>
            </select>
            <select
              value={paidBy}
              onChange={(e) => setPaidBy(e.target.value)}
              className="rounded-2xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none sm:col-span-2"
            >
              {settlement.allPeople.map((p) => (
                <option key={p} value={p}>
                  Платил: {p}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted">Делим на:</span>
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setSplitMembers([]);
                }}
                className={cn(
                  'rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                  splitMembers.length === 0
                    ? 'bg-ink text-canvas'
                    : 'bg-subtle text-secondary'
                )}
              >
                Всех ({settlement.allPeople.length})
              </button>
              {settlement.allPeople.map((p) => {
                const selected = splitMembers.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => toggleSplitMember(p)}
                    className={cn(
                      'rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                      selected
                        ? 'bg-accent text-accent-fg'
                        : 'bg-subtle text-secondary hover:text-ink'
                    )}
                  >
                    {p}
                  </button>
                );
              })}
            </div>

            <motion.button
              whileTap={{ scale: 0.95 }}
              transition={springSnappy}
              disabled={submitting}
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-pill bg-ink px-5 py-2 text-xs font-medium text-canvas disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Добавить трату</span>
            </motion.button>
          </div>
        </form>
      </Card>

      {/* Expense List */}
      <Card>
        <SectionLabel>История трат ({expenses.length})</SectionLabel>
        {expenses.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            Трат пока нет — добавьте вручную или отсканируйте чек.
          </p>
        ) : (
          <ul className="space-y-2">
            {expenses.map((exp) => (
              <li
                key={exp.id}
                className="group flex items-center justify-between gap-3 rounded-2xl bg-subtle/45 px-4 py-3"
              >
                <div>
                  <div className="text-sm font-medium text-ink">
                    {exp.title || exp.category || 'Расход'}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted">
                    Платил: {exp.paid_by} · На: {exp.split_between || 'all'} · {exp.date || ''}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-medium text-ink">
                    {formatCurrency(Number(exp.amount) || 0, exp.currency || 'CZK')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      void onDeleteExpense(exp.id);
                    }}
                    aria-label="Удалить расход"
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

      {/* Czech QR Platba (SPAYD) Modal */}
      <AnimatePresence>
        {qrTransfer && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setQrTransfer(null)}
              className="fixed inset-0 bg-ink/30 backdrop-blur-sm dark:bg-black/70"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={springSheet}
              className="relative z-10 w-full max-w-sm rounded-3xl bg-surface p-6 text-ink shadow-dock"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-widest text-accent">
                    QR Platba · SPAYD 1.0
                  </div>
                  <h3 className="mt-0.5 text-base font-medium text-ink">
                    {qrTransfer.from} → {qrTransfer.to}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setQrTransfer(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="my-4 flex flex-col items-center rounded-2xl bg-white p-5 shadow-inner">
                <QRCodeSVG value={spaydString} size={216} level="M" />
                <div className="mt-3 font-mono text-xl font-semibold text-[#141413]">
                  {formatCurrency(qrTransfer.amount, qrTransfer.currency)}
                </div>
              </div>

              {/* Recipient IBAN field */}
              <div className="space-y-2">
                <label className="block font-mono text-[10px] uppercase tracking-wider text-muted">
                  IBAN получателя ({qrTransfer.to})
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={ibanInput}
                    onChange={(e) => setIbanInput(e.target.value)}
                    placeholder="CZ65 0800 0000 ..."
                    className="flex-1 rounded-xl bg-subtle px-3 py-2 font-mono text-xs text-ink focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void saveRecipientIban()}
                    title="Сохранить IBAN для участника"
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-subtle text-ink hover:bg-ink hover:text-canvas"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                </div>

                <div className="break-all rounded-xl bg-subtle/60 px-3 py-2 font-mono text-[10px] text-muted">
                  {spaydString}
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    haptic(10);
                    try {
                      await navigator.clipboard.writeText(ibanInput || ownerIban || '');
                      setCopiedIban(true);
                      setTimeout(() => setCopiedIban(false), 2000);
                    } catch {
                      // ignore
                    }
                  }}
                  className="mt-1 flex w-full items-center justify-center gap-2 rounded-pill bg-ink py-2.5 text-xs font-medium text-canvas"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copiedIban ? 'IBAN скопирован' : 'Скопировать IBAN'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
