'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  Check,
  Copy,
  Loader2,
  Plus,
  QrCode,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useSuccessFeedback } from '@/components/ui/ApplePayFeedback';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Card } from '@/components/ui/Card';
import { CollapsibleSection } from '@/components/ui/CollapsibleSection';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { TripExpenseRow } from '@/lib/schema';
import {
  buildSpaydPayload,
  calculateMinimalSettlements,
  czechAccountToIban,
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
  }) => Promise<{ ok: boolean; error?: string }>;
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
  const { triggerSuccess } = useSuccessFeedback();

  const [newPerson, setNewPerson] = useState('');

  // Add Expense form — NO automatic pre-selection for payer or split, no clutter date input!
  const [title, setTitle] = useState('');
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('CZK');
  const [category, setCategory] = useState('Food');
  const [splitMode, setSplitMode] = useState<'none' | 'all' | 'custom'>('none');
  const [splitMembers, setSplitMembers] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [missingShake, setMissingShake] = useState<'payer' | 'split' | null>(null);

  // Receipt scanner state
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState<string | null>(null);

  // QR Modal state (Czech domestic account number, e.g. 123456789/0800)
  const [qrTransfer, setQrTransfer] = useState<SettlementTransfer | null>(null);
  const [accountInput, setAccountInput] = useState('');
  const [copiedAccount, setCopiedAccount] = useState(false);

  // Clear paidBy if that participant was removed
  useEffect(() => {
    if (paidBy && !participants.includes(paidBy)) {
      setPaidBy(null);
    }
  }, [paidBy, participants]);

  const settlement = useMemo(
    () => calculateMinimalSettlements(expenses, participants),
    [expenses, participants]
  );

  const debtTotalsByCurrency = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tr of settlement.transfers) {
      map[tr.currency] = +(Number(map[tr.currency] || 0) + tr.amount).toFixed(2);
    }
    return map;
  }, [settlement.transfers]);

  const handleAddParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPerson.trim();
    if (!clean || participants.includes(clean)) return;
    haptic(10);
    await onSaveMeta({
      ...meta,
      participants: [...participants, clean],
    });
    setNewPerson('');
  };

  const handleRemoveParticipant = async (name: string) => {
    if (participants.length <= 1) return;
    haptic(10);
    await onSaveMeta({
      ...meta,
      participants: participants.filter((p) => p !== name),
    });
  };

  const toggleSplitMember = (name: string) => {
    haptic(10);
    setMissingShake(null);
    setSplitMode('custom');
    setSplitMembers((prev) => {
      const next = prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name];
      if (next.length === 0) setSplitMode('none');
      return next;
    });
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
    setFeedback(null);

    if (!paidBy) {
      haptic([20, 30, 20]);
      setMissingShake('payer');
      setFeedback({ tone: 'err', text: 'Сначала выберите, кто платил.' });
      return;
    }

    if (splitMode === 'none' || (splitMode === 'custom' && splitMembers.length === 0)) {
      haptic([20, 30, 20]);
      setMissingShake('split');
      setFeedback({ tone: 'err', text: 'Выберите, на кого делим трату.' });
      return;
    }

    const normalizedAmt = amount.replace(/\s+/g, '').replace(',', '.');
    const val = Number(normalizedAmt);
    if (!Number.isFinite(val) || val <= 0) {
      setFeedback({ tone: 'err', text: 'Введите корректную сумму больше 0.' });
      return;
    }

    const activePayer = paidBy.trim();
    const splitValue = splitMode === 'all' ? 'all' : splitMembers.join(', ');

    haptic(10);
    setSubmitting(true);

    try {
      const result = await onAddExpense({
        title: title.trim() || category || 'Расход',
        paid_by: activePayer,
        amount: val,
        currency,
        category,
        split_between: splitValue,
        date: todayISO(),
      });

      if (!result.ok) {
        setFeedback({
          tone: 'err',
          text: result.error || 'Не удалось сохранить трату в базу.',
        });
        return;
      }

      setTitle('');
      setAmount('');
      setPaidBy(null);
      setSplitMode('none');
      setSplitMembers([]);
      setMissingShake(null);
      setScanStatus(null);
      triggerSuccess(`Добавлено · ${formatCurrency(val, currency)}`);
      setFeedback({
        tone: 'ok',
        text: `Сохранено: ${formatCurrency(val, currency)} (${activePayer})`,
      });
      setTimeout(() => setFeedback(null), 3500);
    } finally {
      setSubmitting(false);
    }
  };

  const openQrForTransfer = (transfer: SettlementTransfer) => {
    haptic(10);
    const savedAcc = meta.memberIbans[transfer.to] || '';
    setAccountInput(savedAcc);
    setQrTransfer(transfer);
    setCopiedAccount(false);
  };

  const saveRecipientAccount = async () => {
    if (!qrTransfer || !accountInput.trim()) return;
    haptic(10);
    await onSaveMeta({
      ...meta,
      memberIbans: {
        ...meta.memberIbans,
        [qrTransfer.to]: accountInput.trim(),
      },
    });
  };

  const parsedAccount = useMemo(
    () => czechAccountToIban(accountInput),
    [accountInput]
  );

  const spaydString =
    qrTransfer && parsedAccount.isValid && parsedAccount.iban
      ? buildSpaydPayload({
          iban: parsedAccount.iban,
          amount: qrTransfer.amount,
          currency: qrTransfer.currency || 'CZK',
          message: `${tripTitle} ${qrTransfer.from}`,
        })
      : '';

  return (
    <div className="space-y-6">
      {/* Participants Bar (collapsible) */}
      <CollapsibleSection
        title="Участники поездки"
        subtitle={`${participants.length} чел.: ${participants.join(', ')}`}
        icon={<Users className="h-4 w-4" />}
        defaultOpen
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {participants.map((person) => (
            <span
              key={person}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-pill bg-subtle px-4 py-1.5 text-sm font-medium text-ink"
            >
              <span>{person}</span>
              {participants.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleRemoveParticipant(person)}
                  aria-label={`Удалить ${person}`}
                  className="text-muted hover:text-accent"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </span>
          ))}

          <form onSubmit={handleAddParticipant} className="inline-flex items-center gap-2">
            <input
              type="text"
              value={newPerson}
              onChange={(e) => setNewPerson(e.target.value)}
              placeholder="Добавить друга..."
              className="h-10 w-40 rounded-pill bg-subtle px-4 text-base text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 sm:text-sm"
            />
            <button
              type="submit"
              aria-label="Добавить участника"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-canvas"
            >
              <UserPlus className="h-4 w-4" />
            </button>
          </form>
        </div>
      </CollapsibleSection>

      {/* Minimal Settlements ("Кто кому должен") + QR Platba */}
      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">
            Кто кому должен
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-ink">
            {Object.entries(debtTotalsByCurrency).length === 0 ? (
              <span className="text-muted">Итого к оплате: 0 CZK</span>
            ) : (
              Object.entries(debtTotalsByCurrency).map(([cur, tot]) => (
                <span key={cur} className="rounded-pill bg-subtle px-3 py-1.5 font-medium">
                  Итого: <RollingNumber value={tot} suffix={` ${cur}`} />
                </span>
              ))
            )}
          </div>
        </div>

        {settlement.transfers.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted">
            {participants.length <= 1
              ? 'Добавьте друзей выше, чтобы автоматически делить расходы и видеть долги.'
              : 'Все в расчёте — долгов нет.'}
          </p>
        ) : (
          <div className="space-y-3">
            {settlement.transfers.map((tr, idx) => (
              <div
                key={`${tr.from}-${tr.to}-${tr.currency}-${idx}`}
                className="flex flex-col justify-between gap-3 rounded-2xl bg-subtle/60 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-center justify-between gap-3 sm:justify-start">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink">
                    <span>{tr.from}</span>
                    <ArrowRight className="h-4 w-4 text-accent" />
                    <span>{tr.to}</span>
                  </div>
                  <span className="font-mono text-base font-semibold text-ink sm:hidden">
                    <RollingNumber value={tr.amount} suffix={` ${tr.currency}`} />
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="hidden font-mono text-base font-semibold text-ink sm:inline">
                    <RollingNumber value={tr.amount} suffix={` ${tr.currency}`} />
                  </span>
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => openQrForTransfer(tr)}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-ink px-4 text-sm font-medium text-canvas shadow-gallery hover:opacity-90 sm:w-auto"
                  >
                    <QrCode className="h-4 w-4 text-accent" />
                    <span>Оплатить по QR</span>
                  </motion.button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Add Expense + Gemini Vision Receipt Scanner */}
      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">
            Добавить трату
          </h2>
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
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              type="button"
              disabled={scanning}
              onClick={() => {
                haptic(10);
                fileInputRef.current?.click();
              }}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-accent px-4 text-sm font-medium text-accent-fg shadow-gallery disabled:opacity-60 sm:w-auto"
            >
              {scanning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
              <span>{scanning ? 'Распознаю чек...' : 'Сканировать чек'}</span>
            </motion.button>
          </div>
        </div>

        {scanStatus && (
          <div className="mb-4 rounded-2xl bg-subtle px-4 py-3 text-xs font-medium text-ink">
            {scanStatus}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Hero Amount + Currency Selector (CZK / EUR / USD) + Underlined Title Input */}
          <div className="rounded-2xl bg-subtle/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-[140px] flex-1">
                <label className="block font-mono text-[10px] uppercase tracking-wider text-muted">
                  Сумма
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0"
                  className="mt-1 w-full bg-transparent font-mono text-3xl font-semibold tracking-tight text-ink placeholder:text-muted/50 focus:outline-none"
                />
              </div>

              <div className="inline-grid grid-cols-3 gap-1 rounded-xl bg-surface p-1 shadow-gallery">
                {(['CZK', 'EUR', 'USD'] as const).map((cur) => {
                  const active = currency === cur;
                  return (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setCurrency(cur);
                      }}
                      className={cn(
                        'rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors',
                        active ? 'bg-ink text-canvas' : 'text-secondary hover:text-ink'
                      )}
                    >
                      {cur}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3">
              <label className="block font-mono text-[10px] uppercase tracking-wider text-muted">
                За что
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="FlixBus, Ужин, Снеки..."
                className="mt-1 w-full border-b border-ink/25 bg-transparent pb-1.5 text-base text-ink placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none sm:text-sm"
              />
            </div>
          </div>

          {/* Side-by-side Payer + Split + Save Button (wraps cleanly on narrow screens) */}
          <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 lg:grid-cols-12">
            {/* Step 1: Mandatory Payer Chips ("Кто платил") */}
            <div
              className={cn(
                'flex flex-col justify-between space-y-2 rounded-2xl p-3.5 transition-colors lg:col-span-4',
                missingShake === 'payer' ? 'bg-accent/10 ring-1 ring-accent' : 'bg-subtle/45'
              )}
            >
              <div className="text-xs font-medium text-ink">
                1. Кто платил?{' '}
                {!paidBy && <span className="font-normal text-accent">(выберите)</span>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {settlement.allPeople.map((p) => {
                  const active = paidBy === p;
                  return (
                    <button
                      key={`payer-${p}`}
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setMissingShake(null);
                        setPaidBy(p);
                      }}
                      className={cn(
                        'inline-flex min-h-[38px] items-center gap-1.5 rounded-pill px-3.5 py-1.5 text-sm font-medium transition-colors',
                        active
                          ? 'bg-ink text-canvas shadow-gallery'
                          : 'bg-surface text-secondary shadow-gallery hover:text-ink'
                      )}
                    >
                      {active && <Check className="h-3.5 w-3.5 text-accent" />}
                      <span>{p}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Mandatory Split Between Chips ("На кого делим") */}
            <div
              className={cn(
                'flex flex-col justify-between space-y-2 rounded-2xl p-3.5 transition-colors lg:col-span-5',
                missingShake === 'split' ? 'bg-accent/10 ring-1 ring-accent' : 'bg-subtle/45'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-ink">
                  2. На кого делим?{' '}
                  {splitMode === 'none' && (
                    <span className="font-normal text-accent">(выберите)</span>
                  )}
                </div>
                {(() => {
                  const parsedAmt = Number(amount.replace(/\s+/g, '').replace(',', '.'));
                  const count =
                    splitMode === 'all'
                      ? settlement.allPeople.length
                      : splitMode === 'custom'
                        ? splitMembers.length
                        : 0;
                  if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || count === 0) return null;
                  return (
                    <span className="font-mono text-xs font-medium text-accent">
                      {count === 1
                        ? `целиком ${formatCurrency(parsedAmt, currency)}`
                        : `по ${formatCurrency(parsedAmt / count, currency)} / чел.`}
                    </span>
                  );
                })()}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setMissingShake(null);
                    setSplitMode('all');
                    setSplitMembers([]);
                  }}
                  className={cn(
                    'min-h-[38px] rounded-pill px-3.5 py-1.5 text-xs font-medium transition-colors',
                    splitMode === 'all'
                      ? 'bg-ink text-canvas shadow-gallery'
                      : 'bg-surface text-secondary shadow-gallery hover:text-ink'
                  )}
                >
                  На всех ({settlement.allPeople.length})
                </button>
                {settlement.allPeople.map((p) => {
                  const selected = splitMode === 'custom' && splitMembers.includes(p);
                  return (
                    <button
                      key={`split-${p}`}
                      type="button"
                      onClick={() => toggleSplitMember(p)}
                      className={cn(
                        'min-h-[38px] rounded-pill px-3.5 py-1.5 text-xs font-medium transition-colors',
                        selected
                          ? 'bg-accent text-accent-fg shadow-gallery'
                          : 'bg-surface text-secondary shadow-gallery hover:text-ink'
                      )}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 3: Save Button inline on desktop, full-width below on mobile */}
            <motion.button
              whileTap={{ scale: 0.98 }}
              transition={springSnappy}
              disabled={submitting}
              type="submit"
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-ink px-5 text-sm font-medium text-canvas disabled:opacity-50 md:col-span-2 lg:col-span-3"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>{submitting ? 'Сохраняю...' : 'Сохранить трату'}</span>
            </motion.button>
          </div>

          {feedback && (
            <div
              className={cn(
                'flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-medium',
                feedback.tone === 'ok'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  : 'bg-accent/15 text-accent'
              )}
            >
              {feedback.tone === 'ok' ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </form>
      </Card>

      {/* Expense History (collapsible) */}
      <CollapsibleSection
        title="История трат"
        subtitle={
          Object.entries(settlement.totalsByCurrency).length > 0
            ? `Записей: ${expenses.length} · всего потрачено ${Object.entries(
                settlement.totalsByCurrency
              )
                .map(([cur, tot]) => formatCurrency(tot, cur))
                .join(' + ')}`
            : `Записей: ${expenses.length}`
        }
        defaultOpen
      >

        {expenses.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            Трат пока нет — добавьте первую или отсканируйте чек.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {expenses.map((exp) => {
              const cur = exp.currency || 'CZK';
              const amt = Number(exp.amount) || 0;
              const rawSplit = (exp.split_between || 'all').trim();
              const targets =
                !rawSplit || rawSplit.toLowerCase() === 'all'
                  ? settlement.allPeople
                  : rawSplit
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean);
              const splitCount = Math.max(1, targets.length);
              const shareAmt = amt / splitCount;
              const splitLabel =
                splitCount === 1
                  ? `целиком на ${targets[0]}`
                  : `поровну на ${splitCount} (${targets.join(', ')}) · по ${formatCurrency(
                      shareAmt,
                      cur
                    )}`;

              return (
                <li
                  key={exp.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-subtle/50 px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-ink">
                      {exp.title || exp.category || 'Расход'}
                    </div>
                    <div className="mt-0.5 text-xs text-secondary">
                      Платил <strong className="font-medium text-ink">{exp.paid_by}</strong> ·{' '}
                      {splitLabel}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="font-mono text-sm font-semibold text-ink">
                      {formatCurrency(amt, cur)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        void onDeleteExpense(exp.id);
                      }}
                      aria-label="Удалить расход"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-accent"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CollapsibleSection>

      {/* Czech QR Platba (SPAYD) Native iOS Bottom Sheet */}
      <BottomSheet
        open={Boolean(qrTransfer)}
        onClose={() => setQrTransfer(null)}
        maxWidthClass="sm:max-w-sm"
      >
        {qrTransfer && (
          <div className="p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <div className="font-mono text-xs uppercase tracking-wider text-accent">
                    QR Platba · SPAYD 1.0
                  </div>
                  <h3 className="mt-0.5 text-base font-medium text-ink">
                    {qrTransfer.from} → {qrTransfer.to}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setQrTransfer(null)}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="my-4 flex flex-col items-center rounded-2xl bg-white p-5 shadow-inner">
                {parsedAccount.isValid && spaydString ? (
                  <>
                    <QRCodeSVG value={spaydString} size={220} level="M" />
                    <div className="mt-3 font-mono text-2xl font-semibold text-[#141413]">
                      {formatCurrency(qrTransfer.amount, qrTransfer.currency)}
                    </div>
                  </>
                ) : (
                  <div className="py-10 text-center">
                    <QrCode className="mx-auto mb-2 h-10 w-10 text-[#141413]/25" />
                    <p className="text-sm font-medium text-[#141413]">
                      Введите номер чешского счёта
                    </p>
                    <p className="mt-1 font-mono text-xs text-[#141413]/60">
                      например: 123456789/0800
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-secondary">
                  Чешский счёт получателя ({qrTransfer.to})
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={accountInput}
                    onChange={(e) => setAccountInput(e.target.value)}
                    placeholder="123456789/0800"
                    className="h-11 flex-1 rounded-xl bg-subtle px-3.5 font-mono text-base text-ink focus:outline-none sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => void saveRecipientAccount()}
                    title="Сохранить счёт"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-subtle text-ink hover:bg-ink hover:text-canvas"
                  >
                    <Check className="h-5 w-5" />
                  </button>
                </div>

                {accountInput.trim() && !parsedAccount.isValid && (
                  <p className="text-xs text-accent">
                    Формат чешского счёта: номер/код банка (напр. 123456789/0800 или 19-2000145399/0800)
                  </p>
                )}

                <button
                  type="button"
                  disabled={!accountInput.trim()}
                  onClick={async () => {
                    haptic(10);
                    try {
                      await navigator.clipboard.writeText(accountInput.trim());
                      setCopiedAccount(true);
                      setTimeout(() => setCopiedAccount(false), 2000);
                    } catch {
                      // ignore
                    }
                  }}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-ink text-sm font-medium text-canvas disabled:opacity-45"
                >
                  <Copy className="h-4 w-4" />
                  <span>
                    {copiedAccount ? 'Номер счёта скопирован' : 'Скопировать номер счёта'}
                  </span>
                </button>
              </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
