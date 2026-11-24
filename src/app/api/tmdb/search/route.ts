import { NextRequest, NextResponse } from 'next/server';
import {
  buildPosterUrl,
  fetchTmdbJson,
  mapGenreIds,
  TMDB_CACHE_TTL_SEC,
  type TmdbSearchItem,
} from '@/lib/tmdb';

interface RawTmdbResult {
  id: number;
  media_type?: string;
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
  const q = (searchParams.get('q') || '').trim();
  const typeParam = (searchParams.get('type') || 'multi').toLowerCase();
  const allowedTypes = new Set(['multi', 'movie', 'tv']);
  const searchType = allowedTypes.has(typeParam) ? typeParam : 'multi';

  if (!q) {
    return NextResponse.json({ ok: true, results: [] });
  }

  const res = await fetchTmdbJson<{ results?: RawTmdbResult[] }>(`/search/${searchType}`, {
    query: q,
    language: 'ru-RU',
    include_adult: 'false',
    page: 1,
  });

  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }

  const results: TmdbSearchItem[] = (res.data.results || [])
    .filter((r) => {
      const mt = r.media_type || (searchType === 'tv' ? 'tv' : 'movie');
      return mt === 'movie' || mt === 'tv';
    })
    .slice(0, 10)
    .map((r) => {
      const mediaType: 'movie' | 'tv' =
        r.media_type === 'tv' || searchType === 'tv' ? 'tv' : 'movie';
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
    .filter((item) => item.title.length > 0);

  return NextResponse.json(
    { ok: true, results },
    {
      headers: {
        'Cache-Control': `public, max-age=${TMDB_CACHE_TTL_SEC}`,
      },
    }
  );
}
