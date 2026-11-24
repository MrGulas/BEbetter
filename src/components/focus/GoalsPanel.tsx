'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  Check,
  CheckSquare,
  Hash,
  Link2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { DateDMYPicker } from '@/components/ui/DateDMYPicker';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { TaskSidePeekDrawer } from '@/components/focus/TaskSidePeekDrawer';
import { useWorkTimer } from '@/components/TimerProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import type { GoalRow, TaskRow } from '@/lib/schema';
import { cn, formatMinutes, todayISO } from '@/lib/utils';

type GoalProgressMode = 'manual' | 'auto_tasks' | 'numeric';

function normalizeProgressMode(raw?: string | null): GoalProgressMode {
  if (raw === 'auto_tasks' || raw === 'numeric') return raw;
  return 'manual';
}

function getDeadlineCountdown(deadline?: string | null): {
  label: string;
  tone: 'neutral' | 'soon' | 'overdue';
} | null {
  if (!deadline || !/^\d{4}-\d{2}-\d{2}/.test(deadline)) return null;
  const target = new Date(`${deadline.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - todayMidnight.getTime()) / 86400000);

  if (diffDays < 0) {
    return { label: `Просрочено ${Math.abs(diffDays)} дн.`, tone: 'overdue' };
  }
  if (diffDays === 0) {
    return { label: 'Дедлайн сегодня', tone: 'soon' };
  }
  if (diffDays === 1) {
    return { label: 'Остался 1 дн.', tone: 'soon' };
  }
  return {
    label: `Осталось ${diffDays} дн.`,
    tone: diffDays <= 7 ? 'soon' : 'neutral',
  };
}

function formatNumberSpaced(n?: number | null): string {
  if (n == null || Number.isNaN(Number(n))) return '0';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(n));
}

function computeGoalPct(goal: GoalRow, linkedTasks: TaskRow[]): number {
  const mode = normalizeProgressMode(goal.progress_mode);
  if (mode === 'auto_tasks') {
    if (linkedTasks.length === 0) return 0;
    const done = linkedTasks.filter(
      (t) => t.status === 'done' || t.status === 'completed'
    ).length;
    return Math.round((done / linkedTasks.length) * 100);
  }
  if (mode === 'numeric') {
    const cur = Number(goal.current_value) || 0;
    const tgt = Number(goal.target_value) || 0;
    if (tgt <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((cur / tgt) * 100)));
  }
  return Math.min(100, Math.max(0, Number(goal.progress) || 0));
}

function GoalSidePeekDrawer({
  goal,
  onClose,
  onOpenTask,
}: {
  goal: GoalRow | null;
  onClose: () => void;
  onOpenTask: (taskId: string) => void;
}) {
  const goalsTable = useTable('goals');
  const tasksTable = useTable('tasks');

  const [title, setTitle] = useState('');
  const [quarter, setQuarter] = useState('');
  const [deadline, setDeadline] = useState('');
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<GoalProgressMode>('manual');
  const [progress, setProgress] = useState(0);
  const [currentVal, setCurrentVal] = useState('');
  const [targetVal, setTargetVal] = useState('');
  const [unit, setUnit] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [linkSelectValue, setLinkSelectValue] = useState('');

  useEffect(() => {
    if (!goal) return;
    setTitle(goal.title || '');
    setQuarter(goal.quarter || '');
    setDeadline(goal.deadline || '');
    setNotes(goal.notes || '');
    setMode(normalizeProgressMode(goal.progress_mode));
    setProgress(Math.min(100, Math.max(0, Number(goal.progress) || 0)));
    setCurrentVal(goal.current_value != null ? String(goal.current_value) : '');
    setTargetVal(goal.target_value != null ? String(goal.target_value) : '');
    setUnit(goal.unit || '');
    setNewTaskTitle('');
    setLinkSelectValue('');
  }, [goal]);

  useEffect(() => {
    if (!goal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goal, onClose]);

  const linkedTasks = useMemo(
    () => (goal ? tasksTable.rows.filter((t) => t.goal_id === goal.id) : []),
    [goal, tasksTable.rows]
  );

  const unlinkedTasks = useMemo(
    () =>
      tasksTable.rows.filter(
        (t) => !t.goal_id && t.status !== 'done' && t.status !== 'completed'
      ),
    [tasksTable.rows]
  );

  const doneCount = useMemo(
    () => linkedTasks.filter((t) => t.status === 'done' || t.status === 'completed').length,
    [linkedTasks]
  );

  const persistGoal = (patch: Partial<GoalRow>) => {
    if (!goal) return;
    void goalsTable.upsert({
      ...goal,
      ...patch,
    });
  };

  const syncAutoProgressWithList = (nextLinked: TaskRow[], nextMode: GoalProgressMode) => {
    if (nextMode !== 'auto_tasks') return;
    const done = nextLinked.filter(
      (t) => t.status === 'done' || t.status === 'completed'
    ).length;
    const pct = nextLinked.length > 0 ? Math.round((done / nextLinked.length) * 100) : 0;
    setProgress(pct);
    persistGoal({
      progress_mode: 'auto_tasks',
      progress: pct,
      status: pct >= 100 ? 'completed' : 'active',
    });
  };

  const handleModeChange = (nextMode: GoalProgressMode) => {
    haptic(8);
    setMode(nextMode);
    if (nextMode === 'auto_tasks') {
      syncAutoProgressWithList(linkedTasks, 'auto_tasks');
    } else if (nextMode === 'numeric') {
      const cur = Number(currentVal) || 0;
      const tgt = Number(targetVal) || 0;
      const pct = tgt > 0 ? Math.min(100, Math.max(0, Math.round((cur / tgt) * 100))) : 0;
      setProgress(pct);
      persistGoal({
        progress_mode: 'numeric',
        current_value: currentVal === '' ? 0 : cur,
        target_value: targetVal === '' ? null : tgt,
        unit: unit.trim() || null,
        progress: pct,
        status: pct >= 100 ? 'completed' : 'active',
      });
    } else {
      persistGoal({ progress_mode: 'manual', progress });
    }
  };

  const handleNumericChange = (nextCurStr: string, nextTgtStr: string, nextUnitStr: string) => {
    setCurrentVal(nextCurStr);
    setTargetVal(nextTgtStr);
    setUnit(nextUnitStr);
    const cur = nextCurStr.trim() === '' ? 0 : Number(nextCurStr);
    const tgt = nextTgtStr.trim() === '' ? 0 : Number(nextTgtStr);
    const pct = tgt > 0 && !Number.isNaN(cur) && !Number.isNaN(tgt)
      ? Math.min(100, Math.max(0, Math.round((cur / tgt) * 100)))
      : 0;
    setProgress(pct);
    persistGoal({
      progress_mode: 'numeric',
      current_value: Number.isNaN(cur) ? 0 : cur,
      target_value: tgt > 0 && !Number.isNaN(tgt) ? tgt : null,
      unit: nextUnitStr.trim() || null,
      progress: pct,
      status: pct >= 100 ? 'completed' : 'active',
    });
  };

  const handleToggleLinkedTask = async (task: TaskRow) => {
    haptic(10);
    const wasDone = task.status === 'done' || task.status === 'completed';
    const nextStatus = wasDone ? 'todo' : 'done';
    await tasksTable.upsert({ ...task, status: nextStatus });
    const nextLinked = linkedTasks.map((t) =>
      t.id === task.id ? { ...t, status: nextStatus } : t
    );
    syncAutoProgressWithList(nextLinked, mode);
  };

  const handleUnlinkTask = async (task: TaskRow) => {
    haptic(8);
    await tasksTable.upsert({ ...task, goal_id: null });
    const nextLinked = linkedTasks.filter((t) => t.id !== task.id);
    syncAutoProgressWithList(nextLinked, mode);
  };

  const handleLinkExistingTask = async (taskId: string) => {
    if (!goal || !taskId) return;
    const targetTask = tasksTable.rows.find((t) => t.id === taskId);
    if (!targetTask) return;
    haptic(10);
    setLinkSelectValue('');
    await tasksTable.upsert({ ...targetTask, goal_id: goal.id });
    const nextLinked = [...linkedTasks, { ...targetTask, goal_id: goal.id }];
    syncAutoProgressWithList(nextLinked, mode);
  };

  const handleAddLinkedTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal || !newTaskTitle.trim()) return;
    haptic(10);
    const created = await tasksTable.upsert({
      title: newTaskTitle.trim(),
      goal_id: goal.id,
      status: 'todo',
      priority: 'medium',
      due_date: deadline || todayISO(),
      total_min: 0,
    });
    setNewTaskTitle('');
    syncAutoProgressWithList([...linkedTasks, created], mode);
  };

  const countdown = getDeadlineCountdown(deadline);
  const displayedPct = goal ? computeGoalPct({ ...goal, progress_mode: mode, progress, current_value: Number(currentVal) || 0, target_value: Number(targetVal) || 0 }, linkedTasks) : 0;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {goal && (
        <div className="fixed inset-0 z-[9998] flex items-end justify-end md:items-stretch">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/30 backdrop-blur-[2px] dark:bg-black/70"
          />

          <motion.aside
            initial={{ opacity: 0, x: 40, y: 40 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: 40, y: 40 }}
            transition={springSheet}
            className="relative z-10 flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface text-ink shadow-dock ring-1 ring-black/[0.06] dark:border-t dark:border-white/[0.10] dark:ring-0 md:h-dvh md:max-w-[540px] md:rounded-none md:rounded-l-[28px] md:border-l md:border-t-0"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-subtle px-5 py-3.5">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted">
                <Target className="h-3.5 w-3.5 text-accent" />
                <span>Цель</span>
                {countdown && (
                  <span
                    className={cn(
                      'rounded-pill px-2 py-0.5 text-[10px] font-medium normal-case',
                      countdown.tone === 'overdue'
                        ? 'bg-rose-500/15 text-rose-500'
                        : countdown.tone === 'soon'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-subtle text-secondary'
                    )}
                  >
                    {countdown.label}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    haptic(12);
                    void goalsTable.remove(goal.id);
                    onClose();
                  }}
                  title="Удалить цель"
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-muted hover:bg-subtle hover:text-accent"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => {
                  if (title.trim() && title.trim() !== goal.title) {
                    persistGoal({ title: title.trim() });
                  }
                }}
                placeholder="Название цели…"
                className="w-full bg-transparent text-xl font-semibold tracking-tight text-ink placeholder:text-muted focus:outline-none"
              />

              {/* Quarter + Specific Deadline Date Picker */}
              <div className="grid grid-cols-1 gap-2.5 rounded-2xl bg-canvas p-3.5 text-xs sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
                    <Calendar className="h-3 w-3" />
                    Квартал / период
                  </label>
                  <input
                    type="text"
                    value={quarter}
                    onChange={(e) => setQuarter(e.target.value)}
                    onBlur={() => persistGoal({ quarter: quarter.trim() || null })}
                    placeholder="Q4 2026"
                    className="w-full rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
                    <Calendar className="h-3 w-3 text-accent" />
                    Дедлайн (дата)
                  </label>
                  <DateDMYPicker
                    value={deadline}
                    onChange={(val) => {
                      setDeadline(val);
                      persistGoal({ deadline: val || null });
                    }}
                    ariaLabel="Дедлайн цели"
                    allowClear
                    className="w-full rounded-xl bg-surface px-3 py-2 text-xs ring-0"
                  />
                </div>
              </div>

              {/* Progress Mode & Controls */}
              <div className="space-y-3 rounded-2xl bg-canvas p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl bg-subtle p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'auto_tasks', label: 'Авто (задачи)', icon: Sparkles },
                        { id: 'numeric', label: 'Метрика', icon: Hash },
                        { id: 'manual', label: 'Вручную', icon: Target },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleModeChange(m.id)}
                        className={cn(
                          'rounded-lg px-2.5 py-1 font-medium transition-colors',
                          mode === m.id
                            ? 'bg-surface text-ink shadow-gallery'
                            : 'text-secondary hover:text-ink'
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <span className="font-mono text-base font-semibold text-ink tabular-nums">
                    {displayedPct}%
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all duration-300',
                      displayedPct >= 100 ? 'bg-emerald-500' : 'bg-accent'
                    )}
                    style={{ width: `${displayedPct}%` }}
                  />
                </div>

                {mode === 'auto_tasks' && (
                  <p className="font-mono text-[11px] text-secondary">
                    Автоматический расчёт по задачам: выполнено {doneCount} из {linkedTasks.length}.
                  </p>
                )}

                {mode === 'numeric' && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div>
                      <label className="mb-1 block font-mono text-[10px] text-muted">
                        Текущее
                      </label>
                      <input
                        type="number"
                        value={currentVal}
                        onChange={(e) => handleNumericChange(e.target.value, targetVal, unit)}
                        placeholder="0"
                        className="w-full rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-mono text-[10px] text-muted">
                        Цель
                      </label>
                      <input
                        type="number"
                        value={targetVal}
                        onChange={(e) => handleNumericChange(currentVal, e.target.value, unit)}
                        placeholder="20000"
                        className="w-full rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-mono text-[10px] text-muted">
                        Ед. изм.
                      </label>
                      <input
                        type="text"
                        value={unit}
                        onChange={(e) => handleNumericChange(currentVal, targetVal, e.target.value)}
                        placeholder="CZK / км"
                        className="w-full rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {mode === 'manual' && (
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={progress}
                    onChange={(e) => {
                      const nextVal = Number(e.target.value);
                      setProgress(nextVal);
                      persistGoal({
                        progress_mode: 'manual',
                        progress: nextVal,
                        status: nextVal >= 100 ? 'completed' : 'active',
                      });
                    }}
                    className="w-full cursor-pointer accent-[var(--accent)]"
                  />
                )}
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  Описание и критерий успеха
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={() => persistGoal({ notes: notes.trim() || null })}
                  placeholder="Заметки, план действий, детали…"
                  className="w-full resize-y rounded-2xl border border-hairline bg-canvas p-3.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                />
              </div>

              {/* Linked Tasks Management */}
              <div className="space-y-3">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  <span className="flex items-center gap-1.5">
                    <CheckSquare className="h-3.5 w-3.5 text-accent" />
                    Задачи цели ({doneCount}/{linkedTasks.length})
                  </span>
                </div>

                {/* Link Existing Unlinked Task */}
                {unlinkedTasks.length > 0 && (
                  <div className="flex items-center gap-2 rounded-xl bg-canvas px-3 py-1.5">
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <select
                      value={linkSelectValue}
                      onChange={(e) => void handleLinkExistingTask(e.target.value)}
                      className="w-full bg-transparent py-1 text-xs text-ink focus:outline-none"
                    >
                      <option value="">+ Привязать существующую задачу…</option>
                      {unlinkedTasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} {t.project ? `(${t.project})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Linked Tasks List */}
                <ul className="space-y-1.5">
                  {linkedTasks.map((t) => {
                    const done = t.status === 'done' || t.status === 'completed';
                    return (
                      <li
                        key={t.id}
                        className="group flex items-center gap-2.5 rounded-xl bg-canvas px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => void handleToggleLinkedTask(t)}
                          aria-label="Переключить статус задачи"
                          className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                            done
                              ? 'border-ink bg-ink text-canvas'
                              : 'border-muted/60 hover:border-ink'
                          )}
                        >
                          {done && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            haptic(8);
                            onOpenTask(t.id);
                          }}
                          className={cn(
                            'flex-1 truncate text-left text-sm transition-colors hover:text-accent',
                            done ? 'text-muted line-through' : 'text-ink'
                          )}
                        >
                          {t.title}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleUnlinkTask(t)}
                          title="Отвязать от цели (не удаляя задачу)"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted opacity-70 transition-colors hover:bg-subtle hover:text-accent group-hover:opacity-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {/* Create New Linked Task */}
                <form onSubmit={handleAddLinkedTask} className="flex gap-2">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="Создать новую задачу для цели…"
                    className="flex-1 rounded-xl bg-canvas px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center rounded-xl bg-ink px-3.5 py-2 text-canvas"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export function GoalsPanel() {
  const goalsTable = useTable('goals');
  const tasksTable = useTable('tasks');
  const timeLogsTable = useTable('time_logs');
  const { state: timerState, startTimer, pauseTimer } = useWorkTimer();

  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [quarter, setQuarter] = useState('Q4 2026');
  const [deadline, setDeadline] = useState('');
  const [notes, setNotes] = useState('');
  const [activeGoalId, setActiveGoalId] = useState<string | null>(null);
  const [peekTaskId, setPeekTaskId] = useState<string | null>(null);

  const activeGoals = useMemo(() => {
    return [...goalsTable.rows].sort((a, b) => {
      if (a.status === 'completed' && b.status !== 'completed') return 1;
      if (a.status !== 'completed' && b.status === 'completed') return -1;
      return (Number(b.progress) || 0) - (Number(a.progress) || 0);
    });
  }, [goalsTable.rows]);

  const activeGoal = useMemo(
    () => (activeGoalId ? goalsTable.rows.find((g) => g.id === activeGoalId) ?? null : null),
    [activeGoalId, goalsTable.rows]
  );

  const peekTask = useMemo(
    () => (peekTaskId ? tasksTable.rows.find((t) => t.id === peekTaskId) ?? null : null),
    [peekTaskId, tasksTable.rows]
  );

  const avgProgress = useMemo(() => {
    const active = activeGoals.filter((g) => g.status !== 'archived');
    if (active.length === 0) return 0;
    const total = active.reduce((acc, g) => {
      const linked = tasksTable.rows.filter((t) => t.goal_id === g.id);
      return acc + computeGoalPct(g, linked);
    }, 0);
    return Math.round(total / active.length);
  }, [activeGoals, tasksTable.rows]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    haptic(10);
    await goalsTable.upsert({
      title: title.trim(),
      quarter: quarter.trim() || 'Q4 2026',
      deadline: deadline || null,
      status: 'active',
      progress: 0,
      progress_mode: 'auto_tasks',
      notes: notes.trim() || null,
    });
    setTitle('');
    setDeadline('');
    setNotes('');
    setAdding(false);
  };

  return (
    <Card delay={0.06}>
      <SectionLabel
        action={
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-secondary">ср. {avgProgress}%</span>
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="button"
              onClick={() => {
                haptic(10);
                setAdding((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-pill bg-subtle px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Цель</span>
            </motion.button>
          </div>
        }
      >
        Активные цели ({activeGoals.length})
      </SectionLabel>

      <AnimatePresence>
        {adding && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={springSnappy}
            onSubmit={handleAdd}
            className="mb-5 overflow-hidden"
          >
            <div className="space-y-2.5 rounded-2xl bg-canvas p-3.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  autoFocus
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Название цели (напр. Заработать 20 000 CZK)…"
                  className="rounded-xl bg-surface px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:outline-none sm:col-span-6"
                />
                <input
                  type="text"
                  value={quarter}
                  onChange={(e) => setQuarter(e.target.value)}
                  placeholder="Q4 2026"
                  className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-3"
                />
                <DateDMYPicker
                  value={deadline}
                  onChange={setDeadline}
                  ariaLabel="Дата дедлайна"
                  placeholder="Дедлайн"
                  allowClear
                  className="rounded-xl bg-surface px-3 py-2 text-xs ring-0 sm:col-span-3"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Критерий успеха (опционально)…"
                  className="flex-1 rounded-xl bg-surface px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-ink px-4 py-2 text-xs font-medium text-canvas"
                >
                  Создать
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {activeGoals.length === 0 ? (
        <div className="py-4 text-center text-xs text-muted">
          Нет активных целей. Нажмите «+ Цель», чтобы задать фокус квартала.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {activeGoals.map((goal) => {
            const linked = tasksTable.rows.filter((t) => t.goal_id === goal.id);
            const doneTasks = linked.filter(
              (t) => t.status === 'done' || t.status === 'completed'
            ).length;
            const pct = computeGoalPct(goal, linked);
            const isDone = pct >= 100 || goal.status === 'completed';
            const countdown = getDeadlineCountdown(goal.deadline);
            const isNumeric =
              normalizeProgressMode(goal.progress_mode) === 'numeric' &&
              Number(goal.target_value) > 0;
            const isGoalFocusing =
              timerState.isRunning && timerState.goalId === goal.id && !timerState.taskId;
            const linkedTaskIds = new Set(linked.map((t) => t.id));
            const goalFocusMin = timeLogsTable.rows
              .filter(
                (l) =>
                  l.goal_id === goal.id ||
                  (l.task_id && linkedTaskIds.has(l.task_id))
              )
              .reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0);

            return (
              <motion.div
                layout
                role="button"
                tabIndex={0}
                key={goal.id}
                whileTap={{ scale: 0.985 }}
                transition={springSnappy}
                onClick={() => {
                  haptic(8);
                  setActiveGoalId(goal.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveGoalId(goal.id);
                  }
                }}
                className={cn(
                  'group flex cursor-pointer flex-col justify-between rounded-2xl border border-hairline bg-canvas px-3.5 py-3 text-left transition-all hover:border-accent/40 hover:shadow-gallery',
                  isDone && 'opacity-75',
                  isGoalFocusing && 'border-accent/50 ring-1 ring-accent/30'
                )}
              >
                <div className="w-full space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                        {goal.quarter || 'ACTIVE'}
                      </span>
                      {countdown && (
                        <span
                          className={cn(
                            'rounded-pill px-2 py-0.5 font-mono text-[10px] font-medium',
                            countdown.tone === 'overdue'
                              ? 'bg-rose-500/15 text-rose-500'
                              : countdown.tone === 'soon'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : 'bg-subtle text-secondary'
                          )}
                        >
                          {countdown.label}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                      <RollingNumber value={pct} suffix="%" />
                    </span>
                  </div>

                  <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-ink">
                    {goal.title}
                  </h3>

                  {isNumeric ? (
                    <p className="font-mono text-xs font-medium text-accent tabular-nums">
                      {formatNumberSpaced(goal.current_value)} /{' '}
                      {formatNumberSpaced(goal.target_value)} {goal.unit || ''}
                    </p>
                  ) : goal.notes ? (
                    <p className="line-clamp-1 text-xs text-secondary">{goal.notes}</p>
                  ) : null}
                </div>

                <div className="mt-4 w-full space-y-2">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                    <motion.div
                      initial={false}
                      animate={{ width: `${pct}%` }}
                      transition={springSnappy}
                      className={cn(
                        'h-full rounded-full',
                        isDone ? 'bg-emerald-500' : 'bg-accent'
                      )}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-muted">
                    <div className="flex items-center gap-2">
                      <span>
                        {doneTasks}/{linked.length} задач
                      </span>
                      {goalFocusMin > 0 && (
                        <span className="text-accent tabular-nums">
                          ⏱ {formatMinutes(goalFocusMin)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isGoalFocusing) {
                          pauseTimer();
                        } else {
                          startTimer({
                            goalId: goal.id,
                            goalTitle: goal.title,
                            taskId: null,
                            taskTitle: null,
                            project: goal.title,
                            notes: `🎯 ${goal.title}`,
                          });
                        }
                      }}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-sans text-[11px] font-medium transition-colors',
                        isGoalFocusing
                          ? 'bg-accent text-accent-fg'
                          : 'bg-subtle text-ink hover:bg-accent hover:text-accent-fg'
                      )}
                    >
                      {isGoalFocusing ? (
                        <>
                          <Pause className="h-2.5 w-2.5" />
                          <span>Идёт</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-2.5 w-2.5 fill-current" />
                          <span>Фокус</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      <GoalSidePeekDrawer
        goal={activeGoal}
        onClose={() => setActiveGoalId(null)}
        onOpenTask={(taskId) => setPeekTaskId(taskId)}
      />

      <TaskSidePeekDrawer
        task={peekTask}
        onClose={() => setPeekTaskId(null)}
      />
    </Card>
  );
}
