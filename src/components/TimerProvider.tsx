'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { haptic } from '@/lib/haptics';
import { optimisticUpsert, readCachedTable } from '@/lib/offline-store';
import { formatMinutes, todayISO } from '@/lib/utils';
import { useSync } from './SyncProvider';

export type TimerMode = 'stopwatch' | 'pomodoro50';

const POMODORO_50_SEC = 50 * 60;
const STORAGE_KEY = 'bebetter_work_timer_v1';

export interface PersistedTimerState {
  isRunning: boolean;
  startTimestamp: number | null;
  accumulatedMs: number;
  sessionOriginIso: string | null;
  mode: TimerMode;
  project: string;
  taskId: string | null;
  taskTitle: string | null;
  notes: string;
}

const DEFAULT_STATE: PersistedTimerState = {
  isRunning: false,
  startTimestamp: null,
  accumulatedMs: 0,
  sessionOriginIso: null,
  mode: 'stopwatch',
  project: 'Focus',
  taskId: null,
  taskTitle: null,
  notes: '',
};

export interface StartTimerInput {
  project?: string;
  taskId?: string | null;
  taskTitle?: string | null;
  notes?: string;
  mode?: TimerMode;
}

interface TimerContextValue {
  state: PersistedTimerState;
  elapsedSec: number;
  displaySec: number;
  progressPct: number;
  isActive: boolean;
  startTimer: (input?: StartTimerInput) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  toggleTimer: () => void;
  stopAndSave: () => Promise<void>;
  discardTimer: () => void;
  setMode: (mode: TimerMode) => void;
  setProject: (project: string) => void;
  setLinkedTask: (task: { id: string; title: string; project?: string | null } | null) => void;
  setNotes: (notes: string) => void;
}

const TimerContext = createContext<TimerContextValue | null>(null);

function computeElapsedMs(state: PersistedTimerState, now: number): number {
  if (state.isRunning && state.startTimestamp) {
    return Math.max(0, state.accumulatedMs + (now - state.startTimestamp));
  }
  return Math.max(0, state.accumulatedMs);
}

