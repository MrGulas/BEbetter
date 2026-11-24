'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { haptic } from '@/lib/haptics';
import { optimisticUpsert, readCachedTable } from '@/lib/offline-store';
import { formatMinutes, formatTime24, todayISO } from '@/lib/utils';
import { useSync } from './SyncProvider';

export type TimerMode = 'stopwatch' | 'pomodoro50';

const POMODORO_50_SEC = 50 * 60;
const STORAGE_KEY = 'bebetter_work_timer_v1';
const FOCUS_D1_SETTING_ID = 'active_focus_json';

export interface PersistedTimerState {
  isRunning: boolean;
  startTimestamp: number | null;
  accumulatedMs: number;
  sessionOriginIso: string | null;
  mode: TimerMode;
  project: string;
  taskId: string | null;
  taskTitle: string | null;
  goalId: string | null;
  goalTitle: string | null;
  notes: string;
  updatedAt?: number;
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
  goalId: null,
  goalTitle: null,
  notes: '',
  updatedAt: 0,
};

function pushActiveFocusToD1(next: PersistedTimerState) {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return;
  }
  const ts = next.updatedAt || Date.now();
  const payload = {
    isRunning: next.isRunning,
    startIso: next.startTimestamp ? new Date(next.startTimestamp).toISOString() : null,
    startTimestamp: next.startTimestamp,
    accumulatedSec: Math.floor(next.accumulatedMs / 1000),
    accumulatedMs: next.accumulatedMs,
    sessionOriginIso: next.sessionOriginIso,
    mode: next.mode,
    project: next.project,
    taskId: next.taskId,
    taskTitle: next.taskTitle,
    goalId: next.goalId,
    goalTitle: next.goalTitle,
    notes: next.notes,
    updatedAt: ts,
  };
  void fetch('/api/db/ui_settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: FOCUS_D1_SETTING_ID,
      value_json: JSON.stringify(payload),
      updated_at: new Date(ts).toISOString(),
    }),
  }).catch(() => {});
}

export interface StartTimerInput {
  project?: string;
  taskId?: string | null;
  taskTitle?: string | null;
  goalId?: string | null;
  goalTitle?: string | null;
  notes?: string;
  mode?: TimerMode;
}

interface TimerContextValue {
  state: PersistedTimerState;
  elapsedSec: number;
  displaySec: number;
  progressPct: number;
  isActive: boolean;
  isModalOpen: boolean;
  mobileDisplayMode: 'pill' | 'edge-line';
  isTimerExpanded: boolean;
  setMobileDisplayMode: (mode: 'pill' | 'edge-line') => void;
  openModal: () => void;
  closeModal: () => void;
  startTimer: (input?: StartTimerInput) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  toggleTimer: () => void;
  stopAndSave: () => Promise<void>;
  discardTimer: () => void;
  setMode: (mode: TimerMode) => void;
  setProject: (project: string) => void;
  setLinkedGoal: (goal: { id: string; title: string } | null) => void;
  setLinkedTask: (
    task: { id: string; title: string; project?: string | null; goal_id?: string | null } | null,
    linkedGoalTitle?: string | null
  ) => void;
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
  const [isModalOpen, setIsModalOpen] = useState(false);
  const openModal = useCallback(() => setIsModalOpen(true), []);
  const closeModal = useCallback(() => setIsModalOpen(false), []);
  const stateRef = useRef<PersistedTimerState>(state);
  stateRef.current = state;

