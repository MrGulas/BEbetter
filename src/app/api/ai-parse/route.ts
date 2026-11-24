import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';

export interface ParsedAiTimeLog {
  date: string;
  project: string;
  start_iso: string | null;
  end_iso: string | null;
  duration_min: number;
  notes: string;
}

export interface ParsedAiDailyLog {
  date: string;
  start_time: string | null;
  end_time: string | null;
  category: string;
  summary: string;
  mood: number | null;
}

export interface ParsedAiWorkout {
  date: string;
  type: string;
  plan_details: string;
  status: string;
  rpe_score: number | null;
  feeling_notes: string | null;
}

export interface ParsedAiInbox {
  text: string;
  type: 'note' | 'idea' | 'link' | 'task';
}

export interface AiParseResult {
  time_logs: ParsedAiTimeLog[];
  daily_log: ParsedAiDailyLog[];
  workouts: ParsedAiWorkout[];
  inbox: ParsedAiInbox[];
  summary_note?: string;
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary_note: {
      type: 'STRING',
      description: 'Short 1-sentence confirmation in Russian summarizing what was extracted.',
    },
    time_logs: {
      type: 'ARRAY',
      description: 'Focused work/project time blocks mentioned by the user.',
      items: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING', description: 'YYYY-MM-DD' },
          project: { type: 'STRING', description: 'Short project name (e.g. Landing, BEbetter, Work)' },
          start_iso: { type: 'STRING', nullable: true, description: 'ISO timestamp or null' },
          end_iso: { type: 'STRING', nullable: true, description: 'ISO timestamp or null' },
          duration_min: { type: 'INTEGER', description: 'Duration in minutes' },
          notes: { type: 'STRING', description: 'What was worked on' },
        },
        required: ['date', 'project', 'duration_min', 'notes'],
      },
    },
    daily_log: {
      type: 'ARRAY',
      description: 'Chronological timeline blocks of activities during the day (work, sport, rest, study, etc.).',
      items: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING', description: 'YYYY-MM-DD' },
          start_time: { type: 'STRING', nullable: true, description: 'HH:MM 24h format' },
          end_time: { type: 'STRING', nullable: true, description: 'HH:MM 24h format' },
          category: { type: 'STRING', description: 'Work, Sport, Focus, Life, Health, Learning' },
          summary: { type: 'STRING', description: 'Concise description of the block' },
          mood: { type: 'INTEGER', nullable: true, description: '1-5 mood if implied, else null' },
        },
        required: ['date', 'category', 'summary'],
      },
    },
    workouts: {
      type: 'ARRAY',
      description: 'Any physical training, sport, climbing, bouldering, running, gym, or yoga sessions.',
      items: {
        type: 'OBJECT',
        properties: {
          date: { type: 'STRING', description: 'YYYY-MM-DD' },
          type: { type: 'STRING', description: 'Workout type (e.g. Bouldering, Run, Strength)' },
          plan_details: { type: 'STRING', description: 'Duration and details (e.g. 90 min bouldering)' },
          status: { type: 'STRING', description: 'completed or planned' },
          rpe_score: { type: 'INTEGER', nullable: true, description: '1-10 if mentioned, else null' },
          feeling_notes: { type: 'STRING', nullable: true },
        },
        required: ['date', 'type', 'plan_details', 'status'],
      },
    },
    inbox: {
      type: 'ARRAY',
      description: 'Reminders, todos, ideas, links, or things not to forget (e.g. renew domain).',
      items: {
        type: 'OBJECT',
        properties: {
          text: { type: 'STRING', description: 'Clean actionable reminder or note text' },
          type: { type: 'STRING', description: 'One of: task, note, idea, link' },
        },
        required: ['text', 'type'],
      },
    },
  },
  required: ['time_logs', 'daily_log', 'workouts', 'inbox'],
};

