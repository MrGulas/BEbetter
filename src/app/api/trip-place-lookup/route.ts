import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';
import type { TripPlace } from '@/lib/trip-utils';

export type PlaceSearchCategory = 'all' | 'food' | 'budget_food' | 'grocery' | 'sights';

const NOMINATIM_HEADERS = {
  'User-Agent': 'BEbetterApp/1.0 (https://bebetter.vanya-medvedev66.workers.dev)',
  Accept: 'application/json',
};

const PLACE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    places: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING', description: 'Official local place name as shown on Google Maps' },
          category: {
            type: 'STRING',
            description:
              'Short Russian category: Ресторан, Недорогое бистро, Кафе, Продуктовый, Супермаркет, Музей, Смотровая, Достопримечательность',
          },
          categoryGroup: {
            type: 'STRING',
            description: 'One of: food, grocery, sights, other',
          },
          description: {
            type: 'STRING',
            description: 'Concise 1-2 sentence Russian description of what makes it worth visiting',
          },
          rating: {
            type: 'NUMBER',
            nullable: true,
            description: 'Approximate Google Maps rating from 1.0 to 5.0 (e.g. 4.6)',
          },
          priceEstimate: {
            type: 'STRING',
            nullable: true,
            description:
              'Approximate price in local currency (e.g. "~180–280 CZK", "Вход 180 CZK", "Бесплатно")',
          },
          openingHours: {
            type: 'STRING',
            nullable: true,
            description:
              'Typical opening hours in 24-hour Russian format (e.g. "Пн–Вс 11:00–22:00", "Ежедневно 07:00–20:00")',
          },
          distanceLabel: {
            type: 'STRING',
            nullable: true,
            description: 'Approximate distance from the GPX route (e.g. "~1.5 км от трека")',
          },
          highlightReview: {
            type: 'STRING',
            nullable: true,
            description: 'Short Russian summary of what visitors praise in Google Maps reviews',
          },
          address: {
            type: 'STRING',
            nullable: true,
            description: 'Exact real street and city address',
          },
          lat: {
            type: 'NUMBER',
            nullable: true,
            description: 'Exact WGS84 latitude of the place',
          },
          lon: {
            type: 'NUMBER',
            nullable: true,
            description: 'Exact WGS84 longitude of the place',
          },
        },
        required: ['name', 'category', 'categoryGroup', 'description'],
      },
    },
  },
  required: ['places'],
};

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Verifies exact real-world coordinates via OpenStreetMap Nominatim so map links
 * drop a direct pin right on the actual building/landmark instead of opening a text search.
 */
async function geocodePlaceViaNominatim(
  queries: string[],
  nearLat: number | null,
  nearLon: number | null
): Promise<{ lat: number; lon: number } | null> {
  const cleanQueries = Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean)));
  for (const q of cleanQueries.slice(0, 2)) {
    try {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('q', q);
      url.searchParams.set('format', 'json');
      url.searchParams.set('limit', '1');
      if (nearLat !== null && nearLon !== null) {
        // Soft bias box (~20km) around route/city
        const d = 0.2;
        url.searchParams.set(
          'viewbox',
          `${(nearLon - d).toFixed(4)},${(nearLat + d).toFixed(4)},${(nearLon + d).toFixed(4)},${(
            nearLat - d
          ).toFixed(4)}`
        );
      }

      const res = await fetch(url.toString(), {
        headers: NOMINATIM_HEADERS,
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) continue;
      const list = (await res.json()) as Array<{ lat?: string; lon?: string }>;
      const first = list?.[0];
      if (first?.lat && first?.lon) {
        const lat = Number(first.lat);
        const lon = Number(first.lon);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          return { lat, lon };
        }
      }
    } catch {
      // ignore timeout
    }
  }
  return null;
}

function normalizeCategoryGroup(
  rawGroup: unknown,
  categoryLabel: string
): 'food' | 'grocery' | 'sights' | 'other' {
  const g = String(rawGroup || '').toLowerCase();
  if (g === 'food' || g === 'grocery' || g === 'sights') return g;
  const c = categoryLabel.toLowerCase();
  if (/магаз|супермаркет|продукт|lidl|albert|billa|penny|kaufland|tesco|coop/.test(c)) {
    return 'grocery';
  }
  if (/рестор|кафе|бистро|еда|кофе|пивн|бар|кухн|столов/.test(c)) {
    return 'food';
  }
  if (/музей|смотр|достоприм|замок|башн|парк|галере|природ/.test(c)) {
    return 'sights';
  }
  return 'other';
}

