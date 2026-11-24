'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Inbox,
  RefreshCw,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { GoalsPanel } from '@/components/focus/GoalsPanel';
import { TasksBoard } from '@/components/focus/TasksBoard';
import { DailyImpulseWidget } from '@/components/knowledge/DailyImpulseWidget';
import { computeReadinessScore } from '@/components/body/PolarRecoveryAnalytics';
import {
  DayTimelineAndWeekly,
  type GcalSummaryInfo,
} from '@/components/focus/DayTimelineAndWeekly';
import { QuickCaptureModal, type QuickCaptureTab } from '@/components/QuickCaptureModal';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import {
  cn,
  formatDateDMY,
  formatDateTimeDMY,
  formatMinutes,
  formatTime24,
  isProcessedFlag,
  toPragueDateISO,
  todayISO,
} from '@/lib/utils';

type MobileDashboardTab = 'tasks' | 'timeline' | 'weekly';

export default function FocusHomePage() {
  const router = useRouter();
  const { isOnline, pendingCount, isPulling, lastSyncedAt, pullFromAI, notify } = useSync();

  // Deep link support: bbtr.cz/?room=XXXX -> opens Kino-Match room directly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const room = new URLSearchParams(window.location.search).get('room');
    if (room && room.trim()) {
      router.replace(`/collections/movie?room=${encodeURIComponent(room.trim())}`);
    }
  }, [router]);

  const tasksTable = useTable('tasks');
  const inboxTable = useTable('inbox');
  const notesTable = useTable('notes');
  const timeLogsTable = useTable('time_logs');
  const polarTable = useTable('polar_health');

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTab, setQuickTab] = useState<QuickCaptureTab>('ai_parse');
  const [polarModalOpen, setPolarModalOpen] = useState(false);
  const [polarSleep, setPolarSleep] = useState('');
  const [polarHrv, setPolarHrv] = useState('');
  const [polarRecharge, setPolarRecharge] = useState('Good');
  const [inboxOpen, setInboxOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileDashboardTab>('tasks');
  const [gcalSummary, setGcalSummary] = useState<GcalSummaryInfo>({
    configured: false,
    count: 0,
    totalMin: 0,
  });

  const today = todayISO();

  // Today's time_logs matching either date === today or Europe/Prague date of start_iso
  const todayTimeLogs = useMemo(
    () =>
      timeLogsTable.rows.filter((l) => {
        const byStart = toPragueDateISO(l.start_iso);
        if (byStart) return byStart === today;
        return l.date?.slice(0, 10) === today;
      }),
    [timeLogsTable.rows, today]
  );

  const todayMinutes = useMemo(
    () => todayTimeLogs.reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0),
    [todayTimeLogs]
  );

  // All active + completed tasks counter (todo + in_progress + done)
  const todayTasksStats = useMemo(() => {
    const pool = tasksTable.rows;
    const done = pool.filter((t) => t.status === 'done' || t.status === 'completed').length;
    return { done, total: pool.length };
  }, [tasksTable.rows]);

  // Only unprocessed inbox items
  const unprocessedInbox = useMemo(
    () => inboxTable.rows.filter((i) => !isProcessedFlag(i.processed)),
    [inboxTable.rows]
  );

  const todayPolar = useMemo(
    () =>
      polarTable.rows.find((r) => r.date?.slice(0, 10) === today) ??
      [...polarTable.rows].sort((a, b) => b.date.localeCompare(a.date))[0] ??
      null,
    [polarTable.rows, today]
  );

  const polarReadiness = useMemo(
    () => computeReadinessScore(polarTable.rows),
    [polarTable.rows]
  );

  const handleSaveQuickPolar = async (e: React.FormEvent) => {
    e.preventDefault();
    haptic(10);
    await polarTable.upsert({
      date: today,
      sleep_score: polarSleep ? Number(polarSleep) : todayPolar?.sleep_score ?? null,
      hrv: polarHrv ? Number(polarHrv) : todayPolar?.hrv ?? null,
      recharge_status: polarRecharge || todayPolar?.recharge_status || null,
    });
    setPolarModalOpen(false);
    notify('Показатели Polar за сегодня сохранены', 'success');
  };

  const formattedDate = useMemo(() => {
    try {
      const wd = new Intl.DateTimeFormat('ru-RU', { weekday: 'long' }).format(new Date());
      return `${formatDateDMY(today)} · ${wd}`;
    } catch {
      return formatDateDMY(today);
    }
  }, [today]);

  const convertInboxToTask = async (item: (typeof unprocessedInbox)[number]) => {
    haptic(10);
    await tasksTable.upsert({
      title: item.text,
      status: 'todo',
      priority: 'medium',
      due_date: today,
      total_min: 0,
    });
    await inboxTable.upsert({ ...item, processed: 1 });
    notify('Перенесено из Inbox в Задачи', 'success');
  };

  const convertInboxToNote = async (item: (typeof unprocessedInbox)[number]) => {
    haptic(10);
    const firstLine = item.text.split(/\r?\n/)[0].trim();
    const title =
      firstLine.length > 64 ? `${firstLine.slice(0, 64)}…` : firstLine || 'Заметка из Inbox';
    await notesTable.upsert({
      title,
      category: 'Inbox',
      tags: 'inbox',
      content_md: item.text,
      is_pinned: 0,
      updated_at: new Date().toISOString(),
    });
    await inboxTable.upsert({ ...item, processed: 1 });
    notify('Перенесено из Inbox в Заметки', 'success');
  };

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-5">
      {/* Unified Compact Command Header */}
      <header className="flex flex-col gap-3 rounded-2xl border border-hairline bg-surface px-4 py-3.5 shadow-gallery lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Date + Title + 1-line Status Strip */}
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
              Сегодня и Фокус
            </h1>
            <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted">
              {formattedDate}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Clock className="h-3.5 w-3.5 text-accent" />
              <span className="text-muted">Фокус:</span>
              <strong className="font-mono font-semibold text-ink tabular-nums">
                {formatMinutes(todayMinutes)}
              </strong>
            </span>

            <span className="text-muted/40">•</span>

            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-muted">Задачи:</span>
              <strong className="font-mono font-semibold text-ink tabular-nums">
                {todayTasksStats.done}/{todayTasksStats.total}
              </strong>
            </span>

            <span className="text-muted/40">•</span>

            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Calendar className="h-3.5 w-3.5 text-sky-400" />
              <span className="text-muted">События:</span>
              <strong className="font-mono font-semibold text-ink tabular-nums">
                {gcalSummary.count}
              </strong>
            </span>

            <span className="text-muted/40">•</span>

            <Link
              href="/sport"
              onClick={() => haptic(8)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 py-0.5 transition-colors hover:bg-subtle"
              title="Открыть аналитику восстановления в разделе Спорт"
            >
              <Zap
                className={cn(
                  'h-3.5 w-3.5',
                  polarReadiness?.tier === 'peak'
                    ? 'text-emerald-400'
                    : polarReadiness?.tier === 'working'
                      ? 'text-amber-400'
                      : polarReadiness?.tier === 'low'
                        ? 'text-rose-400'
                        : 'text-amber-400'
                )}
              />
              {todayPolar && (todayPolar.sleep_score != null || todayPolar.hrv != null) ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                  {polarReadiness && (
                    <strong
                      className={cn(
                        'font-semibold',
                        polarReadiness.tier === 'peak'
                          ? 'text-emerald-400'
                          : polarReadiness.tier === 'working'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                      )}
                    >
                      Готовность {polarReadiness.score}% (
                      {polarReadiness.tier === 'peak'
                        ? 'Высокий'
                        : polarReadiness.tier === 'working'
                          ? 'Норма'
                          : 'Отдых'}
                      )
                    </strong>
                  )}
                  <span className="text-muted">·</span>
                  <span className="text-secondary">
                    Сон <strong className="text-ink">{todayPolar.sleep_score ?? '—'}</strong>
                  </span>
                  <span className="text-muted">·</span>
                  <span className="text-secondary">
                    HRV{' '}
                    <strong className="text-ink">
                      {todayPolar.hrv != null ? `${todayPolar.hrv} мс` : '—'}
                    </strong>
                  </span>
                </span>
              ) : (
                <span className="font-medium text-amber-400">Polar: открыть аналитику</span>
              )}
            </Link>
          </div>
        </div>

        {/* Right: AI Sync + AI-Day + Single Compact Focus Timer Control */}
        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            disabled={isPulling}
            onClick={() => void pullFromAI()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-hairline bg-canvas px-3 text-xs font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-60"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5 text-accent', isPulling && 'animate-spin')}
            />
            <span className="hidden sm:inline">Синхронизировать с AI</span>
            <span className="sm:hidden">AI Sync</span>
            <span className="hidden font-mono text-[10px] text-muted md:inline">
              {!isOnline
                ? 'офлайн'
                : pendingCount > 0
                  ? `· ${pendingCount}`
                  : lastSyncedAt
                    ? `· ${formatTime24(lastSyncedAt)}`
                    : ''}
            </span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(10);
              setQuickTab('ai_parse');
              setQuickOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-medium text-accent-fg transition-opacity hover:opacity-95"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI-день</span>
          </motion.button>
        </div>
      </header>

      {/* Mobile / Tablet Tab Switcher (Zero Horizontal Scroll) */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1 shadow-gallery xl:hidden">
        {(
          [
            { id: 'tasks', label: 'Задачи' },
            { id: 'timeline', label: 'План дня' },
            { id: 'weekly', label: 'Отчёт недели' },
          ] as const
        ).map((t) => {
          const active = mobileTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                haptic(8);
                setMobileTab(t.id);
              }}
              className={cn(
                'relative rounded-xl py-2 text-xs font-medium transition-colors',
                active ? 'bg-accent text-accent-fg' : 'text-secondary hover:text-ink'
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Desktop 2-Column Executive Layout (~68% Left / ~32% min 380px Right) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(380px,32%)] xl:items-start">
        {/* LEFT / MAIN COLUMN (~68%): Collapsible Inbox Banner + Goal Strip + Smart Tasks */}
        <div className={cn('min-w-0 space-y-5', mobileTab !== 'tasks' && 'hidden xl:block')}>
          {/* Collapsible Unprocessed Inbox Banner — hidden completely when empty */}
          {unprocessedInbox.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-accent/30 bg-surface shadow-gallery">
              <button
                type="button"
                onClick={() => {
                  haptic(8);
                  setInboxOpen((v) => !v);
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-subtle/40"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-accent/15 text-accent">
                    <Inbox className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold text-ink">
                    Входящие ({unprocessedInbox.length}) — разобрать
                  </span>
                </div>
                {inboxOpen ? (
                  <ChevronUp className="h-4 w-4 text-muted" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted" />
                )}
              </button>

              <AnimatePresence initial={false}>
                {inboxOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={springSnappy}
                    className="overflow-hidden border-t border-hairline"
                  >
                    <ul className="divide-y divide-hairline px-4 py-2">
                      {unprocessedInbox.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-ink">{item.text}</p>
                            <p className="mt-0.5 font-mono text-[10px] text-muted">
                              {formatDateTimeDMY(item.created_at)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void convertInboxToTask(item)}
                              className="inline-flex items-center gap-1 rounded-xl bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-accent hover:text-accent-fg"
                            >
                              <span>В задачи</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void convertInboxToNote(item)}
                              className="inline-flex items-center gap-1 rounded-xl bg-subtle px-2.5 py-1 text-[11px] font-medium text-secondary transition-colors hover:bg-ink hover:text-canvas"
                            >
                              <FileText className="h-3 w-3" />
                              <span>В заметки</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                haptic(10);
                                void inboxTable.upsert({ ...item, processed: 1 });
                              }}
                              title="Отметить обработанным"
                              className="flex h-7 w-7 items-center justify-center rounded-xl text-muted hover:bg-subtle hover:text-ink"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                haptic(10);
                                void inboxTable.remove(item.id);
                              }}
                              title="Удалить"
                              className="flex h-7 w-7 items-center justify-center rounded-xl text-muted hover:bg-subtle hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Daily Impulse Anti-Procrastination Widget */}
          <DailyImpulseWidget />

          {/* Compact Goal Strip */}
          <GoalsPanel />

          {/* Smart Tasks for Today (List view by default + Kanban toggle) */}
          <TasksBoard />
        </div>

        {/* RIGHT COLUMN (~32%, min 380px): Timeline & Weekly Executive Report */}
        <div
          className={cn(
            'min-w-0 xl:sticky xl:top-6',
            mobileTab === 'tasks' && 'hidden xl:block'
          )}
        >
          {/* Desktop shows internal tab switcher; Mobile follows top 3-tab switcher */}
          <div className="hidden xl:block">
            <DayTimelineAndWeekly onGcalSummaryChange={setGcalSummary} />
          </div>
          <div className="xl:hidden">
            <DayTimelineAndWeekly
              forcedTab={mobileTab === 'weekly' ? 'weekly' : 'timeline'}
              hideTabSwitcher
              onGcalSummaryChange={setGcalSummary}
            />
          </div>
        </div>
      </div>

      <QuickCaptureModal
        open={quickOpen}
        initialTab={quickTab}
        onClose={() => setQuickOpen(false)}
      />

      {/* Quick Polar / Battery Entry Modal */}
      <BottomSheet
        open={polarModalOpen}
        onClose={() => setPolarModalOpen(false)}
        maxWidthClass="sm:max-w-sm"
      >
        <form onSubmit={handleSaveQuickPolar} className="space-y-4 p-6">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-400" />
            <h3 className="text-base font-semibold text-ink">
              Батарейка / Polar ({formatDateDMY(today)})
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
                Sleep Score
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={polarSleep}
                onChange={(e) => setPolarSleep(e.target.value)}
                placeholder="82"
                className="w-full rounded-xl bg-subtle px-3 py-2 font-mono text-sm text-ink focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
                HRV (мс)
              </label>
              <input
                type="number"
                min={0}
                max={250}
                value={polarHrv}
                onChange={(e) => setPolarHrv(e.target.value)}
                placeholder="64"
                className="w-full rounded-xl bg-subtle px-3 py-2 font-mono text-sm text-ink focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-muted">
              Recharge / Восстановление
            </label>
            <select
              value={polarRecharge}
              onChange={(e) => setPolarRecharge(e.target.value)}
              className="w-full rounded-xl bg-subtle px-3 py-2 text-xs text-ink focus:outline-none"
            >
              <option value="Very Good">Very Good</option>
              <option value="Good">Good</option>
              <option value="OK">OK</option>
              <option value="Compromised">Compromised</option>
              <option value="Poor">Poor</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPolarModalOpen(false)}
              className="rounded-xl bg-subtle px-4 py-2 text-xs text-secondary"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-accent-fg"
            >
              Сохранить
            </button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
