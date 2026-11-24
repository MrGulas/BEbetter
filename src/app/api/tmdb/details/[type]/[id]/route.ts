import { NextRequest, NextResponse } from 'next/server';
import {
  buildPosterUrl,
  fetchTmdbJson,
  formatCollectionSubtitle,
  formatCollectionTitle,
  TMDB_CACHE_TTL_SEC,
} from '@/lib/tmdb';

interface RawDetails {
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
  runtime?: number | null;
  episode_run_time?: number[];
  genres?: Array<{ id: number; name: string }>;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ type: string; id: string }> }
) {
  const { type, id } = await context.params;
  const mediaType: 'movie' | 'tv' = type === 'tv' ? 'tv' : 'movie';
  const cleanId = id.replace(/[^0-9]/g, '');

  if (!cleanId) {
    return NextResponse.json({ ok: false, error: 'Invalid TMDB ID' }, { status: 400 });
  }

  const ruRes = await fetchTmdbJson<RawDetails>(`/${mediaType}/${cleanId}`, {
    language: 'ru-RU',
  });

  if (!ruRes.ok) {
    return NextResponse.json({ ok: false, error: ruRes.error }, { status: ruRes.status });
  }

  const d = ruRes.data;
  let overview = (d.overview || '').trim();

  // Fallback to en-US if Russian overview is empty
  if (!overview) {
    const enRes = await fetchTmdbJson<RawDetails>(`/${mediaType}/${cleanId}`, {
      language: 'en-US',
    });
    if (enRes.ok && enRes.data.overview) {
      overview = enRes.data.overview.trim();
    }
  }

  const title = (d.title || d.name || '').trim();
  const originalTitle = (d.original_title || d.original_name || '').trim();
  const year = (d.release_date || d.first_air_date || '').slice(0, 4);
  const genres = Array.isArray(d.genres) ? d.genres.map((g) => g.name).filter(Boolean) : [];
  const runtime =
    typeof d.runtime === 'number' && d.runtime > 0
      ? d.runtime
      : Array.isArray(d.episode_run_time) && d.episode_run_time.length > 0
        ? d.episode_run_time[0]
        : null;
  const rating =
    typeof d.vote_average === 'number' && d.vote_average > 0
      ? Math.round(d.vote_average * 10) / 10
      : null;
  const posterUrl = buildPosterUrl(d.poster_path);

  return NextResponse.json(
    {
      ok: true,
      details: {
        id: d.id,
        mediaType,
        title,
        originalTitle,
        formattedTitle: formatCollectionTitle(title, originalTitle),
        year,
        genres,
        subtitle: formatCollectionSubtitle(year, genres),
        categoryTags: genres.slice(0, 4).join(', '),
        rating,
        runtime,
        posterUrl,
        overview,
      },
    },
    {
      headers: {
        'Cache-Control': `public, max-age=${TMDB_CACHE_TTL_SEC}`,
      },
    }
  );
}
