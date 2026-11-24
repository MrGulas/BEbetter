import type { PolarHealthRow, WorkoutRow } from './schema';

export interface AcuteWorkoutSummary {
  id: string;
  date: string;
  label: string;
  type: string;
  distanceKm: number;
  elevationM: number;
  durationMin: number;
  loadScore: number;
}

export interface TrainingLoadMetrics {
  referenceDate: string;
  acute72hWorkouts: AcuteWorkoutSummary[];
  acute72hLoad: number;
  acute7dLoad: number;
  acute7dKm: number;
  acute7dElevM: number;
  acute7dMin: number;
  chronicWeeklyLoad: number;
  chronicWeeklyKm: number;
  chronicWeeklyMin: number;
  acwr: number | null;
  acwrStatus: 'underload' | 'optimal' | 'high' | 'overload' | 'insufficient';
  acwrLabel: string;
  hrvLatest: number | null;
  hrvBase14: number | null;
  hrvDeltaPct: number | null;
  rhrLatest: number | null;
  rhrBase14: number | null;
  rhrDeltaBpm: number | null;
  sleepLatest: number | null;
  sleepHoursLatest: number | null;
  energyScore: number | null;
  soreness: number | null;
  morningNote: string | null;
}

/**
 * Estimates a unified session load score (TSS/TRIMP-like units) across
 * trail running, road running, cycling, hiking, rock climbing, and strength.
 */
export function estimateWorkoutLoad(w: WorkoutRow): number {
  const dur = Math.max(0, Number(w.duration_min) || 0);
  const km = Math.max(0, Number(w.distance_km) || 0);
  const elev = Math.max(0, Number(w.elevation_m) || 0);
  const avgHr = Number(w.avg_hr) || 0;
  const rpe = Number(w.rpe_score) || 0;
  const rawType = `${w.type || ''} ${w.plan_details || ''}`.toLowerCase();

  // Intensity multiplier from HR or RPE
  let intensity = 1.0;
  if (avgHr >= 165) intensity = 1.45;
  else if (avgHr >= 152) intensity = 1.25;
  else if (avgHr >= 138) intensity = 1.05;
  else if (avgHr > 0) intensity = 0.85;
  else if (rpe >= 8) intensity = 1.35;
  else if (rpe >= 6) intensity = 1.1;
  else if (rpe > 0) intensity = 0.85;

  // Sport-specific weighting
  if (/climb|скал|боулдер/.test(rawType)) {
    return Math.round(Math.max(25, dur * 0.85 * intensity));
  }
  if (/strength|сил|weight|crossfit/.test(rawType)) {
    return Math.round(Math.max(20, dur * 0.9 * intensity));
  }
  if (/ride|вел|bike|cycl/.test(rawType)) {
    const base = dur > 0 ? dur * 0.72 : km * 1.9;
    return Math.round((base + elev * 0.03) * intensity);
  }
  // Trail / Run / Hike: vertical gain adds substantial muscular load
  const runBase = dur > 0 ? dur * 0.95 : km * 6.0;
  const vertBonus = elev * 0.055;
  return Math.round(Math.max(10, (runBase + vertBonus) * intensity));
}

export function formatShortWorkoutLabel(w: WorkoutRow): string {
  const title = (w.plan_details || w.type || 'Тренировка').split('•')[0].trim();
  const parts: string[] = [title];
  if (w.distance_km && Number(w.distance_km) > 0) {
    parts.push(`${Number(w.distance_km).toFixed(1).replace(/\.0$/, '')} км`);
  }
  if (w.elevation_m && Number(w.elevation_m) >= 50) {
    parts.push(`+${Math.round(Number(w.elevation_m))} м`);
  }
  if ((!w.distance_km || Number(w.distance_km) <= 0) && w.duration_min && Number(w.duration_min) > 0) {
    parts.push(`${Math.round(Number(w.duration_min))} мин`);
  }
  return parts.join(' ');
}

function addDaysIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

