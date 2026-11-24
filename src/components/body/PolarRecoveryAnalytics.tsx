'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Flame,
  HeartPulse,
  Loader2,
  Moon,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import type { PolarHealthRow, WorkoutRow } from '@/lib/schema';
import { buildAcwrRuleInsights, computeTrainingLoadMetrics } from '@/lib/sport-load';
import { haptic } from '@/lib/haptics';
import { cn, formatDateDMY } from '@/lib/utils';

type RecoveryMetric = 'hrv' | 'resting_hr' | 'sleep_score';
type WindowMode = 7 | 14 | 30 | 'custom';
export type PolarGuideTopic = 'hrv' | 'rhr' | 'sleep' | 'vo2' | 'recharge' | 'all';

const WEEKDAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'] as const;

const EN_TO_RU_RECHARGE: Record<string, string> = {
  'very good': 'Отлично',
  good: 'Хорошо',
  ok: 'Норма',
  compromised: 'Снижено',
  poor: 'Низко',
  'very poor': 'Очень низко',
};

export function translateRechargeStatus(raw?: string | null): string {
  if (!raw) return '';
  const key = raw.trim().toLowerCase();
  return EN_TO_RU_RECHARGE[key] || raw.trim();
}

export function formatSleepHours(hours?: number | null): string | null {
  if (!hours || hours <= 0) return null;
  const totalMin = Math.round(hours * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}ч ${String(m).padStart(2, '0')}м`;
}

function getWeekdayShortRU(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d);
  return WEEKDAYS_RU[dt.getDay()] ?? '';
}

export interface MetricBaseline {
  mean: number;
  low: number;
  high: number;
  latest: number | null;
  deltaPct: number | null;
  deltaAbs: number | null;
}

export function computePolarBaselines(rows: PolarHealthRow[]): {
  hrv: MetricBaseline | null;
  resting_hr: MetricBaseline | null;
  sleep_score: MetricBaseline | null;
} {
  const sortedDesc = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const recent14 = sortedDesc.slice(0, 14);
  const latest = sortedDesc[0] ?? null;

  const calc = (
    getter: (r: PolarHealthRow) => number | null | undefined,
    minSd: number
  ): MetricBaseline | null => {
    const vals = recent14
      .map((r) => Number(getter(r)))
      .filter((v) => Number.isFinite(v) && v > 0);
    if (vals.length === 0) return null;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance =
      vals.length > 1 ? vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / vals.length : 0;
    const sd = Math.max(minSd, Math.sqrt(variance));
    const latestRaw = latest ? Number(getter(latest)) : NaN;
    const latestVal = Number.isFinite(latestRaw) && latestRaw > 0 ? latestRaw : null;
    const deltaPct =
      latestVal != null && mean > 0 ? Math.round(((latestVal - mean) / mean) * 100) : null;
    const deltaAbs = latestVal != null ? Math.round(latestVal - mean) : null;
    return {
      mean: Math.round(mean),
      low: Math.max(0, Math.round(mean - sd)),
      high: Math.round(mean + sd),
      latest: latestVal,
      deltaPct,
      deltaAbs,
    };
  };

  return {
    hrv: calc((r) => r.hrv, 3),
    resting_hr: calc((r) => r.resting_hr, 2),
    sleep_score: calc((r) => r.sleep_score, 5),
  };
}

interface ReadinessResult {
  score: number;
  tier: 'peak' | 'working' | 'low';
  label: string;
  advice: string;
}

export function computeReadinessScore(rows: PolarHealthRow[]): ReadinessResult | null {
  if (!rows || rows.length === 0) return null;
  const sortedDesc = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const latest = sortedDesc[0];
  if (!latest) return null;

  const recent7 = sortedDesc.slice(0, 7);
  const avg = (vals: number[]) =>
    vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

  const hrvVals = recent7.map((r) => Number(r.hrv)).filter((v) => Number.isFinite(v) && v > 0);
  const rhrVals = recent7
    .map((r) => Number(r.resting_hr))
    .filter((v) => Number.isFinite(v) && v > 0);

  const baselineHrv = avg(hrvVals);
  const baselineRhr = avg(rhrVals);

  let weightedSum = 0;
  let totalWeight = 0;

  if (latest.sleep_score != null && Number(latest.sleep_score) > 0) {
    weightedSum += Math.max(0, Math.min(100, Number(latest.sleep_score))) * 0.45;
    totalWeight += 0.45;
  }
  if (latest.hrv != null && Number(latest.hrv) > 0 && baselineHrv && baselineHrv > 0) {
    const ratio = Number(latest.hrv) / baselineHrv;
    const hrvScore = Math.max(20, Math.min(100, Math.round(82 + (ratio - 1) * 140)));
    weightedSum += hrvScore * 0.35;
    totalWeight += 0.35;
  }
  if (latest.resting_hr != null && Number(latest.resting_hr) > 0 && baselineRhr && baselineRhr > 0) {
    const deltaBpm = Number(latest.resting_hr) - baselineRhr;
    const rhrScore = Math.max(20, Math.min(100, Math.round(84 - deltaBpm * 6)));
    weightedSum += rhrScore * 0.2;
    totalWeight += 0.2;
  }

  if (totalWeight === 0) return null;
  const score = Math.max(10, Math.min(100, Math.round(weightedSum / totalWeight)));

  if (score >= 80) {
    return {
      score,
      tier: 'peak',
      label: 'Пик готовности',
      advice: 'Пик готовности — отлично для темповой / горного трейла',
    };
  }
  if (score >= 60) {
    return {
      score,
      tier: 'working',
      label: 'Рабочая форма',
      advice: 'Рабочая форма — оптимально для базового аэробного объёма',
    };
  }
  return {
    score,
    tier: 'low',
    label: 'Сниженное восстановление',
    advice: 'Сниженное восстановление — лучше лёгкая восстановительная или отдых',
  };
}

export function PolarMetricsGuideModal({
  open,
  focusTopic,
  onClose,
}: {
  open: boolean;
  focusTopic: PolarGuideTopic;
  onClose: () => void;
}) {
  const sectionRefs = useRef<Partial<Record<PolarGuideTopic, HTMLDivElement | null>>>({});

  useEffect(() => {
    if (!open || focusTopic === 'all') return;
    const timer = window.setTimeout(() => {
      sectionRefs.current[focusTopic]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusTopic, open]);

  const sections: Array<{
    id: PolarGuideTopic;
    title: string;
    badge: string;
    color: string;
    body: string;
    bullets: string[];
  }> = [
    {
      id: 'recharge',
      title: 'Восстановление (Nightly Recharge / ANS)',
      badge: '6 уровней · ANS + Сон',
      color: 'text-violet-400',
      body: 'Интегральная оценка Polar, объединяющая два компонента: баланс вегетативной нервной системы (ANS Charge — первые 4 часа сна: пульс, HRV и частота дыхания) и качество сна (Sleep Charge).',
      bullets: [
        'Шкала: Отлично → Хорошо → Норма → Снижено → Низко → Очень низко.',
        'Что делать при статусе «Низко» / «Очень низко»: перенесите интервалы и тяжёлый горный набор; выберите 30–40 мин в Z1–Z2, лёгкую технику скалолазания или день полного отдыха + ранний сон.',
        'При статусе «Хорошо» / «Отлично»: организм готов к развивающим и ключевым тренировкам.',
      ],
    },
    {
      id: 'hrv',
      title: 'HRV (Вариабельность сердечного ритма)',
      badge: 'мс · RMSSD',
      color: 'text-emerald-400',
      body: 'Отражает баланс между симпатической («стресс/нагрузка») и парасимпатической («восстановление») нервной системой. Важна не абсолютная цифра, а отклонение от вашей 14-дневной нормы.',
      bullets: [
        'Выше нормы: отличная адаптация, готовность к тяжёлым тренировкам.',
        '5 главных причин просадки: интенсивный бег / большой набор высоты, поздний или короткий сон, стресс, обезвоживание / алкоголь, начало простуды.',
      ],
    },
    {
      id: 'rhr',
      title: 'Пульс покоя (RHR)',
      badge: 'bpm',
      color: 'text-rose-400',
      body: 'Минимальная частота сердцебиения в покое во время сна. У тренированных спортсменов обычно находится в диапазоне 42–60 уд/мин.',
      bullets: [
        'Рост на +3…+7 bpm выше вашей нормы сигнализирует о недовосстановлении, перетренированности или скрытой инфекции.',
        'Плавное снижение в течение месяцев — прямой маркер роста аэробной выносливости.',
      ],
    },
    {
      id: 'sleep',
      title: 'Оценка сна и фазы',
      badge: '0–100 · часы',
      color: 'text-sky-400',
      body: 'Интегральный индекс длительности, непрерывности и архитектуры сна Polar Sleep Plus Stages.',
      bullets: [
        'Глубокий сон (Deep): физическое восстановление мышц, связок и выработка гормона роста.',
        'REM-сон: когнитивное восстановление, фокус, память и координация движений.',
        'Цель для бегунов и трейлраннеров: 7.5–8.5 часов и оценка 80+.',
      ],
    },
    {
      id: 'vo2',
      title: 'VO2 Max / Running Index и Индекс готовности',
      badge: 'мл/кг/мин · %',
      color: 'text-amber-400',
      body: 'VO2 Max (и Polar Running Index) показывает максимальный объём кислорода, который организм усваивает при нагрузке, а Индекс готовности объединяет сон, HRV и ночной пульс покоя.',
      bullets: [
        'VO2 Max: 45–50 (хорошо), 51–58 (отлично), 59+ (уровень сильного любителя / про).',
        'Готовность 80–100%: ключевые и темповые тренировки · 60–79%: спокойный базовый объём · <60%: лёгкая восстановительная или отдых.',
      ],
    },
  ];

  return (
    <BottomSheet open={open} onClose={onClose} maxWidthClass="sm:max-w-xl">
      <div className="flex max-h-[88dvh] flex-col overflow-hidden bg-[#121214] text-white">
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0E0E10] px-5 py-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-orange-400" />
            <h2 className="text-base font-semibold text-white">Расшифровка показателей</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-5">
          {sections.map((sec) => {
            const highlighted = focusTopic !== 'all' && focusTopic === sec.id;
            return (
              <div
                key={sec.id}
                ref={(el) => {
                  sectionRefs.current[sec.id] = el;
                }}
                className={cn(
                  'rounded-2xl border p-4 transition-colors',
                  highlighted
                    ? 'border-orange-500/50 bg-orange-500/[0.08]'
                    : 'border-white/10 bg-[#0B0B0D]'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className={cn('text-sm font-semibold', sec.color)}>{sec.title}</h3>
                  <span className="rounded-lg bg-white/[0.08] px-2 py-0.5 font-mono text-[10px] text-white/70">
                    {sec.badge}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-white/80">{sec.body}</p>
                <ul className="mt-2 space-y-1 text-xs leading-relaxed text-white/65">
                  {sec.bullets.map((b, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-orange-400">•</span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}

export function PolarRecoveryAnalytics({
  rows,
  workouts,
  onOpenGuide,
}: {
  rows: PolarHealthRow[];
  workouts: WorkoutRow[];
  onOpenGuide: (topic: PolarGuideTopic) => void;
}) {
  const [metric, setMetric] = useState<RecoveryMetric>('hrv');
  const [windowMode, setWindowMode] = useState<WindowMode>(14);
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().slice(0, 10);
  });
  const [customTo, setCustomTo] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // AI Insights modal state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiData, setAiData] = useState<{
    summary: string;
    causes: string[];
    plan: string[];
    source?: string;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const readiness = useMemo(() => computeReadinessScore(rows), [rows]);
  const baselines = useMemo(() => computePolarBaselines(rows), [rows]);
  const loadMetrics = useMemo(() => computeTrainingLoadMetrics(rows, workouts), [rows, workouts]);
  const acwrInsights = useMemo(() => buildAcwrRuleInsights(loadMetrics), [loadMetrics]);

  const workoutsByDate = useMemo(() => {
    const map = new Map<string, WorkoutRow[]>();
    for (const w of workouts) {
      if (w.status === 'planned') continue;
      const list = map.get(w.date) ?? [];
      list.push(w);
      map.set(w.date, list);
    }
    return map;
  }, [workouts]);

  const handleRunAiInsights = async () => {
    haptic(10);
    setAiOpen(true);
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/sport/ai-insights', { method: 'POST' });
      const json = (await res.json()) as {
        ok?: boolean;
        summary?: string;
        causes?: string[];
        plan?: string[];
        source?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.summary) {
        setAiError(json.error || 'Не удалось получить AI-разбор.');
      } else {
        setAiData({
          summary: json.summary,
          causes: json.causes ?? [],
          plan: json.plan ?? [],
          source: json.source,
        });
      }
    } catch {
      setAiError('Ошибка сети при запросе AI-разбора.');
    } finally {
      setAiLoading(false);
    }
  };

  const series = useMemo(() => {
    let fromIso: string;
    let toIso: string;
    if (windowMode === 'custom') {
      fromIso = customFrom || '2000-01-01';
      toIso = customTo || '2999-12-31';
      if (fromIso > toIso) {
        const tmp = fromIso;
        fromIso = toIso;
        toIso = tmp;
      }
    } else {
      const today = new Date();
      toIso = today.toISOString().slice(0, 10);
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - (windowMode - 1));
      fromIso = cutoff.toISOString().slice(0, 10);
    }

    const sortedAsc = [...rows]
      .filter((r) => r.date >= fromIso && r.date <= toIso)
      .sort((a, b) => a.date.localeCompare(b.date));

    const pts = sortedAsc
      .map((r) => {
        const val =
          metric === 'hrv'
            ? Number(r.hrv)
            : metric === 'resting_hr'
              ? Number(r.resting_hr)
              : Number(r.sleep_score);
        return {
          row: r,
          date: r.date,
          value: Number.isFinite(val) && val > 0 ? val : null,
          dayWorkouts: workoutsByDate.get(r.date) ?? [],
        };
      })
      .filter(
        (
          p
        ): p is {
          row: PolarHealthRow;
          date: string;
          value: number;
          dayWorkouts: WorkoutRow[];
        } => p.value !== null
      );

    if (pts.length === 0) {
      return { pts, mean: 0, sd: 0, normLow: 0, normHigh: 0, minY: 0, maxY: 100 };
    }

    const vals = pts.map((p) => p.value);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance =
      vals.length > 1
        ? vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / vals.length
        : 0;
    const sd = Math.max(metric === 'sleep_score' ? 5 : 2.5, Math.sqrt(variance));
    const normLow = Math.max(0, Math.round((mean - sd) * 10) / 10);
    const normHigh = Math.round((mean + sd) * 10) / 10;

    const rawMin = Math.min(...vals, normLow);
    const rawMax = Math.max(...vals, normHigh);
    const pad = Math.max(3, (rawMax - rawMin) * 0.18);

    return {
      pts,
      mean: Math.round(mean * 10) / 10,
      sd: Math.round(sd * 10) / 10,
      normLow,
      normHigh,
      minY: Math.max(0, Math.floor(rawMin - pad)),
      maxY: Math.ceil(rawMax + pad),
    };
  }, [customFrom, customTo, metric, rows, windowMode, workoutsByDate]);

  const metricMeta: Record<
    RecoveryMetric,
    { label: string; unit: string; lowerIsBetter: boolean; stroke: string }
  > = {
    hrv: { label: 'HRV', unit: 'мс', lowerIsBetter: false, stroke: '#10B981' },
    resting_hr: { label: 'Пульс покоя', unit: 'bpm', lowerIsBetter: true, stroke: '#F43F5E' },
    sleep_score: { label: 'Оценка сна', unit: '', lowerIsBetter: false, stroke: '#38BDF8' },
  };
  const meta = metricMeta[metric];

  // Compact 205px Oura/Apple Health-style Bar Chart Geometry
  const W = 780;
  const H = 205;
  const padL = 36;
  const padR = 14;
  const padT = 22;
  const padB = 42;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const spanY = Math.max(1, series.maxY - series.minY);

  const slotW = series.pts.length > 0 ? innerW / series.pts.length : innerW;
  const barW = Math.max(8, Math.min(30, slotW * 0.62));
  const getBarCenterX = (idx: number) => padL + slotW * idx + slotW / 2;
  const getY = (val: number) => padT + innerH - ((val - series.minY) / spanY) * innerH;

  const yTicks = [
    series.minY,
    Math.round(series.minY + spanY * 0.5),
    series.maxY,
  ];

  const bandTopY = getY(Math.min(series.maxY, series.normHigh));
  const bandBotY = getY(Math.max(series.minY, series.normLow));

  const getPointColor = (val: number): string => {
    if (meta.lowerIsBetter) {
      if (val <= series.normHigh) return '#10B981';
      if (val <= series.normHigh + series.sd * 0.65) return '#F59E0B';
      return '#F43F5E';
    }
    if (val >= series.normLow) return '#10B981';
    if (val >= series.normLow - series.sd * 0.65) return '#F59E0B';
    return '#F43F5E';
  };

  const selectedIdx =
    hoverIdx !== null
      ? hoverIdx
      : pinnedIdx !== null && series.pts[pinnedIdx]
        ? pinnedIdx
        : series.pts.length > 0
          ? series.pts.length - 1
          : null;

  const activePoint = selectedIdx !== null ? series.pts[selectedIdx] ?? null : null;

  const focusedReadout = useMemo(() => {
    if (!activePoint) return null;
    const low = Math.round(series.normLow);
    const high = Math.round(series.normHigh);
    const val = activePoint.value;

    if (metric === 'hrv') {
      const assess =
        val < series.normLow
          ? `ниже вашей нормы ${low}–${high} мс`
          : val > series.normHigh
            ? `выше вашей нормы ${low}–${high} мс — отлично`
            : `в вашей норме ${low}–${high} мс`;
      return {
        label: `HRV: ${val} мс`,
        detail: `(${assess})`,
        color: val < series.normLow ? 'text-amber-400' : 'text-emerald-400',
      };
    }

    if (metric === 'resting_hr') {
      const assess =
        val > series.normHigh
          ? `норма ${low}–${high} уд/мин — чуть повышен`
          : `в норме ${low}–${high} уд/мин`;
      return {
        label: `Ночной пульс покоя: ${val} уд/мин`,
        detail: `(${assess})`,
        color: val > series.normHigh ? 'text-rose-400' : 'text-emerald-400',
      };
    }

    const durStr = formatSleepHours(activePoint.row.sleep_hours);
    const detail = durStr
      ? `(длительность: ${durStr} • норма ${low}–${high})`
      : `(норма ${low}–${high})`;
    return {
      label: `Оценка сна: ${val} / 100`,
      detail,
      color: val < series.normLow ? 'text-amber-400' : 'text-sky-400',
    };
  }, [activePoint, metric, series.normHigh, series.normLow]);

  return (
    <div className="mt-4 space-y-4">
      {/* 1. Readiness Score + Smart Causes Analysis + AI Review CTA */}
      {readiness && (
        <div
          className={cn(
            'space-y-3 rounded-2xl border p-4',
            readiness.tier === 'peak'
              ? 'border-emerald-500/30 bg-emerald-500/[0.06]'
              : readiness.tier === 'working'
                ? 'border-amber-500/30 bg-amber-500/[0.06]'
                : 'border-rose-500/30 bg-rose-500/[0.06]'
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
                <svg viewBox="0 0 48 48" className="h-14 w-14 -rotate-90">
                  <circle
                    cx="24"
                    cy="24"
                    r="20"
                    fill="none"
                    stroke="currentColor"
                    className="text-white/10"
                    strokeWidth="4"
                  />
                  <circle
                    cx="24"
                    cy="24"
                    r="20"
                    fill="none"
                    stroke={
                      readiness.tier === 'peak'
                        ? '#10B981'
                        : readiness.tier === 'working'
                          ? '#F59E0B'
                          : '#F43F5E'
                    }
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={`${(readiness.score / 100) * 125.6} 125.6`}
                  />
                </svg>
                <span className="absolute font-mono text-sm font-bold text-ink tabular-nums">
                  {readiness.score}%
                </span>
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className={cn(
                      'h-4 w-4',
                      readiness.tier === 'peak'
                        ? 'text-emerald-400'
                        : readiness.tier === 'working'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                    )}
                  />
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    Индекс готовности дня
                  </span>
                </div>
                <p className="mt-0.5 text-sm font-semibold text-ink">{readiness.advice}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRunAiInsights()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI-разбор и советы</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic(6);
                  onOpenGuide('all');
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-secondary hover:text-ink"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Расшифровка</span>
              </button>
            </div>
          </div>

          {/* Plain-Language Daily State & Possible Causes */}
          <div className="space-y-1.5 border-t border-white/10 pt-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              Анализ состояния и возможные причины
            </div>
            <p className="text-xs font-medium leading-relaxed text-ink">{acwrInsights.summary}</p>
            {acwrInsights.causes.slice(0, 3).map((line, idx) => (
              <p key={idx} className="text-xs leading-relaxed text-secondary">
                • {line}
              </p>
            ))}
            {acwrInsights.plan[0] && (
              <p className="pt-0.5 text-xs leading-relaxed text-emerald-400">
                → {acwrInsights.plan[0]}
              </p>
            )}
          </div>
        </div>
      )}

      {/* 2. Compact Bar Chart (Oura / Apple Health style) with Focused Tab Readout */}
      <div className="rounded-2xl border border-hairline bg-canvas p-3.5 sm:p-4">
        <div className="mb-2.5 flex flex-col gap-2">
          <div className="-mx-3.5 flex items-center gap-2 overflow-x-auto px-3.5 no-scrollbar sm:mx-0 sm:px-0">
            <div className="inline-flex shrink-0 rounded-xl bg-surface p-0.5 ring-1 ring-hairline">
              {(
                [
                  { id: 'hrv', label: '⚡ HRV (восстановление)' },
                  { id: 'resting_hr', label: '❤️ Пульс покоя (ночь)' },
                  { id: 'sleep_score', label: '🌙 Сон (оценка и часы)' },
                ] as const
              ).map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    haptic(6);
                    setMetric(id);
                    setPinnedIdx(null);
                    setHoverIdx(null);
                  }}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                    metric === id
                      ? 'bg-accent text-accent-fg shadow-gallery'
                      : 'text-secondary hover:text-ink'
                  )}
                >
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-surface p-0.5 font-mono text-[11px] ring-1 ring-hairline">
              {(
                [
                  { id: 7, label: '7д' },
                  { id: 14, label: '14д' },
                  { id: 30, label: '30д' },
                  { id: 'custom', label: '📅 Период' },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  onClick={() => {
                    haptic(6);
                    setWindowMode(opt.id);
                    setPinnedIdx(null);
                    setHoverIdx(null);
                  }}
                  className={cn(
                    'rounded-lg px-2.5 py-1 whitespace-nowrap transition-colors',
                    windowMode === opt.id ? 'bg-ink text-canvas' : 'text-secondary hover:text-ink'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {series.pts.length > 0 && (
                <span className="font-mono text-[10px] text-muted tabular-nums">
                  Среднее: <strong className="text-ink">{Math.round(series.mean)}</strong> {meta.unit}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#FC4C02]/15 px-2 py-0.5 font-mono text-[10px] font-medium text-[#FC4C02]">
                <span className="h-2 w-2 rounded-full bg-[#FC4C02]" />
                Strava
              </span>
            </div>
          </div>

          {windowMode === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-surface/70 px-3 py-2 font-mono text-[11px]">
              <span className="text-muted">От</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => {
                  setCustomFrom(e.target.value);
                  setPinnedIdx(null);
                }}
                className="rounded-lg bg-canvas px-2 py-1 text-xs text-ink focus:outline-none"
              />
              <span className="text-muted">До</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => {
                  setCustomTo(e.target.value);
                  setPinnedIdx(null);
                }}
                className="rounded-lg bg-canvas px-2 py-1 text-xs text-ink focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Fixed-Height Single-Row Focused Metric Readout Bar (zero layout shift) */}
        <div className="mb-2 flex h-8 items-center justify-between gap-2 overflow-hidden rounded-xl border border-hairline bg-surface/90 px-3 text-xs tabular-nums">
          {activePoint && focusedReadout ? (
            <>
              <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
                <span className="shrink-0 font-mono text-[11px] font-semibold text-ink">
                  {getWeekdayShortRU(activePoint.date)}, {formatDateDMY(activePoint.date)}
                </span>
                <span className="text-muted">•</span>
                <span className={cn('shrink-0 font-semibold', focusedReadout.color)}>
                  {focusedReadout.label}
                </span>
                <span className="truncate font-mono text-[11px] text-secondary">
                  {focusedReadout.detail}
                </span>
              </div>

              {activePoint.dayWorkouts.length > 0 && (
                <span className="inline-flex max-w-[210px] shrink-0 items-center gap-1 truncate rounded-md bg-[#FC4C02]/15 px-2 py-0.5 font-sans text-[10.5px] font-medium text-[#FC4C02]">
                  <Flame className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {(
                      activePoint.dayWorkouts[0].plan_details ||
                      activePoint.dayWorkouts[0].type ||
                      'Тренировка'
                    )
                      .split('•')[0]
                      .trim()}
                    {activePoint.dayWorkouts[0].distance_km
                      ? ` · ${activePoint.dayWorkouts[0].distance_km} км`
                      : ''}
                  </span>
                </span>
              )}
            </>
          ) : (
            <span className="font-mono text-[11px] text-muted">Нажмите на столбец для деталей</span>
          )}
        </div>

        {series.pts.length < 2 ? (
          <div className="flex h-[205px] flex-col items-center justify-center gap-1.5 text-center">
            <TrendingUp className="h-7 w-7 text-muted/40" />
            <p className="text-xs text-muted">
              Недостаточно данных за выбранный период для графика {meta.label}. Синхронизируйте Polar или выберите другой диапазон.
            </p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto no-scrollbar">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className={cn(
                'h-[205px] w-full select-none overflow-visible',
                series.pts.length <= 7 ? 'min-w-[320px]' : 'min-w-[520px]'
              )}
              onMouseLeave={() => setHoverIdx(null)}
            >
              {/* Baseline ± 1 SD Corridor Band */}
              <rect
                x={padL}
                y={bandTopY}
                width={innerW}
                height={Math.max(6, bandBotY - bandTopY)}
                fill="rgba(16, 185, 129, 0.08)"
                rx="4"
              />
              <line
                x1={padL}
                x2={W - padR}
                y1={bandTopY}
                y2={bandTopY}
                stroke="rgba(16, 185, 129, 0.28)"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
              <line
                x1={padL}
                x2={W - padR}
                y1={bandBotY}
                y2={bandBotY}
                stroke="rgba(16, 185, 129, 0.28)"
                strokeDasharray="4 4"
                strokeWidth="1"
              />

              {/* Horizontal Gridlines & Y-Axis Ticks */}
              {yTicks.map((tick, idx) => {
                const y = getY(tick);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      x2={W - padR}
                      y1={y}
                      y2={y}
                      stroke="rgba(255,255,255,0.07)"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#A1A1AA"
                      className="font-mono text-[10px]"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Bars + Value Labels + Strava Indicator + High-Contrast X-Axis Dates */}
              {series.pts.map((pt, i) => {
                const cx = getBarCenterX(i);
                const topY = getY(pt.value);
                const baseY = padT + innerH;
                const barH = Math.max(6, baseY - topY);
                const barColor = getPointColor(pt.value);
                const hasWorkout = pt.dayWorkouts.length > 0;
                const isSelected = selectedIdx === i;
                const showDate =
                  series.pts.length <= 16
                    ? true
                    : i === 0 || i === series.pts.length - 1 || i % 2 === 0;
                const showValue = series.pts.length <= 16 || isSelected;
                const wd = getWeekdayShortRU(pt.date);
                const shortDate = `${pt.date.slice(8, 10)}.${pt.date.slice(5, 7)}`;

                return (
                  <g
                    key={pt.date}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverIdx(i)}
                    onClick={() => {
                      haptic(6);
                      setPinnedIdx(i);
                    }}
                  >
                    {/* Invisible hit column */}
                    <rect
                      x={cx - slotW / 2}
                      y={padT - 12}
                      width={slotW}
                      height={innerH + padB + 10}
                      fill="transparent"
                    />

                    {/* Vertical Bar with Rounded Top */}
                    <rect
                      x={cx - barW / 2}
                      y={topY}
                      width={barW}
                      height={barH}
                      rx="5"
                      ry="5"
                      fill={barColor}
                      fillOpacity={isSelected ? 1 : 0.72}
                      stroke={isSelected ? '#FFFFFF' : 'none'}
                      strokeWidth={isSelected ? 1.5 : 0}
                    />

                    {/* Value Label Above Bar */}
                    {showValue && (
                      <text
                        x={cx}
                        y={Math.max(11, topY - 5)}
                        textAnchor="middle"
                        fill={isSelected ? '#FFFFFF' : '#D4D4D8'}
                        fontWeight={isSelected ? 700 : 500}
                        className="font-mono text-[9.5px]"
                      >
                        {pt.value}
                      </text>
                    )}

                    {/* Compact Strava Workout Dot Below Bar */}
                    {hasWorkout && (
                      <circle cx={cx} cy={baseY + 7} r="3" fill="#FC4C02" />
                    )}

                    {showDate && (
                      <g>
                        <text
                          x={cx}
                          y={H - 16}
                          textAnchor="middle"
                          fill={isSelected ? '#FFFFFF' : '#A1A1AA'}
                          fontWeight={isSelected ? 700 : 500}
                          className="font-mono text-[9px]"
                        >
                          {wd}
                        </text>
                        <text
                          x={cx}
                          y={H - 4}
                          textAnchor="middle"
                          fill={isSelected ? '#FFFFFF' : '#A1A1AA'}
                          fontWeight={isSelected ? 700 : 400}
                          className="font-mono text-[9px]"
                        >
                          {shortDate}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* AI-Разбор Modal */}
      <BottomSheet open={aiOpen} onClose={() => setAiOpen(false)} maxWidthClass="sm:max-w-xl">
        <div className="flex max-h-[88dvh] flex-col overflow-hidden bg-[#121214] text-white">
          <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0E0E10] px-5 py-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-orange-400" />
              <h2 className="text-base font-semibold text-white">AI-разбор восстановления и нагрузки</h2>
            </div>
            <button
              type="button"
              onClick={() => setAiOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
            {aiLoading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12">
                <Loader2 className="h-7 w-7 animate-spin text-orange-400" />
                <p className="text-xs text-white/65">
                  Анализирую Polar Health (HRV, сон, пульс) и тренировки Strava за 14 дней…
                </p>
              </div>
            ) : aiError ? (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
                {aiError}
              </div>
            ) : aiData ? (
              <>
                <div className="rounded-2xl border border-orange-500/30 bg-orange-500/[0.08] p-4">
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-orange-300">
                    Главный вывод
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-white">{aiData.summary}</p>
                </div>

                {aiData.causes.length > 0 && (
                  <div className="space-y-2 rounded-2xl border border-white/10 bg-[#0B0B0D] p-4">
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
                      Причины текущей динамики
                    </div>
                    <ul className="space-y-1.5 text-xs leading-relaxed text-white/85">
                      {aiData.causes.map((c, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-orange-400">•</span>
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiData.plan.length > 0 && (
                  <div className="space-y-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4">
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-300">
                      Рекомендации на ближайшие дни
                    </div>
                    <ul className="space-y-1.5 text-xs leading-relaxed text-white/90">
                      {aiData.plan.map((p, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-emerald-400">✓</span>
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
