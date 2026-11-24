'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, FileText, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useWorkTimer } from '@/components/TimerProvider';
import { useSync } from '@/components/SyncProvider';
import { TaskSidePeekDrawer } from '@/components/focus/TaskSidePeekDrawer';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { getSubtaskStats } from '@/lib/task-utils';
import { cn, formatDateDMY, formatDateTimeDMY, isProcessedFlag, todayISO } from '@/lib/utils';

type TabKey = 'tasks' | 'goals' | 'inbox' | 'daily_log';

const SEGMENTS: Array<{ id: TabKey; label: string }> = [
  { id: 'tasks', label: 'Задачи' },
  { id: 'goals', label: 'Цели' },
  { id: 'inbox', label: 'Инбокс' },
  { id: 'daily_log', label: 'Дневник' },
];

export default function TasksPage() {
  const [segment, setSegment] = useState<TabKey>('tasks');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const { state: timerState, startTimer, pauseTimer } = useWorkTimer();
  const { notify } = useSync();

  const tasks = useTable('tasks');
  const goals = useTable('goals');
  const inbox = useTable('inbox');
  const notesTable = useTable('notes');
  const dailyLog = useTable('daily_log');

  const activeTask = useMemo(
    () => (activeTaskId ? tasks.rows.find((t) => t.id === activeTaskId) ?? null : null),
    [activeTaskId, tasks.rows]
  );

  const existingProjects = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks.rows) {
      if (t.project && t.project.trim()) set.add(t.project.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tasks.rows]);

  // Forms
  const [taskTitle, setTaskTitle] = useState('');
  const [taskProject, setTaskProject] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');

  const [goalTitle, setGoalTitle] = useState('');
  const [goalQuarter, setGoalQuarter] = useState('Q4 2026');

  const [inboxText, setInboxText] = useState('');

  const [logSummary, setLogSummary] = useState('');
  const [logCategory, setLogCategory] = useState('Focus');
  const [logMood, setLogMood] = useState(4);

  const sortedTasks = useMemo(() => {
    return [...tasks.rows].sort((a, b) => {
      if (a.status === 'done' && b.status !== 'done') return 1;
      if (a.status !== 'done' && b.status === 'done') return -1;
      return (a.due_date || '9999').localeCompare(b.due_date || '9999');
    });
  }, [tasks.rows]);

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="hidden font-mono text-xs uppercase tracking-[0.14em] text-muted sm:block">
            Execution &amp; Reflection
          </p>
          <h1 className="text-2xl font-medium tracking-tight text-ink sm:mt-1.5 sm:text-3xl">
            Задачи и Цели
          </h1>
        </div>

        {/* Swipeable Segmented Control on mobile */}
        <div className="-mx-4 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0">
          <div className="inline-grid min-w-max grid-cols-4 gap-1 rounded-2xl bg-surface p-1 shadow-gallery">
            {SEGMENTS.map((s) => {
              const active = segment === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setSegment(s.id);
                  }}
                  className={cn(
                    'relative min-h-[40px] whitespace-nowrap rounded-xl px-3 text-sm font-medium transition-colors',
                    active ? 'text-ink' : 'text-secondary hover:text-ink'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="tasks-segment"
                      transition={springSnappy}
                      className="absolute inset-0 rounded-xl bg-subtle"
                    />
                  )}
                  <span className="relative z-10">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {segment === 'tasks' && (
        <Card>
          <SectionLabel>Список задач ({tasks.rows.length})</SectionLabel>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!taskTitle.trim()) return;
              haptic(10);
              await tasks.upsert({
                title: taskTitle.trim(),
                project: taskProject.trim() || null,
                priority: taskPriority,
                status: 'todo',
                due_date: todayISO(),
                total_min: 0,
              });
              setTaskTitle('');
              setTaskProject('');
            }}
            className="mb-6 grid grid-cols-1 gap-2.5 sm:grid-cols-12"
          >
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Новая задача..."
              className="rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none sm:col-span-6"
            />
            <input
              type="text"
              value={taskProject}
              onChange={(e) => setTaskProject(e.target.value)}
              placeholder="Проект"
              className="rounded-2xl bg-subtle px-3.5 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none sm:col-span-3"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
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
              className="flex items-center justify-center rounded-2xl bg-ink px-4 py-2.5 text-canvas sm:col-span-1"
            >
              <Plus className="h-4 w-4" />
            </motion.button>
          </form>

          {sortedTasks.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted">Задач пока нет.</p>
          ) : (
            <ul className="space-y-1.5">
              {sortedTasks.map((task) => {
                const done = task.status === 'done';
                const subStats = getSubtaskStats(task.subtasks_json);
                const hasDesc = Boolean(task.description_md && task.description_md.trim());
                return (
                  <li
                    key={task.id}
                    onClick={() => {
                      haptic(8);
                      setActiveTaskId(task.id);
                    }}
                    className="group flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-subtle/70"
                  >
                    <div className="flex flex-1 items-center gap-3 text-left">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          haptic(10);
                          void tasks.upsert({ ...task, status: done ? 'todo' : 'done' });
                        }}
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
                      <span
                        className={cn(
                          'text-sm',
                          done ? 'text-muted line-through' : 'text-ink'
                        )}
                      >
                        {task.title}
                      </span>
                      {subStats.total > 0 && (
                        <span className="rounded-pill bg-subtle px-2 py-0.5 font-mono text-[10px] text-secondary tabular-nums">
                          ✓ {subStats.done}/{subStats.total}
                        </span>
                      )}
                      {hasDesc && <FileText className="h-3.5 w-3.5 shrink-0 text-muted" />}
                    </div>

                    <div
                      className="flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {task.project && (
                        <span className="rounded-pill bg-subtle px-2.5 py-0.5 text-[11px] text-secondary">
                          {task.project}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-muted">
                        {formatDateDMY(task.due_date)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const running = timerState.isRunning && timerState.taskId === task.id;
                          if (running) pauseTimer();
                          else
                            startTimer({
                              taskId: task.id,
                              taskTitle: task.title,
                              project: task.project?.trim() || 'Focus',
                              notes: task.title,
                            });
                        }}
                        aria-label="Запустить таймер"
                        className={cn(
                          'inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                          timerState.isRunning && timerState.taskId === task.id
                            ? 'bg-accent text-accent-fg'
                            : 'bg-subtle text-ink hover:bg-ink hover:text-canvas'
                        )}
                      >
                        {timerState.isRunning && timerState.taskId === task.id ? (
                          <Pause className="h-3 w-3" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          haptic(10);
                          void tasks.remove(task.id);
                        }}
                        aria-label="Удалить"
                        className="rounded-lg p-1.5 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {segment === 'goals' && (
        <Card>
          <SectionLabel>Цели ({goals.rows.length})</SectionLabel>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!goalTitle.trim()) return;
              haptic(10);
              await goals.upsert({
                title: goalTitle.trim(),
                quarter: goalQuarter.trim() || 'Q4 2026',
                status: 'active',
                progress: 0,
              });
              setGoalTitle('');
            }}
            className="mb-6 flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              type="text"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="Название цели..."
              className="flex-1 rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none"
            />
            <input
              type="text"
              value={goalQuarter}
              onChange={(e) => setGoalQuarter(e.target.value)}
              placeholder="Квартал"
              className="w-full rounded-2xl bg-subtle px-3.5 py-2.5 font-mono text-xs text-ink focus:outline-none sm:w-32"
            />
            <button
              type="submit"
              className="rounded-2xl bg-ink px-5 py-2.5 text-xs font-medium text-canvas"
            >
              Добавить
            </button>
          </form>

          <div className="space-y-4">
            {goals.rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">Целей пока нет.</p>
            ) : (
              goals.rows.map((goal) => {
                const progress = Number(goal.progress) || 0;
                return (
                  <div
                    key={goal.id}
                    className="rounded-2xl bg-subtle/50 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-medium text-ink">{goal.title}</h3>
                        <p className="font-mono text-[11px] text-muted">{goal.quarter}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-medium text-ink">
                          {progress}%
                        </span>
                        <button
                          type="button"
                          onClick={() => void goals.remove(goal.id)}
                          className="text-muted hover:text-accent"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={progress}
                      onChange={(e) => {
                        haptic(10);
                        void goals.upsert({
                          ...goal,
                          progress: Number(e.target.value),
                          status: Number(e.target.value) >= 100 ? 'completed' : 'active',
                        });
                      }}
                      className="mt-3 w-full accent-[var(--accent)]"
                    />
                  </div>
                );
              })
            )}
          </div>
        </Card>
      )}

      {segment === 'inbox' && (
        <Card>
          <SectionLabel>Инбокс ({inbox.rows.length})</SectionLabel>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!inboxText.trim()) return;
              haptic(10);
              await inbox.upsert({
                created_at: new Date().toISOString(),
                text: inboxText.trim(),
                type: 'note',
                processed: 0,
              });
              setInboxText('');
            }}
            className="mb-6 flex gap-2.5"
          >
            <input
              type="text"
              value={inboxText}
              onChange={(e) => setInboxText(e.target.value)}
              placeholder="Быстрая заметка или идея..."
              className="flex-1 rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-2xl bg-ink px-5 py-2.5 text-xs font-medium text-canvas"
            >
              Записать
            </button>
          </form>

          <ul className="space-y-2">
            {inbox.rows.filter((item) => !isProcessedFlag(item.processed)).map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-subtle/50 px-4 py-3"
              >
                <div>
                  <p className={cn('text-sm', item.processed ? 'text-muted line-through' : 'text-ink')}>
                    {item.text}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-muted">
                    {item.type} · {formatDateTimeDMY(item.created_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      haptic(10);
                      const firstLine = item.text.split(/\r?\n/)[0].trim();
                      const title = firstLine.length > 64 ? `${firstLine.slice(0, 64)}…` : firstLine || 'Заметка из Inbox';
                      await notesTable.upsert({
                        title,
                        category: 'Inbox',
                        tags: 'inbox',
                        content_md: item.text,
                        is_pinned: 0,
                        updated_at: new Date().toISOString(),
                      });
                      await inbox.upsert({ ...item, processed: 1 });
                      notify('Перенесено в Заметки', 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-pill bg-surface px-3 py-1 text-[11px] font-medium text-ink shadow-gallery transition-colors hover:bg-ink hover:text-canvas"
                  >
                    <FileText className="h-3 w-3" />
                    <span>В заметки</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      void inbox.upsert({ ...item, processed: item.processed ? 0 : 1 });
                    }}
                    className="rounded-pill bg-surface px-3 py-1 text-[11px] font-medium text-secondary shadow-gallery hover:text-ink"
                  >
                    {item.processed ? 'Вернуть' : 'Обработано'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void inbox.remove(item.id)}
                    className="p-1.5 text-muted hover:text-accent"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {segment === 'daily_log' && (
        <Card>
          <SectionLabel>Дневник дня ({dailyLog.rows.length})</SectionLabel>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!logSummary.trim()) return;
              haptic(10);
              await dailyLog.upsert({
                date: todayISO(),
                start_time: new Date().toTimeString().slice(0, 5),
                category: logCategory,
                summary: logSummary.trim(),
                mood: logMood,
              });
              setLogSummary('');
            }}
            className="mb-6 space-y-3"
          >
            <textarea
              rows={2}
              value={logSummary}
              onChange={(e) => setLogSummary(e.target.value)}
              placeholder="Короткое резюме блока дня..."
              className="w-full resize-none rounded-2xl bg-subtle px-4 py-3 text-sm text-ink placeholder:text-muted focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={logCategory}
                  onChange={(e) => setLogCategory(e.target.value)}
                  className="w-32 rounded-2xl bg-subtle px-3 py-1.5 text-xs text-ink focus:outline-none"
                />
                {[1, 2, 3, 4, 5].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLogMood(m)}
                    className={cn(
                      'h-7 w-7 rounded-full font-mono text-xs',
                      logMood === m ? 'bg-accent text-accent-fg' : 'bg-subtle text-secondary'
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="rounded-pill bg-ink px-5 py-2 text-xs font-medium text-canvas"
              >
                Сохранить запись
              </button>
            </div>
          </form>

          <ul className="space-y-2.5">
            {dailyLog.rows.map((entry) => (
              <li
                key={entry.id}
                className="flex items-start justify-between gap-4 rounded-2xl bg-subtle/50 p-4"
              >
                <div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
                    <span>{formatDateDMY(entry.date)}</span>
                    {entry.start_time && <span>{entry.start_time}</span>}
                    {entry.category && (
                      <span className="rounded-pill bg-surface px-2 py-0.5 text-secondary">
                        {entry.category}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm text-ink">{entry.summary}</p>
                </div>
                <div className="flex items-center gap-2">
                  {entry.mood != null && (
                    <span className="rounded-full bg-surface px-2.5 py-1 font-mono text-xs text-ink shadow-gallery">
                      {entry.mood}/5
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void dailyLog.remove(entry.id)}
                    className="p-1 text-muted hover:text-accent"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <TaskSidePeekDrawer
        task={activeTask}
        onClose={() => setActiveTaskId(null)}
        existingProjects={existingProjects}
      />
    </div>
  );
}