export function computeTrainingLoadMetrics(
  polarRows: PolarHealthRow[],
  workoutRows: WorkoutRow[]
): TrainingLoadMetrics {
  const sortedPolar = [...polarRows].sort((a, b) => b.date.localeCompare(a.date));
  const latestPolar = sortedPolar[0] ?? null;

  const todayIso = new Date().toISOString().slice(0, 10);
  const referenceDate = latestPolar?.date && latestPolar.date > todayIso ? latestPolar.date : todayIso;

  const cutoff72h = addDaysIso(referenceDate, -3);
  const cutoff7d = addDaysIso(referenceDate, -7);
  const cutoff28d = addDaysIso(referenceDate, -28);

  const completed = workoutRows.filter((w) => w.status !== 'planned' && w.date <= referenceDate);

  const last72h = completed
    .filter((w) => w.date >= cutoff72h)
    .map((w) => ({
      id: w.id,
      date: w.date,
      label: formatShortWorkoutLabel(w),
      type: w.type || 'Тренировка',
      distanceKm: Number(w.distance_km) || 0,
      elevationM: Number(w.elevation_m) || 0,
      durationMin: Number(w.duration_min) || 0,
      loadScore: estimateWorkoutLoad(w),
    }))
    .sort((a, b) => b.loadScore - a.loadScore);

  const last7d = completed.filter((w) => w.date > cutoff7d);
  const last28d = completed.filter((w) => w.date > cutoff28d);

  const acute72hLoad = last72h.reduce((s, w) => s + w.loadScore, 0);
  const acute7dLoad = last7d.reduce((s, w) => s + estimateWorkoutLoad(w), 0);
  const acute7dKm = Math.round(last7d.reduce((s, w) => s + (Number(w.distance_km) || 0), 0) * 10) / 10;
  const acute7dElevM = Math.round(last7d.reduce((s, w) => s + (Number(w.elevation_m) || 0), 0));
  const acute7dMin = Math.round(last7d.reduce((s, w) => s + (Number(w.duration_min) || 0), 0));

  const total28dLoad = last28d.reduce((s, w) => s + estimateWorkoutLoad(w), 0);
  const total28dKm = last28d.reduce((s, w) => s + (Number(w.distance_km) || 0), 0);
  const total28dMin = last28d.reduce((s, w) => s + (Number(w.duration_min) || 0), 0);

  const chronicWeeklyLoad = Math.round(total28dLoad / 4);
  const chronicWeeklyKm = Math.round((total28dKm / 4) * 10) / 10;
  const chronicWeeklyMin = Math.round(total28dMin / 4);

  const acwr =
    chronicWeeklyLoad >= 20 ? Math.round((acute7dLoad / chronicWeeklyLoad) * 100) / 100 : null;

  let acwrStatus: TrainingLoadMetrics['acwrStatus'] = 'insufficient';
  let acwrLabel = 'Мало данных за 28 дн.';
  if (acwr !== null) {
    if (acwr < 0.8) {
      acwrStatus = 'underload';
      acwrLabel = 'Разгрузка / недогруз (<0.8)';
    } else if (acwr <= 1.3) {
      acwrStatus = 'optimal';
      acwrLabel = 'Оптимальная прогрессия (0.8–1.3)';
    } else if (acwr <= 1.5) {
      acwrStatus = 'high';
      acwrLabel = 'Повышенная нагрузка (1.3–1.5)';
    } else {
      acwrStatus = 'overload';
      acwrLabel = 'Риск перегрузки (>1.5)';
    }
  }

  // Polar 14-day personal baselines
  const recent14 = sortedPolar.slice(0, 14);
  const avg = (vals: number[]) =>
    vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;

  const hrvBase14 = avg(
    recent14.map((r) => Number(r.hrv)).filter((v) => Number.isFinite(v) && v > 0)
  );
  const rhrBase14 = avg(
    recent14.map((r) => Number(r.resting_hr)).filter((v) => Number.isFinite(v) && v > 0)
  );

  const hrvLatest =
    latestPolar?.hrv != null && Number(latestPolar.hrv) > 0 ? Number(latestPolar.hrv) : null;
  const rhrLatest =
    latestPolar?.resting_hr != null && Number(latestPolar.resting_hr) > 0
      ? Number(latestPolar.resting_hr)
      : null;

  const hrvDeltaPct =
    hrvLatest != null && hrvBase14 && hrvBase14 > 0
      ? Math.round(((hrvLatest - hrvBase14) / hrvBase14) * 100)
      : null;
  const rhrDeltaBpm = rhrLatest != null && rhrBase14 != null ? Math.round(rhrLatest - rhrBase14) : null;

  return {
    referenceDate,
    acute72hWorkouts: last72h,
    acute72hLoad,
    acute7dLoad,
    acute7dKm,
    acute7dElevM,
    acute7dMin,
    chronicWeeklyLoad,
    chronicWeeklyKm,
    chronicWeeklyMin,
    acwr,
    acwrStatus,
    acwrLabel,
    hrvLatest,
    hrvBase14,
    hrvDeltaPct,
    rhrLatest,
    rhrBase14,
    rhrDeltaBpm,
    sleepLatest:
      latestPolar?.sleep_score != null && Number(latestPolar.sleep_score) > 0
        ? Number(latestPolar.sleep_score)
        : null,
    sleepHoursLatest:
      latestPolar?.sleep_hours != null && Number(latestPolar.sleep_hours) > 0
        ? Number(latestPolar.sleep_hours)
        : null,
    energyScore:
      latestPolar?.energy_score != null && Number(latestPolar.energy_score) > 0
        ? Number(latestPolar.energy_score)
        : null,
    soreness:
      latestPolar?.soreness != null && Number(latestPolar.soreness) > 0
        ? Number(latestPolar.soreness)
        : null,
    morningNote: latestPolar?.morning_note?.trim() || null,
  };
}

