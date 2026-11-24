'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Activity,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gauge,
  HeartPulse,
  Info,
  List,
  Loader2,
  Moon,
  Mountain,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
  TrendingUp,
  Watch,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { DateDMYPicker } from '@/components/ui/DateDMYPicker';
import { WorkoutDetailModal } from './WorkoutDetailModal';
import {
  computePolarBaselines,
  formatSleepHours,
  PolarMetricsGuideModal,
  PolarRecoveryAnalytics,
  translateRechargeStatus,
  type PolarGuideTopic,
} from './PolarRecoveryAnalytics';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { WorkoutRow } from '@/lib/schema';
import { cn, formatDateDMY, formatDateTimeDMY, todayISO } from '@/lib/utils';

const SPORT_TYPES = [
  { id: 'TrailRun', label: 'TrailRun' },
  { id: 'Run', label: 'Run' },
  { id: 'Ride', label: 'Ride' },
  { id: 'Hike', label: 'Hike' },
  { id: 'RockClimbing', label: 'RockClimbing' },
  { id: 'Strength', label: 'Strength' },
] as const;

interface StravaStatus {
  connected: boolean;
  configured: boolean;
  athlete?: { firstname?: string; lastname?: string } | null;
  lastSyncedAt?: string | null;
}

function getWeekDays(weekOffset: number): Array<{ iso: string; shortLabel: string; dayNum: number }> {
  const now = new Date();
  const dow = now.getDay(); // 0=Sun
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + diffToMon + weekOffset * 7
  );
  const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  return labels.map((shortLabel, idx) => {
    const dt = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
    return { iso, shortLabel, dayNum: dt.getDate() };
  });
}

