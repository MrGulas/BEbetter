'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import {
  Calendar,
  Check,
  CheckSquare,
  Clock,
  Eye,
  FileText,
  Flag,
  Folder,
  Pause,
  Pencil,
  Play,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { DateDMYPicker } from '@/components/ui/DateDMYPicker';
import { MarkdownPreview } from '@/components/ui/MarkdownPreview';
import { useWorkTimer } from '@/components/TimerProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import type { TaskRow } from '@/lib/schema';
import {
  getTaskActualMinutes,
  parseSubtasks,
  stringifySubtasks,
  type TaskSubtask,
} from '@/lib/task-utils';
import { cn, formatMinutes } from '@/lib/utils';

interface TaskSidePeekDrawerProps {
  task: TaskRow | null;
  onClose: () => void;
  existingProjects?: string[];
}

export function TaskSidePeekDrawer({
  task,
  onClose,
  existingProjects = [],
}: TaskSidePeekDrawerProps) {
  const tasksTable = useTable('tasks');
  const goalsTable = useTable('goals');
  const timeLogsTable = useTable('time_logs');
  const { state: timerState, startTimer, pauseTimer } = useWorkTimer();

  // Local editable drafts synced when task.id changes
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [status, setStatus] = useState('todo');
  const [priority, setPriority] = useState('medium');
  const [dueDate, setDueDate] = useState('');
  const [goalId, setGoalId] = useState('');
  const [estMin, setEstMin] = useState('');
  const [descriptionMd, setDescriptionMd] = useState('');
  const [subtasks, setSubtasks] = useState<TaskSubtask[]>([]);
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [mdMode, setMdMode] = useState<'edit' | 'preview'>('edit');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentTaskRef = useRef<TaskRow | null>(task);
  currentTaskRef.current = task;

  // Hydrate local state when opening a different task
  useEffect(() => {
    if (!task) return;
    setTitle(task.title || '');
    setProject(task.project || '');
    setStatus(task.status || 'todo');
    setPriority(task.priority || 'medium');
    setDueDate(task.due_date || '');
    setGoalId(task.goal_id || '');
    setEstMin(task.est_min != null ? String(task.est_min) : '');
    setDescriptionMd(task.description_md || '');
    setSubtasks(parseSubtasks(task.subtasks_json));
    setNewSubtaskText('');
    setSaveState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id]);

  // Escape to close
  useEffect(() => {
    if (!task) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, task]);

  // Clean up debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const persistPatch = useCallback(
    async (patch: Partial<TaskRow>) => {
      const base = currentTaskRef.current;
      if (!base) return;
      setSaveState('saving');
      try {
        await tasksTable.upsert({
          ...base,
          ...patch,
        });
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    },
    [tasksTable]
  );

  const scheduleDebouncedSave = useCallback(
    (patch: Partial<TaskRow>) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setSaveState('saving');
      debounceRef.current = setTimeout(() => {
        void persistPatch(patch);
      }, 800);
    },
    [persistPatch]
  );

  const actualMinutes = useMemo(() => {
    if (!task) return 0;
    return getTaskActualMinutes(task, timeLogsTable.rows);
  }, [task, timeLogsTable.rows]);

  const isRunning = Boolean(task && timerState.isRunning && timerState.taskId === task.id);

  const subtaskDoneCount = useMemo(
    () => subtasks.filter((s) => s.done).length,
    [subtasks]
  );

  const handleToggleTimer = () => {
    if (!task) return;
    haptic(12);
    if (isRunning) {
      pauseTimer();
      return;
    }
    if (status === 'todo') {
      setStatus('in_progress');
      void persistPatch({ status: 'in_progress' });
    }
    startTimer({
      taskId: task.id,
      taskTitle: title.trim() || task.title,
      project: project.trim() || 'Focus',
      notes: title.trim() || task.title,
    });
  };

  const handleAddSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    const text = newSubtaskText.trim();
    if (!text) return;
    haptic(10);
    const next: TaskSubtask[] = [
      ...subtasks,
      { id: crypto.randomUUID(), text, done: false },
    ];
    setSubtasks(next);
    setNewSubtaskText('');
    void persistPatch({ subtasks_json: stringifySubtasks(next) });
  };

  const handleToggleSubtask = (subId: string) => {
    haptic(10);
    const next = subtasks.map((s) => (s.id === subId ? { ...s, done: !s.done } : s));
    setSubtasks(next);
    void persistPatch({ subtasks_json: stringifySubtasks(next) });
  };

  const handleDeleteSubtask = (subId: string) => {
    haptic(8);
    const next = subtasks.filter((s) => s.id !== subId);
    setSubtasks(next);
    void persistPatch({ subtasks_json: stringifySubtasks(next) });
  };

  const handleDragEndMobile = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 100 || info.velocity.y > 450) {
      haptic(10);
      onClose();
    }
  };

  const handleDeleteTask = async () => {
    if (!task) return;
    haptic(12);
    await tasksTable.remove(task.id);
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {task && (
        <div className="fixed inset-0 z-[9999] flex items-end justify-end md:items-stretch">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/25 backdrop-blur-[2px] dark:bg-black/65"
          />

          {/* Mobile: 90% Bottom Sheet; Desktop: Right Side-Peek Panel */}
          <motion.aside
            initial={{ opacity: 0, x: 40, y: 40 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: 40, y: 40 }}
            transition={springSheet}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.02, bottom: 0.35 }}
            onDragEnd={handleDragEndMobile}
            dragListener={false}
            className="relative z-10 flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface text-ink shadow-dock ring-1 ring-black/[0.06] dark:border-t dark:border-white/[0.10] dark:ring-0 md:h-dvh md:max-w-[540px] md:rounded-none md:rounded-l-[28px] md:border-l md:border-t-0 md:border-white/[0.08]"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            {/* Mobile drag handle */}
            <div className="flex shrink-0 justify-center pb-1 pt-3 md:hidden">
              <span className="h-1.5 w-10 rounded-full bg-ink/15 dark:bg-white/20" />
            </div>

            {/* Top Bar */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-subtle px-5 py-3.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
                <CheckSquare className="h-3.5 w-3.5 text-accent" />
                <span>Карточка задачи</span>
                {saveState === 'saving' && (
                  <span className="rounded-pill bg-subtle px-2 py-0.5 text-[10px] text-secondary">
                    Сохранение…
                  </span>
                )}
                {saveState === 'saved' && (
                  <span className="rounded-pill bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                    Сохранено
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDeleteTask()}
                  title="Удалить задачу"
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-accent"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть панель"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary transition-colors hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
              {/* Editable Multi-line Title (prevents clipping on mobile) */}
              <div>
                <textarea
                  rows={2}
                  value={title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setTitle(nextTitle);
                    scheduleDebouncedSave({ title: nextTitle.trim() || task.title });
                  }}
                  onBlur={() => {
                    if (title.trim() && title.trim() !== task.title) {
                      void persistPatch({ title: title.trim() });
                    }
                  }}
                  placeholder="Название задачи..."
                  className="w-full resize-none bg-transparent text-lg font-semibold leading-snug tracking-tight text-ink placeholder:text-muted focus:outline-none sm:text-2xl"
                />
              </div>

              {/* Focus Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-subtle/60 px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-accent shadow-gallery">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                      Факт / План
                    </div>
                    <div className="font-mono text-sm font-medium text-ink tabular-nums">
                      {formatMinutes(actualMinutes)}
                      {Number(estMin) > 0 ? ` / ${formatMinutes(Number(estMin))}` : ''}
                    </div>
                  </div>
                </div>

                <motion.button
                  whileTap={{ scale: 0.95 }}
                  transition={springSnappy}
                  type="button"
                  onClick={handleToggleTimer}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-pill px-4 py-2 text-xs font-medium shadow-gallery transition-colors',
                    isRunning
                      ? 'bg-accent text-accent-fg'
                      : 'bg-ink text-canvas hover:opacity-90'
                  )}
                >
                  {isRunning ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Пауза</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>▶ Запустить фокус</span>
                    </>
                  )}
                </motion.button>
              </div>

              {/* Notion-style Properties Grid */}
              <div className="space-y-2.5 rounded-2xl bg-subtle/40 p-4 text-xs">
                {/* Status */}
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <CheckSquare className="h-3.5 w-3.5" />
                    Статус
                  </span>
                  <div className="col-span-2 flex flex-wrap gap-1">
                    {(
                      [
                        { id: 'todo', label: 'К плану' },
                        { id: 'in_progress', label: 'В работе' },
                        { id: 'done', label: 'Готово' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          haptic(10);
                          setStatus(st.id);
                          void persistPatch({ status: st.id });
                        }}
                        className={cn(
                          'rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                          status === st.id
                            ? 'bg-ink text-canvas'
                            : 'bg-surface text-secondary hover:text-ink'
                        )}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Project */}
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Folder className="h-3.5 w-3.5" />
                    Проект
                  </span>
                  <div className="col-span-2">
                    <input
                      type="text"
                      list="drawer-project-options"
                      value={project}
                      onChange={(e) => {
                        setProject(e.target.value);
                        scheduleDebouncedSave({ project: e.target.value.trim() || null });
                      }}
                      placeholder="Без проекта"
                      className="w-full rounded-xl bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
                    />
                    <datalist id="drawer-project-options">
                      {existingProjects.map((p) => (
                        <option key={p} value={p} />
                      ))}
                    </datalist>
                  </div>
                </div>

                {/* Priority */}
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Flag className="h-3.5 w-3.5" />
                    Приоритет
                  </span>
                  <div className="col-span-2 flex gap-1">
                    {(
                      [
                        { id: 'low', label: 'Низкий' },
                        { id: 'medium', label: 'Средний' },
                        { id: 'high', label: 'Высокий' },
                      ] as const
                    ).map((pr) => (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() => {
                          haptic(8);
                          setPriority(pr.id);
                          void persistPatch({ priority: pr.id });
                        }}
                        className={cn(
                          'rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                          priority === pr.id
                            ? pr.id === 'high'
                              ? 'bg-accent text-accent-fg'
                              : 'bg-ink text-canvas'
                            : 'bg-surface text-secondary hover:text-ink'
                        )}
                      >
                        {pr.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Due Date */}
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Calendar className="h-3.5 w-3.5" />
                    Дедлайн
                  </span>
                  <div className="col-span-2">
                    <DateDMYPicker
                      value={dueDate}
                      onChange={(val) => {
                        setDueDate(val);
                        void persistPatch({ due_date: val || null });
                      }}
                      ariaLabel="Дедлайн задачи"
                      allowClear
                      className="w-full rounded-xl bg-surface px-3 py-1.5 text-xs ring-0"
                    />
                  </div>
                </div>

                {/* Linked Goal */}
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Target className="h-3.5 w-3.5" />
                    Цель
                  </span>
                  <div className="col-span-2">
                    <select
                      value={goalId}
                      onChange={(e) => {
                        setGoalId(e.target.value);
                        void persistPatch({ goal_id: e.target.value || null });
                      }}
                      className="w-full rounded-xl bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent/40"
                    >
                      <option value="">Без привязки к цели</option>
                      {goalsTable.rows.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title} {g.quarter ? `(${g.quarter})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Estimated Duration */}
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Clock className="h-3.5 w-3.5" />
                    Оценка (мин)
                  </span>
                  <div className="col-span-2 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step={5}
                      value={estMin}
                      onChange={(e) => {
                        setEstMin(e.target.value);
                        const num = e.target.value === '' ? null : Number(e.target.value);
                        scheduleDebouncedSave({
                          est_min: num !== null && !Number.isNaN(num) ? num : null,
                        });
                      }}
                      placeholder="Напр. 45"
                      className="w-24 rounded-xl bg-surface px-3 py-1.5 font-mono text-xs text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
                    />
                    {[15, 30, 50, 90].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          haptic(8);
                          setEstMin(String(preset));
                          void persistPatch({ est_min: preset });
                        }}
                        className={cn(
                          'rounded-pill px-2 py-1 font-mono text-[10px] transition-colors',
                          Number(estMin) === preset
                            ? 'bg-ink text-canvas'
                            : 'bg-surface text-secondary hover:text-ink'
                        )}
                      >
                        {preset}м
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Interactive Subtasks Checklist */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-muted">
                    <CheckSquare className="h-3.5 w-3.5 text-accent" />
                    <span>Подзадачи</span>
                  </div>
                  {subtasks.length > 0 && (
                    <span className="font-mono text-[11px] text-secondary tabular-nums">
                      ✓ {subtaskDoneCount}/{subtasks.length}
                    </span>
                  )}
                </div>

                {subtasks.length > 0 && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                    <div
                      className="h-full rounded-full bg-accent transition-all duration-300"
                      style={{
                        width: `${Math.round((subtaskDoneCount / subtasks.length) * 100)}%`,
                      }}
                    />
                  </div>
                )}

                <ul className="space-y-1.5">
                  {subtasks.map((sub) => (
                    <li
                      key={sub.id}
                      className="group flex items-center gap-2.5 rounded-xl bg-subtle/40 px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSubtask(sub.id)}
                        className={cn(
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors',
                          sub.done
                            ? 'border-ink bg-ink text-canvas'
                            : 'border-muted/50 hover:border-ink'
                        )}
                      >
                        {sub.done && <Check className="h-3 w-3" strokeWidth={2.5} />}
                      </button>
                      <span
                        className={cn(
                          'flex-1 text-sm',
                          sub.done ? 'text-muted line-through' : 'text-ink'
                        )}
                      >
                        {sub.text}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSubtask(sub.id)}
                        aria-label="Удалить подзадачу"
                        className="text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>

                <form onSubmit={handleAddSubtask} className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtaskText}
                    onChange={(e) => setNewSubtaskText(e.target.value)}
                    placeholder="Добавить подзадачу..."
                    className="flex-1 rounded-xl bg-subtle px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center rounded-xl bg-ink px-3 py-2 text-canvas transition-opacity hover:opacity-90"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>

              {/* Markdown Notes Editor with 800ms Debounce Autosave */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-muted">
                    <FileText className="h-3.5 w-3.5 text-accent" />
                    <span>Описание и заметки (Markdown)</span>
                  </div>
                  <div className="inline-flex rounded-xl bg-subtle p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setMdMode('edit')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors',
                        mdMode === 'edit' ? 'bg-surface text-ink shadow-gallery' : 'text-secondary'
                      )}
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Текст</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMdMode('preview')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors',
                        mdMode === 'preview' ? 'bg-surface text-ink shadow-gallery' : 'text-secondary'
                      )}
                    >
                      <Eye className="h-3 w-3" />
                      <span>Превью</span>
                    </button>
                  </div>
                </div>

                {mdMode === 'edit' ? (
                  <textarea
                    rows={8}
                    value={descriptionMd}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDescriptionMd(val);
                      scheduleDebouncedSave({ description_md: val || null });
                    }}
                    placeholder="Заметки, ссылки, чек-листы в Markdown (# Заголовок, **жирный**, - пункт)..."
                    className="w-full resize-y rounded-2xl border border-hairline bg-canvas p-4 font-mono text-[13px] leading-relaxed text-ink caret-accent placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                ) : (
                  <div className="min-h-[160px] rounded-2xl border border-hairline bg-canvas p-4">
                    <MarkdownPreview content={descriptionMd} />
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Bottom Action Bar (42px touch targets) */}
            <div className="sticky bottom-0 z-10 flex shrink-0 items-center justify-between gap-2 border-t border-subtle bg-surface px-4 py-3 sm:px-5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleToggleTimer}
                  className={cn(
                    'inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold shadow-gallery transition-colors',
                    isRunning ? 'bg-accent text-accent-fg' : 'bg-ink text-canvas'
                  )}
                >
                  {isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{isRunning ? 'Пауза' : 'Фокус'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteTask()}
                  aria-label="Удалить задачу"
                  className="inline-flex min-h-[42px] items-center gap-1 rounded-xl bg-subtle px-3 text-xs font-medium text-rose-400 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Удалить</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] rounded-xl px-3 text-xs font-medium text-secondary hover:text-ink"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (title.trim() && title.trim() !== task.title) {
                      await persistPatch({ title: title.trim() });
                    }
                    onClose();
                  }}
                  className="min-h-[42px] rounded-xl bg-accent px-4 text-xs font-semibold text-accent-fg shadow-gallery"
                >
                  Сохранить
                </button>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