export async function POST(request: NextRequest) {
  const apiKey = getServerEnv('GEMINI_API_KEY');
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GEMINI_API_KEY не настроен на сервере.' },
      { status: 500 }
    );
  }

  let body: {
    query?: string;
    nearLocation?: string;
    lat?: number | null;
    lon?: number | null;
    categoryType?: PlaceSearchCategory;
    suggestNearby?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const query = (body.query ?? '').trim();
  const near = (body.nearLocation ?? '').trim();
  const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : null;
  const lon = typeof body.lon === 'number' && Number.isFinite(body.lon) ? body.lon : null;
  const categoryType: PlaceSearchCategory = body.categoryType ?? 'all';
  const suggestNearby = Boolean(body.suggestNearby);

  if (!query && !suggestNearby) {
    return NextResponse.json({ error: 'Введите название места или выберите категорию.' }, { status: 400 });
  }

  const coordContext =
    lat !== null && lon !== null
      ? `ТОЧНЫЕ КООРДИНАТЫ ТРЕКА: ${lat.toFixed(5)}, ${lon.toFixed(5)}${near ? ` (${near})` : ''}. СТРОГОЕ ПРАВИЛО: выбирай ТОЛЬКО 100% реально существующие и известные места в радиусе до 5–7 км от этих координат. НЕ выдумывай названия и адреса!`
      : `Район/город: "${near || query}". СТРОГОЕ ПРАВИЛО: выбирай ТОЛЬКО 100% реально существующие и известные места именно в этом городе/районе. НЕ выдумывай названия и адреса!`;

  const categoryInstructions: Record<PlaceSearchCategory, string> = {
    all: 'Подбери 3 лучших реально существующих места: 1 хороший ресторан/кафе, 1 ближайший продуктовый магазин (Albert/Billa/Lidl/Penny) и 1 открытый музей или достопримечательность.',
    food: 'Подбери 3 лучших реально существующих ресторана, кафе или паба с высоким рейтингом.',
    budget_food:
      'Подбери 3 реально существующих НЕДОРОГИХ ресторана, чешские господы (hospoda), бистро или пекарни с адекватными ценами (~150–260 CZK) и хорошими отзывами.',
    grocery:
      'Подбери 2–3 реально существующих ближайших продуктовых магазина / супермаркета (Albert, Billa, Lidl, Penny, Kaufland, Coop, Žabka).',
    sights:
      'Подбери 3 реально существующих ОТКРЫТЫХ музея, смотровых площадки или достопримечательности.',
  };

  const prompt = suggestNearby
    ? [
        coordContext,
        categoryInstructions[categoryType],
        'Для каждого места укажи: точное официальное название на местном языке (как в Google Maps), категорию, categoryGroup (food | grocery | sights | other), короткое описание на русском (1–2 предложения), примерный рейтинг Google Maps (1.0–5.0), примерную цену (в CZK / Бесплатно), ЧАСЫ РАБОТЫ в 24ч формате, расстояние, короткую выжимку отзывов, точный реальный адрес и точные координаты lat/lon.',
      ].join('\n')
    : [
        coordContext,
        `Найди информацию о месте: "${query}".`,
        'Верни 1–2 наиболее подходящих реально существующих места максимально близко к указанной локации.',
        'Укажи: точное официальное название на местном языке (как в Google Maps), категорию, categoryGroup (food | grocery | sights | other), описание на русском, рейтинг Google Maps (1.0–5.0), примерную цену, ЧАСЫ РАБОТЫ в 24ч формате, расстояние, выжимку отзывов, точный реальный адрес и точные координаты lat/lon.',
      ].join('\n');

  const candidateModels = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-2.5-flash',
    'gemini-flash-latest',
  ];

  const payload = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema: PLACE_RESPONSE_SCHEMA,
    },
  });

  let geminiRes: Response | null = null;
  let lastErr = '';

  for (const model of candidateModels) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal: AbortSignal.timeout(12_000),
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
        error: `Не удалось получить данные о месте (HTTP ${geminiRes?.status ?? 502}).`,
        details: lastErr.slice(0, 200),
      },
      { status: 502 }
    );
  }

  try {
    const json = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return NextResponse.json({ error: 'Пустой ответ от Gemini.' }, { status: 502 });
    }

    const parsed = JSON.parse(text) as { places?: Array<Record<string, unknown>> };
    const rawPlaces = Array.isArray(parsed.places) ? parsed.places : [];
    const shortCity = near.split(',')[0].trim();

    const places: TripPlace[] = await Promise.all(
      rawPlaces
        .filter((p) => p && typeof p === 'object' && p.name)
        .map(async (p) => {
          const name = String(p.name).trim();
          const category =
            typeof p.category === 'string' && p.category.trim() ? p.category.trim() : 'Место';
          const categoryGroup = normalizeCategoryGroup(p.categoryGroup, category);
          const address =
            typeof p.address === 'string' && p.address.trim() ? p.address.trim() : null;
          const ratingNum =
            p.rating != null && Number.isFinite(Number(p.rating))
              ? Math.min(5, Math.max(1, +Number(p.rating).toFixed(1)))
              : null;

          // Geocode via Nominatim to verify real coordinates so links drop a direct pin!
          const geo = await geocodePlaceViaNominatim(
            [
              address ? `${name}, ${address}` : '',
              shortCity ? `${name}, ${shortCity}` : name,
              address || '',
            ],
            lat,
            lon
          );

          const modelLat =
            p.lat != null && Number.isFinite(Number(p.lat)) ? Number(p.lat) : null;
          const modelLon =
            p.lon != null && Number.isFinite(Number(p.lon)) ? Number(p.lon) : null;

          const finalLat = geo?.lat ?? modelLat;
          const finalLon = geo?.lon ?? modelLon;

          // Compute exact distance from GPX anchor if both coords are known
          let distanceLabel =
            typeof p.distanceLabel === 'string' && p.distanceLabel.trim()
              ? p.distanceLabel.trim()
              : null;
          if (finalLat !== null && finalLon !== null && lat !== null && lon !== null) {
            const km = haversineKm(lat, lon, finalLat, finalLon);
            distanceLabel = km < 1 ? `${Math.round(km * 1000)} м от трека` : `${km.toFixed(1)} км от трека`;
          }

          // Direct pin URL when exact coordinates exist (drops red pin right on the spot!)
          const mapsUrl =
            finalLat !== null && finalLon !== null
              ? `https://www.google.com/maps/search/?api=1&query=${finalLat.toFixed(6)},${finalLon.toFixed(6)}`
              : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  [name, shortCity].filter(Boolean).join(', ')
                )}`;

          const mapyCzUrl =
            finalLat !== null && finalLon !== null
              ? `https://mapy.cz/turisticka?x=${finalLon.toFixed(5)}&y=${finalLat.toFixed(
                  5
                )}&z=17&source=coor&id=${finalLon.toFixed(5)}%2C${finalLat.toFixed(5)}`
              : null;

          return {
            id: crypto.randomUUID(),
            name,
            category,
            categoryGroup,
            description: typeof p.description === 'string' ? p.description.trim() : '',
            rating: ratingNum,
            priceEstimate:
              typeof p.priceEstimate === 'string' && p.priceEstimate.trim()
                ? p.priceEstimate.trim()
                : null,
            openingHours:
              typeof p.openingHours === 'string' && p.openingHours.trim()
                ? p.openingHours.trim()
                : null,
            distanceLabel,
            highlightReview:
              typeof p.highlightReview === 'string' && p.highlightReview.trim()
                ? p.highlightReview.trim()
                : null,
            address,
            lat: finalLat,
            lon: finalLon,
            mapsUrl,
            mapyCzUrl,
          };
        })
    );

    return NextResponse.json({ ok: true, places });
  } catch (err) {
    return NextResponse.json(
      { error: 'Ошибка разбора информации о месте.', details: String(err) },
      { status: 500 }
    );
  }
}
