'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { Check, ChevronUp, Pause, Play, RotateCcw, Square, Timer, X } from 'lucide-react';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import { cn, formatTimerSeconds } from '@/lib/utils';
import { useSuccessFeedback } from './ui/ApplePayFeedback';
import { useWorkTimer, type TimerMode } from './TimerProvider';

function AnimatedClock({
  seconds,
  className,
}: {
  seconds: number;
  className?: string;
}) {
  const formatted = formatTimerSeconds(seconds);
  const chars = formatted.split('');

  return (
    <span className={cn('inline-flex items-center font-mono tabular-nums leading-none', className)}>
      {chars.map((char, idx) => {
        if (char === ':') {
          return (
            <span key={`sep-${idx}`} className="mx-[1px] opacity-60">
              :
            </span>
          );
        }
        return (
          <span
            key={`pos-${idx}`}
            className="relative inline-flex h-[1.15em] w-[0.65em] items-center justify-center overflow-hidden"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={`${idx}-${char}`}
                initial={{ y: '65%', opacity: 0, filter: 'blur(2px)' }}
                animate={{ y: '0%', opacity: 1, filter: 'blur(0px)' }}
                exit={{ y: '-65%', opacity: 0, filter: 'blur(2px)' }}
                transition={{
                  type: 'spring',
                  stiffness: 520,
                  damping: 32,
                  mass: 0.6,
                }}
                className="absolute inset-0 flex items-center justify-center"
              >
                {char}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}

/**
 * Unified Focus Timer modal (opened from the single Command Header timer control).
 * No floating top pill — eliminates header duplication and empty top strip.
 */
export function DynamicIslandTimer() {
  const {
    state,
    displaySec,
    progressPct,
    isActive,
    isModalOpen,
    mobileDisplayMode,
    setMobileDisplayMode,
    openModal,
    closeModal,
    toggleTimer,
    stopAndSave,
    discardTimer,
    setMode,
    setProject,
    setLinkedGoal,
    setLinkedTask,
    setNotes,
  } = useWorkTimer();

  const tasksTable = useTable('tasks');
  const goalsTable = useTable('goals');
  const timeLogsTable = useTable('time_logs');
  const { triggerSuccess } = useSuccessFeedback();

  const [mounted, setMounted] = useState(false);
  const [addingProject, setAddingProject] = useState(false);
  const [newProjectDraft, setNewProjectDraft] = useState('');
  const edgeTouchStartY = useRef<number | null>(null);
  const pillWasDragged = useRef(false);

  const dragY = useMotionValue(0);
  const pillScaleY = useTransform(dragY, [-50, 0], [0.15, 1]);
  const pillScaleX = useTransform(dragY, [-50, 0], [1.45, 1]);
  const pillOpacity = useTransform(dragY, [-55, 0], [0.55, 1]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const setAndPersistMobileMode = (next: 'pill' | 'edge-line') => {
    setMobileDisplayMode(next);
  };

  const activeGoals = useMemo(
    () =>
      goalsTable.rows.filter(
        (g) => g.status !== 'archived' && g.status !== 'completed'
      ),
    [goalsTable.rows]
  );

  const goalsById = useMemo(
    () => new Map(goalsTable.rows.map((g) => [g.id, g])),
    [goalsTable.rows]
  );

  const openTasks = useMemo(() => {
    const prioRank = (p?: string | null) =>
      p === 'high' ? 0 : p === 'low' ? 2 : 1;
    return tasksTable.rows
      .filter((t) => t.status !== 'done' && t.status !== 'completed')
      .sort((a, b) => {
        const pd = prioRank(a.priority) - prioRank(b.priority);
        if (pd !== 0) return pd;
        return (a.due_date || '9999-99-99').localeCompare(b.due_date || '9999-99-99');
      });
  }, [tasksTable.rows]);

  const existingProjects = useMemo(() => {
    const set = new Set<string>(['Deep Work']);
    for (const t of tasksTable.rows) {
      if (t.project?.trim()) set.add(t.project.trim());
    }
    for (const l of timeLogsTable.rows) {
      if (l.project?.trim() && l.project.trim() !== 'Focus') set.add(l.project.trim());
    }
    if (state.project?.trim() && state.project.trim() !== 'Focus') {
      set.add(state.project.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [state.project, tasksTable.rows, timeLogsTable.rows]);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeModal, isModalOpen]);

  const currentSelectValue = state.taskId
    ? `task:${state.taskId}`
    : state.goalId
      ? `goal:${state.goalId}`
      : state.project && state.project !== 'Focus'
        ? `proj:${state.project}`
        : activeGoals[0]
          ? `goal:${activeGoals[0].id}`
          : 'proj:Deep Work';

  const handleContextChange = (val: string) => {
    if (val === '__new_project__') {
      setAddingProject(true);
      setNewProjectDraft('');
      return;
    }
    setAddingProject(false);
    if (val.startsWith('goal:')) {
      const id = val.slice(5);
      const goal = activeGoals.find((g) => g.id === id) ?? null;
      if (goal) setLinkedGoal({ id: goal.id, title: goal.title });
      return;
    }
    if (val.startsWith('task:')) {
      const id = val.slice(5);
      const task = openTasks.find((t) => t.id === id) ?? null;
      if (task) {
        const gTitle = task.goal_id ? goalsById.get(task.goal_id)?.title ?? null : null;
        setLinkedTask(task, gTitle);
      }
      return;
    }
    if (val.startsWith('proj:')) {
      setProject(val.slice(5));
    }
  };

  const label =
    state.taskTitle ||
    (state.goalTitle ? `🎯 ${state.goalTitle}` : null) ||
    (state.project && state.project !== 'Focus' ? state.project : 'Фокус');

  if (!mounted) return null;

  return createPortal(
    <>
      {/* Mobile Collapsed Edge-Line (Ambient Edge Glow) — visible on < 768px when swiped up */}
      <AnimatePresence>
        {!isModalOpen && mobileDisplayMode === 'edge-line' && (
          <motion.div
            key="mobile-edge-line"
            initial={{ opacity: 0, scaleY: 0.2 }}
            animate={{ opacity: 1, scaleY: 1 }}
            exit={{ opacity: 0, scaleY: 0.2 }}
            transition={springSnappy}
            onClick={() => {
              haptic(10);
              setAndPersistMobileMode('pill');
            }}
            onTouchStart={(e) => {
              edgeTouchStartY.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              const startY = edgeTouchStartY.current;
              edgeTouchStartY.current = null;
              if (startY === null) return;
              const endY = e.changedTouches[0]?.clientY ?? startY;
              if (endY - startY > 20) {
                haptic(10);
                setAndPersistMobileMode('pill');
              }
            }}
            role="button"
            tabIndex={0}
            aria-label="Развернуть таймер фокуса"
            className="fixed left-0 right-0 top-0 z-[60] h-7 cursor-pointer touch-pan-y md:hidden"
          >
            {/* Actual 3.5px luminous thread */}
            <div
              className={cn(
                'relative h-[3.5px] w-full overflow-hidden',
                !state.isRunning
                  ? 'bg-amber-500/30'
                  : state.mode === 'pomodoro50'
                    ? 'bg-orange-950/60'
                    : 'bg-orange-900/75 focus-edge-glow'
              )}
            >
              {state.isRunning && state.mode === 'pomodoro50' ? (
                /* Countdown Progress Bar with glowing leading dot */
                <motion.div
                  className="focus-edge-glow relative h-full bg-gradient-to-r from-[#EA580C] via-[#F97316] to-[#FBBF24]"
                  animate={{ width: `${Math.max(3, Math.min(100, progressPct))}%` }}
                  transition={{ duration: 0.35 }}
                >
                  <span className="absolute right-0 top-1/2 h-2 w-2 -translate-y-1/2 translate-x-1/2 animate-pulse rounded-full bg-[#FEF08A] shadow-[0_0_10px_#FBBF24]" />
                </motion.div>
              ) : state.isRunning ? (
                /* Stopwatch hypnotic luminous shimmer wave */
                <div className="focus-edge-shimmer h-full w-[45%] bg-gradient-to-r from-transparent via-[#FBBF24] to-transparent" />
              ) : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Centered Floating Apple Dynamic Island Pill (always on desktop; swipe-up collapsible on mobile) */}
      {!isModalOpen && (
        <div
          className={cn(
            'pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 md:pl-64',
            mobileDisplayMode === 'edge-line' && 'hidden md:flex'
          )}
          style={{ top: 'calc(0.6rem + env(safe-area-inset-top, 0px))' }}
        >
          <motion.div
            style={{ y: dragY, scaleY: pillScaleY, scaleX: pillScaleX, opacity: pillOpacity }}
            drag="y"
            dragConstraints={{ top: -65, bottom: 0 }}
            dragElastic={0.18}
            dragSnapToOrigin
            onDragStart={() => {
              pillWasDragged.current = true;
            }}
            onDragEnd={(_, info) => {
              if (
                typeof window !== 'undefined' &&
                window.innerWidth < 768 &&
                (info.offset.y < -25 || info.velocity.y < -240)
              ) {
                haptic(10);
                setAndPersistMobileMode('edge-line');
              }
              setTimeout(() => {
                pillWasDragged.current = false;
              }, 80);
            }}
            whileTap={{ scale: 0.97 }}
            transition={springSnappy}
            onClick={() => {
              if (pillWasDragged.current) return;
              haptic(10);
              openModal();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                haptic(10);
                openModal();
              }
            }}
            aria-label="Открыть таймер фокуса (свайп вверх для сворачивания в линию)"
            className={cn(
              'pointer-events-auto relative flex cursor-pointer select-none items-center gap-2.5 overflow-hidden rounded-full px-3.5 py-1.5 shadow-dock transition-colors',
              'bg-[#0D0D0E] text-[#FAF9F6] ring-1 ring-white/12 dark:bg-[#171719] dark:ring-white/15'
            )}
          >
            {/* Live SVG Progress Ring + Status Dot */}
            <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
              <svg viewBox="0 0 24 24" className="absolute inset-0 h-5 w-5 -rotate-90" aria-hidden="true">
                <circle
                  cx="12"
                  cy="12"
                  r="9.5"
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="2"
                />
                {isActive && (
                  <motion.circle
                    cx="12"
                    cy="12"
                    r="9.5"
                    fill="none"
                    stroke="#F97316"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={59.7}
                    animate={{ strokeDashoffset: 59.7 - (59.7 * Math.min(100, progressPct)) / 100 }}
                    transition={{ duration: 0.4 }}
                  />
                )}
              </svg>
              {state.isRunning && (
                <span className="absolute inline-flex h-2.5 w-2.5 animate-ping rounded-full bg-[#F97316] opacity-60" />
              )}
              <span
                className={cn(
                  'relative inline-flex h-2 w-2 rounded-full',
                  state.isRunning
                    ? 'bg-[#F97316]'
                    : isActive
                      ? 'bg-amber-400'
                      : 'bg-white/35'
                )}
              />
            </span>

            <span className="max-w-[125px] truncate text-xs font-medium tracking-tight text-white/90 sm:max-w-[200px]">
              {label}
            </span>

            <AnimatedClock
              seconds={displaySec}
              className={cn(
                'text-xs font-medium',
                state.isRunning ? 'text-white' : 'text-white/70'
              )}
            />

            <motion.button
              whileTap={{ scale: 0.88 }}
              type="button"
              aria-label={state.isRunning ? 'Пауза' : 'Старт'}
              onClick={(e) => {
                e.stopPropagation();
                toggleTimer();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-white/20"
            >
              {state.isRunning ? (
                <Pause className="h-3 w-3" />
              ) : (
                <Play className="ml-0.5 h-3 w-3" />
              )}
            </motion.button>

            {/* Mobile collapse-to-edge button */}
            <button
              type="button"
              aria-label="Свернуть в световую линию"
              onClick={(e) => {
                e.stopPropagation();
                haptic(10);
                setAndPersistMobileMode('edge-line');
              }}
              className="flex h-5 w-5 items-center justify-center rounded-full text-white/45 transition-colors hover:bg-white/10 hover:text-white md:hidden"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        </div>
      )}

      <AnimatePresence>
      {isModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={closeModal}
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={springSheet}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-[28px] border border-white/10 bg-[#121214] p-5 text-[#FAF9F6] shadow-2xl"
          >
            {/* Top row: Mode switcher + Close */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-grid grid-cols-2 gap-1 rounded-full bg-white/10 p-1">
                {(
                  [
                    { id: 'stopwatch', label: 'Секундомер' },
                    { id: 'pomodoro50', label: 'Таймер 50 мин' },
                  ] as Array<{ id: TimerMode; label: string }>
                ).map((item) => {
                  const active = state.mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setMode(item.id)}
                      className={cn(
                        'relative rounded-full px-3 py-1 text-[11px] font-medium transition-colors',
                        active ? 'text-[#141413]' : 'text-white/70 hover:text-white'
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="island-mode-pill"
                          transition={springSnappy}
                          className="absolute inset-0 rounded-full bg-[#FAF9F6]"
                        />
                      )}
                      <span className="relative z-10">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  closeModal();
                }}
                aria-label="Закрыть таймер"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/70 transition-colors hover:bg-white/20 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Hero Mono Clock */}
            <div className="my-5 flex flex-col items-center">
              <AnimatedClock
                seconds={displaySec}
                className="text-5xl font-medium tracking-tight text-white"
              />
              <div className="mt-2 flex items-center gap-2 font-mono text-[11px] text-white/50">
                <Timer className="h-3 w-3 text-[#F97316]" />
                <span>
                  {state.mode === 'pomodoro50' ? '50:00 блок глубокой работы' : 'Свободный трекинг'}
                </span>
              </div>

              <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-white/10">
                <motion.div
                  className="h-full rounded-full bg-[#F97316]"
                  animate={{ width: `${progressPct}%` }}
                  transition={{ duration: 0.35 }}
                />
              </div>
            </div>

            {/* Unified Context Selector: Active Goals / Tasks / Projects (NO manual text input) */}
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-white/45">
                  <span>Объект фокуса (Цель · Задача · Направление)</span>
                  {state.goalTitle && state.taskId && (
                    <span className="max-w-[160px] truncate text-[#F97316]">
                      🎯 {state.goalTitle}
                    </span>
                  )}
                </label>
                <select
                  value={currentSelectValue}
                  onChange={(e) => handleContextChange(e.target.value)}
                  className="w-full rounded-2xl border border-white/10 bg-[#1B1B1F] px-3 py-2.5 text-xs text-white focus:border-[#F97316] focus:outline-none"
                >
                  {activeGoals.length > 0 && (
                    <optgroup label="🎯 Активные цели" className="bg-[#141413] text-white/70">
                      {activeGoals.map((goal) => (
                        <option
                          key={`goal:${goal.id}`}
                          value={`goal:${goal.id}`}
                          className="bg-[#141413] text-white"
                        >
                          🎯 {goal.title} ({goal.progress ?? 0}%)
                        </option>
                      ))}
                    </optgroup>
                  )}

                  {openTasks.length > 0 && (
                    <optgroup label="✅ Задачи (по приоритету)" className="bg-[#141413] text-white/70">
                      {openTasks.map((task) => {
                        const prioDot =
                          task.priority === 'high'
                            ? '🔴'
                            : task.priority === 'low'
                              ? '⚪'
                              : '🟠';
                        const ctx =
                          (task.goal_id && goalsById.get(task.goal_id)?.title) ||
                          task.project ||
                          '';
                        return (
                          <option
                            key={`task:${task.id}`}
                            value={`task:${task.id}`}
                            className="bg-[#141413] text-white"
                          >
                            {prioDot} {task.title}
                            {ctx ? ` · ${ctx}` : ''}
                          </option>
                        );
                      })}
                    </optgroup>
                  )}

                  <optgroup label="📁 Направления / Проекты" className="bg-[#141413] text-white/70">
                    {existingProjects.map((proj) => (
                      <option
                        key={`proj:${proj}`}
                        value={`proj:${proj}`}
                        className="bg-[#141413] text-white"
                      >
                        📁 {proj}
                      </option>
                    ))}
                    <option value="__new_project__" className="bg-[#141413] text-[#F97316]">
                      + Новый проект…
                    </option>
                  </optgroup>
                </select>
              </div>

              {addingProject && (
                <div className="flex items-center gap-1.5">
                  <input
                    autoFocus
                    type="text"
                    value={newProjectDraft}
                    onChange={(e) => setNewProjectDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newProjectDraft.trim()) {
                        e.preventDefault();
                        setProject(newProjectDraft.trim());
                        setAddingProject(false);
                      }
                    }}
                    placeholder="Название нового направления…"
                    className="flex-1 rounded-xl border border-white/10 bg-[#1B1B1F] px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-[#F97316] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (newProjectDraft.trim()) {
                        setProject(newProjectDraft.trim());
                      }
                      setAddingProject(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#F97316] px-3 py-2 text-xs font-medium text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Ок</span>
                  </button>
                </div>
              )}

              <input
                type="text"
                value={state.notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Заметка о текущей сессии..."
                className="w-full rounded-2xl border border-white/10 bg-[#1B1B1F] px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            {/* Action Buttons */}
            <div className="mt-5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  transition={springSnappy}
                  type="button"
                  onClick={toggleTimer}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-colors',
                    state.isRunning
                      ? 'bg-white/15 text-white hover:bg-white/25'
                      : 'bg-[#F97316] text-white hover:opacity-95'
                  )}
                >
                  {state.isRunning ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Пауза</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>{isActive ? 'Продолжить' : 'Старт'}</span>
                    </>
                  )}
                </motion.button>

                {isActive && (
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => {
                      void stopAndSave();
                      closeModal();
                      triggerSuccess('Сессия сохранена');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF9F6] px-4 py-2 text-xs font-medium text-[#141413] hover:opacity-90"
                  >
                    <Square className="h-3 w-3" />
                    <span>Стоп и сохранить</span>
                  </motion.button>
                )}
              </div>

              {isActive && (
                <button
                  type="button"
                  onClick={discardTimer}
                  title="Сбросить без сохранения"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/60 transition-colors hover:bg-white/20 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
      </AnimatePresence>
    </>,
    document.body
  );
}
