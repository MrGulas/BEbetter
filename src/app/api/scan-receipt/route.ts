import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';

export interface ScannedReceiptResult {
  merchant: string;
  amount: number;
  currency: string;
  category: string;
  date: string | null;
}

const RECEIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    merchant: {
      type: 'STRING',
      description: 'Store, restaurant, hut, or transport provider name on the receipt.',
    },
    amount: {
      type: 'NUMBER',
      description: 'Final total amount paid on the receipt (numeric, e.g. 485.5).',
    },
    currency: {
      type: 'STRING',
      description: '3-letter ISO currency code: CZK, EUR, USD, PLN, CHF, etc. Default CZK if Kč.',
    },
    category: {
      type: 'STRING',
      description: 'One of: Food, Transport, Lodging, Gear, Tickets, Groceries, Other',
    },
    date: {
      type: 'STRING',
      nullable: true,
      description: 'Receipt date in YYYY-MM-DD format if clearly visible, else null.',
    },
  },
  required: ['merchant', 'amount', 'currency', 'category'],
};

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function POST(request: NextRequest) {
  const apiKey = getServerEnv('GEMINI_API_KEY');
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GEMINI_API_KEY is not configured on the server.' },
      { status: 500 }
    );
  }

  let base64Data = '';
  let mimeType = 'image/jpeg';

  const contentType = request.headers.get('content-type') || '';
  try {
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!file || !(file instanceof File)) {
        return NextResponse.json({ error: 'Файл чека не передан.' }, { status: 400 });
      }
      if (file.size > 12 * 1024 * 1024) {
        return NextResponse.json({ error: 'Изображение слишком большое (макс. 12 МБ).' }, { status: 400 });
      }
      mimeType = file.type || 'image/jpeg';
      const buf = await file.arrayBuffer();
      base64Data = arrayBufferToBase64(buf);
    } else {
      const json = (await request.json()) as { imageBase64?: string; mimeType?: string };
      if (!json.imageBase64) {
        return NextResponse.json({ error: 'Поле imageBase64 отсутствует.' }, { status: 400 });
      }
      base64Data = json.imageBase64.replace(/^data:[^;]+;base64,/, '');
      mimeType = json.mimeType || 'image/jpeg';
    }
  } catch {
    return NextResponse.json({ error: 'Не удалось прочитать изображение чека.' }, { status: 400 });
  }

  const prompt = [
    'Проанализируй фото этого чека (возможен чешский, немецкий, английский или русский язык).',
    'Извлеки:',
    '1. merchant — название места, ресторана, магазина, горного приюта (chata) или перевозчика.',
    '2. amount — итоговую сумму к оплате (Celkem / Total / K úhradě / Итого) как число.',
    '3. currency — 3-буквенный код валюты (если Kč или Kc — верни CZK; если € — EUR).',
    '4. category — Food, Groceries, Transport, Lodging, Tickets, Gear или Other.',
    '5. date — дату с чека в формате YYYY-MM-DD (или null, если не читается).',
  ].join('\n');

  const candidateModels = [
    'gemini-2.5-flash',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-flash-latest',
  ];

  const payload = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: RECEIPT_SCHEMA,
    },
  });

  let geminiRes: Response | null = null;
  let usedModel = candidateModels[0];
  let lastErr = '';

  for (const model of candidateModels) {
    usedModel = model;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        geminiRes = res;
        break;
      }
      lastErr = await res.text().catch(() => '');
      geminiRes = res;
      if (res.status !== 404 && res.status !== 503 && res.status !== 429) {
        break;
      }
    } catch (err) {
      lastErr = String(err);
    }
  }

  if (!geminiRes || !geminiRes.ok) {
    return NextResponse.json(
      {
        error: `Gemini Vision вернул ошибку (HTTP ${geminiRes?.status ?? 502}).`,
        details: lastErr.slice(0, 300),
      },
      { status: 502 }
    );
  }

  try {
    const data = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return NextResponse.json({ error: 'Не удалось распознать чек.' }, { status: 502 });
    }
    const parsed = JSON.parse(rawText) as Partial<ScannedReceiptResult>;
    const normalized: ScannedReceiptResult = {
      merchant: (parsed.merchant || 'Чек').trim(),
      amount: Math.max(0, Number(parsed.amount) || 0),
      currency: (parsed.currency || 'CZK').toUpperCase().slice(0, 3),
      category: parsed.category || 'Food',
      date:
        typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
          ? parsed.date
          : null,
    };

    return NextResponse.json({
      ok: true,
      model: usedModel,
      receipt: normalized,
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'Ошибка разбора ответа Gemini Vision.', details: String(err) },
      { status: 500 }
    );
  }
}
