import { NextRequest, NextResponse } from 'next/server';
import {
  buildPosterUrl,
  fetchTmdbJson,
  mapGenreIds,
  TMDB_CACHE_TTL_SEC,
  type TmdbSearchItem,
} from '@/lib/tmdb';

interface RawDiscoverItem {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  poster_path?: string | null;
  overview?: string;
  genre_ids?: number[];
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const genre = (searchParams.get('genre') || '').trim();
  const yearPreset = (searchParams.get('year_preset') || 'all').trim();
  const minRating = Number(searchParams.get('min_rating')) || 0;
  const maxRuntime = (searchParams.get('max_runtime') || '').trim();
  const sort = (searchParams.get('sort') || 'popularity.desc').trim();
  const page = Math.max(1, Math.min(20, Number(searchParams.get('page')) || 1));
  const limit = Math.max(5, Math.min(40, Number(searchParams.get('limit')) || 20));
  const mediaType: 'movie' | 'tv' = searchParams.get('type') === 'tv' ? 'tv' : 'movie';

  const baseParams: Record<string, string | number | undefined> = {
    language: 'ru-RU',
    sort_by: sort,
    'vote_count.gte': 150,
    include_adult: 'false',
  };

  if (mediaType === 'movie') {
    baseParams.with_release_type = '4|6';
  }
  if (genre) {
    baseParams.with_genres = genre;
  }
  if (minRating > 0 && minRating <= 10) {
    baseParams['vote_average.gte'] = minRating;
  }
  if (maxRuntime && !Number.isNaN(Number(maxRuntime)) && Number(maxRuntime) > 0) {
    baseParams['with_runtime.lte'] = Number(maxRuntime);
  }

  // Year preset -> primary_release_date / first_air_date filter
  const dateFieldPrefix = mediaType === 'tv' ? 'first_air_date' : 'primary_release_date';
  if (yearPreset === '2024+') {
    baseParams[`${dateFieldPrefix}.gte`] = '2024-01-01';
  } else if (yearPreset === '2020+') {
    baseParams[`${dateFieldPrefix}.gte`] = '2020-01-01';
  } else if (yearPreset === '2010+') {
    baseParams[`${dateFieldPrefix}.gte`] = '2010-01-01';
  } else if (yearPreset === 'before2010') {
    baseParams[`${dateFieldPrefix}.lte`] = '2009-12-31';
  }

  // Fetch 2 pages when user wants > 20 cards (e.g. deck_size = 30)
  const pagesToFetch = limit > 20 ? [page, page + 1] : [page];
  const responses = await Promise.all(
    pagesToFetch.map((p) =>
      fetchTmdbJson<{ results?: RawDiscoverItem[]; total_pages?: number }>(
        `/discover/${mediaType}`,
        { ...baseParams, page: p }
      )
    )
  );

  const firstRes = responses[0];
  if (!firstRes.ok) {
    return NextResponse.json({ ok: false, error: firstRes.error }, { status: firstRes.status });
  }

  const seenIds = new Set<number>();
  const combinedRaw: RawDiscoverItem[] = [];
  for (const r of responses) {
    if (!r.ok) continue;
    for (const item of r.data.results || []) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        combinedRaw.push(item);
      }
    }
  }

  const results: TmdbSearchItem[] = combinedRaw
    .map((r) => {
      const dateStr = r.release_date || r.first_air_date || '';
      const year = dateStr.slice(0, 4);
      const rating =
        typeof r.vote_average === 'number' && r.vote_average > 0
          ? Math.round(r.vote_average * 10) / 10
          : null;
      return {
        id: r.id,
        mediaType,
        title: (r.title || r.name || '').trim(),
        originalTitle: (r.original_title || r.original_name || '').trim(),
        year,
        rating,
        posterUrl: buildPosterUrl(r.poster_path),
        overview: (r.overview || '').trim(),
        genres: mapGenreIds(r.genre_ids),
        runtime: null,
      };
    })
    .filter((item) => item.title.length > 0)
    .slice(0, limit);

  return NextResponse.json(
    {
      ok: true,
      page,
      totalPages: firstRes.data.total_pages ?? 1,
      results,
    },
    {
      headers: {
        'Cache-Control': `public, max-age=${TMDB_CACHE_TTL_SEC}`,
      },
    }
  );
}
