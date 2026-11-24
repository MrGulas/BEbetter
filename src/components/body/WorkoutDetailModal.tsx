'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  ExternalLink,
  Flame,
  Footprints,
  Gauge,
  HeartPulse,
  Loader2,
  Mountain,
  Route,
  Save,
  X,
  Zap,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { WorkoutRouteMap } from './WorkoutRouteMap';
import { haptic } from '@/lib/haptics';
import type { WorkoutRow } from '@/lib/schema';
import {
  formatDurationHMS,
  formatSpeedOrPace,
  isCyclingType,
  isRunningType,
  parseStravaMeta,
  type StravaMeta,
} from '@/lib/strava-meta';
import { cn, formatDateDMY } from '@/lib/utils';

interface WorkoutDetailModalProps {
  workout: WorkoutRow | null;
  onClose: () => void;
  onSaveNotes: (workout: WorkoutRow, rpe: number | null, notes: string | null) => Promise<void>;
}

export function WorkoutDetailModal({
  workout,
  onClose,
  onSaveNotes,
}: WorkoutDetailModalProps) {
  const [meta, setMeta] = useState<StravaMeta | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const [rpe, setRpe] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [activeSplitIdx, setActiveSplitIdx] = useState<number | null>(null);

  const stravaId = useMemo(() => {
    if (!workout) return null;
    if (workout.strava_activity_id) return String(workout.strava_activity_id);
    if (workout.id.startsWith('strava_')) return workout.id.replace(/^strava_/, '');
    return null;
  }, [workout]);

  useEffect(() => {
    if (!workout) return;
    const parsed = parseStravaMeta(workout.strava_meta_json);
    setMeta(parsed);
    setRpe(workout.rpe_score != null ? Number(workout.rpe_score) : null);
    setNotes(workout.feeling_notes || '');
    setActiveSplitIdx(null);

    if (!stravaId || parsed?.detailed_loaded) {
      setLoadingDetails(false);
      return;
    }

    let cancelled = false;
    setLoadingDetails(true);
    fetch(`/api/strava/activity/${encodeURIComponent(stravaId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((raw) => {
        const json = raw as { ok?: boolean; meta?: StravaMeta };
        if (!cancelled && json.ok && json.meta) {
          setMeta(json.meta);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [stravaId, workout]);

  const sportType = meta?.sport_type || workout?.type || '';
  const isCycle = isCyclingType(sportType);
  const isRun = isRunningType(sportType);

  const displayTitle = useMemo(() => {
    if (meta?.name) return meta.name;
    if (workout?.plan_details) {
      return workout.plan_details.split('•')[0].trim() || workout.type || 'Тренировка';
    }
    return workout?.type || 'Тренировка';
  }, [meta?.name, workout?.plan_details, workout?.type]);

  const startTimeLabel = useMemo(() => {
    if (!meta?.start_date_local) return null;
    const m = meta.start_date_local.match(/T(\d{2}:\d{2})/);
    return m ? m[1] : null;
  }, [meta?.start_date_local]);

  const distanceKm = useMemo(() => {
    if (meta?.distance_m != null && meta.distance_m > 0) {
      return (meta.distance_m / 1000).toFixed(2);
    }
    if (workout?.distance_km != null && workout.distance_km > 0) {
      return Number(workout.distance_km).toFixed(2);
    }
    return null;
  }, [meta?.distance_m, workout?.distance_km]);

  const cadenceDisplay = useMemo(() => {
    if (!meta?.average_cadence || meta.average_cadence <= 0) return null;
    if (isRun) {
      return `${Math.round(meta.average_cadence * 2)} шаг/мин`;
    }
    return `${Math.round(meta.average_cadence)} об/мин`;
  }, [isRun, meta?.average_cadence]);

  const splits = meta?.splits_metric ?? [];
  const fastestSplitIdx = useMemo(() => {
    if (splits.length < 2) return -1;
    let bestIdx = -1;
    let bestSpeed = -1;
    splits.forEach((s, idx) => {
      if (s.distance >= 800 && (s.average_speed ?? 0) > bestSpeed) {
        bestSpeed = s.average_speed ?? 0;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }, [splits]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workout) return;
    haptic(10);
    setSaving(true);
    try {
      await onSaveNotes(workout, rpe, notes.trim() || null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet open={Boolean(workout)} onClose={onClose} maxWidthClass="sm:max-w-2xl">
      {workout && (
        <div className="flex max-h-[90dvh] flex-col overflow-hidden bg-[#121214] text-white">
          {/* Header */}
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 bg-[#0E0E10] px-5 py-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-lg bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-white/90">
                  {workout.type || 'Тренировка'}
                </span>
                {stravaId && (
                  <span className="rounded-lg bg-[#FC4C02]/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FC4C02]">
                    Strava
                  </span>
                )}
                <span className="font-mono text-[11px] text-white/55">
                  {formatDateDMY(workout.date)}
                  {startTimeLabel ? ` · ${startTimeLabel}` : ''}
                </span>
                {loadingDetails && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />}
              </div>

              <h2 className="text-lg font-bold leading-snug tracking-tight text-white sm:text-xl">
                {displayTitle}
              </h2>

              {meta?.gear_name && (
                <div className="inline-flex items-center gap-1.5 text-xs text-white/60">
                  <Footprints className="h-3.5 w-3.5 text-orange-400" />
                  <span>{meta.gear_name}</span>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {stravaId && (
                <a
                  href={`https://www.strava.com/activities/${stravaId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-[#FC4C02] px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                >
                  <span className="hidden sm:inline">Открыть в Strava</span>
                  <span className="sm:hidden">Strava</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5">
            {/* Interactive Dark/Topo/OSM Route Map (only when polyline exists) */}
            {meta?.polyline && <WorkoutRouteMap polyline={meta.polyline} className="h-56 w-full sm:h-64" />}

            {/* Elevation & Pace Split Profile Chart (from splits_metric) */}
            {splits.length >= 2 && (() => {
              const maxAbsElev = Math.max(
                10,
                ...splits.map((s) => Math.abs(s.elevation_difference ?? 0))
              );
              const speeds = splits
                .map((s) => s.average_speed ?? 0)
                .filter((v) => v > 0);
              const minSpd = speeds.length > 0 ? Math.min(...speeds) : 0;
              const maxSpd = speeds.length > 0 ? Math.max(...speeds) : 1;
              const spdSpan = Math.max(0.15, maxSpd - minSpd);
              const activeSplit =
                activeSplitIdx != null && splits[activeSplitIdx] ? splits[activeSplitIdx] : null;

              return (
                <section className="rounded-2xl border border-white/10 bg-[#0B0B0D] p-3.5">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
                      Профиль рельефа и темпа по км
                    </span>
                    <span className="font-mono text-[11px] text-white/80 tabular-nums">
                      {activeSplit ? (
                        <>
                          <strong className="text-orange-400">Км {activeSplit.split}</strong> ·{' '}
                          {formatSpeedOrPace(activeSplit.average_speed, sportType)}
                          {activeSplit.elevation_difference != null && (
                            <>
                              {' '}· {activeSplit.elevation_difference > 0 ? '+' : ''}
                              {Math.round(activeSplit.elevation_difference)}м
                            </>
                          )}
                          {activeSplit.average_heartrate ? (
                            <> · ❤️ {Math.round(activeSplit.average_heartrate)}</>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-white/45">Нажмите на км для деталей</span>
                      )}
                    </span>
                  </div>

                  <div className="flex items-end gap-1 pt-2">
                    {splits.map((s, idx) => {
                      const elev = Math.round(s.elevation_difference ?? 0);
                      const isClimb = elev >= 0;
                      const elevPct = Math.max(
                        10,
                        Math.round((Math.abs(elev) / maxAbsElev) * 100)
                      );
                      const spd = s.average_speed ?? 0;
                      const spdPct =
                        spd > 0
                          ? Math.max(18, Math.round(((spd - minSpd) / spdSpan) * 76 + 18))
                          : 20;
                      const isSel = activeSplitIdx === idx;
                      const isFast = idx === fastestSplitIdx;

                      return (
                        <button
                          key={s.split}
                          type="button"
                          onMouseEnter={() => setActiveSplitIdx(idx)}
                          onClick={() => {
                            haptic(6);
                            setActiveSplitIdx(idx);
                          }}
                          className="group flex flex-1 flex-col items-center gap-1 focus:outline-none"
                        >
                          <div className="relative flex h-20 w-full items-end justify-center rounded-md bg-white/[0.02]">
                            {/* Elevation bar */}
                            <div
                              className={cn(
                                'w-full rounded-t transition-all',
                                isClimb
                                  ? isSel
                                    ? 'bg-orange-400'
                                    : 'bg-orange-500/55 group-hover:bg-orange-400/80'
                                  : isSel
                                    ? 'bg-sky-400'
                                    : 'bg-sky-500/45 group-hover:bg-sky-400/80'
                              )}
                              style={{ height: `${Math.round(elevPct * 0.65)}%` }}
                            />
                            {/* Pace/Speed indicator dot */}
                            <span
                              className={cn(
                                'pointer-events-none absolute h-2 w-2 rounded-full ring-2 ring-[#0B0B0D] transition-transform',
                                isFast
                                  ? 'scale-125 bg-emerald-400'
                                  : isSel
                                    ? 'scale-125 bg-white'
                                    : 'bg-emerald-400/85'
                              )}
                              style={{ bottom: `${Math.min(90, spdPct)}%` }}
                            />
                          </div>
                          <span
                            className={cn(
                              'font-mono text-[9px] tabular-nums',
                              isSel
                                ? 'font-bold text-orange-400'
                                : isFast
                                  ? 'font-bold text-emerald-400'
                                  : 'text-white/45'
                            )}
                          >
                            {s.split}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[9.5px] text-white/45">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-sm bg-orange-500/70" /> Подъём (+м)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-sm bg-sky-500/60" /> Спуск (-м)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" /> Темп (выше = быстрее)
                    </span>
                  </div>
                </section>
              );
            })()}

            {/* Strava Description if present */}
            {meta?.description && (
              <div className="rounded-2xl border border-white/10 bg-[#0B0B0D] px-4 py-3 text-xs leading-relaxed text-white/80">
                {meta.description}
              </div>
            )}

            {/* KPI Metrics Grid */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {distanceKm && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <Route className="h-3 w-3 text-orange-400" />
                    Дистанция
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                    {distanceKm} <span className="text-xs font-normal text-white/55">км</span>
                  </div>
                </div>
              )}

              {(meta?.moving_time_sec || workout.duration_min) && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <Clock className="h-3 w-3 text-sky-400" />
                    Время
                  </div>
                  <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
                    {meta?.moving_time_sec
                      ? formatDurationHMS(meta.moving_time_sec)
                      : `${workout.duration_min} мин`}
                  </div>
                  {meta?.elapsed_time_sec &&
                    meta?.moving_time_sec &&
                    meta.elapsed_time_sec - meta.moving_time_sec >= 60 && (
                      <div className="font-mono text-[10px] text-white/45 tabular-nums">
                        Общее: {formatDurationHMS(meta.elapsed_time_sec)}
                      </div>
                    )}
                </div>
              )}

              {(meta?.average_speed || workout.pace_label) && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <Gauge className="h-3 w-3 text-emerald-400" />
                    {isCycle ? 'Ср. скорость' : 'Ср. темп'}
                  </div>
                  <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
                    {meta?.average_speed
                      ? formatSpeedOrPace(meta.average_speed, sportType)
                      : workout.pace_label}
                  </div>
                </div>
              )}

              {((meta?.elevation_gain ?? workout.elevation_m ?? 0) > 0) && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <Mountain className="h-3 w-3 text-amber-400" />
                    Набор высоты
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                    +{Math.round(meta?.elevation_gain ?? workout.elevation_m ?? 0)}{' '}
                    <span className="text-xs font-normal text-white/55">м</span>
                  </div>
                  {meta?.elev_high != null && (
                    <div className="font-mono text-[10px] text-white/45 tabular-nums">
                      Макс: {Math.round(meta.elev_high)} м
                    </div>
                  )}
                </div>
              )}

              {(meta?.average_heartrate || workout.avg_hr) && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <HeartPulse className="h-3 w-3 text-rose-400" />
                    Пульс
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                    {Math.round(meta?.average_heartrate ?? workout.avg_hr ?? 0)}{' '}
                    <span className="text-xs font-normal text-white/55">уд/м</span>
                  </div>
                  {meta?.max_heartrate != null && meta.max_heartrate > 0 && (
                    <div className="font-mono text-[10px] text-white/45 tabular-nums">
                      Макс: {Math.round(meta.max_heartrate)} уд/м
                    </div>
                  )}
                </div>
              )}

              {cadenceDisplay && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <Activity className="h-3 w-3 text-violet-400" />
                    Каденс
                  </div>
                  <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
                    {cadenceDisplay}
                  </div>
                </div>
              )}

              {meta?.calories != null && meta.calories > 0 && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <Flame className="h-3 w-3 text-orange-400" />
                    Калории
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                    {Math.round(meta.calories)}{' '}
                    <span className="text-xs font-normal text-white/55">ккал</span>
                  </div>
                </div>
              )}

              {meta?.suffer_score != null && meta.suffer_score > 0 && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0D] p-3">
                  <div className="flex items-center gap-1 font-mono text-[10px] uppercase text-white/45">
                    <Zap className="h-3 w-3 text-amber-400" />
                    Нагрузка
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold text-amber-300 tabular-nums">
                    {Math.round(meta.suffer_score)}
                  </div>
                  <div className="font-mono text-[10px] text-white/45">Suffer Score</div>
                </div>
              )}
            </div>

            {/* Kilometre Splits Table */}
            {splits.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
                  Сплиты по километрам ({splits.length})
                </h3>
                <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0B0B0D]">
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-white/10 text-[10px] uppercase text-white/45">
                        <th className="px-3.5 py-2.5">Км</th>
                        <th className="px-3.5 py-2.5">{isCycle ? 'Скорость' : 'Темп'}</th>
                        <th className="px-3.5 py-2.5 text-right">Рельеф</th>
                        <th className="px-3.5 py-2.5 text-right">Пульс</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {splits.map((s, idx) => {
                        const isFastest = idx === fastestSplitIdx;
                        const elev = s.elevation_difference != null ? Math.round(s.elevation_difference) : null;
                        return (
                          <tr
                            key={s.split}
                            className={cn(isFastest && 'bg-emerald-500/10 text-emerald-300')}
                          >
                            <td className="px-3.5 py-2 font-semibold">
                              {s.split}
                              {isFastest && (
                                <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] text-emerald-300">
                                  ⚡ Топ
                                </span>
                              )}
                            </td>
                            <td className="px-3.5 py-2">
                              {formatSpeedOrPace(s.average_speed, sportType)}
                            </td>
                            <td
                              className={cn(
                                'px-3.5 py-2 text-right',
                                elev != null && elev > 0
                                  ? 'text-orange-300'
                                  : elev != null && elev < 0
                                    ? 'text-sky-300'
                                    : 'text-white/50'
                              )}
                            >
                              {elev != null ? `${elev > 0 ? '+' : ''}${elev} м` : '—'}
                            </td>
                            <td className="px-3.5 py-2 text-right text-white/75">
                              {s.average_heartrate ? `${Math.round(s.average_heartrate)}` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Personal RPE & Feeling Notes Editor */}
            <form onSubmit={handleSave} className="space-y-3 rounded-2xl border border-white/10 bg-[#0B0B0D] p-4">
              <div className="flex items-center justify-between">
                <label className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">
                  Оценка тяжести (RPE 1–10)
                </label>
                {rpe != null && (
                  <span className="font-mono text-xs font-semibold text-orange-400">
                    RPE {rpe}/10
                  </span>
                )}
              </div>

              <div className="grid grid-cols-10 gap-1">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      haptic(6);
                      setRpe((prev) => (prev === n ? null : n));
                    }}
                    className={cn(
                      'h-8 rounded-lg font-mono text-xs font-medium transition-colors',
                      rpe === n
                        ? 'bg-orange-500 font-bold text-white'
                        : 'bg-white/[0.06] text-white/65 hover:bg-white/15 hover:text-white'
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">
                  Заметка о самочувствии
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Как прошли ноги, пульс, питание, погода…"
                  className="w-full rounded-xl border border-white/10 bg-[#121214] px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Сохранить заметку</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