export function TimerProvider({ children }: { children: React.ReactNode }) {
  const { notify } = useSync();
  const [state, setState] = useState<PersistedTimerState>(DEFAULT_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState<number>(() => Date.now());
  const [pomodoroAlerted, setPomodoroAlerted] = useState(false);

  // Restore startTimestamp & timer session from localStorage on boot
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedTimerState>;
        setState({
          ...DEFAULT_STATE,
          ...parsed,
        });
      }
    } catch {
      // Ignore corrupt storage
    }
    setNow(Date.now());
    setHydrated(true);
  }, []);

  // Persist every change immediately to localStorage (including startTimestamp)
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [hydrated, state]);

  // Accurate 250ms tick aligned to wall clock Date.now() so drift is impossible
  useEffect(() => {
    if (!state.isRunning) return;
    setNow(Date.now());
    const id = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => clearInterval(id);
  }, [state.isRunning]);

  const elapsedMs = computeElapsedMs(state, now);
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const isActive = state.isRunning || state.accumulatedMs > 0;

  const displaySec =
    state.mode === 'pomodoro50'
      ? Math.max(0, POMODORO_50_SEC - elapsedSec)
      : elapsedSec;

  const progressPct =
    state.mode === 'pomodoro50'
      ? Math.min(100, (elapsedSec / POMODORO_50_SEC) * 100)
      : Math.min(100, ((elapsedSec % 3600) / 3600) * 100);

  // Notify once when 50-min countdown completes
  useEffect(() => {
    if (
      state.isRunning &&
      state.mode === 'pomodoro50' &&
      elapsedSec >= POMODORO_50_SEC &&
      !pomodoroAlerted
    ) {
      setPomodoroAlerted(true);
      haptic([25, 60, 25, 60, 25]);
      notify('Сессия 50 мин завершена! Нажмите «Стоп», чтобы сохранить.', 'success');
    }
  }, [elapsedSec, notify, pomodoroAlerted, state.isRunning, state.mode]);

  const startTimer = useCallback((input?: StartTimerInput) => {
    haptic(10);
    setPomodoroAlerted(false);
    const ts = Date.now();
    setNow(ts);
    setState((prev) => {
      const switchingTask =
        input?.taskId !== undefined && input.taskId !== prev.taskId;
      return {
        ...prev,
        isRunning: true,
        startTimestamp: ts,
        accumulatedMs: switchingTask ? 0 : prev.accumulatedMs,
        sessionOriginIso:
          switchingTask || !prev.sessionOriginIso
            ? new Date(ts).toISOString()
            : prev.sessionOriginIso,
        mode: input?.mode ?? prev.mode,
        project:
          input?.project !== undefined
            ? input.project.trim() || 'Focus'
            : prev.project,
        taskId: input?.taskId !== undefined ? input.taskId : prev.taskId,
        taskTitle: input?.taskTitle !== undefined ? input.taskTitle : prev.taskTitle,
        notes: input?.notes !== undefined ? input.notes : prev.notes,
      };
    });
  }, []);

  const pauseTimer = useCallback(() => {
    haptic(10);
    const ts = Date.now();
    setNow(ts);
    setState((prev) => {
      if (!prev.isRunning) return prev;
      return {
        ...prev,
        isRunning: false,
        accumulatedMs: computeElapsedMs(prev, ts),
        startTimestamp: null,
      };
    });
  }, []);

  const resumeTimer = useCallback(() => {
    haptic(10);
    const ts = Date.now();
    setNow(ts);
    setState((prev) => ({
      ...prev,
      isRunning: true,
      startTimestamp: ts,
      sessionOriginIso: prev.sessionOriginIso || new Date(ts).toISOString(),
    }));
  }, []);

  const toggleTimer = useCallback(() => {
    if (state.isRunning) {
      pauseTimer();
    } else {
      resumeTimer();
    }
  }, [pauseTimer, resumeTimer, state.isRunning]);

  const stopAndSave = useCallback(async () => {
    haptic([10, 25, 10]);
    const endTs = Date.now();
    const totalMs = computeElapsedMs(state, endTs);
    const durationMin = Math.max(1, Math.round(totalMs / 60000));
    const startIso = state.sessionOriginIso || new Date(endTs - totalMs).toISOString();
    const endIso = new Date(endTs).toISOString();
    const project = state.project.trim() || 'Focus';
    const taskId = state.taskId;
    const notes = state.notes.trim() || (state.taskTitle ? state.taskTitle : 'Focus session');

    // Reset timer immediately for 0ms UI feel
    setState((prev) => ({
      ...DEFAULT_STATE,
      mode: prev.mode,
      project: prev.project,
    }));
    setPomodoroAlerted(false);

    // 1. Save into time_logs
    await optimisticUpsert('time_logs', {
      date: todayISO(),
      project,
      task_id: taskId,
      start_iso: startIso,
      end_iso: endIso,
      duration_min: durationMin,
      notes,
    });

    // 2. Add duration_min to linked task if present
    if (taskId) {
      const cachedTasks = await readCachedTable('tasks');
      const targetTask = cachedTasks.find((t) => t.id === taskId);
      if (targetTask) {
        const nextTotal = (Number(targetTask.total_min) || 0) + durationMin;
        await optimisticUpsert('tasks', {
          ...targetTask,
          total_min: nextTotal,
        });
      }
    }

    notify(
      taskId
        ? `Сохранено ${formatMinutes(durationMin)} · добавлено к задаче`
        : `Сохранено ${formatMinutes(durationMin)} в time_logs`,
      'success'
    );
  }, [notify, state]);

  const discardTimer = useCallback(() => {
    haptic(10);
    setPomodoroAlerted(false);
    setState((prev) => ({
      ...DEFAULT_STATE,
      mode: prev.mode,
      project: prev.project,
    }));
  }, []);

  const setMode = useCallback((mode: TimerMode) => {
    haptic(10);
    setPomodoroAlerted(false);
    setState((prev) => ({ ...prev, mode }));
  }, []);

  const setProject = useCallback((project: string) => {
    setState((prev) => ({ ...prev, project }));
  }, []);

  const setLinkedTask = useCallback(
    (task: { id: string; title: string; project?: string | null } | null) => {
      haptic(10);
      setState((prev) => ({
        ...prev,
        taskId: task ? task.id : null,
        taskTitle: task ? task.title : null,
        project: task?.project?.trim() ? task.project.trim() : prev.project,
      }));
    },
    []
  );

  const setNotes = useCallback((notes: string) => {
    setState((prev) => ({ ...prev, notes }));
  }, []);

  return (
    <TimerContext.Provider
      value={{
        state,
        elapsedSec,
        displaySec,
        progressPct,
        isActive,
        startTimer,
        pauseTimer,
        resumeTimer,
        toggleTimer,
        stopAndSave,
        discardTimer,
        setMode,
        setProject,
        setLinkedTask,
        setNotes,
      }}
    >
      {children}
    </TimerContext.Provider>
  );
}

export function useWorkTimer() {
  const ctx = useContext(TimerContext);
  if (!ctx) throw new Error('useWorkTimer must be used within TimerProvider');
  return ctx;
}
