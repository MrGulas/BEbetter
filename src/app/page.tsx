'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Check, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { GoalsPanel } from '@/components/focus/GoalsPanel';
import { TasksBoard } from '@/components/focus/TasksBoard';
import { DayTimelineAndWeekly } from '@/components/focus/DayTimelineAndWeekly';
import { QuickCaptureModal, type QuickCaptureTab } from '@/components/QuickCaptureModal';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn, formatMinutes, todayISO } from '@/lib/utils';

export default function FocusHomePage() {
  const { isOnline, pendingCount, isPulling, pullFromAI, notify } = useSync();

  const tasksTable = useTable('tasks');
  const goalsTable = useTable('goals');
  const inboxTable = useTable('inbox');
  const timeLogsTable = useTable('time_logs');
  const polarTable = useTable('polar_health');

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTab, setQuickTab] = useState<QuickCaptureTab>('ai_parse');

  const today = todayISO();

  const todayMinutes = useMemo(
    () =>
      timeLogsTable.rows
        .filter((l) => l.date === today)
        .reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0),
    [timeLogsTable.rows, today]
  );

  const openTasksCount = useMemo(
    () => tasksTable.rows.filter((t) => t.status !== 'done').length,
    [tasksTable.rows]
  );

  const activeGoalsAvg = useMemo(() => {
    const active = goalsTable.rows.filter((g) => g.status !== 'archived');
    if (active.length === 0) return 0;
    return Math.round(
      active.reduce((acc, g) => acc + Math.min(100, Math.max(0, Number(g.progress) || 0)), 0) /
        active.length
    );
  }, [goalsTable.rows]);

  const unprocessedInbox = useMemo(
    () => inboxTable.rows.filter((i) => !i.processed),
    [inboxTable.rows]
  );

  const latestPolar = polarTable.rows[0];

  const formattedDate = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ru-RU', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date());
    } catch {
      return today;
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

  return (
    <div className="space-y-8">
      {/* Gallery Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            {formattedDate}
          </p>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-ink sm:text-4xl">
            Сегодня и Фокус
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(10);
              setQuickTab('ai_parse');
              setQuickOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-pill bg-ink px-4 py-2.5 text-xs font-medium text-canvas shadow-gallery transition-opacity hover:opacity-90"
          >
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            <span>AI-разбор дня</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            disabled={isPulling}
            onClick={() => void pullFromAI()}
            className="inline-flex items-center gap-2 rounded-pill bg-surface px-4 py-2.5 text-xs font-medium text-ink shadow-gallery transition-colors hover:bg-subtle disabled:opacity-60"
          >
            <RefreshCw className={cn('h-3.5 w-3.5 text-accent', isPulling && 'animate-spin')} />
            <span>Синхронизировать с AI</span>
            {!isOnline ? (
              <span className="font-mono text-[10px] text-accent">offline</span>
            ) : pendingCount > 0 ? (
              <span className="rounded-pill bg-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-accent">
                {pendingCount}
              </span>
            ) : null}
          </motion.button>
        </div>
      </header>

      {/* Top Instrumentation Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-5" delay={0.02}>
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Фокус сегодня</div>
          <div className="mt-2.5 font-mono text-3xl font-medium tracking-tight text-ink">
            {formatMinutes(todayMinutes)}
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-secondary">
            {timeLogsTable.rows.filter((l) => l.date === today).length} сессий в time_logs
          </div>
        </Card>

        <Card className="p-5" delay={0.04}>
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">В работе</div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-medium tracking-tight text-ink">
              {openTasksCount}
            </span>
            <span className="font-mono text-xs text-muted">/ {tasksTable.rows.length}</span>
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-secondary">
            активных задач
          </div>
        </Card>

        <Card className="p-5" delay={0.06}>
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Цели</div>
          <div className="mt-2.5 font-mono text-3xl font-medium tracking-tight text-ink">
            {activeGoalsAvg}%
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-secondary">
            средний прогресс ({goalsTable.rows.length})
          </div>
        </Card>

        <Card className="p-5" delay={0.08}>
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Inbox / Polar</div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-medium tracking-tight text-ink">
              {unprocessedInbox.length}
            </span>
            <span className="font-mono text-xs text-muted">
              {latestPolar?.sleep_score ? `· Sleep ${latestPolar.sleep_score}` : 'новых'}
            </span>
          </div>
          <div className="mt-1.5 truncate font-mono text-[11px] text-secondary">
            {latestPolar?.recharge_status || 'не разобрано в inbox'}
          </div>
        </Card>
      </div>

      {/* 1. Active Goals with visual progress bars & inline editing */}
      <GoalsPanel />

      {/* 2. Kanban / List Tasks Board with Project Filters & Direct Timer Launch */}
      <TasksBoard />

      {/* 3. Visual Day Timeline (daily_log + time_logs) & Weekly Summary Tab */}
      <DayTimelineAndWeekly />

      {/* 4. Unprocessed Inbox Queue */}
      <Card delay={0.22}>
        <SectionLabel
          action={
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setQuickTab('inbox');
                setQuickOpen(true);
              }}
              className="rounded-pill bg-subtle px-3 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
            >
              + В Inbox
            </button>
          }
        >
          Входящие мысли — Inbox ({unprocessedInbox.length})
        </SectionLabel>

        {unprocessedInbox.length === 0 ? (
          <p className="py-5 text-center text-sm text-muted">
            Инбокс чист. Нажмите «+» внизу или «AI-разбор дня», чтобы быстро записать мысли.
          </p>
        ) : (
          <ul className="space-y-2">
            {unprocessedInbox.slice(0, 6).map((item) => (
              <motion.li
                layout
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-subtle/50 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">{item.text}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted">
                    {item.type || 'note'} · {item.created_at?.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void convertInboxToTask(item)}
                    className="inline-flex items-center gap-1 rounded-pill bg-surface px-2.5 py-1 text-[11px] font-medium text-ink shadow-gallery transition-colors hover:bg-ink hover:text-canvas"
                  >
                    <span>В задачу</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      void inboxTable.upsert({ ...item, processed: 1 });
                    }}
                    title="Отметить обработанным"
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery hover:text-ink"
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
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted hover:text-accent"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.li>
            ))}
          </ul>
        )}
      </Card>

      <QuickCaptureModal
        open={quickOpen}
        initialTab={quickTab}
        onClose={() => setQuickOpen(false)}
      />
    </div>
  );
}
