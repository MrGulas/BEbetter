'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Clock,
  Columns3,
  List,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useWorkTimer } from '@/components/TimerProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { TaskRow } from '@/lib/schema';
import { cn, formatMinutes, todayISO } from '@/lib/utils';

type ViewMode = 'kanban' | 'list';
type TaskStatus = 'todo' | 'in_progress' | 'done';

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
  const { state: timerState, startTimer, pauseTimer } = useWorkTimer();

  const [viewMode, setViewMode] = useState<ViewMode>('kanban');
  const [selectedProject, setSelectedProject] = useState<string>('ALL');

  // Inline quick add form
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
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
    return tasksTable.rows.filter((t) => {
      if (selectedProject === 'ALL') return true;
      return (t.project?.trim() || '') === selectedProject;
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
      priority,
      status: 'todo',
      due_date: dueDate || null,
      total_min: 0,
    });
    setTitle('');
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
    startTimer({
      taskId: task.id,
      taskTitle: task.title,
      project: task.project?.trim() || 'Focus',
      notes: task.title,
    });
  };

  const setTaskStatus = (task: TaskRow, next: TaskStatus) => {
    haptic(10);
    void tasksTable.upsert({ ...task, status: next });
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

      {/* Project Filter Strip */}
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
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
                'relative rounded-pill px-3 py-1 text-xs font-medium transition-colors',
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

      {/* Inline Quick Create */}
      <form
        onSubmit={handleAddTask}
        className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-12"
      >
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Новая задача..."
          className="rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35 sm:col-span-5"
        />
        <input
          type="text"
          value={project}
          onChange={(e) => setProject(e.target.value)}
          placeholder={selectedProject !== 'ALL' ? selectedProject : 'Проект'}
          className="rounded-2xl bg-subtle px-3.5 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none sm:col-span-2"
        />
        <input
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
          className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
        >
          <option value="low">low</option>
          <option value="medium">medium</option>
          <option value="high">high</option>
        </select>
        <motion.button
          whileTap={{ scale: 0.94 }}
          transition={springSnappy}
          type="submit"
          aria-label="Создать задачу"
          className="flex items-center justify-center rounded-2xl bg-ink py-2.5 text-canvas sm:col-span-1"
        >
          <Plus className="h-4 w-4" />
        </motion.button>
      </form>

      {/* KANBAN VIEW */}
      {viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {COLUMNS.map((col) => {
            const colTasks = grouped[col.id];
            return (
              <div key={col.id} className="rounded-2xl bg-subtle/45 p-3">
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
                    <span className="text-xs font-medium text-ink">{col.label}</span>
                  </div>
                  <span className="font-mono text-[11px] text-muted">{colTasks.length}</span>
                </div>

                <div className="space-y-2.5">
                  {colTasks.length === 0 ? (
                    <div className="rounded-xl py-6 text-center font-mono text-[11px] text-muted">
                      Пусто
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const isRunning = timerState.isRunning && timerState.taskId === task.id;
                      const mins = Number(task.total_min) || 0;

                      return (
                        <motion.div
                          layout
                          key={task.id}
                          className={cn(
                            'group rounded-2xl bg-surface p-3.5 shadow-gallery transition-shadow',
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
                            {task.priority === 'high' && (
                              <span
                                className="mt-1 h-2 w-2 shrink-0 rounded-full bg-accent"
                                title="Высокий приоритет"
                              />
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted">
                            {task.project && (
                              <span className="rounded-pill bg-subtle px-2 py-0.5 text-secondary">
                                {task.project}
                              </span>
                            )}
                            {mins > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2 py-0.5 text-ink">
                                <Clock className="h-2.5 w-2.5 text-accent" />
                                {formatMinutes(mins)}
                              </span>
                            )}
                            {task.due_date && <span>{task.due_date.slice(5)}</span>}
                          </div>

                          {/* Card Footer Actions: Start Timer + Move Status + Delete */}
                          <div className="mt-3 flex items-center justify-between gap-2 pt-2">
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
                        </motion.div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* LIST VIEW */
        <ul className="space-y-1.5">
          {filteredTasks.length === 0 ? (
            <li className="py-8 text-center text-sm text-muted">Нет задач по фильтру.</li>
          ) : (
            filteredTasks.map((task) => {
              const status = normalizeStatus(task.status);
              const done = status === 'done';
              const isRunning = timerState.isRunning && timerState.taskId === task.id;
              const mins = Number(task.total_min) || 0;

              return (
                <motion.li
                  layout
                  key={task.id}
                  className={cn(
                    'group flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 transition-colors hover:bg-subtle/60',
                    isRunning && 'bg-subtle/80 ring-1 ring-accent/50'
                  )}
                >
                  <div className="flex flex-1 items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setTaskStatus(task, done ? 'todo' : 'done')}
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                        done
                          ? 'border-ink bg-ink text-canvas'
                          : task.priority === 'high'
                            ? 'border-accent'
                            : 'border-muted/50'
                      )}
                    >
                      {done && <Check className="h-3 w-3" strokeWidth={2.5} />}
                    </button>
                    <span className={cn('text-sm', done ? 'text-muted line-through' : 'text-ink')}>
                      {task.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {task.project && (
                      <span className="rounded-pill bg-subtle px-2.5 py-0.5 text-[11px] text-secondary">
                        {task.project}
                      </span>
                    )}
                    {mins > 0 && (
                      <span className="font-mono text-[11px] text-secondary">
                        {formatMinutes(mins)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleTimerFromTask(task)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                        isRunning
                          ? 'bg-accent text-accent-fg'
                          : 'bg-subtle text-ink hover:bg-ink hover:text-canvas'
                      )}
                    >
                      {isRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      <span className="hidden sm:inline">{isRunning ? 'Идёт' : 'Старт'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        void tasksTable.remove(task.id);
                      }}
                      className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </motion.li>
              );
            })
          )}
        </ul>
      )}
    </Card>
  );
}
