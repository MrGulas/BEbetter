'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronUp, Pause, Play, RotateCcw, Square, Timer } from 'lucide-react';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import { cn, formatTimerSeconds } from '@/lib/utils';
import { useWorkTimer, type TimerMode } from './TimerProvider';

/**
 * JetBrains Mono clock with per-digit spring vertical transitions (Apple Dynamic Island feel).
 */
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

export function DynamicIslandTimer() {
  const {
    state,
    displaySec,
    progressPct,
    isActive,
    toggleTimer,
    stopAndSave,
    discardTimer,
    setMode,
    setProject,
    setLinkedTask,
    setNotes,
  } = useWorkTimer();

  const tasksTable = useTable('tasks');
  const [expanded, setExpanded] = useState(false);

  const openTasks = useMemo(
    () => tasksTable.rows.filter((t) => t.status !== 'done'),
    [tasksTable.rows]
  );

  // Escape collapses the Dynamic Island panel
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const label = state.taskTitle || state.project || 'Focus';

  return (
    <>
      {/* Backdrop when expanded */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setExpanded(false)}
            className="fixed inset-0 z-40 bg-ink/20 backdrop-blur-[2px] dark:bg-black/50"
          />
        )}
      </AnimatePresence>

      {/* Floating Apple Dynamic Island Anchor */}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-4 md:pl-64">
        <AnimatePresence mode="wait" initial={false}>
          {!expanded ? (
            /* COLLAPSED PILL */
            <motion.div
              key="island-collapsed"
              layoutId="dynamic-island-shell"
              transition={springSnappy}
              onClick={() => {
                haptic(10);
                setExpanded(true);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  haptic(10);
                  setExpanded(true);
                }
              }}
              aria-label="Открыть таймер работы"
              className={cn(
                'pointer-events-auto relative flex cursor-pointer select-none items-center gap-3 overflow-hidden rounded-full px-3.5 py-2 shadow-dock transition-colors',
                'bg-[#141413] text-[#FAF9F6] ring-1 ring-white/10 dark:bg-[#1E1E1D] dark:ring-white/15'
              )}
            >
              {/* Subtle progress hairline along bottom edge when active */}
              {isActive && (
                <div className="absolute inset-x-3 bottom-0 h-[2px] overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    className="h-full bg-[#E05A2B]"
                    animate={{ width: `${progressPct}%` }}
                    transition={{ duration: 0.35 }}
                  />
                </div>
              )}

              {/* Live pulsing dot */}
              <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
                {state.isRunning && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#E05A2B] opacity-75" />
                )}
                <span
                  className={cn(
                    'relative inline-flex h-2 w-2 rounded-full',
                    state.isRunning
                      ? 'bg-[#E05A2B]'
                      : isActive
                        ? 'bg-amber-400'
                        : 'bg-white/35'
                  )}
                />
              </span>

              {/* Project / Task title */}
              <span className="max-w-[120px] truncate text-xs font-medium tracking-tight text-white/90 sm:max-w-[180px]">
                {label}
              </span>

              {/* Animated JetBrains Mono ticking clock */}
              <AnimatedClock
                seconds={displaySec}
                className={cn(
                  'text-xs font-medium',
                  state.isRunning ? 'text-white' : 'text-white/70'
                )}
              />

              {/* Inline quick play/pause button */}
              <button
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
              </button>
            </motion.div>
          ) : (
            /* EXPANDED CONTROL PANEL */
            <motion.div
              key="island-expanded"
              layoutId="dynamic-island-shell"
              transition={springSheet}
              className="pointer-events-auto w-full max-w-md overflow-hidden rounded-[28px] bg-[#141413] p-5 text-[#FAF9F6] shadow-dock ring-1 ring-white/10 dark:bg-[#1C1C1B] dark:ring-white/15"
            >
              {/* Top row: Mode switcher + Collapse */}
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
                    setExpanded(false);
                  }}
                  aria-label="Свернуть таймер"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-white/70 transition-colors hover:bg-white/20 hover:text-white"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
              </div>

              {/* Hero Mono Clock */}
              <div className="my-5 flex flex-col items-center">
                <AnimatedClock
                  seconds={displaySec}
                  className="text-5xl font-medium tracking-tight text-white"
                />
                <div className="mt-2 flex items-center gap-2 font-mono text-[11px] text-white/50">
                  <Timer className="h-3 w-3 text-[#E05A2B]" />
                  <span>
                    {state.mode === 'pomodoro50' ? '50:00 блок глубокой работы' : 'Свободный трекинг'}
                  </span>
                </div>

                {/* Progress strip */}
                <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    className="h-full rounded-full bg-[#E05A2B]"
                    animate={{ width: `${progressPct}%` }}
                    transition={{ duration: 0.35 }}
                  />
                </div>
              </div>

              {/* Project & Task selection */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-white/45">
                      Проект
                    </label>
                    <input
                      type="text"
                      value={state.project}
                      onChange={(e) => setProject(e.target.value)}
                      placeholder="Focus"
                      className="w-full rounded-2xl bg-white/10 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:ring-1 focus:ring-[#E05A2B]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-white/45">
                      Задача
                    </label>
                    <select
                      value={state.taskId ?? ''}
                      onChange={(e) => {
                        const chosen = openTasks.find((t) => t.id === e.target.value) ?? null;
                        setLinkedTask(chosen);
                      }}
                      className="w-full rounded-2xl bg-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#E05A2B]"
                    >
                      <option value="" className="bg-[#141413] text-white">
                        Без привязки
                      </option>
                      {openTasks.map((task) => (
                        <option key={task.id} value={task.id} className="bg-[#141413] text-white">
                          {task.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <input
                  type="text"
                  value={state.notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Заметка о текущей сессии..."
                  className="w-full rounded-2xl bg-white/10 px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:outline-none focus:ring-1 focus:ring-[#E05A2B]"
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
                        : 'bg-[#E05A2B] text-white hover:opacity-95'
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
                        setExpanded(false);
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
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
