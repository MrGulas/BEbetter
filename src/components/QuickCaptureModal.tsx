'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Clock,
  Dumbbell,
  Inbox,
  Loader2,
  Sparkles,
  CalendarClock,
  X,
} from 'lucide-react';
import { optimisticUpsert } from '@/lib/offline-store';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import { cn, formatMinutes, todayISO } from '@/lib/utils';
import type { AiParseResult } from '@/app/api/ai-parse/route';
import { useSync } from './SyncProvider';

export type QuickCaptureTab = 'inbox' | 'ai_parse';

interface QuickCaptureModalProps {
  open: boolean;
  initialTab?: QuickCaptureTab;
  onClose: () => void;
}

const TABS: Array<{
  id: QuickCaptureTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'inbox', label: 'Быстрая мысль в Inbox', icon: Inbox },
  { id: 'ai_parse', label: 'AI-разбор дня', icon: Sparkles },
];

export function QuickCaptureModal({
  open,
  initialTab = 'inbox',
  onClose,
}: QuickCaptureModalProps) {
  const { notify } = useSync();
  const [tab, setTab] = useState<QuickCaptureTab>(initialTab);

  // Inbox tab state
  const [inboxText, setInboxText] = useState('');
  const [inboxType, setInboxType] = useState<'note' | 'idea' | 'link' | 'task'>('note');

  // AI Parse tab state
  const [aiInput, setAiInput] = useState('');
  const [aiDate, setAiDate] = useState(todayISO());
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<AiParseResult | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [isCommitting, setIsCommitting] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setParseError(null);
    }
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const toggleItem = (key: string) => {
    haptic(10);
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveInbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inboxText.trim()) return;
    haptic(10);
    await optimisticUpsert('inbox', {
      created_at: new Date().toISOString(),
      text: inboxText.trim(),
      type: inboxType,
      processed: 0,
    });
    setInboxText('');
    notify('Мысль сохранена в Inbox', 'success');
    onClose();
  };

  const handleRunAiParse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiInput.trim()) return;
    haptic(10);
    setIsParsing(true);
    setParseError(null);
    setParsed(null);
    setExcluded(new Set());

    try {
      const res = await fetch('/api/ai-parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: aiInput.trim(), date: aiDate }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        parsed?: AiParseResult;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.parsed) {
        setParseError(json.error || 'Не удалось разобрать текст.');
        return;
      }
      setParsed(json.parsed);
      haptic([10, 20, 10]);
    } catch {
      setParseError('Нет связи с сервером — AI-разбор требует интернет.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirmParsed = async () => {
    if (!parsed) return;
    haptic([10, 25, 10]);
    setIsCommitting(true);

    try {
      let savedCount = 0;

      for (let i = 0; i < parsed.time_logs.length; i++) {
        if (excluded.has(`time_logs:${i}`)) continue;
        const item = parsed.time_logs[i];
        await optimisticUpsert('time_logs', {
          date: item.date || aiDate,
          project: item.project,
          start_iso: item.start_iso,
          end_iso: item.end_iso,
          duration_min: item.duration_min,
          notes: item.notes,
        });
        savedCount += 1;
      }

      for (let i = 0; i < parsed.daily_log.length; i++) {
        if (excluded.has(`daily_log:${i}`)) continue;
        const item = parsed.daily_log[i];
        await optimisticUpsert('daily_log', {
          date: item.date || aiDate,
          start_time: item.start_time,
          end_time: item.end_time,
          category: item.category,
          summary: item.summary,
          mood: item.mood,
        });
        savedCount += 1;
      }

      for (let i = 0; i < parsed.workouts.length; i++) {
        if (excluded.has(`workouts:${i}`)) continue;
        const item = parsed.workouts[i];
        await optimisticUpsert('workouts', {
          date: item.date || aiDate,
          type: item.type,
          plan_details: item.plan_details,
          status: item.status || 'completed',
          rpe_score: item.rpe_score,
          feeling_notes: item.feeling_notes,
        });
        savedCount += 1;
      }

      for (let i = 0; i < parsed.inbox.length; i++) {
        if (excluded.has(`inbox:${i}`)) continue;
        const item = parsed.inbox[i];
        await optimisticUpsert('inbox', {
          created_at: new Date().toISOString(),
          text: item.text,
          type: item.type || 'note',
          processed: 0,
        });
        savedCount += 1;
      }

      setAiInput('');
      setParsed(null);
      setExcluded(new Set());
      notify(`Сохранено записей в D1 + Sheets: ${savedCount}`, 'success');
      onClose();
    } finally {
      setIsCommitting(false);
    }
  };

  const totalSelected = parsed
    ? parsed.time_logs.filter((_, i) => !excluded.has(`time_logs:${i}`)).length +
      parsed.daily_log.filter((_, i) => !excluded.has(`daily_log:${i}`)).length +
      parsed.workouts.filter((_, i) => !excluded.has(`workouts:${i}`)).length +
      parsed.inbox.filter((_, i) => !excluded.has(`inbox:${i}`)).length
    : 0;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/25 backdrop-blur-sm dark:bg-black/65"
          />

          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={springSheet}
            className="relative z-10 max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-surface p-6 shadow-dock sm:rounded-3xl"
          >
            {/* Header */}
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-accent" />
                <h2 className="text-sm font-medium tracking-tight text-ink">
                  Быстрый ввод
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  onClose();
                }}
                aria-label="Закрыть"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-subtle text-secondary transition-colors hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 2 Primary Tabs with Framer Motion layoutId */}
            <div className="mb-6 grid grid-cols-2 gap-1 rounded-2xl bg-subtle p-1">
              {TABS.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setTab(item.id);
                    }}
                    className={cn(
                      'relative flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors',
                      active ? 'text-ink' : 'text-secondary hover:text-ink'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="quick-capture-tab"
                        transition={springSnappy}
                        className="absolute inset-0 rounded-xl bg-surface shadow-gallery"
                      />
                    )}
                    <Icon className={cn('relative z-10 h-3.5 w-3.5', active && 'text-accent')} />
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: Quick Inbox Capture */}
            {tab === 'inbox' && (
              <form onSubmit={handleSaveInbox} className="space-y-4">
                <textarea
                  autoFocus
                  rows={4}
                  value={inboxText}
                  onChange={(e) => setInboxText(e.target.value)}
                  placeholder="Быстрая мысль, задача, ссылка или идея..."
                  className="w-full resize-none rounded-2xl bg-subtle px-4 py-3 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['note', 'task', 'idea', 'link'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          haptic(10);
                          setInboxType(t);
                        }}
                        className={cn(
                          'rounded-pill px-3 py-1 font-mono text-xs transition-colors',
                          inboxType === t
                            ? 'bg-ink text-canvas'
                            : 'bg-subtle text-secondary hover:text-ink'
                        )}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    transition={springSnappy}
                    type="submit"
                    className="rounded-pill bg-accent px-5 py-2.5 text-xs font-medium text-accent-fg shadow-gallery"
                  >
                    В Inbox
                  </motion.button>
                </div>
              </form>
            )}

            {/* TAB 2: AI Day Parser (Gemini 2.5 Flash) */}
            {tab === 'ai_parse' && (
              <div className="space-y-5">
                <form onSubmit={handleRunAiParse} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-muted">
                      gemini-2.5-flash → time_logs · daily_log · workouts · inbox
                    </span>
                    <input
                      type="date"
                      value={aiDate}
                      onChange={(e) => setAiDate(e.target.value)}
                      className="rounded-xl bg-subtle px-2.5 py-1 font-mono text-[11px] text-ink focus:outline-none"
                    />
                  </div>

                  <textarea
                    autoFocus
                    rows={4}
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    placeholder="С 10 до 13 верстал лендинг, потом 1.5 часа боулдеринга, надо не забыть продлить домен..."
                    className="w-full resize-none rounded-2xl bg-subtle px-4 py-3 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
                  />

                  <div className="flex items-center justify-end">
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      transition={springSnappy}
                      type="submit"
                      disabled={isParsing || !aiInput.trim()}
                      className="inline-flex items-center gap-2 rounded-pill bg-ink px-5 py-2.5 text-xs font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {isParsing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Разбираю...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5 text-accent" />
                          <span>Разобрать текст</span>
                        </>
                      )}
                    </motion.button>
                  </div>
                </form>

                {parseError && (
                  <div className="rounded-2xl bg-accent/10 px-4 py-3 text-xs text-accent">
                    {parseError}
                  </div>
                )}

                {/* Structured Preview + Confirm */}
                {parsed && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={springSnappy}
                    className="space-y-4 rounded-2xl bg-subtle/60 p-4"
                  >
                    {parsed.summary_note && (
                      <p className="text-xs font-medium text-ink">{parsed.summary_note}</p>
                    )}

                    {/* time_logs */}
                    {parsed.time_logs.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                          <Clock className="h-3 w-3 text-accent" />
                          <span>time_logs ({parsed.time_logs.length})</span>
                        </div>
                        {parsed.time_logs.map((item, idx) => {
                          const key = `time_logs:${idx}`;
                          const active = !excluded.has(key);
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => toggleItem(key)}
                              className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-opacity',
                                active ? 'bg-surface text-ink shadow-gallery' : 'bg-surface/40 text-muted opacity-50'
                              )}
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={cn(
                                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                    active ? 'border-accent bg-accent text-accent-fg' : 'border-muted'
                                  )}
                                >
                                  {active && <Check className="h-2.5 w-2.5" />}
                                </span>
                                <div>
                                  <span className="font-medium">{item.project}</span>
                                  {item.notes && (
                                    <span className="ml-1.5 text-secondary">· {item.notes}</span>
                                  )}
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-[11px] text-accent">
                                {formatMinutes(item.duration_min)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* daily_log */}
                    {parsed.daily_log.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                          <CalendarClock className="h-3 w-3 text-accent" />
                          <span>daily_log ({parsed.daily_log.length})</span>
                        </div>
                        {parsed.daily_log.map((item, idx) => {
                          const key = `daily_log:${idx}`;
                          const active = !excluded.has(key);
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => toggleItem(key)}
                              className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-opacity',
                                active ? 'bg-surface text-ink shadow-gallery' : 'bg-surface/40 text-muted opacity-50'
                              )}
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={cn(
                                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                    active ? 'border-accent bg-accent text-accent-fg' : 'border-muted'
                                  )}
                                >
                                  {active && <Check className="h-2.5 w-2.5" />}
                                </span>
                                <div>
                                  <span className="font-medium">{item.summary}</span>
                                  <span className="ml-1.5 font-mono text-[10px] text-muted">
                                    [{item.category}]
                                  </span>
                                </div>
                              </div>
                              {(item.start_time || item.end_time) && (
                                <span className="shrink-0 font-mono text-[11px] text-secondary">
                                  {item.start_time || '?'}–{item.end_time || '?'}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* workouts */}
                    {parsed.workouts.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                          <Dumbbell className="h-3 w-3 text-accent" />
                          <span>workouts ({parsed.workouts.length})</span>
                        </div>
                        {parsed.workouts.map((item, idx) => {
                          const key = `workouts:${idx}`;
                          const active = !excluded.has(key);
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => toggleItem(key)}
                              className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-opacity',
                                active ? 'bg-surface text-ink shadow-gallery' : 'bg-surface/40 text-muted opacity-50'
                              )}
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={cn(
                                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                    active ? 'border-accent bg-accent text-accent-fg' : 'border-muted'
                                  )}
                                >
                                  {active && <Check className="h-2.5 w-2.5" />}
                                </span>
                                <div>
                                  <span className="font-medium">{item.type}</span>
                                  {item.plan_details && (
                                    <span className="ml-1.5 text-secondary">· {item.plan_details}</span>
                                  )}
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-[10px] text-muted">
                                {item.status}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* inbox */}
                    {parsed.inbox.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                          <Inbox className="h-3 w-3 text-accent" />
                          <span>inbox ({parsed.inbox.length})</span>
                        </div>
                        {parsed.inbox.map((item, idx) => {
                          const key = `inbox:${idx}`;
                          const active = !excluded.has(key);
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => toggleItem(key)}
                              className={cn(
                                'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-opacity',
                                active ? 'bg-surface text-ink shadow-gallery' : 'bg-surface/40 text-muted opacity-50'
                              )}
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={cn(
                                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                                    active ? 'border-accent bg-accent text-accent-fg' : 'border-muted'
                                  )}
                                >
                                  {active && <Check className="h-2.5 w-2.5" />}
                                </span>
                                <span>{item.text}</span>
                              </div>
                              <span className="shrink-0 font-mono text-[10px] text-muted">
                                {item.type}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2">
                      <span className="font-mono text-[11px] text-muted">
                        Выбрано записей: {totalSelected}
                      </span>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        transition={springSnappy}
                        type="button"
                        disabled={isCommitting || totalSelected === 0}
                        onClick={() => void handleConfirmParsed()}
                        className="rounded-pill bg-accent px-5 py-2.5 text-xs font-medium text-accent-fg shadow-gallery disabled:opacity-50"
                      >
                        {isCommitting ? 'Сохраняю...' : 'Подтвердить'}
                      </motion.button>
                    </div>
                  </motion.div>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
