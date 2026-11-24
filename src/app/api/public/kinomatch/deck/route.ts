import { NextRequest, NextResponse } from 'next/server';
import type { KinoGenreId, KinoMediaType, KinoMoodId, KinoSortBy } from '@/lib/kinomatch-catalog';
import { buildPublicKinomatchDeck, sanitizeDeckConfig } from '@/lib/kinomatch-server';

function parseListParam(val: string | null): string[] {
  if (!val) return [];
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const seed = (searchParams.get('seed') || `solo-${Date.now()}`).trim();
  const page = Math.max(1, Number(searchParams.get('page') || '1') || 1);
  const countOnly = searchParams.get('countOnly') === '1';

  const genresParam = parseListParam(searchParams.get('genres') || searchParams.get('genre'));
  const moodsParam = parseListParam(searchParams.get('moods') || searchParams.get('mood'));

  const config = sanitizeDeckConfig({
    type: (searchParams.get('type') || 'all') as KinoMediaType,
    genres: genresParam as KinoGenreId[],
    moods: moodsParam as KinoMoodId[],
    minRating: Number(searchParams.get('minRating') || '0'),
    yearFrom: searchParams.get('yearFrom') ? Number(searchParams.get('yearFrom')) : null,
    yearTo: searchParams.get('yearTo') ? Number(searchParams.get('yearTo')) : null,
    minDuration: searchParams.get('minDuration') ? Number(searchParams.get('minDuration')) : null,
    maxDuration: searchParams.get('maxDuration') ? Number(searchParams.get('maxDuration')) : null,
    sortBy: (searchParams.get('sortBy') || 'shuffle') as KinoSortBy,
  });

  const { items, total, source } = await buildPublicKinomatchDeck(config, seed, page, countOnly);

  return NextResponse.json({
    ok: true,
    source,
    seed,
    page,
    total,
    config,
    items,
  });
}
