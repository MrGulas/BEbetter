'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Card } from '@/components/ui/Card';
import { useSync } from '@/components/SyncProvider';
import { useWorkTimer } from '@/components/TimerProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { CalendarEventItem } from '@/lib/ics-parser';
import type { TimeLogRow } from '@/lib/schema';
import { cn, formatDateDMY, formatMinutes, toPragueDateISO, todayISO } from '@/lib/utils';

export type TimelinePanelTab = 'timeline' | 'weekly';

const START_HOUR = 8;
const END_HOUR = 23;
const TOTAL_HOURS = END_HOUR - START_HOUR;
const HOUR_HEIGHT = 28;
const WEEKLY_TARGET_KEY = 'bebetter_weekly_hours_target_v1';
const GCAL_LOCAL_CACHE_PREFIX = 'bebetter_gcal_v1_';

const PROJECT_COLORS = [
  '#F97316',
  '#38BDF8',
  '#10B981',
  '#A78BFA',
  '#F59E0B',
  '#F43F5E',
];

const TIME_SLOTS_24H: string[] = (() => {
  const slots: string[] = [];
  for (let h = 6; h <= 23; h++) {
    for (const m of [0, 15, 30, 45]) {
      slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
  }
  return slots;
})();

interface TimelineBlock {
  id: string;
  source: 'daily_log' | 'time_logs';
  startMin: number | null;
  endMin: number | null;
  startLabel: string;
  endLabel: string;
  title: string;
  category: string;
  durationMin: number;
}

export interface GcalSummaryInfo {
  configured: boolean;
  count: number;
  totalMin: number;
}

function parseHHMM(val?: string | null): number | null {
  if (!val) return null;
  const m = val.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function isoToMinutes(iso?: string | null): { min: number; label: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Prague',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const hh = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    return {
      min: hh * 60 + mm,
      label: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    };
  } catch {
    const min = d.getHours() * 60 + d.getMinutes();
    return {
      min,
      label: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
    };
  }
}

function shiftDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

function getWeekDays(weekOffset = 0): Array<{ iso: string; label: string }> {
  const now = new Date();
  const day = now.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon + weekOffset * 7);
  const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  return labels.map((label, idx) => {
    const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
    return { iso, label };
  });
}

function computeMergedBusyMinutes(
  intervals: Array<[number, number]>,
  windowStart: number,
  windowEnd: number
): number {
  if (windowEnd <= windowStart) return 0;
  const clipped = intervals
    .map(([s, e]) => [Math.max(windowStart, s), Math.min(windowEnd, e)] as [number, number])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);

  let busy = 0;
  let curS = -1;
  let curE = -1;
  for (const [s, e] of clipped) {
    if (curS === -1) {
      curS = s;
      curE = e;
    } else if (s <= curE) {
      curE = Math.max(curE, e);
    } else {
      busy += curE - curS;
      curS = s;
      curE = e;
    }
  }
  if (curS !== -1) busy += curE - curS;
  return busy;
}

interface DayTimelineAndWeeklyProps {
  forcedTab?: TimelinePanelTab;
  hideTabSwitcher?: boolean;
  onGcalSummaryChange?: (summary: GcalSummaryInfo) => void;
}