  const pullActiveFocusFromD1 = useCallback(async () => {
    if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }
    try {
      const res = await fetch(`/api/db/ui_settings?id=${FOCUS_D1_SETTING_ID}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        data?: Array<{ id: string; value_json?: string | null; updated_at?: string | null }>;
      };
      const row = json.data?.[0];
      if (!row?.value_json) return;

      const remote = JSON.parse(row.value_json) as Partial<PersistedTimerState> & {
        startIso?: string | null;
        accumulatedSec?: number;
      };
      const remoteUpdatedAt =
        Number(remote.updatedAt) || (row.updated_at ? Date.parse(row.updated_at) : 0);
      const localUpdatedAt = Number(stateRef.current.updatedAt) || 0;

      if (remoteUpdatedAt > localUpdatedAt) {
        const startTs =
          remote.startTimestamp ??
          (remote.startIso ? Date.parse(remote.startIso) : null);
        const accMs =
          remote.accumulatedMs != null
            ? Number(remote.accumulatedMs)
            : (Number(remote.accumulatedSec) || 0) * 1000;

        setState({
          ...DEFAULT_STATE,
          isRunning: Boolean(remote.isRunning),
          startTimestamp: remote.isRunning && startTs && !Number.isNaN(startTs) ? startTs : null,
          accumulatedMs: Math.max(0, accMs),
          sessionOriginIso: remote.sessionOriginIso ?? remote.startIso ?? null,
          mode: remote.mode === 'pomodoro50' ? 'pomodoro50' : 'stopwatch',
          project: remote.project || 'Focus',
          taskId: remote.taskId ?? null,
          taskTitle: remote.taskTitle ?? null,
          goalId: remote.goalId ?? null,
          goalTitle: remote.goalTitle ?? null,
          notes: remote.notes ?? '',
          updatedAt: remoteUpdatedAt,
        });
        setNow(Date.now());
      }
    } catch {
      // Ignore transient offline errors
    }
  }, []);

  // Restore startTimestamp & timer session from localStorage on boot, then sync from D1
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedTimerState>;
        const restored = {
          ...DEFAULT_STATE,
          ...parsed,
        };
        stateRef.current = restored;
        setState(restored);
      }
    } catch {
      // Ignore corrupt storage
    }
    setNow(Date.now());
    setHydrated(true);
    void pullActiveFocusFromD1();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pullActiveFocusFromD1();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pullActiveFocusFromD1]);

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
      const switchingContext =
        (input?.taskId !== undefined && input.taskId !== prev.taskId) ||
        (input?.goalId !== undefined && input.goalId !== prev.goalId);
      const next: PersistedTimerState = {
        ...prev,
        isRunning: true,
        startTimestamp: ts,
        accumulatedMs: switchingContext ? 0 : prev.accumulatedMs,
        sessionOriginIso:
          switchingContext || !prev.sessionOriginIso
            ? new Date(ts).toISOString()
            : prev.sessionOriginIso,
        mode: input?.mode ?? prev.mode,
        project:
          input?.project !== undefined
            ? input.project.trim() || 'Focus'
            : prev.project,
        taskId: input?.taskId !== undefined ? input.taskId : prev.taskId,
        taskTitle: input?.taskTitle !== undefined ? input.taskTitle : prev.taskTitle,
        goalId: input?.goalId !== undefined ? input.goalId : prev.goalId,
        goalTitle: input?.goalTitle !== undefined ? input.goalTitle : prev.goalTitle,
        notes: input?.notes !== undefined ? input.notes : prev.notes,
        updatedAt: ts,
      };
      pushActiveFocusToD1(next);
      return next;
    });
  }, []);

  const pauseTimer = useCallback(() => {
    haptic(10);
    const ts = Date.now();
    setNow(ts);
    setState((prev) => {
      if (!prev.isRunning) return prev;
      const next: PersistedTimerState = {
        ...prev,
        isRunning: false,
        accumulatedMs: computeElapsedMs(prev, ts),
        startTimestamp: null,
        updatedAt: ts,
      };
      pushActiveFocusToD1(next);
      return next;
    });
  }, []);

  const resumeTimer = useCallback(() => {
    haptic(10);
    const ts = Date.now();
    setNow(ts);
    setState((prev) => {
      const next: PersistedTimerState = {
        ...prev,
        isRunning: true,
        startTimestamp: ts,
        sessionOriginIso: prev.sessionOriginIso || new Date(ts).toISOString(),
        updatedAt: ts,
      };
      pushActiveFocusToD1(next);
      return next;
    });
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
    const project = state.project.trim() || state.goalTitle || 'Focus';
    const taskId = state.taskId;
    const goalId = state.goalId;
    const notes =
      state.notes.trim() ||
      (state.taskTitle ? state.taskTitle : state.goalTitle ? `🎯 ${state.goalTitle}` : 'Focus session');

    // Reset timer immediately for 0ms UI feel & sync stop to D1
    setState((prev) => {
      const next: PersistedTimerState = {
        ...DEFAULT_STATE,
        mode: prev.mode,
        project: prev.project,
        updatedAt: endTs,
      };
      pushActiveFocusToD1(next);
      return next;
    });
    setPomodoroAlerted(false);

    const sessionDate = todayISO();
    const timeLogId = crypto.randomUUID();

    // 1. Save into time_logs (with task_id and goal_id)
    await optimisticUpsert('time_logs', {
      id: timeLogId,
      date: sessionDate,
      project,
      task_id: taskId,
      goal_id: goalId,
      start_iso: startIso,
      end_iso: endIso,
      duration_min: durationMin,
      notes,
    });

    // 2. Mirror into daily_log so timeline block persists cleanly across reloads and Sheets sync
    await optimisticUpsert('daily_log', {
      id: `dl_tl_${timeLogId}`,
      date: sessionDate,
      start_time: formatTime24(startIso),
      end_time: formatTime24(endIso),
      category: project,
      summary: notes,
      mood: 4,
    });

    // 3. Add duration_min to linked task if present
    let resolvedGoalId = goalId;
    if (taskId) {
      const cachedTasks = await readCachedTable('tasks');
      const targetTask = cachedTasks.find((t) => t.id === taskId);
      if (targetTask) {
        if (!resolvedGoalId && targetTask.goal_id) {
          resolvedGoalId = targetTask.goal_id;
        }
        const nextTotal = (Number(targetTask.total_min) || 0) + durationMin;
        await optimisticUpsert('tasks', {
          ...targetTask,
          total_min: nextTotal,
        });
      }
    }

    // 4. Update linked goal progress if numeric time-based goal
    if (resolvedGoalId) {
      const cachedGoals = await readCachedTable('goals');
      const targetGoal = cachedGoals.find((g) => g.id === resolvedGoalId);
      if (targetGoal && targetGoal.progress_mode === 'numeric' && Number(targetGoal.target_value) > 0) {
        const unit = (targetGoal.unit || '').trim().toLowerCase();
        const isHours = unit === 'ч' || unit === 'h' || unit.startsWith('час') || unit.startsWith('hr');
        const isMins = unit === 'м' || unit === 'мин' || unit.startsWith('min');
        if (isHours || isMins) {
          const delta = isHours ? +(durationMin / 60).toFixed(2) : durationMin;
          const nextVal = +((Number(targetGoal.current_value) || 0) + delta).toFixed(2);
          const nextPct = Math.min(
            100,
            Math.max(0, Math.round((nextVal / Number(targetGoal.target_value)) * 100))
          );
          await optimisticUpsert('goals', {
            ...targetGoal,
            current_value: nextVal,
            progress: nextPct,
          });
        }
      }
    }

    notify(
      taskId
        ? `Сохранено ${formatMinutes(durationMin)} · добавлено к задаче`
        : resolvedGoalId
          ? `Сохранено ${formatMinutes(durationMin)} · привязано к цели`
          : `Сохранено ${formatMinutes(durationMin)} в time_logs`,
      'success'
    );
  }, [notify, state]);

  const discardTimer = useCallback(() => {
    haptic(10);
    const ts = Date.now();
    setPomodoroAlerted(false);
    setState((prev) => {
      const next: PersistedTimerState = {
        ...DEFAULT_STATE,
        mode: prev.mode,
        project: prev.project,
        updatedAt: ts,
      };
      pushActiveFocusToD1(next);
      return next;
    });
  }, []);

  const setMode = useCallback((mode: TimerMode) => {
    haptic(10);
    setPomodoroAlerted(false);
    setState((prev) => ({ ...prev, mode }));
  }, []);

  const setProject = useCallback((project: string) => {
    setState((prev) => ({
      ...prev,
      project: project.trim() || 'Focus',
      taskId: null,
      taskTitle: null,
      goalId: null,
      goalTitle: null,
    }));
  }, []);

  const setLinkedGoal = useCallback((goal: { id: string; title: string } | null) => {
    haptic(10);
    setState((prev) => ({
      ...prev,
      goalId: goal ? goal.id : null,
      goalTitle: goal ? goal.title : null,
      taskId: null,
      taskTitle: null,
      project: goal ? goal.title : prev.project,
    }));
  }, []);

  const setLinkedTask = useCallback(
    (
      task: { id: string; title: string; project?: string | null; goal_id?: string | null } | null,
      linkedGoalTitle?: string | null
    ) => {
      haptic(10);
      setState((prev) => ({
        ...prev,
        taskId: task ? task.id : null,
        taskTitle: task ? task.title : null,
        goalId: task?.goal_id ?? null,
        goalTitle: task?.goal_id ? (linkedGoalTitle ?? prev.goalTitle) : null,
        project: task?.project?.trim()
          ? task.project.trim()
          : linkedGoalTitle || prev.project,
      }));
    },
    []
  );

  const setNotes = useCallback((notes: string) => {
    setState((prev) => ({ ...prev, notes }));
  }, []);

  const [mobileDisplayMode, setMobileDisplayModeState] = useState<'pill' | 'edge-line'>('pill');

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem('bebetter_timer_edge_mode_v1');
      if (saved === 'edge-line' || saved === 'pill') {
        setMobileDisplayModeState(saved);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setMobileDisplayMode = useCallback((next: 'pill' | 'edge-line') => {
    setMobileDisplayModeState(next);
    try {
      window.sessionStorage.setItem('bebetter_timer_edge_mode_v1', next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const isTimerExpanded = mobileDisplayMode === 'pill';

  return (
    <TimerContext.Provider
      value={{
        state,
        elapsedSec,
        displaySec,
        progressPct,
        isActive,
        isModalOpen,
        mobileDisplayMode,
        isTimerExpanded,
        setMobileDisplayMode,
        openModal,
        closeModal,
        startTimer,
        pauseTimer,
        resumeTimer,
        toggleTimer,
        stopAndSave,
        discardTimer,
        setMode,
        setProject,
        setLinkedGoal,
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