function sanitizeResult(raw: unknown, fallbackDate: string): AiParseResult {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const safeArr = <T,>(val: unknown): T[] => (Array.isArray(val) ? (val as T[]) : []);

  const time_logs: ParsedAiTimeLog[] = safeArr<Record<string, unknown>>(obj.time_logs)
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({
      date: typeof x.date === 'string' && x.date ? x.date : fallbackDate,
      project: typeof x.project === 'string' && x.project.trim() ? x.project.trim() : 'Focus',
      start_iso: typeof x.start_iso === 'string' && x.start_iso ? x.start_iso : null,
      end_iso: typeof x.end_iso === 'string' && x.end_iso ? x.end_iso : null,
      duration_min: Math.max(1, Math.round(Number(x.duration_min) || 30)),
      notes: typeof x.notes === 'string' ? x.notes.trim() : '',
    }));

  const daily_log: ParsedAiDailyLog[] = safeArr<Record<string, unknown>>(obj.daily_log)
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({
      date: typeof x.date === 'string' && x.date ? x.date : fallbackDate,
      start_time: typeof x.start_time === 'string' && x.start_time ? x.start_time : null,
      end_time: typeof x.end_time === 'string' && x.end_time ? x.end_time : null,
      category: typeof x.category === 'string' && x.category.trim() ? x.category.trim() : 'Focus',
      summary: typeof x.summary === 'string' ? x.summary.trim() : '',
      mood: x.mood != null && Number.isFinite(Number(x.mood)) ? Math.min(5, Math.max(1, Math.round(Number(x.mood)))) : null,
    }))
    .filter((x) => x.summary.length > 0);

  const workouts: ParsedAiWorkout[] = safeArr<Record<string, unknown>>(obj.workouts)
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({
      date: typeof x.date === 'string' && x.date ? x.date : fallbackDate,
      type: typeof x.type === 'string' && x.type.trim() ? x.type.trim() : 'Workout',
      plan_details: typeof x.plan_details === 'string' ? x.plan_details.trim() : '',
      status: typeof x.status === 'string' && x.status ? x.status : 'completed',
      rpe_score: x.rpe_score != null && Number.isFinite(Number(x.rpe_score)) ? Math.min(10, Math.max(1, Math.round(Number(x.rpe_score)))) : null,
      feeling_notes: typeof x.feeling_notes === 'string' && x.feeling_notes ? x.feeling_notes.trim() : null,
    }));

  const allowedInboxTypes = new Set(['note', 'idea', 'link', 'task']);
  const inbox: ParsedAiInbox[] = safeArr<Record<string, unknown>>(obj.inbox)
    .filter((x) => x && typeof x === 'object')
    .map((x) => {
      const rawType = typeof x.type === 'string' ? x.type.toLowerCase() : 'note';
      return {
        text: typeof x.text === 'string' ? x.text.trim() : '',
        type: (allowedInboxTypes.has(rawType) ? rawType : 'note') as ParsedAiInbox['type'],
      };
    })
    .filter((x) => x.text.length > 0);

  return {
    summary_note: typeof obj.summary_note === 'string' ? obj.summary_note : undefined,
    time_logs,
    daily_log,
    workouts,
    inbox,
  };
}