export function DayTimelineAndWeekly({
  forcedTab,
  hideTabSwitcher = false,
  onGcalSummaryChange,
}: DayTimelineAndWeeklyProps) {
  const dailyLog = useTable('daily_log');
  const timeLogs = useTable('time_logs');
  const tasks = useTable('tasks');
  const { startTimer } = useWorkTimer();

  const [internalTab, setInternalTab] = useState<TimelinePanelTab>('timeline');
  const tab = forcedTab ?? internalTab;

  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [weeklyTargetHours, setWeeklyTargetHours] = useState(35);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetDraft, setTargetDraft] = useState('35');
  const [dragOverHour, setDragOverHour] = useState<number | null>(null);
  const [hoveredDayIso, setHoveredDayIso] = useState<string | null>(null);

  // Google Calendar state
  const [gcalEvents, setGcalEvents] = useState<CalendarEventItem[]>([]);
  const [gcalConfigured, setGcalConfigured] = useState<boolean>(true);
  const [gcalLoading, setGcalLoading] = useState<boolean>(false);
  const [gcalHintOpen, setGcalHintOpen] = useState<boolean>(false);

  // Quick-add timeline block state
  const [addingBlock, setAddingBlock] = useState(false);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:30');
  const [category, setCategory] = useState('Deep Work');
  const [summary, setSummary] = useState('');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(WEEKLY_TARGET_KEY);
      if (saved) {
        const n = Number(saved);
        if (n >= 5 && n <= 80) {
          setWeeklyTargetHours(n);
          setTargetDraft(String(n));
        }
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  const loadCalendarEvents = useCallback(
    async (dateIso: string, refresh = false) => {
      // Instant local cache hydration so initial render is 0ms and non-blocking
      if (!refresh && typeof window !== 'undefined') {
        try {
          const cachedRaw = window.localStorage.getItem(`${GCAL_LOCAL_CACHE_PREFIX}${dateIso}`);
          if (cachedRaw) {
            const parsed = JSON.parse(cachedRaw) as {
              configured?: boolean;
              events?: CalendarEventItem[];
            };
            if (Array.isArray(parsed.events)) {
              setGcalConfigured(parsed.configured !== false);
              setGcalEvents(parsed.events);
              if (dateIso === todayISO() && onGcalSummaryChange) {
                const timed = parsed.events.filter((e) => !e.is_all_day);
                const totalMin = timed.reduce((acc, e) => {
                  const s = parseHHMM(e.start_time) ?? 0;
                  const en = parseHHMM(e.end_time) ?? s;
                  return acc + Math.max(0, en - s);
                }, 0);
                onGcalSummaryChange({
                  configured: parsed.configured !== false,
                  count: parsed.events.length,
                  totalMin,
                });
              }
            }
          }
        } catch {
          // Ignore corrupt cache
        }
      }

      setGcalLoading(true);
      try {
        const res = await fetch(
          `/api/calendar/events?date=${encodeURIComponent(dateIso)}${refresh ? '&refresh=1' : ''}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          configured?: boolean;
          events?: CalendarEventItem[];
        };
        const evs = Array.isArray(json.events) ? json.events : [];
        const cfg = json.configured !== false;
        setGcalConfigured(cfg);
        setGcalEvents(evs);

        try {
          window.localStorage.setItem(
            `${GCAL_LOCAL_CACHE_PREFIX}${dateIso}`,
            JSON.stringify({ configured: cfg, events: evs, ts: Date.now() })
          );
        } catch {
          // Ignore quota errors
        }

        if (dateIso === todayISO() && onGcalSummaryChange) {
          const timed = evs.filter((e) => !e.is_all_day);
          const totalMin = timed.reduce((acc, e) => {
            const s = parseHHMM(e.start_time) ?? 0;
            const en = parseHHMM(e.end_time) ?? s;
            return acc + Math.max(0, en - s);
          }, 0);
          onGcalSummaryChange({
            configured: cfg,
            count: evs.length,
            totalMin,
          });
        }
      } catch {
        // Offline or network error
      } finally {
        setGcalLoading(false);
      }
    },
    [onGcalSummaryChange]
  );

  useEffect(() => {
    void loadCalendarEvents(selectedDate);
  }, [loadCalendarEvents, selectedDate]);

  // Normalize effective date for a time_log row (handles Europe/Prague start_iso)
  const getTimeLogDate = useCallback((l: { date?: string | null; start_iso?: string | null }) => {
    const byStart = toPragueDateISO(l.start_iso);
    if (byStart) return byStart;
    return l.date ? l.date.slice(0, 10) : '';
  }, []);

  // Build Fact/Focus timeline blocks for selectedDate (deduplicating dl_tl_* mirrors)
  const dayBlocks = useMemo<TimelineBlock[]>(() => {
    const blocks: TimelineBlock[] = [];
    const seenTimeLogIds = new Set<string>();

    for (const log of timeLogs.rows) {
      if (getTimeLogDate(log) !== selectedDate) continue;
      seenTimeLogIds.add(log.id);
      const startInfo = isoToMinutes(log.start_iso);
      const endInfo = isoToMinutes(log.end_iso);
      const dur = Number(log.duration_min) || 0;

      let sMin = startInfo?.min ?? null;
      let eMin = endInfo?.min ?? null;
      if (sMin !== null && eMin === null) eMin = sMin + Math.max(15, dur);
      if (sMin !== null && eMin !== null && eMin <= sMin) eMin = sMin + Math.max(15, dur);

      blocks.push({
        id: log.id,
        source: 'time_logs',
        startMin: sMin,
        endMin: eMin,
        startLabel: startInfo?.label || '—',
        endLabel: endInfo?.label || '—',
        title: log.notes || log.project || 'Focus session',
        category: log.project || 'Focus',
        durationMin: dur,
      });
    }

    for (const row of dailyLog.rows) {
      if (row.date !== selectedDate) continue;
      if (row.id.startsWith('dl_tl_')) {
        const linkedId = row.id.slice('dl_tl_'.length);
        if (seenTimeLogIds.has(linkedId)) continue;
      }
      const sMin = parseHHMM(row.start_time);
      const eMin = parseHHMM(row.end_time);
      const dur = sMin !== null && eMin !== null && eMin > sMin ? eMin - sMin : 45;
      blocks.push({
        id: row.id,
        source: 'daily_log',
        startMin: sMin,
        endMin: eMin ?? (sMin !== null ? sMin + dur : null),
        startLabel: row.start_time || '—',
        endLabel: row.end_time || '—',
        title: row.summary || row.category || 'Блок',
        category: row.category || 'Focus',
        durationMin: dur,
      });
    }

    return blocks.sort((a, b) => (a.startMin ?? 9999) - (b.startMin ?? 9999));
  }, [dailyLog.rows, getTimeLogDate, selectedDate, timeLogs.rows]);

  const scheduledFactBlocks = useMemo(
    () => dayBlocks.filter((b) => b.startMin !== null && b.endMin !== null),
    [dayBlocks]
  );
  const unscheduledFactBlocks = useMemo(
    () => dayBlocks.filter((b) => b.startMin === null || b.endMin === null),
    [dayBlocks]
  );

  const allDayGcal = useMemo(() => gcalEvents.filter((e) => e.is_all_day), [gcalEvents]);
  const timedGcal = useMemo(
    () =>
      gcalEvents
        .filter((e) => !e.is_all_day)
        .map((e) => {
          const sMin = parseHHMM(e.start_time) ?? START_HOUR * 60;
          const rawEnd = parseHHMM(e.end_time) ?? sMin + 30;
          const eMin = Math.max(sMin + 15, rawEnd);
          return { ...e, sMin, eMin };
        }),
    [gcalEvents]
  );

  // Free working window calculation (08:00–20:00, or remaining from now if today)
  const freeMinutesToday = useMemo(() => {
    const workStart = 8 * 60;
    const workEnd = 20 * 60;
    let effectiveStart = workStart;
    if (selectedDate === todayISO()) {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      effectiveStart = Math.max(workStart, Math.min(workEnd, nowMin));
    }
    const totalWindow = Math.max(0, workEnd - effectiveStart);
    const busy = computeMergedBusyMinutes(
      timedGcal.map((e) => [e.sMin, e.eMin]),
      effectiveStart,
      workEnd
    );
    return Math.max(0, totalWindow - busy);
  }, [selectedDate, timedGcal]);

  const dayFocusMin = useMemo(
    () =>
      timeLogs.rows
        .filter((l) => getTimeLogDate(l) === selectedDate)
        .reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0),
    [getTimeLogDate, selectedDate, timeLogs.rows]
  );

  // Current time red line position (when viewing today)
  const nowMinutes = useMemo(() => {
    if (selectedDate !== todayISO()) return null;
    const d = new Date();
    const m = d.getHours() * 60 + d.getMinutes();
    if (m < START_HOUR * 60 || m > END_HOUR * 60) return null;
    return m;
  }, [selectedDate]);

  // =================== WEEKLY ANALYTICS ===================
  const weekly = useMemo(() => {
    const thisWeek = getWeekDays(0);
    const prevWeek = getWeekDays(-1);
    const thisIsoSet = new Set(thisWeek.map((d) => d.iso));
    const prevIsoSet = new Set(prevWeek.map((d) => d.iso));

    const thisWeekLogs = timeLogs.rows.filter((l) => thisIsoSet.has(getTimeLogDate(l)));
    const prevWeekLogs = timeLogs.rows.filter((l) => prevIsoSet.has(getTimeLogDate(l)));

    const totalMin = thisWeekLogs.reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0);
    const prevTotalMin = prevWeekLogs.reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0);
    const totalHours = totalMin / 60;
    const prevHours = prevTotalMin / 60;

    const deltaPct =
      prevTotalMin > 0
        ? Math.round(((totalMin - prevTotalMin) / prevTotalMin) * 100)
        : totalMin > 0
          ? 100
          : 0;

    // Pace vs expected schedule for current day of week (Mon=1 .. Sun=7)
    const jsDay = new Date().getDay();
    const dayIndex = jsDay === 0 ? 7 : jsDay; // 1..7
    const expectedHoursByToday = (weeklyTargetHours / 7) * dayIndex;
    const paceDiffHours = +(totalHours - expectedHoursByToday).toFixed(1);

    // Per-day bars (hours + completed tasks that day)
    const dayData = thisWeek.map((d) => {
      const mins = thisWeekLogs
        .filter((l) => getTimeLogDate(l) === d.iso)
        .reduce((acc, l) => acc + (Number(l.duration_min) || 0), 0);
      const doneTasks = tasks.rows.filter(
        (t) =>
          (t.status === 'done' || t.status === 'completed') &&
          t.due_date &&
          t.due_date.slice(0, 10) === d.iso
      ).length;
      return {
        ...d,
        mins,
        hours: +(mins / 60).toFixed(1),
        doneTasks,
      };
    });

    const dailyNormHours = +(weeklyTargetHours / 5).toFixed(1);
    const maxDayHours = Math.max(dailyNormHours, ...dayData.map((d) => d.hours), 2);

    // Project distribution with underlying time_logs for drill-down editing
    const projectMap = new Map<string, { mins: number; logs: TimeLogRow[] }>();
    for (const l of thisWeekLogs) {
      const proj = (l.project || 'Focus').trim() || 'Focus';
      const cur = projectMap.get(proj) ?? { mins: 0, logs: [] };
      cur.mins += Number(l.duration_min) || 0;
      cur.logs.push(l);
      projectMap.set(proj, cur);
    }
    const projects = Array.from(projectMap.entries())
      .sort((a, b) => b[1].mins - a[1].mins)
      .map(([name, info], idx) => ({
        name,
        mins: info.mins,
        logs: [...info.logs].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
        hours: +(info.mins / 60).toFixed(1),
        pct: totalMin > 0 ? Math.round((info.mins / totalMin) * 100) : 0,
        color: PROJECT_COLORS[idx % PROJECT_COLORS.length],
      }));

    // Tasks efficiency
    const weekTasks = tasks.rows.filter((t) => t.due_date && thisIsoSet.has(t.due_date.slice(0, 10)));
    const completedTasks = weekTasks.filter(
      (t) => t.status === 'done' || t.status === 'completed'
    ).length;
    const totalTasks = weekTasks.length;

    const avgSessionMin =
      thisWeekLogs.length > 0 ? Math.round(totalMin / thisWeekLogs.length) : 0;

    const bestDay = dayData.reduce(
      (best, cur) => (cur.mins > best.mins ? cur : best),
      dayData[0]
    );

    const pctTarget = Math.min(100, Math.round((totalHours / Math.max(1, weeklyTargetHours)) * 100));

    return {
      thisWeek,
      totalMin,
      totalHours: +totalHours.toFixed(1),
      prevHours: +prevHours.toFixed(1),
      deltaPct,
      hasPrevData: prevTotalMin > 0,
      paceDiffHours,
      dayData,
      dailyNormHours,
      maxDayHours,
      projects,
      completedTasks,
      totalTasks,
      avgSessionMin,
      bestDay,
      pctTarget,
    };
  }, [getTimeLogDate, tasks.rows, timeLogs.rows, weeklyTargetHours]);

  const { notify } = useSync();
  const goals = useTable('goals');

  // Weekly Report: expandable projects + add/edit time_logs modal
  const [expandedProject, setExpandedProject] = useState<string | null>(null);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<TimeLogRow | null>(null);
  const [logProject, setLogProject] = useState('');
  const [logDurationMin, setLogDurationMin] = useState('60');
  const [logDate, setLogDate] = useState(todayISO());
  const [logNotes, setLogNotes] = useState('');

  const [blockTaskId, setBlockTaskId] = useState<string>('');

  const knownProjects = useMemo(() => {
    const set = new Set<string>(['Ivanmedvedev.cz', 'BEbetter', 'Focus', 'Deep Work']);
    for (const l of timeLogs.rows) {
      if (l.project?.trim()) set.add(l.project.trim());
    }
    for (const t of tasks.rows) {
      if (t.project?.trim()) set.add(t.project.trim());
    }
    for (const g of goals.rows) {
      if (g.title?.trim()) set.add(g.title.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [goals.rows, tasks.rows, timeLogs.rows]);

  const activeBlockTasks = useMemo(() => {
    const open = tasks.rows.filter((t) => t.status !== 'done' && t.status !== 'completed');
    const cleanProj = category.trim().toLowerCase();
    if (!cleanProj || cleanProj === 'focus' || cleanProj === 'deep work') return open;
    const matching = open.filter((t) => (t.project || '').trim().toLowerCase() === cleanProj);
    return matching.length > 0 ? matching : open;
  }, [category, tasks.rows]);

  const openAddHoursModal = (presetProject?: string) => {
    haptic(8);
    setEditingLog(null);
    setLogProject(presetProject || knownProjects[0] || 'Deep Work');
    setLogDurationMin('60');
    setLogDate(todayISO());
    setLogNotes('');
    setLogModalOpen(true);
  };

  const openEditLogModal = (log: TimeLogRow) => {
    haptic(8);
    setEditingLog(log);
    setLogProject(log.project || 'Focus');
    setLogDurationMin(String(Number(log.duration_min) || 30));
    setLogDate(getTimeLogDate(log) || todayISO());
    setLogNotes(log.notes || '');
    setLogModalOpen(true);
  };

  const handleSaveTimeLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(1, Math.round(Number(logDurationMin) || 0));
    if (!mins) return;
    haptic(12);
    const cleanDate = logDate || todayISO();
    const cleanProject = logProject.trim() || 'Focus';

    if (editingLog) {
      await timeLogs.upsert({
        ...editingLog,
        date: cleanDate,
        project: cleanProject,
        duration_min: mins,
        notes: logNotes.trim() || null,
      });
      notify('Запись времени обновлена', 'success');
    } else {
      await timeLogs.upsert({
        date: cleanDate,
        project: cleanProject,
        duration_min: mins,
        notes: logNotes.trim() || null,
        start_iso: `${cleanDate}T10:00:00.000Z`,
      });
      notify(`Добавлено ${formatMinutes(mins)} в «${cleanProject}»`, 'success');
    }
    setLogModalOpen(false);
  };

  const handleSaveTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Math.max(5, Math.min(80, Math.round(Number(targetDraft) || 35)));
    setWeeklyTargetHours(val);
    setTargetDraft(String(val));
    setEditingTarget(false);
    try {
      localStorage.setItem(WEEKLY_TARGET_KEY, String(val));
    } catch {
      // Ignore storage error
    }
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const linkedTask = blockTaskId ? tasks.rows.find((t) => t.id === blockTaskId) ?? null : null;
    const blockTitle = summary.trim() || linkedTask?.title || category.trim() || 'Рабочий блок';
    const cleanProject = category.trim() || linkedTask?.project?.trim() || 'Focus';

    const sMin = parseHHMM(startTime) ?? 9 * 60;
    const eMinRaw = parseHHMM(endTime) ?? sMin + 60;
    const durMin = Math.max(15, eMinRaw > sMin ? eMinRaw - sMin : 60);
    const sLabel = startTime || '09:00';
    const eLabel =
      endTime && eMinRaw > sMin
        ? endTime
        : `${String(Math.min(23, Math.floor((sMin + durMin) / 60))).padStart(2, '0')}:${String(
            (sMin + durMin) % 60
          ).padStart(2, '0')}`;

    const startIso = `${selectedDate}T${sLabel}:00.000Z`;
    const endIso = `${selectedDate}T${eLabel}:00.000Z`;
    const tlId = `tl_${crypto.randomUUID().slice(0, 12)}`;

    haptic(10);
    await Promise.all([
      timeLogs.upsert({
        id: tlId,
        date: selectedDate,
        project: cleanProject,
        task_id: linkedTask?.id ?? null,
        goal_id: linkedTask?.goal_id ?? null,
        start_iso: startIso,
        end_iso: endIso,
        duration_min: durMin,
        notes: blockTitle,
      }),
      dailyLog.upsert({
        id: `dl_tl_${tlId}`,
        date: selectedDate,
        start_time: sLabel,
        end_time: eLabel,
        category: cleanProject,
        summary: blockTitle,
        mood: 4,
      }),
      linkedTask
        ? tasks.upsert({
            ...linkedTask,
            total_min: (Number(linkedTask.total_min) || 0) + durMin,
          })
        : Promise.resolve(),
    ]);

    setSummary('');
    setBlockTaskId('');
    setAddingBlock(false);
    notify(`Блок добавлен (${formatMinutes(durMin)} · ${cleanProject})`, 'success');
  };

  const handleDropOnHour = async (hour: number, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverHour(null);
    const raw = e.dataTransfer.getData('application/x-bebetter-block');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as {
        title?: string;
        category?: string;
        durationMin?: number;
      };
      if (!payload.title) return;
      haptic(12);
      const dur = Math.max(15, Math.min(240, Number(payload.durationMin) || 45));
      const startTotalMin = hour * 60;
      const endTotalMin = Math.min(23 * 60 + 55, startTotalMin + dur);
      const fmt = (m: number) =>
        `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

      await dailyLog.upsert({
        date: selectedDate,
        start_time: fmt(startTotalMin),
        end_time: fmt(endTotalMin),
        category: payload.category || 'Focus',
        summary: payload.title,
        mood: 4,
      });
    } catch {
      // Ignore invalid payload
    }
  };

  const hoveredDay = weekly.dayData.find((d) => d.iso === hoveredDayIso) ?? null;

  return (
    <Card delay={0.08} className="overflow-hidden p-4 sm:p-5">
      {/* Header & Tabs */}
      {!hideTabSwitcher && (
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="inline-grid grid-cols-2 gap-1 rounded-xl bg-subtle p-0.5">
            {(
              [
                { id: 'timeline', label: 'План дня' },
                { id: 'weekly', label: 'Отчёт недели' },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setInternalTab(item.id);
                  }}
                  className={cn(
                    'relative whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                    active ? 'text-ink' : 'text-secondary hover:text-ink'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="focus-timeline-mode"
                      transition={springSnappy}
                      className="absolute inset-0 rounded-lg bg-surface shadow-gallery"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          {tab === 'timeline' && (
            <button
              type="button"
              onClick={() => {
                haptic(8);
                setAddingBlock((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-subtle px-2.5 py-1.5 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Блок</span>
            </button>
          )}
        </div>
      )}

      {tab === 'timeline' ? (
        <div className="space-y-3.5">
          {/* Date switcher + Free window KPI */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-canvas px-3 py-2 ring-1 ring-hairline">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  haptic(8);
                  setSelectedDate((d) => shiftDate(d, -1));
                }}
                aria-label="Предыдущий день"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-ink"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[84px] text-center font-mono text-xs font-medium text-ink tabular-nums">
                {formatDateDMY(selectedDate)}
              </span>
              <button
                type="button"
                onClick={() => {
                  haptic(8);
                  setSelectedDate((d) => shiftDate(d, 1));
                }}
                aria-label="Следующий день"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-ink"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              {selectedDate !== todayISO() && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayISO())}
                  className="ml-1 rounded-lg bg-subtle px-2 py-0.5 text-[10px] font-medium text-secondary hover:text-ink"
                >
                  Сегодня
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 whitespace-nowrap font-mono text-[11px] text-secondary tabular-nums">
                <Clock className="h-3 w-3 text-sky-400" />
                Свободно:{' '}
                <strong className="text-ink">{formatMinutes(freeMinutesToday)}</strong>
              </span>
              {gcalConfigured && (
                <button
                  type="button"
                  onClick={() => void loadCalendarEvents(selectedDate, true)}
                  title="Обновить Google Calendar"
                  className="flex h-6 w-6 items-center justify-center rounded-lg text-muted hover:bg-subtle hover:text-ink"
                >
                  <RefreshCw className={cn('h-3 w-3', gcalLoading && 'animate-spin')} />
                </button>
              )}
            </div>
          </div>

          {/* Two-Column Header: Plan (GCal) | Fact (Focus) + subtle Connect GCal */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-[2.75rem_1fr_1fr] items-center gap-1 px-0.5 text-[11px] text-muted">
              <span />
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                <span className="font-medium text-secondary">План (GCal)</span>
                {!gcalConfigured && (
                  <button
                    type="button"
                    onClick={() => setGcalHintOpen((v) => !v)}
                    className="rounded-md bg-sky-500/12 px-1.5 py-0.5 font-mono text-[9px] text-sky-400 transition-colors hover:bg-sky-500/20"
                  >
                    Подключить GCal
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-1.5 pl-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-accent" />
                  <span className="font-medium text-secondary">
                    Факт ({formatMinutes(dayFocusMin)})
                  </span>
                </span>
                {hideTabSwitcher && (
                  <button
                    type="button"
                    onClick={() => setAddingBlock((v) => !v)}
                    className="inline-flex items-center gap-0.5 rounded-lg bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Блок</span>
                  </button>
                )}
              </div>
            </div>

            {gcalHintOpen && !gcalConfigured && (
              <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200">
                Добавь секрет <code className="font-mono text-white">GCAL_ICS_URL</code> (секретный iCal-адрес из настроек Google Calendar) в Cloudflare Worker <code className="font-mono text-white">bebetter</code>.
              </div>
            )}
          </div>

          {/* Add Manual Block Form (strict 24h HH:MM + Project & Task picker) */}
          {addingBlock && (
            <form
              onSubmit={handleAddBlock}
              className="space-y-2.5 rounded-2xl border border-hairline bg-canvas p-3"
            >
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-mono text-[9.5px] uppercase text-muted">
                    Начало (24ч)
                  </label>
                  <select
                    value={TIME_SLOTS_24H.includes(startTime) ? startTime : '09:00'}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-xl bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:outline-none"
                  >
                    {TIME_SLOTS_24H.map((slot) => (
                      <option key={`s-${slot}`} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[9.5px] uppercase text-muted">
                    Конец (24ч)
                  </label>
                  <select
                    value={TIME_SLOTS_24H.includes(endTime) ? endTime : '10:30'}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-xl bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:outline-none"
                  >
                    {TIME_SLOTS_24H.map((slot) => (
                      <option key={`e-${slot}`} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono text-[9.5px] uppercase text-muted">
                    Проект
                  </label>
                  <select
                    value={knownProjects.includes(category) ? category : knownProjects[0] || 'Focus'}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setBlockTaskId('');
                    }}
                    className="w-full rounded-xl bg-surface px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                  >
                    {knownProjects.map((proj) => (
                      <option key={proj} value={proj}>
                        {proj}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[9.5px] uppercase text-muted">
                    Задача (опц.)
                  </label>
                  <select
                    value={blockTaskId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setBlockTaskId(id);
                      const picked = activeBlockTasks.find((t) => t.id === id);
                      if (picked && !summary.trim()) {
                        setSummary(picked.title);
                      }
                    }}
                    className="w-full rounded-xl bg-surface px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                  >
                    <option value="">Без привязки к задаче</option>
                    {activeBlockTasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Описание рабочего блока…"
                  className="flex-1 rounded-xl bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-muted focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-fg"
                >
                  Сохранить
                </button>
              </div>
            </form>
          )}

          {/* All-day Google Calendar Events */}
          {allDayGcal.length > 0 && (
            <div className="space-y-1">
              {allDayGcal.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-2 rounded-xl border-l-[3px] border-sky-400 bg-sky-500/10 px-3 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    <span className="truncate font-medium text-ink">{ev.title}</span>
                    <span className="shrink-0 font-mono text-[10px] text-sky-400">весь день</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => startTimer({ project: ev.title, notes: ev.title })}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-500/20 px-2 py-0.5 text-[10px] font-medium text-sky-300 hover:bg-sky-500/30"
                  >
                    <Play className="h-2.5 w-2.5" />
                    Фокус
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* 07:00 – 23:00 Compact 2-Column Hourly Grid (32px/hour) */}
          <div className="max-h-[530px] overflow-y-auto pr-1">
            <div
              className="relative select-none"
              style={{ height: `${TOTAL_HOURS * HOUR_HEIGHT}px` }}
            >
              {/* Subtle vertical lane separator between Plan (left) and Fact (right) */}
              <div className="pointer-events-none absolute inset-y-0 left-[calc(2.75rem+(100%-2.75rem)/2)] w-px bg-black/[0.05] dark:bg-white/[0.04]" />

              {/* Hour Slots (Drop Targets) */}
              {Array.from({ length: TOTAL_HOURS }).map((_, i) => {
                const hour = START_HOUR + i;
                const isDragOver = dragOverHour === hour;
                return (
                  <div
                    key={hour}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverHour !== hour) setDragOverHour(hour);
                    }}
                    onDragLeave={() => {
                      if (dragOverHour === hour) setDragOverHour(null);
                    }}
                    onDrop={(e) => void handleDropOnHour(hour, e)}
                    className={cn(
                      'absolute inset-x-0 flex items-start border-t border-black/[0.05] transition-colors dark:border-white/[0.04]',
                      isDragOver && 'bg-accent/10'
                    )}
                    style={{ top: `${i * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                  >
                    <span className="w-11 shrink-0 -translate-y-2 pr-2 text-right font-mono text-[10px] text-zinc-400 tabular-nums dark:text-zinc-600">
                      {String(hour).padStart(2, '0')}:00
                    </span>
                    <div className="h-full flex-1" />
                  </div>
                );
              })}

              {/* Delicate Current Time Indicator */}
              {nowMinutes !== null && (
                <div
                  className="pointer-events-none absolute left-11 right-0 z-20 flex items-center"
                  style={{
                    top: `${((nowMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT}px`,
                  }}
                >
                  <span className="h-1.5 w-1.5 -translate-x-1 rounded-full bg-rose-500/90" />
                  <div className="h-px flex-1 bg-rose-500/65" />
                </div>
              )}

              {/* Left Lane: Google Calendar Events (Plan / Meetings) */}
              {timedGcal.map((ev) => {
                const startClamped = Math.max(START_HOUR * 60, ev.sMin);
                const endClamped = Math.min(END_HOUR * 60, Math.max(startClamped + 20, ev.eMin));
                if (endClamped <= START_HOUR * 60 || startClamped >= END_HOUR * 60) return null;
                const topPx = ((startClamped - START_HOUR * 60) / 60) * HOUR_HEIGHT;
                const heightPx = Math.max(22, ((endClamped - startClamped) / 60) * HOUR_HEIGHT);

                return (
                  <div
                    key={ev.id}
                    className="group absolute left-11 right-[calc((100%-2.75rem)/2+3px)] z-10 overflow-hidden rounded-lg border-l-[3px] border-sky-400 bg-sky-500/12 px-2 py-0.5 backdrop-blur-sm transition-colors hover:bg-sky-500/20"
                    style={{ top: `${topPx + 1}px`, height: `${heightPx - 2}px` }}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <Calendar className="h-2.5 w-2.5 shrink-0 text-sky-400" />
                          <span className="truncate text-[11px] font-medium text-ink">
                            {ev.title}
                          </span>
                        </div>
                        {heightPx >= 32 && (
                          <div className="flex items-center gap-1 font-mono text-[9px] text-sky-300/90 tabular-nums">
                            <span>
                              {ev.start_time}–{ev.end_time}
                            </span>
                            {ev.location && (
                              <span className="inline-flex items-center gap-0.5 truncate text-muted">
                                <MapPin className="h-2 w-2 shrink-0" />
                                <span className="truncate">{ev.location}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          haptic(10);
                          startTimer({ project: ev.title, notes: ev.title });
                        }}
                        title="Запустить фокус по встрече"
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-sky-500/20 text-sky-300 opacity-85 hover:bg-sky-500/35 group-hover:opacity-100"
                      >
                        <Play className="h-2.5 w-2.5 fill-current" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Right Lane: Fact / Focus Blocks (time_logs & daily_log) */}
              {scheduledFactBlocks.map((block) => {
                const startClamped = Math.max(START_HOUR * 60, block.startMin ?? START_HOUR * 60);
                const endClamped = Math.min(
                  END_HOUR * 60,
                  Math.max(startClamped + 20, block.endMin ?? startClamped + 30)
                );
                if (endClamped <= START_HOUR * 60 || startClamped >= END_HOUR * 60) return null;
                const topPx = ((startClamped - START_HOUR * 60) / 60) * HOUR_HEIGHT;
                const heightPx = Math.max(22, ((endClamped - startClamped) / 60) * HOUR_HEIGHT);

                return (
                  <div
                    key={`${block.source}-${block.id}`}
                    className="group absolute left-[calc(2.75rem+(100%-2.75rem)/2+3px)] right-0.5 z-10 overflow-hidden rounded-lg border-l-[3px] border-accent bg-accent/14 px-2 py-0.5 transition-colors hover:bg-accent/20"
                    style={{ top: `${topPx + 1}px`, height: `${heightPx - 2}px` }}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-[11px] font-medium text-ink">
                            {block.title}
                          </span>
                          <span className="shrink-0 rounded bg-accent/20 px-1 font-mono text-[9px] font-medium text-accent tabular-nums">
                            {formatMinutes(block.durationMin)}
                          </span>
                        </div>
                        {heightPx >= 32 && (
                          <div className="flex items-center gap-1 font-mono text-[9px] text-secondary tabular-nums">
                            <span>
                              {block.startLabel}–{block.endLabel}
                            </span>
                            <span>·</span>
                            <span className="truncate">{block.category}</span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          haptic(10);
                          if (block.source === 'daily_log') {
                            void dailyLog.remove(block.id);
                          } else {
                            void timeLogs.remove(block.id);
                          }
                        }}
                        aria-label="Удалить блок"
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted opacity-0 transition-opacity hover:text-rose-500 group-hover:opacity-100"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Unscheduled Fact Blocks */}
          {unscheduledFactBlocks.length > 0 && (
            <div className="space-y-1.5 border-t border-hairline pt-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
                Без времени
              </div>
              {unscheduledFactBlocks.map((b) => (
                <div
                  key={`${b.source}-${b.id}`}
                  className="flex items-center justify-between gap-2 rounded-xl border-l-[3px] border-accent bg-accent/10 px-3 py-1.5 text-xs"
                >
                  <span className="truncate text-ink">{b.title}</span>
                  <span className="shrink-0 font-mono text-[11px] text-accent tabular-nums">
                    {formatMinutes(b.durationMin)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* =================== EXECUTIVE WEEKLY REPORT =================== */
        <div className="space-y-5">
          {/* Quick Action Header: + Добавить часы */}
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Сводка текущей недели
            </span>
            <button
              type="button"
              onClick={() => openAddHoursModal()}
              className="inline-flex items-center gap-1 rounded-xl bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
            >
              <Plus className="h-3 w-3" />
              <span>Добавить часы</span>
            </button>
          </div>

          {/* 1. Plan vs Fact Progress Bar + Pace + Delta vs Previous Week */}
          <div className="rounded-2xl border border-hairline bg-canvas p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                <span className="font-mono text-2xl font-semibold text-ink tabular-nums">
                  {weekly.totalHours}h
                </span>
                <span className="font-mono text-xs text-muted">/</span>
                {editingTarget ? (
                  <form onSubmit={handleSaveTarget} className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      min={5}
                      max={80}
                      value={targetDraft}
                      onChange={(e) => setTargetDraft(e.target.value)}
                      autoFocus
                      className="w-14 rounded-lg bg-surface px-2 py-0.5 font-mono text-xs text-ink ring-1 ring-accent focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Сохранить цель часов"
                      className="flex h-6 w-6 items-center justify-center rounded-lg bg-accent text-accent-fg"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDraft(String(weeklyTargetHours));
                      setEditingTarget(true);
                    }}
                    title="Изменить недельную норму часов"
                    className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-mono text-sm font-medium text-secondary transition-colors hover:bg-subtle hover:text-ink tabular-nums"
                  >
                    <span>{weeklyTargetHours}h</span>
                    <Pencil className="h-2.5 w-2.5 text-muted" />
                  </button>
                )}
              </div>

              <span className="whitespace-nowrap font-mono text-xs font-semibold text-accent tabular-nums">
                {weekly.pctTarget}%
              </span>
            </div>

            {/* Unified Horizontal Progress Bar */}
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-subtle">
              <motion.div
                className="h-full rounded-full bg-accent"
                initial={{ width: 0 }}
                animate={{ width: `${weekly.pctTarget}%` }}
                transition={{ duration: 0.45 }}
              />
            </div>

            {/* Pace + Delta vs Previous Week */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span
                className={cn(
                  'inline-flex items-center whitespace-nowrap rounded-lg px-2 py-0.5 font-mono font-medium tabular-nums',
                  weekly.paceDiffHours >= 0
                    ? 'bg-emerald-500/12 text-emerald-400'
                    : 'bg-amber-500/12 text-amber-400'
                )}
              >
                {weekly.paceDiffHours >= 0
                  ? `+${weekly.paceDiffHours}h опережение`
                  : `${weekly.paceDiffHours}h отставание`}
              </span>
              <span className="whitespace-nowrap font-mono text-secondary tabular-nums">
                {weekly.hasPrevData
                  ? `${weekly.deltaPct >= 0 ? '+' : ''}${weekly.deltaPct}% vs прошл. нед.`
                  : 'Первая полная неделя'}
              </span>
            </div>
          </div>

          {/* 2. Daily Focus Histogram (Mon–Sun) + Daily Norm Dashed Line */}
          <div className="rounded-2xl border border-hairline bg-canvas p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                Фокус по дням (Пн–Вс)
              </span>
              <span className="whitespace-nowrap font-mono text-[10px] text-secondary tabular-nums">
                {hoveredDay
                  ? `${hoveredDay.label}: ${hoveredDay.hours}h · ${hoveredDay.doneTasks} задач`
                  : `Норма ~${weekly.dailyNormHours}h/день`}
              </span>
            </div>

            <div className="relative flex h-32 items-end justify-between gap-1.5 pt-4">
              {/* Daily Norm Dashed Line */}
              <div
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-accent/40"
                style={{
                  bottom: `${Math.min(92, (weekly.dailyNormHours / weekly.maxDayHours) * 100)}%`,
                }}
              />

              {weekly.dayData.map((d) => {
                const heightPct =
                  d.hours > 0 ? Math.max(8, Math.round((d.hours / weekly.maxDayHours) * 100)) : 3;
                const isToday = d.iso === todayISO();
                const isHovered = hoveredDayIso === d.iso;

                return (
                  <button
                    key={d.iso}
                    type="button"
                    onMouseEnter={() => setHoveredDayIso(d.iso)}
                    onMouseLeave={() => setHoveredDayIso(null)}
                    onClick={() => setHoveredDayIso(isHovered ? null : d.iso)}
                    className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5 focus:outline-none"
                  >
                    <span className="whitespace-nowrap font-mono text-[10px] text-muted tabular-nums">
                      {d.hours > 0 ? `${d.hours}` : ''}
                    </span>
                    <div className="flex w-full flex-1 items-end justify-center">
                      <div
                        className={cn(
                          'w-full max-w-[26px] rounded-t-lg transition-all',
                          d.hours > 0
                            ? isToday
                              ? 'bg-accent'
                              : 'bg-accent/55 group-hover:bg-accent'
                            : 'bg-subtle'
                        )}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span
                      className={cn(
                        'whitespace-nowrap font-mono text-[10px]',
                        isToday ? 'font-semibold text-accent' : 'text-muted'
                      )}
                    >
                      {d.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Project Distribution (Stacked Bar + Clean Table) */}
          <div className="rounded-2xl border border-hairline bg-canvas p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                По проектам за неделю
              </span>
              <span className="whitespace-nowrap font-mono text-[10px] text-secondary tabular-nums">
                {weekly.projects.length} проектов
              </span>
            </div>

            {weekly.projects.length === 0 ? (
              <p className="py-3 text-center text-xs text-muted">
                Нет сессий в time_logs за текущую неделю.
              </p>
            ) : (
              <>
                <div className="mb-3 flex h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                  {weekly.projects.map((p) => (
                    <div
                      key={p.name}
                      style={{
                        width: `${Math.max(4, p.pct)}%`,
                        backgroundColor: p.color,
                      }}
                      title={`${p.name}: ${p.hours}h (${p.pct}%)`}
                    />
                  ))}
                </div>
                <div className="space-y-1.5">
                  {weekly.projects.map((p) => {
                    const isExpanded = expandedProject === p.name;
                    return (
                      <div key={p.name} className="rounded-xl border border-transparent bg-surface/40">
                        <button
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setExpandedProject((cur) => (cur === p.name ? null : p.name));
                          }}
                          className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-xs transition-colors hover:bg-subtle/50 rounded-xl"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: p.color }}
                            />
                            <span className="truncate font-medium text-ink">{p.name}</span>
                            <ChevronDown
                              className={cn(
                                'h-3 w-3 shrink-0 text-muted transition-transform',
                                isExpanded && 'rotate-180'
                              )}
                            />
                          </div>
                          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-secondary tabular-nums">
                            {p.hours}h <span className="text-muted">({p.pct}%)</span>
                          </span>
                        </button>

                        {isExpanded && (
                          <div className="space-y-1 border-t border-hairline/60 px-2 pb-2 pt-1.5">
                            {p.logs.map((log) => (
                              <div
                                key={log.id}
                                className="flex items-center justify-between gap-2 rounded-lg bg-canvas px-2 py-1.5 text-[11px]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-medium text-ink">
                                    {log.notes || p.name}
                                  </div>
                                  <div className="font-mono text-[10px] text-muted">
                                    {formatDateDMY(getTimeLogDate(log))} ·{' '}
                                    {formatMinutes(Number(log.duration_min) || 0)}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditLogModal(log)}
                                    title="Редактировать запись"
                                    className="flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-ink"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      haptic(8);
                                      void timeLogs.remove(log.id);
                                      notify('Запись времени удалена', 'neutral');
                                    }}
                                    title="Удалить запись"
                                    className="flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-rose-500/15 hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => openAddHoursModal(p.name)}
                              className="inline-flex items-center gap-1 px-1.5 pt-1 font-mono text-[10px] text-accent hover:underline"
                            >
                              <Plus className="h-2.5 w-2.5" />
                              <span>Добавить время в {p.name}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* 4. Efficiency Metrics (3 non-wrapping tiles) */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-hairline bg-canvas p-3">
              <div className="font-mono text-[10px] text-muted">Задачи</div>
              <div className="mt-1 whitespace-nowrap font-mono text-sm font-semibold text-ink tabular-nums">
                {weekly.completedTasks} / {weekly.totalTasks}
              </div>
            </div>
            <div className="rounded-2xl border border-hairline bg-canvas p-3">
              <div className="font-mono text-[10px] text-muted">Ср. сессия</div>
              <div className="mt-1 whitespace-nowrap font-mono text-sm font-semibold text-ink tabular-nums">
                {weekly.avgSessionMin} мин
              </div>
            </div>
            <div className="rounded-2xl border border-hairline bg-canvas p-3">
              <div className="font-mono text-[10px] text-muted">Пик недели</div>
              <div className="mt-1 whitespace-nowrap font-mono text-sm font-semibold text-ink tabular-nums">
                {weekly.bestDay && weekly.bestDay.hours > 0
                  ? `${weekly.bestDay.label} · ${weekly.bestDay.hours}h`
                  : '—'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Time Log Entry */}
      <BottomSheet open={logModalOpen} onClose={() => setLogModalOpen(false)} maxWidthClass="sm:max-w-md">
        <form onSubmit={handleSaveTimeLog} className="space-y-3.5 bg-[#121214] p-5 text-xs text-white">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">
              {editingLog ? 'Редактировать запись времени' : 'Добавить отработанные часы'}
            </h3>
            <button
              type="button"
              onClick={() => setLogModalOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/80"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase text-white/55">
              Проект / Цель
            </label>
            <input
              type="text"
              list="weekly-known-projects"
              required
              value={logProject}
              onChange={(e) => setLogProject(e.target.value)}
              placeholder="Выберите или введите название проекта"
              className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white focus:outline-none"
            />
            <datalist id="weekly-known-projects">
              {knownProjects.map((proj) => (
                <option key={proj} value={proj} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase text-white/55">
                Длительность (мин)
              </label>
              <input
                type="number"
                min={1}
                max={960}
                required
                value={logDurationMin}
                onChange={(e) => setLogDurationMin(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[10px] uppercase text-white/55">
                Дата
              </label>
              <input
                type="date"
                required
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 font-mono text-xs text-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase text-white/55">
              Заметка (опционально)
            </label>
            <input
              type="text"
              value={logNotes}
              onChange={(e) => setLogNotes(e.target.value)}
              placeholder="Над чем работали…"
              className="w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 py-2 text-xs text-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {editingLog ? (
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  void timeLogs.remove(editingLog.id);
                  setLogModalOpen(false);
                  notify('Запись времени удалена', 'neutral');
                }}
                className="inline-flex items-center gap-1 rounded-pill px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Удалить</span>
              </button>
            ) : (
              <span />
            )}

            <button
              type="submit"
              className="rounded-pill bg-orange-500 px-5 py-2 text-xs font-semibold text-white hover:bg-orange-400"
            >
              {editingLog ? 'Сохранить изменения' : 'Добавить в отчёт'}
            </button>
          </div>
        </form>
      </BottomSheet>
    </Card>
  );
}
