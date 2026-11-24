import { NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';
import { OWNER_USER_ID, type PolarHealthRow, type WorkoutRow } from '@/lib/schema';
import { buildAcwrRuleInsights, computeTrainingLoadMetrics } from '@/lib/sport-load';

interface AiSportInsights {
  summary: string;
  causes: string[];
  plan: string[];
}

export async function POST() {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  const cutoff28 = new Date();
  cutoff28.setDate(cutoff28.getDate() - 28);
  const cutoff28Iso = cutoff28.toISOString().slice(0, 10);

  const [polarRes, workoutsRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM polar_health WHERE user_id = ? AND date >= ? ORDER BY date DESC`)
      .bind(OWNER_USER_ID, cutoff28Iso)
      .all<PolarHealthRow>(),
    db
      .prepare(
        `SELECT * FROM workouts WHERE user_id = ? AND date >= ? AND status != 'planned' ORDER BY date DESC`
      )
      .bind(OWNER_USER_ID, cutoff28Iso)
      .all<WorkoutRow>(),
  ]);

  const polarRows = polarRes.results ?? [];
  const workoutRows = workoutsRes.results ?? [];

  const metrics = computeTrainingLoadMetrics(polarRows, workoutRows);
  const fallback = buildAcwrRuleInsights(metrics);

  const metricsMeta = {
    acwr: metrics.acwr,
    acwrStatus: metrics.acwrStatus,
    acwrLabel: metrics.acwrLabel,
    acute72hLoad: metrics.acute72hLoad,
    acute7dLoad: metrics.acute7dLoad,
    chronicWeeklyLoad: metrics.chronicWeeklyLoad,
    acute72hWorkouts: metrics.acute72hWorkouts.slice(0, 3),
  };

  const geminiKey = (getServerEnv('GEMINI_API_KEY') || '').trim();
  if (!geminiKey) {
    return NextResponse.json({ ok: true, source: 'rules', metrics: metricsMeta, ...fallback });
  }

  try {
    const prompt = `Ты — опытный, но понятный спортивный тренер (стиль Oura / Apple Health).
Спортсмен занимается трейлраннингом (горный бег), скалолазанием и велоспортом.
ВАЖНО: пиши простым человеческим языком на русском, БЕЗ спортивных аббревиатур вроде ACWR, TRIMP, TSS и без терминов «хроническая база». Сравнивай текущую неделю с обычной неделей за месяц.

Данные для анализа:
1. Недавние тренировки (48–72 часа): ${JSON.stringify(metrics.acute72hWorkouts)}
2. Объём за 7 дней: ${metrics.acute7dKm} км, +${metrics.acute7dElevM} м, ${metrics.acute7dMin} мин (обычная неделя за месяц: ${metrics.chronicWeeklyKm} км, ${metrics.chronicWeeklyMin} мин)
3. Ответ организма (Polar + утренний чек-ин):
- HRV: ${metrics.hrvLatest ?? 'н/д'} мс (обычно около ${metrics.hrvBase14 ?? 'н/д'} мс)
- Ночной пульс покоя: ${metrics.rhrLatest ?? 'н/д'} уд/мин (обычно около ${metrics.rhrBase14 ?? 'н/д'} уд/мин)
- Сон: ${metrics.sleepLatest ?? 'н/д'}/100 (${metrics.sleepHoursLatest ?? 'н/д'} ч)
- Самочувствие: энергия ${metrics.energyScore ?? 'н/д'}/5, свежесть мышц ${metrics.soreness ?? 'н/д'}/5, заметка: ${metrics.morningNote ?? 'нет'}

Верни СТРОГО валидный JSON без markdown-обёрток:
{
  "summary": "2 понятных предложения о текущем самочувствии, нагрузке и восстановлении",
  "causes": ["Нагрузка за неделю: ...", "Реакция организма (Polar): ...", "Дополнительный фактор при наличии"],
  "plan": ["Совет на сегодня: конкретная тренировка и целевой пульс", "Рекомендация по сну и восстановлению", "Ориентир на ближайшие 2–3 дня"]
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        geminiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.35,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!res.ok) {
      return NextResponse.json({ ok: true, source: 'rules', metrics: metricsMeta, ...fallback });
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Partial<AiSportInsights>;

    if (parsed.summary && Array.isArray(parsed.causes) && Array.isArray(parsed.plan)) {
      return NextResponse.json({
        ok: true,
        source: 'gemini',
        metrics: metricsMeta,
        summary: parsed.summary,
        causes: parsed.causes.slice(0, 4),
        plan: parsed.plan.slice(0, 4),
      });
    }
  } catch {
    // Fall back cleanly to ACWR rule-based analysis
  }

  return NextResponse.json({ ok: true, source: 'rules', metrics: metricsMeta, ...fallback });
}