export async function POST(request: NextRequest) {
  const apiKey = getServerEnv('GEMINI_API_KEY');
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Не задан GEMINI_API_KEY в переменных Cloudflare' },
      { status: 500 }
    );
  }

  let body: { text?: string; date?: string; timezoneOffset?: string };
  try {
    body = (await request.json()) as { text?: string; date?: string; timezoneOffset?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const text = (body.text ?? '').trim();
  if (!text) {
    return NextResponse.json({ error: 'Введите текст для AI-разбора.' }, { status: 400 });
  }

  const date = body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
    ? body.date
    : new Date().toISOString().slice(0, 10);

  const systemPrompt = [
    `Ты персональный AI-ассистент системы BEbetter. Разбери свободный текст пользователя о его дне на структурированные записи для базы данных SQLite/D1.`,
    `Текущая дата по умолчанию: ${date}. Язык ответов (summary, notes, text): язык исходного текста пользователя (обычно русский).`,
    `Правила извлечения:`,
    `1. Рабочие и фокусные блоки с указанием времени/длительности добавляй И в time_logs (с точным duration_min, project, start_iso, end_iso), И в daily_log (с start_time, end_time в формате HH:MM).`,
    `2. Спортивные активности (боулдеринг, бег, зал, йога и т.д.) добавляй в workouts (status: "completed" если уже сделал, "planned" если в планах) И в daily_log (category: "Sport"). Если после предыдущего блока сказано "потом 1.5 часа", рассчитай примерные start_time и end_time последовательно.`,
    `3. Напоминания, задачи "надо не забыть...", идеи и мысли добавляй в inbox (type: "task" для напоминаний/дел, "idea" для идей, "note" для заметок).`,
    `4. Если точное время не указано, ставь null для start_time/end_time/start_iso/end_iso, но всегда указывай duration_min для time_logs.`,
  ].join('\n');

  try {
    const candidateModels = [
      'gemini-2.5-flash',
      'gemini-flash-latest',
      'gemini-2.5-flash-lite',
      'gemini-3.8-flash',
    ];
    let usedModel = candidateModels[0];
    let geminiRes: Response | null = null;
    let lastStatus = 502;
    let hadTransientOverload = false;
    let lastErrText = '';

    const requestPayload = JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text }],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    });

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const retryDelaysMs = [800, 1600];

    outer: for (const model of candidateModels) {
      usedModel = model;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

      for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: requestPayload,
            signal: AbortSignal.timeout(14000),
          });

          if (res.ok) {
            geminiRes = res;
            break outer;
          }

          lastStatus = res.status;
          lastErrText = await res.text().catch(() => '');
          geminiRes = res;

          // Hard auth/bad-request errors should not retry
          if (res.status === 400 || res.status === 401 || res.status === 403) {
            break outer;
          }

          // Model not found -> move to next fallback model immediately
          if (res.status === 404) {
            break;
          }

          // Transient overload (503) or rate limit (429): retry with 800ms -> 1600ms backoff
          if (res.status === 503 || res.status === 429) {
            hadTransientOverload = true;
            if (attempt < retryDelaysMs.length) {
              await sleep(retryDelaysMs[attempt]);
              continue;
            }
          }
          break;
        } catch (fetchErr) {
          lastStatus = 503;
          lastErrText = String(fetchErr);
          if (attempt < retryDelaysMs.length) {
            await sleep(retryDelaysMs[attempt]);
            continue;
          }
          break;
        }
      }
    }

    if (!geminiRes || !geminiRes.ok) {
      const status = geminiRes?.status ?? lastStatus;
      console.error('[api/ai-parse] Gemini API error:', status, lastErrText.slice(0, 400));

      let userMessage = `Ошибка Gemini API (HTTP ${status}). Попробуйте ещё раз.`;
      if (status === 400 || status === 401 || status === 403) {
        userMessage = 'Неверный или заблокированный GEMINI_API_KEY';
      } else if (status === 503 || status === 429 || hadTransientOverload) {
        userMessage = 'Серверы Gemini временно перегружены — попробуйте через 10 секунд';
      }

      return NextResponse.json(
        {
          error: userMessage,
          status,
          details: lastErrText.slice(0, 300),
        },
        { status: status === 401 || status === 403 ? status : 502 }
      );
    }

    const geminiJson = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const rawText = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return NextResponse.json(
        { error: 'Gemini вернул пустой ответ. Попробуйте переформулировать текст.' },
        { status: 502 }
      );
    }

    const parsedJson = JSON.parse(rawText) as unknown;
    const sanitized = sanitizeResult(parsedJson, date);

    return NextResponse.json({
      ok: true,
      model: usedModel,
      parsed: sanitized,
    });
  } catch (err) {
    console.error('[api/ai-parse] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Не удалось разобрать текст через Gemini.', details: String(err) },
      { status: 500 }
    );
  }
}
