import { NextRequest, NextResponse } from 'next/server';
import { fetchTmdbJson, TMDB_CACHE_TTL_SEC } from '@/lib/tmdb';

interface TmdbVideo {
  key?: string;
  site?: string;
  type?: string;
  official?: boolean;
}

interface TmdbDetailsPayload {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  tagline?: string;
  overview?: string;
  runtime?: number | null;
  episode_run_time?: number[];
  number_of_seasons?: number | null;
  genres?: Array<{ id: number; name: string }>;
  videos?: { results?: TmdbVideo[] };
}

function pickBestYoutubeKey(videos?: TmdbVideo[]): string | null {
  if (!Array.isArray(videos) || videos.length === 0) return null;
  const yt = videos.filter((v) => v.site === 'YouTube' && Boolean(v.key));
  if (yt.length === 0) return null;
  const officialTrailer = yt.find((v) => v.type === 'Trailer' && v.official);
  if (officialTrailer?.key) return officialTrailer.key;
  const anyTrailer = yt.find((v) => v.type === 'Trailer');
  if (anyTrailer?.key) return anyTrailer.key;
  const teaser = yt.find((v) => v.type === 'Teaser');
  if (teaser?.key) return teaser.key;
  return yt[0]?.key ?? null;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ type: string; id: string }> }
) {
  const { type, id } = await context.params;
  const mediaType: 'movie' | 'tv' = type === 'tv' ? 'tv' : 'movie';
  const cleanId = id.replace(/[^0-9]/g, '');

  if (!cleanId) {
    return NextResponse.json({ ok: false, error: 'Invalid ID' }, { status: 400 });
  }

  const ruRes = await fetchTmdbJson<TmdbDetailsPayload>(`/${mediaType}/${cleanId}`, {
    language: 'ru-RU',
    append_to_response: 'videos',
  });

  if (!ruRes.ok) {
    return NextResponse.json({ ok: false, error: ruRes.error }, { status: ruRes.status });
  }

  const d = ruRes.data;
  let overview = (d.overview || '').trim();
  let trailerKey = pickBestYoutubeKey(d.videos?.results);

  // If Russian overview or trailer is missing, fetch en-US fallback
  if (!overview || !trailerKey) {
    const enRes = await fetchTmdbJson<TmdbDetailsPayload>(`/${mediaType}/${cleanId}`, {
      language: 'en-US',
      append_to_response: 'videos',
    });
    if (enRes.ok) {
      if (!overview && enRes.data.overview) {
        overview = enRes.data.overview.trim();
      }
      if (!trailerKey) {
        trailerKey = pickBestYoutubeKey(enRes.data.videos?.results);
      }
    }
  }

  const runtime =
    typeof d.runtime === 'number' && d.runtime > 0
      ? d.runtime
      : Array.isArray(d.episode_run_time) && d.episode_run_time.length > 0
        ? d.episode_run_time[0]
        : null;

  return NextResponse.json(
    {
      ok: true,
      details: {
        id: d.id,
        mediaType,
        originalTitle: (d.original_title || d.original_name || '').trim() || null,
        tagline: (d.tagline || '').trim() || null,
        overview,
        runtime,
        seasons: typeof d.number_of_seasons === 'number' ? d.number_of_seasons : null,
        genres: Array.isArray(d.genres) ? d.genres.map((g) => g.name).filter(Boolean) : [],
        trailerKey,
      },
    },
    {
      headers: {
        'Cache-Control': `public, max-age=${TMDB_CACHE_TTL_SEC}`,
      },
    }
  );
}
