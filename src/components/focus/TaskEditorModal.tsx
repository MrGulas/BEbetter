'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  CheckSquare,
  Clock,
  Eye,
  Pencil,
  Play,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { MarkdownPreview } from '@/components/ui/MarkdownPreview';
import { QuickDatePill } from '@/components/ui/QuickDatePill';
import { useWorkTimer } from '@/components/TimerProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSheet } from '@/lib/motion';
import type { TaskRow } from '@/lib/schema';
import { parseSubtasks, type TaskSubtask } from '@/lib/task-utils';
import { cn, formatMinutes } from '@/lib/utils';

type TaskPriority = 'high' | 'medium' | 'low';

const ESTIMATE_PRESETS = [
  { min: 15, label: '15м' },
  { min: 30, label: '30м' },
  { min: 45, label: '45м' },
  { min: 60, label: '1ч' },
  { min: 120, label: '2ч' },
] as const;

const PRIORITY_BUTTONS: Array<{
  id: TaskPriority;
  label: string;
  dotClass: string;
  activeClass: string;
}> = [
  {
    id: 'high',
    label: 'Высокий',
    dotClass: 'bg-[#EF4444]',
    activeClass: 'bg-[#EF4444]/15 text-red-400 ring-1 ring-[#EF4444]/40',
  },
  {
    id: 'medium',
    label: 'Средний',
    dotClass: 'bg-[#F59E0B]',
    activeClass: 'bg-[#F59E0B]/15 text-amber-400 ring-1 ring-[#F59E0B]/40',
  },
  {
    id: 'low',
    label: 'Низкий',
    dotClass: 'bg-[#64748B]',
    activeClass: 'bg-[#64748B]/20 text-slate-300 ring-1 ring-[#64748B]/40',
  },
];

export interface TaskModalDraft {
  title?: string;
  project?: string;
  goalId?: string;
  priority?: TaskPriority;
  dueDate?: string;
}

interface TaskEditorModalProps {
  open: boolean;
  task: TaskRow | null;
  initialDraft?: TaskModalDraft;
  existingProjects: string[];
  onClose: () => void;
}