function TrendSparkline({
  title,
  unit,
  points,
  colorVar = 'var(--accent)',
}: {
  title: string;
  unit: string;
  points: Array<{ date: string; value: number }>;
  colorVar?: string;
}) {
  if (points.length < 2) {
    return (
      <div className="rounded-2xl border border-hairline bg-canvas p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted">{title}</span>
          <span className="font-mono text-xs text-secondary">
            {points[0] ? `${points[0].value} ${unit}` : 'Нет данных за 30 дн.'}
          </span>
        </div>
        <p className="mt-4 text-center font-mono text-[10px] text-muted">
          Добавьте ещё 1+ замер для графика тренда
        </p>
      </div>
    );
  }

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(0.5, maxVal - minVal);
  const width = 260;
  const height = 56;
  const padY = 6;

  const coords = points.map((p, i) => {
    const x = (i / Math.max(1, points.length - 1)) * width;
    const y = height - padY - ((p.value - minVal) / span) * (height - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const latest = points[points.length - 1];
  const first = points[0];
  const delta = +(latest.value - first.value).toFixed(1);

  return (
    <div className="rounded-2xl border border-hairline bg-canvas p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
          <TrendingUp className="h-3 w-3 text-accent" />
          {title} (30 дн.)
        </span>
        <div className="flex items-baseline gap-1.5 font-mono text-xs">
          <span className="font-semibold text-ink tabular-nums">
            {latest.value} {unit}
          </span>
          <span className="text-[10px] text-secondary tabular-nums">
            ({delta > 0 ? `+${delta}` : delta})
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="h-14 w-full overflow-visible">
        <polyline
          fill="none"
          stroke={colorVar}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={coords.join(' ')}
        />
      </svg>

      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-muted tabular-nums">
        <span>min {minVal}</span>
        <span>max {maxVal}</span>
      </div>
    </div>
  );
}

export function SportDashboard() {
  const searchParams = useSearchParams();
  const { notify } = useSync();
  const workouts = useTable('workouts');
  const polar = useTable('polar_health');
  const gear = useTable('gear');
  const uiSettings = useTable('ui_settings');

  // Strava state
  const [stravaStatus, setStravaStatus] = useState<StravaStatus>({
    connected: false,
    configured: true,
  });
  const [syncingStrava, setSyncingStrava] = useState(false);

  // Polar AccessLink state
  const [polarStatus, setPolarStatus] = useState<{
    connected: boolean;
    configured: boolean;
    lastSyncedAt?: string | null;
  }>({ connected: false, configured: true });
  const [syncingPolar, setSyncingPolar] = useState(false);

  // Selected workout for Detail Modal (with Leaflet Map, Splits, RPE)
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutRow | null>(null);
  const [guideTopic, setGuideTopic] = useState<PolarGuideTopic | null>(null);

  // View tab: Weekly Plan vs History
  const [view, setView] = useState<'week' | 'history'>('week');
  const [weekOffset, setWeekOffset] = useState(0);
  const [mobileSelectedDay, setMobileSelectedDay] = useState<string>(todayISO());
  const [mobileShowFullWeek, setMobileShowFullWeek] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'strava' | 'planned' | 'completed'>('all');

  // Morning check-in form (subjective state only — Polar handles sleep/HRV/RHR/VO2/Recharge)
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [energyScore, setEnergyScore] = useState<number>(4);
  const [soreness, setSoreness] = useState<number>(4);
  const [weightKg, setWeightKg] = useState('');
  const [morningNote, setMorningNote] = useState('');

  // Height (cm) profile setting for BMI & trail running weight corridor
  const [editingHeight, setEditingHeight] = useState(false);
  const [heightDraft, setHeightDraft] = useState('');

  const heightCm = useMemo(() => {
    const row = uiSettings.rows.find((r) => r.id === 'sport_profile');
    if (!row?.value_json) return null;
    try {
      const parsed = JSON.parse(row.value_json) as { height_cm?: number };
      const val = Number(parsed.height_cm);
      return Number.isFinite(val) && val >= 120 && val <= 230 ? val : null;
    } catch {
      return null;
    }
  }, [uiSettings.rows]);

  const handleSaveHeight = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Math.round(Number(heightDraft));
    if (!Number.isFinite(num) || num < 120 || num > 230) {
      notify('Укажите корректный рост в см (120–230)', 'error');
      return;
    }
    haptic(10);
    await uiSettings.upsert({
      id: 'sport_profile',
      value_json: JSON.stringify({ height_cm: num }),
      updated_at: new Date().toISOString(),
    });
    setEditingHeight(false);
    notify(`Рост сохранён: ${num} см`, 'success');
  };

  // Plan / Log Workout Modal
  const [planOpen, setPlanOpen] = useState(false);
  const [woDate, setWoDate] = useState(todayISO());
  const [woType, setWoType] = useState('TrailRun');
  const [woStatus, setWoStatus] = useState<'planned' | 'completed'>('planned');
  const [woDetails, setWoDetails] = useState('');
  const [woDistKm, setWoDistKm] = useState('');
  const [woDurMin, setWoDurMin] = useState('');
  const [woRpe, setWoRpe] = useState<number>(7);

  const loadStravaStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/strava/status', { cache: 'no-store' });
      const json = (await res.json()) as {
        ok?: boolean;
        connected?: boolean;
        configured?: boolean;
        athlete?: { firstname?: string; lastname?: string } | null;
        lastSyncedAt?: string | null;
      };
      if (json.ok) {
        setStravaStatus({
          connected: Boolean(json.connected),
          configured: Boolean(json.configured),
          athlete: json.athlete,
          lastSyncedAt: json.lastSyncedAt,
        });
      }
    } catch {
      // Ignore offline
    }
  }, []);

  const loadPolarStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/polar/status', { cache: 'no-store' });
      const json = (await res.json()) as {
        ok?: boolean;
        connected?: boolean;
        configured?: boolean;
        lastSyncedAt?: string | null;
      };
      if (json.ok) {
        setPolarStatus({
          connected: Boolean(json.connected),
          configured: Boolean(json.configured),
          lastSyncedAt: json.lastSyncedAt,
        });
      }
    } catch {
      // Ignore offline
    }
  }, []);

  useEffect(() => {
    void loadStravaStatus();
    void loadPolarStatus();
  }, [loadPolarStatus, loadStravaStatus]);

  // Handle OAuth callback query params (Strava & Polar)
  useEffect(() => {
    const stravaConn = searchParams?.get('strava');
    const stravaErr = searchParams?.get('strava_error');
    if (stravaConn === 'connected') {
      notify('Strava успешно подключена! Можно синхронизировать тренировки.', 'success');
      void loadStravaStatus();
    } else if (stravaErr) {
      notify(
        stravaErr === 'missing_config'
          ? 'Добавьте STRAVA_CLIENT_ID и STRAVA_CLIENT_SECRET в Cloudflare Worker.'
          : `Ошибка подключения Strava: ${stravaErr}`,
        'error'
      );
    }

    const polarConn = searchParams?.get('polar');
    const polarErr = searchParams?.get('polar_error');
    if (polarConn === 'connected') {
      notify('Polar AccessLink подключён! Нажмите «Синхронизировать Polar».', 'success');
      void loadPolarStatus();
    } else if (polarErr) {
      notify(
        polarErr === 'missing_config'
          ? 'Добавьте POLAR_CLIENT_ID и POLAR_CLIENT_SECRET в Cloudflare Worker.'
          : `Ошибка подключения Polar: ${polarErr}`,
        'error'
      );
    }
  }, [loadPolarStatus, loadStravaStatus, notify, searchParams]);

  const handleSyncPolar = async () => {
    haptic(10);
    setSyncingPolar(true);
    try {
      const res = await fetch('/api/polar/sync', { method: 'POST' });
      const json = (await res.json()) as {
        ok?: boolean;
        syncedDays?: number;
        lastSyncedAt?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify(json.error || 'Не удалось синхронизировать Polar', 'error');
        return;
      }
      await polar.refresh();
      setPolarStatus((prev) => ({
        ...prev,
        connected: true,
        lastSyncedAt: json.lastSyncedAt || prev.lastSyncedAt,
      }));
      notify(
        json.syncedDays && json.syncedDays > 0
          ? `Polar: обновлено дней сна и HRV — ${json.syncedDays}`
          : 'Polar актуален — новых данных сна и HRV пока нет',
        'success'
      );
    } catch {
      notify('Ошибка сети при синхронизации Polar', 'error');
    } finally {
      setSyncingPolar(false);
    }
  };

  const handleSyncStrava = async () => {
    haptic(10);
    setSyncingStrava(true);
    try {
      const res = await fetch('/api/strava/sync', { method: 'POST' });
      const json = (await res.json()) as {
        ok?: boolean;
        imported?: number;
        merged?: number;
        skipped?: number;
        syncedGear?: Array<{ name: string; currentKm: number }>;
        lastSyncedAt?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify(json.error || 'Не удалось синхронизировать Strava', 'error');
        return;
      }

      await Promise.all([workouts.refresh(), gear.refresh(), polar.refresh()]);
      setStravaStatus((prev) => ({
        ...prev,
        connected: true,
        lastSyncedAt: json.lastSyncedAt || prev.lastSyncedAt,
      }));

      const totalNew = (json.imported ?? 0) + (json.merged ?? 0);
      const gearCount = json.syncedGear?.length ?? 0;
      const gearSuffix = gearCount > 0 ? ` · снаряжение: ${gearCount}` : '';
      notify(
        totalNew > 0
          ? `Загружено ${totalNew} новых тренировок из Strava${gearSuffix}`
          : gearCount > 0
            ? `Новых тренировок нет · обновлён пробег снаряжения (${gearCount})`
            : 'Strava актуальна — новых тренировок нет',
        'success'
      );
    } catch {
      notify('Ошибка сети при синхронизации Strava', 'error');
    } finally {
      setSyncingStrava(false);
    }
  };

  // Pre-fill subjective morning check-in when opening
  const openMorningCheckIn = () => {
    haptic(10);
    const todayRow = polar.rows.find((r) => r.date === todayISO());
    const fallbackWeight = todayRow?.weight_kg ?? polar.rows.find((r) => r.weight_kg)?.weight_kg;
    setEnergyScore(todayRow?.energy_score != null ? Number(todayRow.energy_score) : 4);
    setSoreness(todayRow?.soreness != null ? Number(todayRow.soreness) : 4);
    setWeightKg(fallbackWeight != null ? String(fallbackWeight) : '');
    setMorningNote(todayRow?.morning_note || '');
    setCheckInOpen((v) => !v);
  };

  const handleSaveMorningCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    haptic(12);
    const today = todayISO();
    const existingToday = polar.rows.find((r) => r.date === today);
    await polar.upsert({
      ...(existingToday ?? {}),
      date: today,
      energy_score: energyScore,
      soreness,
      weight_kg: weightKg.trim() ? Number(weightKg) : existingToday?.weight_kg ?? null,
      morning_note: morningNote.trim() || null,
    });
    setCheckInOpen(false);
    notify('Утренний чек-ин сохранён', 'success');
  };

  // 30-day Weight & HRV trend points (sorted oldest -> newest)
  const { weightTrend, hrvTrend } = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffIso = cutoff.toISOString().slice(0, 10);

    const last30 = [...polar.rows]
      .filter((r) => r.date >= cutoffIso)
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      weightTrend: last30
        .filter((r) => r.weight_kg != null && Number(r.weight_kg) > 0)
        .map((r) => ({ date: r.date, value: Number(r.weight_kg) })),
      hrvTrend: last30
        .filter((r) => r.hrv != null && Number(r.hrv) > 0)
        .map((r) => ({ date: r.date, value: Number(r.hrv) })),
    };
  }, [polar.rows]);

  const latestPolar = polar.rows[0];
  const latestWeightKg = useMemo(() => {
    const row = polar.rows.find((r) => r.weight_kg != null && Number(r.weight_kg) > 0);
    return row ? Number(row.weight_kg) : null;
  }, [polar.rows]);

  const weightMetrics = useMemo(() => {
    if (!latestWeightKg || !heightCm) return null;
    const hM = heightCm / 100;
    const bmi = Math.round((latestWeightKg / (hM * hM)) * 10) / 10;
    const normMaxKg = Math.round(24.9 * hM * hM);
    const trailMinKg = Math.round(20.5 * hM * hM);
    const trailMaxKg = Math.round(22.5 * hM * hM);
    return { bmi, normMaxKg, trailMinKg, trailMaxKg };
  }, [heightCm, latestWeightKg]);
  const polarBaselines = useMemo(() => computePolarBaselines(polar.rows), [polar.rows]);
  const weekDays = useMemo(() => getWeekDays(weekOffset), [weekOffset]);
  const prevWeekDays = useMemo(() => getWeekDays(weekOffset - 1), [weekOffset]);

  // Weekly Volume Summary (Distance, Elevation, Duration) + comparison with previous week
  const weeklySummary = useMemo(() => {
    const calcFor = (days: Array<{ iso: string }>) => {
      const set = new Set(days.map((d) => d.iso));
      let distKm = 0;
      let elevM = 0;
      let durMin = 0;
      let count = 0;
      for (const w of workouts.rows) {
        if (!set.has(w.date)) continue;
        if (w.status === 'planned') continue;
        count += 1;
        distKm += Number(w.distance_km) || 0;
        elevM += Number(w.elevation_m) || 0;
        durMin += Number(w.duration_min) || 0;
      }
      return {
        distKm: Math.round(distKm * 10) / 10,
        elevM: Math.round(elevM),
        durMin: Math.round(durMin),
        count,
      };
    };
    const cur = calcFor(weekDays);
    const prev = calcFor(prevWeekDays);
    const distDeltaPct =
      prev.distKm > 0 ? Math.round(((cur.distKm - prev.distKm) / prev.distKm) * 100) : null;
    return { cur, prev, distDeltaPct };
  }, [prevWeekDays, weekDays, workouts.rows]);

  const workoutsByDate = useMemo(() => {
    const map = new Map<string, WorkoutRow[]>();
    for (const w of workouts.rows) {
      const list = map.get(w.date) ?? [];
      list.push(w);
      map.set(w.date, list);
    }
    return map;
  }, [workouts.rows]);

  const filteredHistory = useMemo(() => {
    return workouts.rows.filter((w) => {
      const isStrava = Boolean(w.strava_activity_id) || w.id.startsWith('strava_');
      const isDone = w.status === 'completed' || w.status === 'done';
      if (historyFilter === 'strava') return isStrava;
      if (historyFilter === 'planned') return w.status === 'planned';
      if (historyFilter === 'completed') return isDone;
      return true;
    });
  }, [historyFilter, workouts.rows]);

  const openPlanModal = (dateIso: string) => {
    haptic(10);
    setWoDate(dateIso);
    setWoStatus('planned');
    setWoDetails('');
    setWoDistKm('');
    setWoDurMin('');
    setPlanOpen(true);
  };

  const handleSaveWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    haptic(12);
    await workouts.upsert({
      date: woDate || todayISO(),
      type: woType,
      status: woStatus,
      plan_details: woDetails.trim() || null,
      distance_km: woDistKm.trim() ? Number(woDistKm) : null,
      duration_min: woDurMin.trim() ? Number(woDurMin) : null,
      rpe_score: woStatus === 'completed' ? woRpe : null,
    });
    setPlanOpen(false);
    notify(woStatus === 'planned' ? 'Тренировка запланирована' : 'Тренировка записана', 'success');
  };

  const toggleWorkoutStatus = (wo: WorkoutRow) => {
    haptic(10);
    void workouts.upsert({
      ...wo,
      status: wo.status === 'completed' ? 'planned' : 'completed',
    });
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 overflow-x-hidden">
      {/* Header with Strava Connect / Sync (compact 1-row on mobile) */}
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="hidden font-mono text-xs uppercase tracking-[0.14em] text-muted sm:block">
            Жизнь и Движение · Strava &amp; Recovery
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:mt-1 sm:text-3xl">
            Спорт
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {stravaStatus.connected ? (
            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              type="button"
              disabled={syncingStrava}
              onClick={() => void handleSyncStrava()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-pill bg-[#FC4C02] px-3 text-xs font-semibold text-white shadow-gallery transition-opacity hover:opacity-95 disabled:opacity-60 sm:min-h-[42px] sm:gap-2 sm:px-4 sm:text-sm"
            >
              {syncingStrava ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-4 sm:w-4" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              )}
              <span className="sm:hidden">Strava</span>
              <span className="hidden sm:inline">Синхронизировать Strava</span>
            </motion.button>
          ) : (
            <a
              href="/api/strava/auth"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-pill bg-[#FC4C02] px-3 text-xs font-semibold text-white shadow-gallery transition-opacity hover:opacity-95 sm:min-h-[42px] sm:gap-2 sm:px-4 sm:text-sm"
            >
              <Flame className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span className="sm:hidden">Strava</span>
              <span className="hidden sm:inline">Подключить Strava</span>
            </a>
          )}

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => openPlanModal(todayISO())}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-pill bg-ink px-3 text-xs font-medium text-canvas shadow-gallery sm:min-h-[42px] sm:gap-1.5 sm:px-4 sm:text-sm"
          >
            <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            <span className="sm:hidden">План</span>
            <span className="hidden sm:inline">Запланировать</span>
          </motion.button>
        </div>
      </header>

      {stravaStatus.connected && stravaStatus.lastSyncedAt && (
        <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
          <span className="h-2 w-2 rounded-full bg-[#FC4C02]" />
          <span>
            Strava подключена
            {stravaStatus.athlete?.firstname ? ` (${stravaStatus.athlete.firstname})` : ''} ·
            обновлено {formatDateTimeDMY(stravaStatus.lastSyncedAt)}
          </span>
        </div>
      )}

      {/* Widescreen 2-Column Bento Layout on xl+ (6/6) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
      {/* Left Column: Morning Body & Recovery Check-in + Bar Chart */}
      <Card className="xl:col-span-6">
        <SectionLabel
          action={
            <div className="flex items-center gap-1.5 sm:gap-2">
              {polarStatus.connected ? (
                <button
                  type="button"
                  disabled={syncingPolar}
                  onClick={() => void handleSyncPolar()}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-pill bg-sky-500/15 px-2.5 text-xs font-medium text-sky-400 transition-colors hover:bg-sky-500/25 disabled:opacity-60 sm:min-h-[36px] sm:gap-1.5 sm:px-3"
                >
                  {syncingPolar ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Watch className="h-3.5 w-3.5" />
                  )}
                  <span className="sm:hidden">Polar</span>
                  <span className="hidden sm:inline">Обновить Polar</span>
                </button>
              ) : (
                <a
                  href="/api/polar/connect"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-pill bg-sky-500/15 px-2.5 text-xs font-medium text-sky-400 transition-colors hover:bg-sky-500/25 sm:min-h-[36px] sm:gap-1.5 sm:px-3"
                >
                  <Watch className="h-3.5 w-3.5" />
                  <span className="sm:hidden">Polar</span>
                  <span className="hidden sm:inline">Подключить Polar</span>
                </a>
              )}
              <button
                type="button"
                onClick={openMorningCheckIn}
                className="min-h-[34px] rounded-pill bg-subtle px-2.5 text-xs font-medium text-ink transition-colors hover:bg-ink hover:text-canvas sm:min-h-[36px] sm:px-3.5"
              >
                {checkInOpen ? 'Скрыть' : '+ Чек-ин'}
              </button>
            </div>
          }
        >
          Тело и восстановление · Polar Health
        </SectionLabel>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <div className="rounded-2xl bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span className="inline-flex items-center gap-1">
                <Scale className="h-3 w-3 text-accent" />
                Вес
              </span>
              {!editingHeight ? (
                <button
                  type="button"
                  onClick={() => {
                    setHeightDraft(heightCm ? String(heightCm) : '185');
                    setEditingHeight(true);
                  }}
                  className="rounded bg-subtle px-1.5 py-0.5 font-mono text-[9.5px] normal-case text-secondary hover:text-ink"
                >
                  {heightCm ? `${heightCm} см` : '+ Рост'}
                </button>
              ) : (
                <form onSubmit={handleSaveHeight} className="flex items-center gap-1">
                  <input
                    type="number"
                    min={120}
                    max={230}
                    value={heightDraft}
                    onChange={(e) => setHeightDraft(e.target.value)}
                    placeholder="185"
                    className="w-12 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="rounded bg-accent px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-accent-fg"
                  >
                    OK
                  </button>
                </form>
              )}
            </div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
              {latestWeightKg ?? '—'}
              <span className="ml-1 text-xs font-normal text-muted">кг</span>
            </div>
            {weightMetrics ? (
              <p className="mt-1 font-mono text-[9.5px] leading-snug text-muted tabular-nums">
                ИМТ{' '}
                <span
                  className={cn(
                    'font-semibold',
                    weightMetrics.bmi <= 24.9 ? 'text-emerald-400' : 'text-amber-400'
                  )}
                >
                  {weightMetrics.bmi}
                </span>{' '}
                (норма до {weightMetrics.normMaxKg} кг; трейл: {weightMetrics.trailMinKg}–
                {weightMetrics.trailMaxKg} кг)
              </p>
            ) : (
              <p className="mt-1 font-mono text-[10px] text-muted">
                {heightCm ? 'Из Strava / Polar' : 'Укажите рост для ИМТ и коридора'}
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span className="inline-flex items-center gap-1">
                <Moon className="h-3 w-3 text-sky-400" />
                Сон
              </span>
              <button
                type="button"
                onClick={() => setGuideTopic('sleep')}
                aria-label="Справка по сну"
                className="text-muted/70 hover:text-ink"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
              <span>{latestPolar?.sleep_score ?? '—'}</span>
              {latestPolar?.sleep_hours && (
                <span className="text-[11px] font-normal text-sky-400">
                  {formatSleepHours(latestPolar.sleep_hours)}
                </span>
              )}
            </div>
            {polarBaselines.sleep_score && (
              <p className="mt-1 font-mono text-[10px] text-muted tabular-nums">
                Норма: {polarBaselines.sleep_score.low}–{polarBaselines.sleep_score.high}
                {polarBaselines.sleep_score.deltaPct !== null && (
                  <span
                    className={cn(
                      'ml-1',
                      polarBaselines.sleep_score.deltaPct >= 0 ? 'text-emerald-400' : 'text-amber-400'
                    )}
                  >
                    • {polarBaselines.sleep_score.deltaPct > 0 ? '+' : ''}
                    {polarBaselines.sleep_score.deltaPct}%
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span className="inline-flex items-center gap-1">
                <Activity className="h-3 w-3 text-emerald-400" />
                HRV
              </span>
              <button
                type="button"
                onClick={() => setGuideTopic('hrv')}
                aria-label="Справка по HRV"
                className="text-muted/70 hover:text-ink"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
              {latestPolar?.hrv ?? '—'}
              <span className="ml-1 text-xs font-normal text-muted">мс</span>
            </div>
            {polarBaselines.hrv && (
              <p className="mt-1 font-mono text-[10px] text-muted tabular-nums">
                Норма: {polarBaselines.hrv.low}–{polarBaselines.hrv.high} мс
                {polarBaselines.hrv.deltaPct !== null && (
                  <span
                    className={cn(
                      'ml-1',
                      polarBaselines.hrv.deltaPct >= 0 ? 'text-emerald-400' : 'text-amber-400'
                    )}
                  >
                    • {polarBaselines.hrv.deltaPct > 0 ? '+' : ''}
                    {polarBaselines.hrv.deltaPct}%
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span className="inline-flex items-center gap-1">
                <HeartPulse className="h-3 w-3 text-rose-400" />
                Пульс покоя
              </span>
              <button
                type="button"
                onClick={() => setGuideTopic('rhr')}
                aria-label="Справка по пульсу покоя"
                className="text-muted/70 hover:text-ink"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
              {latestPolar?.resting_hr ?? '—'}
              <span className="ml-1 text-xs font-normal text-muted">bpm</span>
            </div>
            {polarBaselines.resting_hr && (
              <p className="mt-1 font-mono text-[10px] text-muted tabular-nums">
                Норма: {polarBaselines.resting_hr.low}–{polarBaselines.resting_hr.high}
                {polarBaselines.resting_hr.deltaAbs !== null && (
                  <span
                    className={cn(
                      'ml-1',
                      polarBaselines.resting_hr.deltaAbs <= 1 ? 'text-emerald-400' : 'text-rose-400'
                    )}
                  >
                    • {polarBaselines.resting_hr.deltaAbs > 0 ? '+' : ''}
                    {polarBaselines.resting_hr.deltaAbs} bpm
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3 w-3 text-amber-400" />
                VO2 / RI
              </span>
              <button
                type="button"
                onClick={() => setGuideTopic('vo2')}
                aria-label="Справка по VO2 Max"
                className="text-muted/70 hover:text-ink"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums">
              {latestPolar?.running_index ?? '—'}
            </div>
            <p className="mt-1 font-mono text-[10px] text-muted">
              {latestPolar?.running_index != null
                ? latestPolar.running_index >= 58
                  ? 'Уровень: Элита'
                  : latestPolar.running_index >= 50
                    ? 'Уровень: Отлично'
                    : 'Уровень: Хорошо'
                : 'Задайте в чек-ине'}
            </p>
          </div>

          <div className="rounded-2xl bg-canvas p-3.5">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              <span>Восстановление</span>
              <button
                type="button"
                onClick={() => setGuideTopic('recharge')}
                aria-label="Справка по восстановлению"
                className="text-muted/70 hover:text-ink"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-lg font-semibold text-ink">
                {translateRechargeStatus(latestPolar?.recharge_status) ||
                  (latestPolar?.soreness != null ? `${latestPolar.soreness}/5` : '—')}
              </span>
            </div>
            <p className="mt-1 font-mono text-[10px] text-muted">
              {latestPolar?.soreness != null
                ? `Свежесть мышц: ${latestPolar.soreness}/5`
                : 'Polar Nightly Recharge'}
            </p>
          </div>
        </div>

        {/* Simplified Subjective Morning Check-In Form (Polar handles sleep/HRV/RHR/VO2/Recharge) */}
        {checkInOpen && (
          <form
            onSubmit={handleSaveMorningCheckIn}
            className="mt-4 space-y-3.5 rounded-2xl border border-hairline bg-canvas p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-muted">
                  Самочувствие / Энергия (1–5)
                </span>
                <div className="flex items-center gap-1.5">
                  {[
                    { n: 1, icon: '😫' },
                    { n: 2, icon: '😕' },
                    { n: 3, icon: '😐' },
                    { n: 4, icon: '🙂' },
                    { n: 5, icon: '🔥' },
                  ].map(({ n, icon }) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        haptic(8);
                        setEnergyScore(n);
                      }}
                      className={cn(
                        'inline-flex h-9 items-center gap-1 rounded-xl px-2.5 font-mono text-xs font-medium transition-colors',
                        energyScore === n
                          ? 'bg-accent text-accent-fg shadow-gallery'
                          : 'bg-surface text-secondary hover:text-ink'
                      )}
                    >
                      <span>{icon}</span>
                      <span>{n}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-muted">
                  Свежесть мышц (1 тяжёлые → 5 свежие)
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        haptic(8);
                        setSoreness(n);
                      }}
                      className={cn(
                        'flex h-9 w-9 items-center justify-center rounded-xl font-mono text-xs font-semibold transition-colors',
                        soreness === n
                          ? 'bg-accent text-accent-fg shadow-gallery'
                          : 'bg-surface text-secondary hover:text-ink'
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[140px_1fr_auto] sm:items-end">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-muted">
                  Вес утром (кг, опц.)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  placeholder="84.5"
                  className="w-full rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10px] text-muted">
                  Короткая заметка
                </label>
                <input
                  type="text"
                  value={morningNote}
                  onChange={(e) => setMorningNote(e.target.value)}
                  placeholder="поздний ужин, тяжёлый трейл вчера, хорошо выспался…"
                  className="w-full rounded-xl bg-surface px-3 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="h-[34px] rounded-pill bg-ink px-5 text-xs font-semibold text-canvas"
              >
                Сохранить утро
              </button>
            </div>
          </form>
        )}

        {/* Pro Readiness Score & 300px Interactive Recovery Chart (with Strava Markers & AI Review) */}
        <PolarRecoveryAnalytics
          rows={polar.rows}
          workouts={workouts.rows}
          onOpenGuide={(topic) => setGuideTopic(topic)}
        />
      </Card>

      {/* Metrics Guide Modal ((i) & Расшифровка показателей) */}
      <PolarMetricsGuideModal
        open={guideTopic !== null}
        focusTopic={guideTopic ?? 'all'}
        onClose={() => setGuideTopic(null)}
      />

      {/* Right Column: Weekly Plan vs Workout History */}
      <Card className="xl:col-span-6">
        <SectionLabel
          action={
            <div className="inline-grid grid-cols-2 gap-1 rounded-xl bg-subtle p-0.5">
              {(
                [
                  { id: 'week', label: 'Недельный план', icon: Calendar },
                  { id: 'history', label: 'История', icon: List },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = view === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      haptic(8);
                      setView(t.id);
                    }}
                    className={cn(
                      'inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors',
                      active ? 'bg-surface text-ink shadow-gallery' : 'text-secondary hover:text-ink'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          }
        >
          Тренировки · План и Факт ({workouts.rows.length})
        </SectionLabel>

        {view === 'week' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWeekOffset((w) => w - 1)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary hover:text-ink"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 font-mono text-xs font-medium text-ink">
                  {formatDateDMY(weekDays[0].iso)} — {formatDateDMY(weekDays[6].iso)}
                </span>
                <button
                  type="button"
                  onClick={() => setWeekOffset((w) => w + 1)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary hover:text-ink"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                {weekOffset !== 0 && (
                  <button
                    type="button"
                    onClick={() => setWeekOffset(0)}
                    className="ml-1 rounded-pill bg-subtle px-3 py-1 font-mono text-[11px] text-secondary hover:text-ink"
                  >
                    Эта неделя
                  </button>
                )}
              </div>

              {/* Weekly Volume Summary Badges */}
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-canvas px-2.5 py-1 text-ink">
                  <span className="text-[10px] uppercase text-muted">Дистанция</span>
                  <strong>{weeklySummary.cur.distKm.toFixed(1)} км</strong>
                  {weeklySummary.distDeltaPct !== null && (
                    <span
                      className={cn(
                        'text-[10px] font-semibold',
                        weeklySummary.distDeltaPct >= 0 ? 'text-emerald-400' : 'text-amber-400'
                      )}
                    >
                      {weeklySummary.distDeltaPct > 0 ? '+' : ''}
                      {weeklySummary.distDeltaPct}%
                    </span>
                  )}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-canvas px-2.5 py-1 text-ink">
                  <Mountain className="h-3 w-3 text-accent" />
                  <strong>+{weeklySummary.cur.elevM.toLocaleString('ru-RU')} м</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-canvas px-2.5 py-1 text-ink">
                  <span className="text-[10px] uppercase text-muted">Время</span>
                  <strong>
                    {Math.floor(weeklySummary.cur.durMin / 60)}ч{' '}
                    {String(weeklySummary.cur.durMin % 60).padStart(2, '0')}м
                  </strong>
                </span>
              </div>
            </div>

            {/* Mobile Horizontal 7-Day Calendar Pill Strip (< md) */}
            <div className="space-y-3 md:hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="-mx-4 flex flex-1 items-center gap-1.5 overflow-x-auto px-4 no-scrollbar">
                  {weekDays.map((d) => {
                    const hasWo = (workoutsByDate.get(d.iso) ?? []).length > 0;
                    const isSelected =
                      !mobileShowFullWeek &&
                      (weekDays.some((w) => w.iso === mobileSelectedDay)
                        ? mobileSelectedDay === d.iso
                        : d.iso === weekDays[0].iso);
                    const isToday = d.iso === todayISO();
                    return (
                      <button
                        key={d.iso}
                        type="button"
                        onClick={() => {
                          haptic(6);
                          setMobileShowFullWeek(false);
                          setMobileSelectedDay(d.iso);
                        }}
                        className={cn(
                          'flex min-h-[52px] min-w-[46px] shrink-0 flex-col items-center justify-center rounded-2xl border px-2 py-1.5 font-mono transition-colors',
                          isSelected
                            ? 'border-accent bg-accent text-accent-fg shadow-gallery'
                            : isToday
                              ? 'border-accent/50 bg-accent/10 text-ink'
                              : 'border-hairline bg-canvas text-secondary'
                        )}
                      >
                        <span className="text-[10px] font-medium">{d.shortLabel}</span>
                        <span className="text-xs font-bold tabular-nums">{d.dayNum}</span>
                        <span
                          className={cn(
                            'mt-0.5 h-1.5 w-1.5 rounded-full',
                            hasWo
                              ? isSelected
                                ? 'bg-accent-fg'
                                : 'bg-[#FC4C02]'
                              : 'bg-transparent'
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    haptic(6);
                    setMobileShowFullWeek((v) => !v);
                  }}
                  className={cn(
                    'shrink-0 rounded-xl px-2.5 py-2 font-mono text-[10px] font-medium transition-colors',
                    mobileShowFullWeek ? 'bg-ink text-canvas' : 'bg-subtle text-secondary'
                  )}
                >
                  {mobileShowFullWeek ? 'По дню' : 'Вся нед.'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-7 xl:grid-cols-2 2xl:grid-cols-3">
              {weekDays.map((d) => {
                const dayWorkouts = workoutsByDate.get(d.iso) ?? [];
                const isToday = d.iso === todayISO();
                const effectiveMobileIso = weekDays.some((w) => w.iso === mobileSelectedDay)
                  ? mobileSelectedDay
                  : weekDays[0].iso;
                const hideOnMobile = !mobileShowFullWeek && d.iso !== effectiveMobileIso;

                return (
                  <div
                    key={d.iso}
                    className={cn(
                      'min-h-[130px] flex-col justify-between rounded-2xl border p-3',
                      hideOnMobile ? 'hidden md:flex' : 'flex',
                      isToday
                        ? 'border-accent/50 bg-accent/[0.04]'
                        : 'border-hairline bg-canvas'
                    )}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-ink">
                          {d.shortLabel}{' '}
                          <span className={isToday ? 'text-accent' : 'text-muted'}>
                            {d.dayNum}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => openPlanModal(d.iso)}
                          title="Запланировать на этот день"
                          className="flex h-6 w-6 items-center justify-center rounded-lg text-muted hover:bg-subtle hover:text-ink"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {dayWorkouts.length === 0 ? (
                        <div className="py-4 text-center font-mono text-[10px] text-muted/60">
                          Отдых
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {dayWorkouts.map((wo) => {
                            const done = wo.status === 'completed' || wo.status === 'done';
                            const isStrava =
                              Boolean(wo.strava_activity_id) || wo.id.startsWith('strava_');
                            return (
                              <div
                                key={wo.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  haptic(8);
                                  setSelectedWorkout(wo);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedWorkout(wo);
                                  }
                                }}
                                className="cursor-pointer rounded-xl border border-transparent bg-surface p-2 text-xs shadow-gallery transition-colors hover:border-orange-500/40"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate font-semibold text-ink">
                                    {wo.type || 'Workout'}
                                  </span>
                                  {isStrava ? (
                                    <span className="rounded bg-[#FC4C02]/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#FC4C02]">
                                      Strava
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleWorkoutStatus(wo);
                                      }}
                                      className={cn(
                                        'rounded px-1.5 py-0.5 font-mono text-[9px]',
                                        done
                                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                          : 'bg-subtle text-muted'
                                      )}
                                    >
                                      {done ? 'Факт' : 'План'}
                                    </button>
                                  )}
                                </div>

                                {wo.plan_details && (
                                  <p className="mt-1 line-clamp-2 text-[11px] text-secondary">
                                    {wo.plan_details}
                                  </p>
                                )}

                                {(wo.distance_km || wo.duration_min) && (
                                  <div className="mt-1 flex flex-wrap gap-1 font-mono text-[10px] text-muted tabular-nums">
                                    {wo.distance_km ? <span>{wo.distance_km} км</span> : null}
                                    {wo.duration_min ? <span>· {wo.duration_min} м</span> : null}
                                    {wo.elevation_m ? <span>· ↗{wo.elevation_m}м</span> : null}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'Все' },
                  { id: 'strava', label: 'Из Strava' },
                  { id: 'planned', label: 'План' },
                  { id: 'completed', label: 'Выполнено' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setHistoryFilter(f.id)}
                  className={cn(
                    'min-h-[36px] rounded-pill px-3.5 text-xs font-medium transition-colors',
                    historyFilter === f.id
                      ? 'bg-ink text-canvas'
                      : 'bg-subtle text-secondary hover:text-ink'
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredHistory.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">Тренировок по фильтру нет.</p>
            ) : (
              <div className="space-y-2.5">
                {filteredHistory.map((wo) => {
                  const done = wo.status === 'completed' || wo.status === 'done';
                  const isStrava = Boolean(wo.strava_activity_id) || wo.id.startsWith('strava_');
                  return (
                    <div
                      key={wo.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        haptic(8);
                        setSelectedWorkout(wo);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedWorkout(wo);
                        }
                      }}
                      className="flex cursor-pointer flex-col justify-between gap-3 rounded-2xl border border-hairline bg-canvas p-4 transition-colors hover:border-orange-500/40 sm:flex-row sm:items-center"
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleWorkoutStatus(wo);
                          }}
                          className={cn(
                            'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                            done ? 'border-ink bg-ink text-canvas' : 'border-muted/60'
                          )}
                        >
                          {done && <Check className="h-3 w-3" strokeWidth={2.5} />}
                        </button>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-ink">
                              {wo.type || 'Тренировка'}
                            </span>
                            <span className="font-mono text-[11px] text-muted">
                              {formatDateDMY(wo.date)}
                            </span>
                            {isStrava && (
                              <span className="rounded-pill bg-[#FC4C02]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FC4C02]">
                                Strava
                              </span>
                            )}
                            {!done && (
                              <span className="rounded-pill bg-subtle px-2 py-0.5 font-mono text-[10px] text-secondary">
                                План
                              </span>
                            )}
                          </div>

                          {wo.plan_details && (
                            <p className="mt-1 text-xs text-secondary">{wo.plan_details}</p>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink tabular-nums">
                            {wo.distance_km != null && wo.distance_km > 0 && (
                              <span className="rounded-pill bg-surface px-2.5 py-0.5 shadow-gallery">
                                {wo.distance_km} км
                              </span>
                            )}
                            {wo.duration_min != null && wo.duration_min > 0 && (
                              <span className="rounded-pill bg-surface px-2.5 py-0.5 shadow-gallery">
                                {wo.duration_min} мин
                              </span>
                            )}
                            {wo.elevation_m != null && wo.elevation_m > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-pill bg-surface px-2.5 py-0.5 shadow-gallery">
                                <Mountain className="h-3 w-3 text-accent" />
                                +{wo.elevation_m} м
                              </span>
                            )}
                            {wo.pace_label && (
                              <span className="rounded-pill bg-surface px-2.5 py-0.5 text-accent shadow-gallery">
                                {wo.pace_label}
                              </span>
                            )}
                            {wo.avg_hr != null && wo.avg_hr > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-pill bg-surface px-2.5 py-0.5 text-rose-500 shadow-gallery">
                                <HeartPulse className="h-3 w-3" />
                                {wo.avg_hr} bpm
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          haptic(10);
                          void workouts.remove(wo.id);
                        }}
                        aria-label="Удалить тренировку"
                        className="self-end p-1.5 text-muted hover:text-accent sm:self-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Card>
      </div>

      {/* Detailed Workout Modal (Leaflet Route Map, KPI Grid, Splits, RPE & Notes) */}
      <WorkoutDetailModal
        workout={selectedWorkout}
        onClose={() => setSelectedWorkout(null)}
        onSaveNotes={async (wo, rpeScore, feelingNotes) => {
          await workouts.upsert({
            ...wo,
            rpe_score: rpeScore,
            feeling_notes: feelingNotes,
          });
          notify('Заметка о тренировке сохранена', 'success');
        }}
      />

      {/* Plan / Log Workout BottomSheet */}
      <BottomSheet open={planOpen} onClose={() => setPlanOpen(false)} maxWidthClass="sm:max-w-md">
        <form onSubmit={handleSaveWorkout} className="space-y-4 p-6">
          <h3 className="text-base font-semibold text-ink">Запланировать / записать тренировку</h3>

          <div className="grid grid-cols-2 gap-2">
            <DateDMYPicker
              value={woDate}
              onChange={setWoDate}
              ariaLabel="Дата тренировки"
              className="rounded-2xl bg-subtle px-3 py-2.5 text-xs ring-0"
            />
            <select
              value={woStatus}
              onChange={(e) => setWoStatus(e.target.value as 'planned' | 'completed')}
              className="rounded-2xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none"
            >
              <option value="planned">План (объединится со Strava)</option>
              <option value="completed">Выполнено (факт)</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SPORT_TYPES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setWoType(st.id)}
                className={cn(
                  'min-h-[36px] rounded-pill px-3 text-xs font-medium transition-colors',
                  woType === st.id ? 'bg-ink text-canvas' : 'bg-subtle text-secondary'
                )}
              >
                {st.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={woDetails}
            onChange={(e) => setWoDetails(e.target.value)}
            placeholder="План / детали (напр. Лёгкий кросс 10 км в зоне 2)"
            className="w-full rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none"
          />

          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              step="0.1"
              value={woDistKm}
              onChange={(e) => setWoDistKm(e.target.value)}
              placeholder="Дистанция (км)"
              className="rounded-2xl bg-subtle px-3.5 py-2.5 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
            />
            <input
              type="number"
              value={woDurMin}
              onChange={(e) => setWoDurMin(e.target.value)}
              placeholder="Длительность (мин)"
              className="rounded-2xl bg-subtle px-3.5 py-2.5 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
            />
          </div>

          {woStatus === 'completed' && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-muted">RPE (1–10):</span>
              <input
                type="number"
                min={1}
                max={10}
                value={woRpe}
                onChange={(e) => setWoRpe(Number(e.target.value))}
                className="w-20 rounded-xl bg-subtle px-3 py-1.5 text-center font-mono text-xs text-ink"
              />
            </div>
          )}

          <button
            type="submit"
            className="w-full rounded-2xl bg-accent py-3 text-sm font-semibold text-accent-fg shadow-gallery"
          >
            Сохранить
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
