'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  CalendarPlus,
  Check,
  Clock,
  Columns3,
  FileText,
  List,
  Maximize2,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { useSuccessFeedback } from '@/components/ui/ApplePayFeedback';
import { Card, SectionLabel } from '@/components/ui/Card';
import { QuickDatePill } from '@/components/ui/QuickDatePill';
import { useSync } from '@/components/SyncProvider';
import { useWorkTimer } from '@/components/TimerProvider';
import { TaskEditorModal } from '@/components/focus/TaskEditorModal';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { TaskRow } from '@/lib/schema';
import { getSubtaskStats } from '@/lib/task-utils';
import { cn, formatDateDMY, formatMinutes, todayISO } from '@/lib/utils';

type ViewMode = 'kanban' | 'list';
type TaskStatus = 'todo' | 'in_progress' | 'done';
type TaskPriority = 'high' | 'medium' | 'low';

const PRIORITY_RANK: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };

const PRIORITY_META: Record<
  TaskPriority,
  {
    label: string;
    tooltip: string;
    next: TaskPriority;
    dotClass: string;
    ringClass: string;
    borderClass: string;
  }
> = {
  high: {
    label: 'Высокий',
    tooltip: 'Высокий приоритет (срочно) · клик для смены',
    next: 'medium',
    dotClass: 'bg-[#EF4444]',
    ringClass: 'ring-[#EF4444]/40',
    borderClass: 'border-l-[3px] border-l-[#EF4444]',
  },
  medium: {
    label: 'Средний',
    tooltip: 'Средний приоритет (важный) · клик для смены',
    next: 'low',
    dotClass: 'bg-[#F59E0B]',
    ringClass: 'ring-[#F59E0B]/40',
    borderClass: 'border-l-[3px] border-l-[#F59E0B]',
  },
  low: {
    label: 'Низкий',
    tooltip: 'Низкий приоритет (фоновый) · клик для смены',
    next: 'high',
    dotClass: 'bg-[#64748B]',
    ringClass: 'ring-[#64748B]/40',
    borderClass: 'border-l-[3px] border-l-[#64748B]',
  },
};

function normalizePriority(p?: string | null): TaskPriority {
  if (p === 'high' || p === 'low') return p;
  return 'medium';
}

const COLUMNS: Array<{ id: TaskStatus; label: string; next: TaskStatus }> = [
  { id: 'todo', label: 'К плану', next: 'in_progress' },
  { id: 'in_progress', label: 'В работе', next: 'done' },
  { id: 'done', label: 'Готово', next: 'todo' },
];

function normalizeStatus(status?: string | null): TaskStatus {
  if (status === 'in_progress' || status === 'doing') return 'in_progress';
  if (status === 'done' || status === 'completed') return 'done';
  return 'todo';
}