export function TaskEditorModal({
  open,
  task,
  initialDraft,
  existingProjects,
  onClose,
}: TaskEditorModalProps) {
  const tasksTable = useTable('tasks');
  const goalsTable = useTable('goals');
  const { startTimer } = useWorkTimer();

  const [mounted, setMounted] = useState(false);
  const [title, setTitle] = useState('');
  const [descriptionMd, setDescriptionMd] = useState('');
  const [previewDesc, setPreviewDesc] = useState(false);
  const [subtasks, setSubtasks] = useState<TaskSubtask[]>([]);
  const [newSubtask, setNewSubtask] = useState('');
  const [goalId, setGoalId] = useState('');
  const [project, setProject] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [estMin, setEstMin] = useState<number>(30);
  const [status, setStatus] = useState<'todo' | 'in_progress' | 'done'>('todo');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (task) {
      setTitle(task.title || '');
      setDescriptionMd(task.description_md || '');
      setSubtasks(parseSubtasks(task.subtasks_json));
      setGoalId(task.goal_id || '');
      setProject(task.project || '');
      setPriority(
        task.priority === 'high' || task.priority === 'low' ? task.priority : 'medium'
      );
      setDueDate(task.due_date ? task.due_date.slice(0, 10) : '');
      setEstMin(Number(task.est_min) || 30);
      setStatus(
        task.status === 'done' || task.status === 'completed'
          ? 'done'
          : task.status === 'in_progress' || task.status === 'doing'
            ? 'in_progress'
            : 'todo'
      );
      setPreviewDesc(Boolean(task.description_md?.trim()));
    } else {
      setTitle(initialDraft?.title || '');
      setDescriptionMd('');
      setSubtasks([]);
      setGoalId(initialDraft?.goalId || '');
      setProject(initialDraft?.project || '');
      setPriority(initialDraft?.priority || 'medium');
      setDueDate(initialDraft?.dueDate || '');
      setEstMin(30);
      setStatus('todo');
      setPreviewDesc(false);
    }
    setNewSubtask('');
  }, [initialDraft, open, task]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!mounted) return null;

  const activeGoals = goalsTable.rows.filter(
    (g) => g.status !== 'archived' && g.status !== 'completed'
  );

  const handleAddSubtask = () => {
    const clean = newSubtask.trim();
    if (!clean) return;
    haptic(6);
    setSubtasks((prev) => [
      ...prev,
      { id: crypto.randomUUID(), text: clean, done: false },
    ]);
    setNewSubtask('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    haptic(10);
    await tasksTable.upsert({
      ...(task ? { id: task.id, total_min: Number(task.total_min) || 0 } : { total_min: 0 }),
      title: title.trim(),
      description_md: descriptionMd.trim() || null,
      subtasks_json: subtasks.length > 0 ? JSON.stringify(subtasks) : null,
      goal_id: goalId || null,
      project: project.trim() || null,
      priority,
      due_date: dueDate || null,
      est_min: estMin > 0 ? estMin : null,
      status,
    });
    onClose();
  };

  const handleDelete = async () => {
    if (!task) return;
    haptic(10);
    await tasksTable.remove(task.id);
    onClose();
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />

          <motion.form
            onSubmit={handleSave}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={springSheet}
            className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#121214] text-white shadow-2xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-400">
                  {task ? 'Редактировать задачу' : 'Новая задача'}
                </span>
                {task && Number(task.total_min) > 0 && (
                  <span className="rounded-lg bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/75 tabular-nums">
                    ⏱ {formatMinutes(Number(task.total_min))}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/70 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {/* Title */}
              <input
                autoFocus
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Название задачи…"
                className="w-full rounded-2xl border border-white/10 bg-[#0A0A0B] px-4 py-3 text-base font-semibold text-white placeholder:text-white/35 focus:border-orange-500/60 focus:outline-none"
              />

              {/* Priority + Due Date + Status Row */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {PRIORITY_BUTTONS.map((p) => {
                    const active = priority === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          haptic(6);
                          setPriority(p.id);
                        }}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors',
                          active
                            ? p.activeClass
                            : 'bg-white/[0.06] text-white/60 hover:bg-white/10 hover:text-white'
                        )}
                      >
                        <span className={cn('h-2.5 w-2.5 rounded-full', p.dotClass)} />
                        <span>{p.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <QuickDatePill
                    value={dueDate}
                    onChange={setDueDate}
                    className="h-9 bg-white/[0.08] text-white hover:bg-white/15"
                  />
                  {task && (
                    <select
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value as 'todo' | 'in_progress' | 'done')
                      }
                      className="h-9 rounded-xl bg-white/[0.08] px-2.5 text-xs text-white focus:outline-none"
                    >
                      <option value="todo" className="bg-[#141416]">К плану</option>
                      <option value="in_progress" className="bg-[#141416]">В работе</option>
                      <option value="done" className="bg-[#141416]">Готово</option>
                    </select>
                  )}
                </div>
              </div>

              {/* Goal & Project */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-white/45">
                    <Target className="h-3 w-3 text-orange-400" />
                    Цель
                  </label>
                  <select
                    value={goalId}
                    onChange={(e) => setGoalId(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#0A0A0B] px-3 py-2 text-xs text-white focus:outline-none"
                  >
                    <option value="" className="bg-[#141416]">Без цели</option>
                    {activeGoals.map((g) => (
                      <option key={g.id} value={g.id} className="bg-[#141416]">
                        🎯 {g.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-white/45">
                    Проект / Сфера
                  </label>
                  <input
                    type="text"
                    list="task-modal-projects"
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                    placeholder="Например, BEbetter"
                    className="w-full rounded-xl border border-white/10 bg-[#0A0A0B] px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none"
                  />
                  <datalist id="task-modal-projects">
                    {existingProjects.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Time Estimate Chips */}
              <div>
                <label className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-white/45">
                  <Clock className="h-3 w-3 text-orange-400" />
                  Оценка времени
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ESTIMATE_PRESETS.map((preset) => (
                    <button
                      key={preset.min}
                      type="button"
                      onClick={() => {
                        haptic(6);
                        setEstMin(preset.min);
                      }}
                      className={cn(
                        'rounded-xl px-3 py-1.5 font-mono text-xs font-medium transition-colors',
                        estMin === preset.min
                          ? 'bg-orange-500 text-white'
                          : 'bg-white/[0.08] text-white/70 hover:bg-white/15'
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={estMin}
                    onChange={(e) => setEstMin(Math.max(0, Number(e.target.value) || 0))}
                    className="w-20 rounded-xl border border-white/10 bg-[#0A0A0B] px-2.5 py-1.5 font-mono text-xs text-white focus:outline-none"
                  />
                  <span className="font-mono text-[10px] text-white/40">мин</span>
                </div>
              </div>

              {/* Subtasks Checklist */}
              <div className="space-y-2 rounded-2xl border border-white/10 bg-[#0A0A0B] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-white/45">
                    <CheckSquare className="h-3 w-3 text-orange-400" />
                    Подзадачи ({subtasks.filter((s) => s.done).length}/{subtasks.length})
                  </span>
                </div>

                {subtasks.length > 0 && (
                  <ul className="space-y-1.5">
                    {subtasks.map((st) => (
                      <li
                        key={st.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-2.5 py-1.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSubtasks((prev) =>
                              prev.map((x) => (x.id === st.id ? { ...x, done: !x.done } : x))
                            )
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className={cn(
                              'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                              st.done
                                ? 'border-emerald-400 bg-emerald-500 text-black'
                                : 'border-white/30'
                            )}
                          >
                            {st.done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                          </span>
                          <span
                            className={cn(
                              'truncate',
                              st.done ? 'text-white/40 line-through' : 'text-white/90'
                            )}
                          >
                            {st.text}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSubtasks((prev) => prev.filter((x) => x.id !== st.id))
                          }
                          className="text-white/35 hover:text-rose-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSubtask();
                      }
                    }}
                    placeholder="+ Добавить подзадачу…"
                    className="flex-1 rounded-xl bg-white/[0.06] px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddSubtask}
                    className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Шаг</span>
                  </button>
                </div>
              </div>

              {/* Description Markdown */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-mono text-[10px] uppercase tracking-wider text-white/45">
                    Описание (Markdown)
                  </label>
                  <button
                    type="button"
                    onClick={() => setPreviewDesc((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-[10px] text-white/75 hover:bg-white/15"
                  >
                    {previewDesc ? (
                      <>
                        <Pencil className="h-2.5 w-2.5" />
                        Редактировать
                      </>
                    ) : (
                      <>
                        <Eye className="h-2.5 w-2.5" />
                        Превью
                      </>
                    )}
                  </button>
                </div>

                {previewDesc ? (
                  <div className="min-h-[96px] rounded-2xl border border-white/10 bg-[#0A0A0B] p-3.5">
                    {descriptionMd ? (
                      <MarkdownPreview content={descriptionMd} />
                    ) : (
                      <p className="text-xs text-white/35">Нет описания.</p>
                    )}
                  </div>
                ) : (
                  <textarea
                    rows={4}
                    value={descriptionMd}
                    onChange={(e) => setDescriptionMd(e.target.value)}
                    placeholder="Детали, ссылки, критерии готовности…"
                    className="w-full rounded-2xl border border-white/10 bg-[#0A0A0B] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-white placeholder:text-white/30 focus:border-orange-500/60 focus:outline-none"
                  />
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                {task && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const g = activeGoals.find((x) => x.id === goalId);
                        startTimer({
                          taskId: task.id,
                          taskTitle: title.trim() || task.title,
                          goalId: goalId || null,
                          goalTitle: g?.title ?? null,
                          project: project.trim() || g?.title || 'Focus',
                          notes: title.trim() || task.title,
                        });
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500/15 px-3 py-2 text-xs font-semibold text-orange-300 hover:bg-orange-500 hover:text-white"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Фокус</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete()}
                      className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Удалить</span>
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-white/10 px-4 py-2 text-xs text-white/75 hover:bg-white/15"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-orange-500 px-5 py-2 text-xs font-semibold text-white hover:opacity-95"
                >
                  {task ? 'Сохранить' : 'Создать задачу'}
                </button>
              </div>
            </div>
          </motion.form>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