export function buildAcwrRuleInsights(m: TrainingLoadMetrics): {
  summary: string;
  causes: string[];
  plan: string[];
} {
  const hrvDepressed = m.hrvDeltaPct !== null && m.hrvDeltaPct <= -12;
  const rhrElevated = m.rhrDeltaBpm !== null && m.rhrDeltaBpm >= 3;
  const heavySoreness = m.soreness !== null && m.soreness <= 2;
  const fatigued = hrvDepressed || rhrElevated || m.acwrStatus === 'overload' || heavySoreness;

  const top72 = m.acute72hWorkouts.slice(0, 2).map((w) => w.label);
  const causes: string[] = [];

  // 1. Plain-language 7-day load vs monthly average
  const loadPctOfNormal =
    m.chronicWeeklyLoad >= 20 ? Math.round((m.acute7dLoad / m.chronicWeeklyLoad) * 100) : null;
  const volumeTone =
    loadPctOfNormal === null
      ? 'рабочий объём'
      : loadPctOfNormal < 80
        ? `спокойный объём (~${loadPctOfNormal}% от вашей обычной недели)`
        : loadPctOfNormal <= 125
          ? `привычный рабочий объём (~${loadPctOfNormal}% от вашей обычной недели)`
          : `повышенный объём (~${loadPctOfNormal}% от вашей обычной недели)`;

  if (m.acute7dKm > 0 || m.acute7dMin > 0) {
    const volPart =
      m.acute7dKm > 0
        ? `${m.acute7dKm} км${m.acute7dElevM >= 50 ? ` (+${m.acute7dElevM} м)` : ''}`
        : `${m.acute7dMin} мин`;
    const recentHit =
      top72.length > 0 ? `, но основная нагрузка пришлась на ${top72.join(' и ')}` : '';
    causes.push(`Нагрузка за неделю: ${volPart} — это ${volumeTone}${recentHit}.`);
  } else {
    causes.push('За последние 7 дней тяжёлых тренировок не было — мышцы и связки успели отдохнуть.');
  }

  // 2. Plain-language Polar body response
  if (m.hrvLatest !== null && m.hrvBase14 !== null) {
    const hrvDesc =
      m.hrvDeltaPct !== null && m.hrvDeltaPct <= -12
        ? `HRV просел до ${m.hrvLatest} мс (обычно около ${m.hrvBase14} мс)`
        : m.hrvDeltaPct !== null && m.hrvDeltaPct >= 8
          ? `HRV высокий — ${m.hrvLatest} мс (выше вашей нормы ${m.hrvBase14} мс)`
          : `HRV ${m.hrvLatest} мс — в пределах вашей нормы (${m.hrvBase14} мс)`;

    const rhrDesc =
      m.rhrLatest !== null
        ? m.rhrDeltaBpm !== null && m.rhrDeltaBpm >= 3
          ? `, а ночной пульс покоя чуть повышен (${m.rhrLatest} уд/мин при норме ~${m.rhrBase14})`
          : `, ночной пульс спокойный (${m.rhrLatest} уд/мин)`
        : '';

    const sleepDesc =
      m.sleepLatest !== null ? `, оценка сна ${m.sleepLatest}/100` : '';

    causes.push(`Реакция организма (Polar): ${hrvDesc}${rhrDesc}${sleepDesc}.`);
  }

  if (m.morningNote) {
    causes.push(`Утренняя заметка: «${m.morningNote}».`);
  }

  let summary: string;
  let plan: string[];

  if (fatigued) {
    summary =
      top72.length > 0
        ? `Организм ещё переваривает недавнюю нагрузку (${top72[0]}) — сегодня выгоднее восстановиться, чтобы не уйти в усталость.`
        : 'Нервная система показывает признаки усталости — сегодня лучше сбавить обороты и дать телу восстановиться.';

    plan = [
      'Совет на сегодня: лёгкий восстановительный кросс 30–40 мин на низком пульсе (до 135–140 уд/мин), спокойный велосипед или день отдыха + растяжка.',
      'Если планируете скалолазание — только лёгкая техника и разминочные трассы без предельной нагрузки на пальцы.',
      'Сон и вода: лечь на 45 минут раньше, добавить воду/электролиты; к интенсивным тренировкам вернуться, как только HRV поднимется к норме.',
    ];
  } else if (loadPctOfNormal !== null && loadPctOfNormal < 80) {
    summary =
      'Тело свежее, пульс и HRV в норме, а недельный объём пока спокойный — идеальный день для качественной тренировки.';
    plan = [
      'Совет на сегодня: можно уверенно делать ключевую тренировку — горный трейл с набором, темповый бег (пульс 150–165 уд/мин) или полноценное скалолазание.',
      'На этой неделе можно плавно добрать привычный объём без резких рывков.',
      'После тяжёлой работы заложите 15 минут заминки и 7.5–8.5 ч сна.',
    ];
  } else {
    summary =
      'Хороший баланс между нагрузкой и восстановлением: организм спокойно переваривает текущий объём.';
    plan = [
      'Совет на сегодня: плановый аэробный бег/трейл 50–70 мин на комфортном пульсе (135–148 уд/мин), спокойный велосипед или техническое скалолазание.',
      'Чередуйте тяжёлые горные дни с лёгким бегом или отдыхом, чтобы держать HRV стабильным.',
      'Поддерживайте стабильный сон (7.5–8.5 ч) — это лучший ускоритель восстановления.',
    ];
  }

  return { summary, causes, plan };
}