export function TasksBoard() {
  const tasksTable = useTable('tasks');
  const goalsTable = useTable('goals');
  const dailyLogTable = useTable('daily_log');
  const { notify } = useSync();
  const { state: timerState, startTimer, pauseTimer } = useWorkTimer();
  const { triggerSuccess } = useSuccessFeedback();

  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedProject, setSelectedProject] = useState<string>('ALL');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [showDoneInList, setShowDoneInList] = useState(false);

  const goalsById = useMemo(
    () => new Map(goalsTable.rows.map((g) => [g.id, g])),
    [goalsTable.rows]
  );

  const activeTask = useMemo(
    () => (activeTaskId ? tasksTable.rows.find((t) => t.id === activeTaskId) ?? null : null),
    [activeTaskId, tasksTable.rows]
  );

  // Inline quick add form
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [goalId, setGoalId] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [dueDate, setDueDate] = useState(todayISO());

  // Unique project filters
  const projects = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasksTable.rows) {
      if (t.project && t.project.trim()) {
        set.add(t.project.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tasksTable.rows]);

  const filteredTasks = useMemo(() => {
    return tasksTable.rows
      .filter((t) => {
        if (selectedProject === 'ALL') return true;
        return (t.project?.trim() || '') === selectedProject;
      })
      .sort((a, b) => {
        const pd =
          PRIORITY_RANK[normalizePriority(a.priority)] -
          PRIORITY_RANK[normalizePriority(b.priority)];
        if (pd !== 0) return pd;
        return (a.due_date || '9999-99-99').localeCompare(b.due_date || '9999-99-99');
      });
  }, [selectedProject, tasksTable.rows]);

  const grouped = useMemo(() => {
    const map: Record<TaskStatus, TaskRow[]> = {
      todo: [],
      in_progress: [],
      done: [],
    };
    for (const t of filteredTasks) {
      map[normalizeStatus(t.status)].push(t);
    }
    return map;
  }, [filteredTasks]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    haptic(10);
    const chosenProject =
      project.trim() || (selectedProject !== 'ALL' ? selectedProject : '');
    await tasksTable.upsert({
      title: title.trim(),
      project: chosenProject || null,
      goal_id: goalId || null,
      priority,
      status: 'todo',
      due_date: dueDate || null,
      total_min: 0,
    });
    setTitle('');
    setGoalId('');
  };

  const handleTimerFromTask = (task: TaskRow) => {
    const isThisTaskRunning = timerState.isRunning && timerState.taskId === task.id;
    if (isThisTaskRunning) {
      pauseTimer();
      return;
    }
    // Automatically move 'todo' task to 'in_progress' when starting timer!
    if (normalizeStatus(task.status) === 'todo') {
      void tasksTable.upsert({ ...task, status: 'in_progress' });
    }
    const linkedGoal = task.goal_id ? goalsById.get(task.goal_id) : null;
    startTimer({
      taskId: task.id,
      taskTitle: task.title,
      goalId: task.goal_id ?? null,
      goalTitle: linkedGoal?.title ?? null,
      project: task.project?.trim() || linkedGoal?.title || 'Focus',
      notes: task.title,
    });
  };

  const cycleTaskPriority = (task: TaskRow) => {
    haptic(8);
    const cur = normalizePriority(task.priority);
    const next = PRIORITY_META[cur].next;
    void tasksTable.upsert({ ...task, priority: next });
  };

  const setTaskStatus = (task: TaskRow, next: TaskStatus) => {
    haptic(10);
    void tasksTable.upsert({ ...task, status: next });
    if (next === 'done') {
      triggerSuccess('Задача выполнена');
    }
  };

  return (
    <Card delay={0.14}>
      <SectionLabel
        action={
          <div className="inline-grid grid-cols-2 gap-1 rounded-xl bg-subtle p-0.5">
            {(
              [
                { id: 'kanban', label: 'Канбан', icon: Columns3 },
                { id: 'list', label: 'Список', icon: List },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = viewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setViewMode(m.id);
                  }}
                  className={cn(
                    'relative flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                    active ? 'text-ink' : 'text-secondary hover:text-ink'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="tasks-view-mode"
                      transition={springSnappy}
                      className="absolute inset-0 rounded-lg bg-surface shadow-gallery"
                    />
                  )}
                  <Icon className="relative z-10 h-3 w-3" />
                  <span className="relative z-10">{m.label}</span>
                </button>
              );
            })}
          </div>
        }
      >
        Задачи ({filteredTasks.length})
      </SectionLabel>

      {/* 1. Clean 2-Row Inline Quick Create (zero cramping on mobile) */}
      <form onSubmit={handleAddTask} className="mb-3.5 space-y-2">
        {/* Row 1: Full-width input + integrated orange + submit button */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex flex-1 items-center">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Новая задача…"
              className="h-11 w-full rounded-xl bg-subtle pl-3.5 pr-12 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35"
            />
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="submit"
              aria-label="Создать задачу"
              className="absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
            >
              <Plus className="h-4 w-4" />
            </motion.button>
          </div>

          <button
            type="button"
            onClick={() => {
              haptic(8);
              setActiveTaskId(null);
              setCreateModalOpen(true);
            }}
            title="Создать задачу подробно (описание, подзадачи, оценка)"
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-subtle px-3 text-xs font-medium text-secondary transition-colors hover:bg-surface hover:text-ink hover:ring-1 hover:ring-hairline"
          >
            <Maximize2 className="h-3.5 w-3.5 text-accent" />
            <span className="hidden sm:inline">Подробно</span>
          </button>
        </div>

        {/* Row 2: Horizontal swipeable metadata pills (Project, Goal, Date, Priority) */}
        <div className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <input
            type="text"
            value={project}
            onChange={(e) => setProject(e.target.value)}
            placeholder={selectedProject !== 'ALL' ? selectedProject : 'Проект'}
            className="h-9 w-28 shrink-0 rounded-xl bg-subtle px-2.5 text-xs text-ink placeholder:text-muted focus:outline-none sm:w-32"
          />
          <select
            value={goalId}
            onChange={(e) => setGoalId(e.target.value)}
            className="h-9 max-w-[140px] shrink-0 rounded-xl bg-subtle px-2.5 text-xs text-ink focus:outline-none"
            aria-label="Привязать к цели"
          >
            <option value="">🎯 Цель</option>
            {goalsTable.rows.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>

          <div className="shrink-0">
            <QuickDatePill value={dueDate} onChange={setDueDate} />
          </div>

          {/* Compact 3-Color Priority Switcher */}
          <div
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-subtle px-2.5"
            role="radiogroup"
            aria-label="Приоритет задачи"
          >
            {(['high', 'medium', 'low'] as const).map((p) => {
              const meta = PRIORITY_META[p];
              const active = priority === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    haptic(6);
                    setPriority(p);
                  }}
                  title={meta.label}
                  aria-label={meta.label}
                  aria-checked={active}
                  role="radio"
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-full transition-all',
                    active ? `bg-surface ring-2 ${meta.ringClass}` : 'opacity-45 hover:opacity-85'
                  )}
                >
                  <span className={cn('h-2.5 w-2.5 rounded-full', meta.dotClass)} />
                </button>
              );
            })}
          </div>
        </div>
      </form>

      {/* 2. Project Filter Strip BELOW quick-add form, directly above tasks */}
      <div className="no-scrollbar mb-4 flex items-center gap-1.5 overflow-x-auto">
        {['ALL', ...projects].map((proj) => {
          const active = selectedProject === proj;
          return (
            <button
              key={proj}
              type="button"
              onClick={() => {
                haptic(10);
                setSelectedProject(proj);
              }}
              className={cn(
                'relative shrink-0 rounded-pill px-3.5 py-1.5 text-xs font-medium transition-colors',
                active ? 'text-canvas' : 'bg-subtle text-secondary hover:text-ink'
              )}
            >
              {active && (
                <motion.span
                  layoutId="tasks-project-filter"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-pill bg-ink"
                />
              )}
              <span className="relative z-10">{proj === 'ALL' ? 'Все проекты' : proj}</span>
            </button>
          );
        })}
      </div>

      {/* KANBAN VIEW — 3 equal-height aligned columns */}
      {viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:items-stretch">
          {COLUMNS.map((col) => {
            const colTasks = grouped[col.id];
            return (
              <div
                key={col.id}
                className="flex min-h-[260px] flex-col rounded-xl border border-hairline bg-canvas p-3 dark:border-white/[0.06] dark:bg-white/[0.02]"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        col.id === 'in_progress'
                          ? 'bg-accent'
                          : col.id === 'done'
                            ? 'bg-emerald-500'
                            : 'bg-muted/50'
                      )}
                    />
                    <span className="text-xs font-semibold text-ink">{col.label}</span>
                  </div>
                  <span className="rounded-pill bg-subtle px-2 py-0.5 font-mono text-[10px] text-muted tabular-nums">
                    {colTasks.length}
                  </span>
                </div>

                <div className="flex flex-1 flex-col gap-2.5">
                  {colTasks.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-xl py-6 text-center font-mono text-[11px] text-muted">
                      Пусто
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const isRunning = timerState.isRunning && timerState.taskId === task.id;
                      const mins = Number(task.total_min) || 0;
                      const estMin = Number(task.est_min) || 0;
                      const prio = normalizePriority(task.priority);
                      const prioMeta = PRIORITY_META[prio];
                      const subStats = getSubtaskStats(task.subtasks_json);
                      const hasDesc = Boolean(task.description_md && task.description_md.trim());

                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData(
                              'application/x-bebetter-block',
                              JSON.stringify({
                                title: task.title,
                                category: task.project || 'Focus',
                                durationMin: estMin > 0 ? estMin : 45,
                              })
                            );
                          }}
                          onClick={() => {
                            haptic(8);
                            setActiveTaskId(task.id);
                          }}
                          className={cn(
                            'group cursor-pointer rounded-2xl bg-surface p-3.5 shadow-gallery transition-all hover:ring-1 hover:ring-ink/10',
                            prioMeta.borderClass,
                            isRunning && 'ring-1 ring-accent'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={cn(
                                'text-sm font-medium leading-snug',
                                col.id === 'done' ? 'text-muted line-through' : 'text-ink'
                              )}
                            >
                              {task.title}
                            </p>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                cycleTaskPriority(task);
                              }}
                              title={prioMeta.tooltip}
                              aria-label={prioMeta.tooltip}
                              className={cn(
                                'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-subtle/80 transition-transform hover:scale-110'
                              )}
                            >
                              <span className={cn('h-2.5 w-2.5 rounded-full', prioMeta.dotClass)} />
                            </button>
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted">
                            {task.goal_id && goalsById.get(task.goal_id) && (
                              <span className="inline-flex max-w-full items-center gap-1 truncate rounded-pill bg-accent/12 px-2 py-0.5 text-accent">
                                <span>🎯</span>
                                <span className="truncate">
                                  {goalsById.get(task.goal_id)!.title}
                                </span>
                              </span>
                            )}
                            {task.project && (
                              <span className="rounded-pill bg-subtle px-2 py-0.5 text-secondary">
                                {task.project}
                              </span>
                            )}
                            {subStats.total > 0 && (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-pill px-2 py-0.5 tabular-nums',
                                  subStats.done === subStats.total
                                    ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-subtle text-ink'
                                )}
                                title="Подзадачи"
                              >
                                ✓ {subStats.done}/{subStats.total}
                              </span>
                            )}
                            {hasDesc && (
                              <span
                                className="inline-flex items-center rounded-pill bg-subtle px-1.5 py-0.5 text-secondary"
                                title="Есть описание"
                              >
                                <FileText className="h-2.5 w-2.5" />
                              </span>
                            )}
                            {(mins > 0 || estMin > 0) && (
                              <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2 py-0.5 text-ink">
                                <Clock className="h-2.5 w-2.5 text-accent" />
                                {mins > 0 ? formatMinutes(mins) : `~${formatMinutes(estMin)}`}
                              </span>
                            )}
                            {task.due_date && <span>{formatDateDMY(task.due_date)}</span>}
                          </div>

                          {/* Card Footer Actions: Start Timer + Move Status + Delete */}
                          <div
                            className="mt-3 flex items-center justify-between gap-2 pt-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <motion.button
                              whileTap={{ scale: 0.92 }}
                              transition={springSnappy}
                              type="button"
                              onClick={() => handleTimerFromTask(task)}
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                                isRunning
                                  ? 'bg-accent text-accent-fg'
                                  : 'bg-subtle text-ink hover:bg-ink hover:text-canvas'
                              )}
                            >
                              {isRunning ? (
                                <>
                                  <Pause className="h-3 w-3" />
                                  <span>Идёт</span>
                                </>
                              ) : (
                                <>
                                  <Play className="h-3 w-3" />
                                  <span>Таймер</span>
                                </>
                              )}
                            </motion.button>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setTaskStatus(task, col.next)}
                                title={
                                  col.next === 'done'
                                    ? 'Завершить'
                                    : col.next === 'in_progress'
                                      ? 'В работу'
                                      : 'Вернуть в план'
                                }
                                className="flex h-7 w-7 items-center justify-center rounded-full bg-subtle text-secondary transition-colors hover:bg-ink hover:text-canvas"
                              >
                                {col.next === 'done' ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <ArrowRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  haptic(10);
                                  void tasksTable.remove(task.id);
                                }}
                                aria-label="Удалить"
                                className="flex h-7 w-7 items-center justify-center rounded-full text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* LIST VIEW (grouped, executive compact rows) */
        <div className="space-y-2">
          {filteredTasks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">Нет задач по фильтру.</p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {[...grouped.in_progress, ...grouped.todo].map((task) => {
                  const status = normalizeStatus(task.status);
                  const done = status === 'done';
                  const isRunning = timerState.isRunning && timerState.taskId === task.id;
                  const mins = Number(task.total_min) || 0;
                  const estMin = Number(task.est_min) || 0;
                  const prio = normalizePriority(task.priority);
                  const prioMeta = PRIORITY_META[prio];
                  const subStats = getSubtaskStats(task.subtasks_json);
                  const hasDesc = Boolean(task.description_md && task.description_md.trim());
                  const linkedGoal = task.goal_id ? goalsById.get(task.goal_id) : null;

                  const addToTimeline = async () => {
                    haptic(10);
                    const now = new Date();
                    const startH = Math.max(7, Math.min(22, now.getHours()));
                    const startM = now.getMinutes() >= 30 ? 30 : 0;
                    const dur = Math.max(15, Math.min(180, estMin || 45));
                    const startTotal = startH * 60 + startM;
                    const endTotal = Math.min(23 * 60 + 55, startTotal + dur);
                    const fmt = (m: number) =>
                      `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
                    await dailyLogTable.upsert({
                      date: todayISO(),
                      start_time: fmt(startTotal),
                      end_time: fmt(endTotal),
                      category: task.project || 'Focus',
                      summary: task.title,
                      mood: 4,
                    });
                    notify(`Добавлено в таймлайн (${fmt(startTotal)}–${fmt(endTotal)})`, 'success');
                  };

                  return (
                    <li
                      key={task.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          'application/x-bebetter-block',
                          JSON.stringify({
                            title: task.title,
                            category: task.project || 'Focus',
                            durationMin: estMin || 45,
                          })
                        );
                      }}
                      onClick={() => {
                        haptic(8);
                        setActiveTaskId(task.id);
                      }}
                      className={cn(
                        'group flex cursor-pointer flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-transparent bg-canvas/70 px-3 py-2.5 transition-colors hover:border-hairline hover:bg-subtle/60',
                        prioMeta.borderClass,
                        isRunning && 'border-accent/40 bg-accent/10'
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTaskStatus(task, done ? 'todo' : 'done');
                          }}
                          className={cn(
                            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                            done
                              ? 'border-ink bg-ink text-canvas'
                              : prio === 'high'
                                ? 'border-rose-500'
                                : prio === 'medium'
                                  ? 'border-amber-400/80'
                                  : 'border-muted/50 hover:border-ink'
                          )}
                        >
                          {done && <Check className="h-3 w-3" strokeWidth={2.5} />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'truncate text-sm font-medium',
                                done ? 'text-muted line-through' : 'text-ink'
                              )}
                            >
                              {task.title}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                cycleTaskPriority(task);
                              }}
                              title={prioMeta.tooltip}
                              aria-label={prioMeta.tooltip}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-subtle/70 transition-transform hover:scale-110"
                            >
                              <span className={cn('h-2.5 w-2.5 rounded-full', prioMeta.dotClass)} />
                            </button>
                            {status === 'in_progress' && (
                              <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[9px] font-medium text-accent">
                                В работе
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted">
                            {linkedGoal && (
                              <span className="inline-flex max-w-[160px] items-center gap-1 truncate rounded bg-accent/10 px-1.5 py-0.5 text-accent">
                                <span>🎯</span>
                                <span className="truncate">{linkedGoal.title}</span>
                              </span>
                            )}
                            {task.project && (
                              <span className="rounded bg-subtle px-1.5 py-0.5 text-secondary">
                                {task.project}
                              </span>
                            )}
                            {subStats.total > 0 && (
                              <span className="tabular-nums">
                                ✓ {subStats.done}/{subStats.total}
                              </span>
                            )}
                            {hasDesc && <FileText className="h-3 w-3 text-muted" />}
                            {(mins > 0 || estMin > 0) && (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap text-secondary tabular-nums">
                                <Clock className="h-2.5 w-2.5 text-accent" />
                                {mins > 0 && estMin > 0
                                  ? `${formatMinutes(mins)} / ${formatMinutes(estMin)}`
                                  : mins > 0
                                    ? formatMinutes(mins)
                                    : `~${formatMinutes(estMin)}`}
                              </span>
                            )}
                            {task.due_date && (
                              <span className="whitespace-nowrap tabular-nums">
                                {formatDateDMY(task.due_date)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex shrink-0 items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleTimerFromTask(task)}
                          className={cn(
                            'inline-flex items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-medium transition-colors',
                            isRunning
                              ? 'bg-accent text-accent-fg'
                              : 'bg-subtle text-ink hover:bg-accent hover:text-accent-fg'
                          )}
                        >
                          {isRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                          <span>{isRunning ? 'Идёт' : 'Фокус'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void addToTimeline()}
                          title="Добавить в таймлайн дня"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-subtle px-2 py-1 text-[11px] font-medium text-secondary transition-colors hover:bg-ink hover:text-canvas"
                        >
                          <CalendarPlus className="h-3 w-3" />
                          <span className="hidden sm:inline">В таймлайн</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            haptic(10);
                            void tasksTable.remove(task.id);
                          }}
                          aria-label="Удалить задачу"
                          className="p-1 text-muted opacity-0 transition-opacity hover:text-rose-500 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {grouped.done.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowDoneInList((v) => !v)}
                    className="font-mono text-[11px] text-muted transition-colors hover:text-ink"
                  >
                    {showDoneInList ? '▾' : '▸'} Выполнено ({grouped.done.length})
                  </button>
                  {showDoneInList && (
                    <ul className="mt-1.5 space-y-1">
                      {grouped.done.map((task) => (
                        <li
                          key={task.id}
                          onClick={() => setActiveTaskId(task.id)}
                          className="group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs text-muted hover:bg-subtle/50"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTaskStatus(task, 'todo');
                              }}
                              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-ink text-canvas"
                            >
                              <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                            </button>
                            <span className="truncate line-through">{task.title}</span>
                          </div>
                          {Number(task.total_min) > 0 && (
                            <span className="shrink-0 font-mono text-[10px] tabular-nums">
                              {formatMinutes(Number(task.total_min))}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <TaskEditorModal
        open={Boolean(activeTask) || createModalOpen}
        task={activeTask}
        initialDraft={
          createModalOpen
            ? {
                title,
                project: project || (selectedProject !== 'ALL' ? selectedProject : ''),
                goalId,
                priority,
                dueDate,
              }
            : undefined
        }
        existingProjects={projects}
        onClose={() => {
          setActiveTaskId(null);
          setCreateModalOpen(false);
        }}
      />
    </Card>
  );
}
