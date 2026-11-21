'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn, formatMinutes, todayISO } from '@/lib/utils';

type PanelTab = 'timeline' | 'weekly';

const START_HOUR = 7;
const END_HOUR = 23;
const TOTAL_HOURS = END_HOUR - START_HOUR;
const HOUR_HEIGHT = 44; // px per hour
const WEEKLY_TARGET_KEY = 'bebetter_weekly_hours_target_v1';

interface TimelineBlock {
  id: string;
  source: 'daily_log' | 'time_logs';
  startMin: number | null;
  endMin: number | null;
  startLabel: string;
  endLabel: string;
  title: string;
  category: string;
  durationMin: number;
  mood?: number | null;
}

function parseHHMMToMin(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const match = hhmm.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function isoToHHMM(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function shiftDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getCurrentWeekDates(): Array<{ iso: string; label: string }> {
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 1=Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);
  const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  return labels.map((label, idx) => {
    const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
    return { iso, label };
  });
}

export function DayTimelineAndWeekly() {
  const dailyLog = useTable('daily_log');
  const timeLogs = useTable('time_logs');
  const tasks = useTable('tasks');

  const [tab, setTab] = useState<PanelTab>('timeline');
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [weeklyTargetHours, setWeeklyTargetHours] = useState(35);

  // Quick manual block form for daily_log
  const [addingBlock, setAddingBlock] = useState(false);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:30');
  const [category, setCategory] = useState('Focus');
  const [summary, setSummary] = useState('');
  const [mood, setMood] = useState(4);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(WEEKLY_TARGET_KEY));
      if (Number.isFinite(saved) && saved > 0) setWeeklyTargetHours(saved);
    } catch {
      // ignore
    }
  }, []);

  const updateWeeklyTarget = (next: number) => {
    const safe = Math.max(1, Math.min(100, Math.round(next)));
    setWeeklyTargetHours(safe);
    try {
      localStorage.setItem(WEEKLY_TARGET_KEY, String(safe));
    } catch {
      // ignore
    }
  };

  // Merge daily_log + time_logs for selectedDate into visual timeline blocks
  const { timedBlocks, untimedBlocks, dayTotalMin } = useMemo(() => {
    const blocks: TimelineBlock[] = [];

    for (const row of dailyLog.rows) {
      if (row.date !== selectedDate) continue;
      const sMin = parseHHMMToMin(row.start_time);
      const eMin = parseHHMMToMin(row.end_time);
      const duration =
        sMin != null && eMin != null && eMin > sMin ? eMin - sMin : 45;
      blocks.push({
        id: row.id,
        source: 'daily_log',
        startMin: sMin,
        endMin: eMin ?? (sMin != null ? sMin + duration : null),
        startLabel: row.start_time || '',
        endLabel: row.end_time || '',
        title: row.summary || row.category || 'Блок дня',
        category: row.category || 'Life',
        durationMin: duration,
        mood: row.mood,
      });
    }

    for (const log of timeLogs.rows) {
      if (log.date !== selectedDate) continue;
      const startHHMM = isoToHHMM(log.start_iso);
      const endHHMM = isoToHHMM(log.end_iso);
      const sMin = parseHHMMToMin(startHHMM);
      const duration = Math.max(1, Number(log.duration_min) || 15);
      const eMin = parseHHMMToMin(endHHMM) ?? (sMin != null ? sMin + duration : null);
      blocks.push({
        id: log.id,
        source: 'time_logs',
        startMin: sMin,
        endMin: eMin,
        startLabel: startHHMM || '',
        endLabel: endHHMM || '',
        title: log.notes ? `${log.project || 'Focus'} · ${log.notes}` : log.project || 'Focus',
        category: log.project || 'Focus',
        durationMin: duration,
      });
    }

    const timed = blocks
      .filter((b) => b.startMin != null)
      .sort((a, b) => (a.startMin ?? 0) - (b.startMin ?? 0));
    const untimed = blocks.filter((b) => b.startMin == null);

    const trackedMin = timeLogs.rows
      .filter((l) => l.date === selectedDate)
      .reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0);

    return { timedBlocks: timed, untimedBlocks: untimed, dayTotalMin: trackedMin };
  }, [dailyLog.rows, selectedDate, timeLogs.rows]);

  // Weekly Summary Metrics (Plan vs Actual)
  const weeklyStats = useMemo(() => {
    const weekDays = getCurrentWeekDates();
    const weekIsoSet = new Set(weekDays.map((d) => d.iso));

    const hoursByDay = weekDays.map((d) => {
      const mins = timeLogs.rows
        .filter((l) => l.date === d.iso)
        .reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0);
      return { ...d, mins, hours: +(mins / 60).toFixed(1) };
    });

    const totalMins = hoursByDay.reduce((acc, d) => acc + d.mins, 0);
    const totalHours = +(totalMins / 60).toFixed(1);
    const maxDayHours = Math.max(4, ...hoursByDay.map((d) => d.hours));

    // Tasks plan vs actual for this week (tasks due this week, or fallback to all tasks)
    const weekTasks = tasks.rows.filter((t) => t.due_date && weekIsoSet.has(t.due_date));
    const scopeTasks = weekTasks.length > 0 ? weekTasks : tasks.rows;
    const plannedTasksCount = scopeTasks.length;
    const completedTasksCount = scopeTasks.filter(
      (t) => t.status === 'done' || t.status === 'completed'
    ).length;
    const taskCompletionPct =
      plannedTasksCount > 0 ? Math.round((completedTasksCount / plannedTasksCount) * 100) : 0;

    // Project distribution for this week
    const projectMap = new Map<string, number>();
    for (const l of timeLogs.rows) {
      if (!weekIsoSet.has(l.date)) continue;
      const p = l.project?.trim() || 'Focus';
      projectMap.set(p, (projectMap.get(p) ?? 0) + (Number(l.duration_min) || 0));
    }
    const topProjects = Array.from(projectMap.entries())
      .map(([name, mins]) => ({ name, mins }))
      .sort((a, b) => b.mins - a.mins)
      .slice(0, 5);

    const hoursDelta = +(totalHours - weeklyTargetHours).toFixed(1);
    const hoursPct = Math.min(100, Math.round((totalHours / Math.max(1, weeklyTargetHours)) * 100));

    return {
      hoursByDay,
      totalMins,
      totalHours,
      maxDayHours,
      plannedTasksCount,
      completedTasksCount,
      taskCompletionPct,
      topProjects,
      hoursDelta,
      hoursPct,
    };
  }, [tasks.rows, timeLogs.rows, weeklyTargetHours]);

  const handleAddTimelineBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;
    haptic(10);
    await dailyLog.upsert({
      date: selectedDate,
      start_time: startTime || null,
      end_time: endTime || null,
      category: category.trim() || 'Focus',
      summary: summary.trim(),
      mood,
    });
    setSummary('');
    setAddingBlock(false);
  };

  return (
    <Card delay={0.18}>
      <SectionLabel
        action={
          <div className="inline-grid grid-cols-2 gap-1 rounded-xl bg-subtle p-0.5">
            {(
              [
                { id: 'timeline', label: 'Timeline дня' },
                { id: 'weekly', label: 'Итоги недели' },
              ] as const
            ).map((item) => {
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
                    'relative rounded-lg px-3 py-1 text-[11px] font-medium transition-colors',
                    active ? 'text-ink' : 'text-secondary hover:text-ink'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="focus-timeline-mode"
                      transition={springSnappy}
                      className="absolute inset-0 rounded-lg bg-surface shadow-gallery"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>
        }
      >
        {tab === 'timeline' ? 'Хронология дня' : 'Итоги недели'}
      </SectionLabel>

      {tab === 'timeline' ? (
        <div className="space-y-5">
          {/* Date navigation & Quick Add */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setSelectedDate((d) => shiftDate(d, -1));
                }}
                aria-label="Предыдущий день"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[104px] text-center font-mono text-xs font-medium text-ink">
                {selectedDate}
              </span>
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setSelectedDate((d) => shiftDate(d, 1));
                }}
                aria-label="Следующий день"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              {selectedDate !== todayISO() && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayISO())}
                  className="ml-1 rounded-pill bg-subtle px-2.5 py-1 text-[11px] text-secondary hover:text-ink"
                >
                  Сегодня
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="font-mono text-xs text-secondary">
                Фокус: <strong className="text-ink">{formatMinutes(dayTotalMin)}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setAddingBlock((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-pill bg-subtle px-3 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
              >
                <Plus className="h-3 w-3" />
                <span>Блок</span>
              </button>
            </div>
          </div>

          {addingBlock && (
            <form
              onSubmit={handleAddTimelineBlock}
              className="grid grid-cols-2 gap-2.5 rounded-2xl bg-subtle/60 p-3.5 sm:grid-cols-12"
            >
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-xl bg-surface px-2.5 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="rounded-xl bg-surface px-2.5 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
              />
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Категория"
                className="rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-2"
              />
              <input
                autoFocus
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Чем занимался..."
                className="col-span-2 rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-4"
              />
              <button
                type="submit"
                className="col-span-2 rounded-xl bg-ink py-2 text-xs font-medium text-canvas sm:col-span-2"
              >
                Добавить
              </button>
            </form>
          )}

          {/* Visual Vertical Time Scale (07:00 – 23:00) */}
          <div className="relative overflow-hidden rounded-2xl bg-subtle/35 p-4">
            <div
              className="relative"
              style={{ height: `${TOTAL_HOURS * HOUR_HEIGHT}px` }}
            >
              {/* Hour ruler lines */}
              {Array.from({ length: TOTAL_HOURS + 1 }).map((_, idx) => {
                const hour = START_HOUR + idx;
                const top = idx * HOUR_HEIGHT;
                return (
                  <div
                    key={hour}
                    style={{ top: `${top}px` }}
                    className="absolute inset-x-0 flex items-center gap-3"
                  >
                    <span className="w-10 shrink-0 -translate-y-1/2 font-mono text-[10px] text-muted">
                      {String(hour).padStart(2, '0')}:00
                    </span>
                    <div className="h-px flex-1 bg-hairline" />
                  </div>
                );
              })}

              {/* Positioned Activity Blocks */}
              <div className="absolute inset-y-0 left-12 right-0">
                {timedBlocks.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-center text-xs text-muted">
                    На {selectedDate} пока нет временных блоков.
                    <br />
                    Добавьте блок, запустите таймер или используйте «AI-разбор дня» (+).
                  </div>
                ) : (
                  timedBlocks.map((block) => {
                    const start = Math.max(
                      START_HOUR * 60,
                      Math.min(END_HOUR * 60 - 15, block.startMin ?? START_HOUR * 60)
                    );
                    const rawEnd = block.endMin ?? start + Math.max(30, block.durationMin);
                    const end = Math.max(start + 25, Math.min(END_HOUR * 60, rawEnd));

                    const topPx = ((start - START_HOUR * 60) / 60) * HOUR_HEIGHT;
                    const heightPx = Math.max(32, ((end - start) / 60) * HOUR_HEIGHT - 3);

                    const isTimeLog = block.source === 'time_logs';

                    return (
                      <motion.div
                        key={`${block.source}-${block.id}`}
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={springSnappy}
                        style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                        className={cn(
                          'group absolute inset-x-1 flex items-start justify-between gap-2 overflow-hidden rounded-xl px-3 py-1.5 shadow-gallery',
                          isTimeLog
                            ? 'bg-ink text-canvas'
                            : 'bg-surface text-ink ring-1 ring-hairline'
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              'h-2 w-2 shrink-0 rounded-full',
                              isTimeLog ? 'bg-accent' : 'bg-ink/40 dark:bg-white/40'
                            )}
                          />
                          <div className="min-w-0 truncate">
                            <span className="truncate text-xs font-medium">{block.title}</span>
                            <span
                              className={cn(
                                'ml-2 font-mono text-[10px]',
                                isTimeLog ? 'text-canvas/65' : 'text-muted'
                              )}
                            >
                              {block.startLabel}
                              {block.endLabel ? `–${block.endLabel}` : ''}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={cn(
                              'font-mono text-[10px]',
                              isTimeLog ? 'text-canvas/75' : 'text-secondary'
                            )}
                          >
                            {formatMinutes(block.durationMin)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              haptic(10);
                              if (isTimeLog) void timeLogs.remove(block.id);
                              else void dailyLog.remove(block.id);
                            }}
                            aria-label="Удалить блок"
                            className="opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Untimed records for the selected day */}
          {untimedBlocks.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                Без привязки ко времени ({untimedBlocks.length})
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {untimedBlocks.map((b) => (
                  <div
                    key={`${b.source}-${b.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-subtle/60 px-3 py-2 text-xs"
                  >
                    <span className="truncate text-ink">{b.title}</span>
                    <span className="shrink-0 font-mono text-[11px] text-secondary">
                      {formatMinutes(b.durationMin)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* WEEKLY SUMMARY TAB: Worked Hours, Closed Tasks, Plan vs Actual */
        <div className="space-y-6">
          {/* KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl bg-subtle/55 p-4">
              <div className="text-[11px] uppercase tracking-[0.12em] text-muted">
                Отработано за неделю
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-mono text-3xl font-medium text-ink">
                  {weeklyStats.totalHours}h
                </span>
                <span className="font-mono text-xs text-muted">
                  / план {weeklyTargetHours}h
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2 font-mono text-[11px]">
                <span
                  className={
                    weeklyStats.hoursDelta >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-accent'
                  }
                >
                  {weeklyStats.hoursDelta >= 0
                    ? `+${weeklyStats.hoursDelta}h к плану`
                    : `${weeklyStats.hoursDelta}h от плана`}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-subtle/55 p-4">
              <div className="text-[11px] uppercase tracking-[0.12em] text-muted">
                Закрыто задач
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-mono text-3xl font-medium text-ink">
                  {weeklyStats.completedTasksCount}
                </span>
                <span className="font-mono text-xs text-muted">
                  / {weeklyStats.plannedTasksCount} в плане
                </span>
              </div>
              <div className="mt-2 font-mono text-[11px] text-secondary">
                Выполнение: {weeklyStats.taskCompletionPct}%
              </div>
            </div>

            <div className="rounded-2xl bg-subtle/55 p-4">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.12em] text-muted">
                <span>Цель часов / нед</span>
                <span className="font-mono text-ink">{weeklyTargetHours}h</span>
              </div>
              <input
                type="range"
                min={10}
                max={60}
                step={5}
                value={weeklyTargetHours}
                onChange={(e) => updateWeeklyTarget(Number(e.target.value))}
                className="mt-4 w-full accent-[var(--accent)]"
              />
              <div className="mt-2 font-mono text-[11px] text-secondary">
                Прогресс плана: {weeklyStats.hoursPct}%
              </div>
            </div>
          </div>

          {/* 7-Day Hours Bar Chart */}
          <div className="rounded-2xl bg-subtle/40 p-5">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted">
                Часы фокуса по дням (Пн–Вс)
              </span>
              <span className="font-mono text-xs text-secondary">
                {formatMinutes(weeklyStats.totalMins)}
              </span>
            </div>

            <div className="grid h-40 grid-cols-7 items-end gap-3">
              {weeklyStats.hoursByDay.map((d) => {
                const heightPct = Math.max(
                  6,
                  Math.round((d.hours / weeklyStats.maxDayHours) * 100)
                );
                const isToday = d.iso === todayISO();
                return (
                  <div key={d.iso} className="flex h-full flex-col items-center justify-end gap-2">
                    <span className="font-mono text-[10px] text-secondary">
                      {d.hours > 0 ? `${d.hours}h` : '—'}
                    </span>
                    <div className="flex h-24 w-full items-end justify-center">
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: `${heightPct}%` }}
                        transition={springSnappy}
                        className={cn(
                          'w-full max-w-[32px] rounded-xl',
                          isToday
                            ? 'bg-accent'
                            : d.hours > 0
                              ? 'bg-ink'
                              : 'bg-subtle'
                        )}
                      />
                    </div>
                    <span
                      className={cn(
                        'font-mono text-[11px]',
                        isToday ? 'font-semibold text-accent' : 'text-muted'
                      )}
                    >
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Plan vs Actual Divergence & Project Breakdown */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-3 rounded-2xl bg-subtle/40 p-4">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                Расхождение: План vs Факт
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-secondary">Фокус-часы (факт / план)</span>
                  <span className="font-mono text-ink">
                    {weeklyStats.totalHours}h / {weeklyTargetHours}h
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface">
                  <div
                    style={{ width: `${weeklyStats.hoursPct}%` }}
                    className="h-full rounded-full bg-accent"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between text-xs">
                  <span className="text-secondary">Задачи (закрыто / план)</span>
                  <span className="font-mono text-ink">
                    {weeklyStats.completedTasksCount} / {weeklyStats.plannedTasksCount}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface">
                  <div
                    style={{ width: `${weeklyStats.taskCompletionPct}%` }}
                    className="h-full rounded-full bg-ink"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5 rounded-2xl bg-subtle/40 p-4">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                Время по проектам
              </div>
              {weeklyStats.topProjects.length === 0 ? (
                <p className="py-3 text-xs text-muted">За эту неделю записей времени нет.</p>
              ) : (
                weeklyStats.topProjects.map((p) => (
                  <div key={p.name} className="flex items-center justify-between text-xs">
                    <span className="text-ink">{p.name}</span>
                    <span className="font-mono text-secondary">{formatMinutes(p.mins)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
