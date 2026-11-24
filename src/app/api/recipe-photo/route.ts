import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';

interface MealDbMeal {
  idMeal: string;
  strMeal: string;
  strMealThumb?: string;
}

const RU_TO_EN_FOOD_HINTS: Array<[RegExp, string]> = [
  [/панкейк|олад|блин/i, 'pancake'],
  [/карбонар/i, 'carbonara'],
  [/паста|макарон|спагетти/i, 'pasta'],
  [/борщ/i, 'soup'],
  [/суп|бульон|том ям|рамен/i, 'soup'],
  [/шакшук|яичниц|омлет/i, 'omelette'],
  [/овсян|каш/i, 'porridge'],
  [/сырник|творог/i, 'cheesecake'],
  [/салат|цезар/i, 'salad'],
  [/куриц|курин/i, 'chicken'],
  [/лосос|рыб|семг|форел/i, 'salmon'],
  [/стейк|говядин/i, 'steak'],
  [/бургер/i, 'burger'],
  [/пицц/i, 'pizza'],
  [/ризотт/i, 'risotto'],
  [/карри/i, 'curry'],
  [/тост|сэндвич|бутерброд/i, 'sandwich'],
  [/смузи|коктейл/i, 'smoothie'],
  [/пирог|торт|кекс|брауни|печень/i, 'cake'],
  [/кофе|латте|матча|чай/i, 'tea'],
  [/гречк|рис|плов/i, 'rice'],
  [/тако|буррито/i, 'taco'],
  [/лазань/i, 'lasagna'],
];

async function translateFoodQueryToEnglish(query: string): Promise<string[]> {
  const clean = query.trim();
  if (!clean) return [];

  // Already Latin
  if (/^[a-zA-Z0-9\s-]+$/.test(clean)) {
    const words = clean.split(/\s+/).filter(Boolean);
    return words.length > 1 ? [clean, words[words.length - 1], words[0]] : [clean];
  }

  const candidates: string[] = [];

  // Fast Gemini translation to a 1-2 word English dish name if GEMINI_API_KEY is available
  const geminiKey = getServerEnv('GEMINI_API_KEY');
  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Translate this dish name into a short 1-2 word English meal name suitable for searching TheMealDB (return ONLY the English words, no quotes or punctuation): ${clean}`,
                  },
                ],
              },
            ],
            generationConfig: { temperature: 0.1, maxOutputTokens: 20 },
          }),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const translated = (json.candidates?.[0]?.content?.parts?.[0]?.text || '')
          .replace(/[^a-zA-Z\s]/g, ' ')
          .trim();
        if (translated) {
          candidates.push(translated);
          const firstWord = translated.split(/\s+/)[0];
          if (firstWord && firstWord !== translated) candidates.push(firstWord);
        }
      }
    } catch {
      // Fallback to local dictionary below
    }
  }

  for (const [rx, en] of RU_TO_EN_FOOD_HINTS) {
    if (rx.test(clean) && !candidates.includes(en)) {
      candidates.push(en);
    }
  }

  if (candidates.length === 0) {
    candidates.push(clean);
  }

  return candidates;
}

async function searchTheMealDb(term: string): Promise<Array<{ url: string; label: string; source: string }>> {
  try {
    const res = await fetch(
      `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(term)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { meals?: MealDbMeal[] | null };
    if (!Array.isArray(data.meals)) return [];
    return data.meals
      .filter((m) => Boolean(m.strMealThumb))
      .slice(0, 6)
      .map((m) => ({
        url: m.strMealThumb!,
        label: m.strMeal,
        source: 'TheMealDB',
      }));
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') || '').trim();
  if (!q) {
    return NextResponse.json({ ok: false, error: 'Введите название блюда' }, { status: 400 });
  }

  const queries = await translateFoodQueryToEnglish(q);

  for (const term of queries) {
    const photos = await searchTheMealDb(term);
    if (photos.length > 0) {
      return NextResponse.json({ ok: true, query: term, photos });
    }
  }

  // Optional Unsplash fallback if key is configured
  const unsplashKey =
    (typeof process !== 'undefined' && process.env?.UNSPLASH_ACCESS_KEY) || '';
  if (unsplashKey) {
    try {
      const term = queries[0] || q;
      const res = await fetch(
        `https://api.unsplash.com/search/photos?query=${encodeURIComponent(`${term} food`)}&per_page=4&orientation=landscape`,
        { headers: { Authorization: `Client-ID ${unsplashKey}` } }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{ urls?: { regular?: string }; alt_description?: string }>;
        };
        const photos = (json.results || [])
          .filter((r) => Boolean(r.urls?.regular))
          .map((r) => ({
            url: r.urls!.regular!,
            label: r.alt_description || term,
            source: 'Unsplash',
          }));
        if (photos.length > 0) {
          return NextResponse.json({ ok: true, query: term, photos });
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return NextResponse.json({
    ok: false,
    error: 'Фото по этому названию не найдено — можно вставить прямую ссылку URL вручную.',
    photos: [],
  });
}
