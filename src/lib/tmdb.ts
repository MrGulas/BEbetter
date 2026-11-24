import { getServerEnv } from './cloudflare';

export const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';
export const TMDB_CACHE_TTL_SEC = 6 * 60 * 60; // 6 hours

export interface TmdbSearchItem {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  originalTitle: string;
  year: string;
  rating: number | null;
  posterUrl: string | null;
  overview: string;
  genres: string[];
  runtime: number | null;
}

export const TMDB_MOVIE_GENRES_RU: Record<number, string> = {
  28: 'Боевик',
  12: 'Приключения',
  16: 'Мультфильм',
  35: 'Комедия',
  80: 'Криминал',
  99: 'Документальный',
  18: 'Драма',
  10751: 'Семейный',
  14: 'Фэнтези',
  36: 'История',
  27: 'Ужасы',
  10402: 'Музыка',
  9648: 'Детектив',
  10749: 'Мелодрама',
  878: 'Фантастика',
  10770: 'ТВ-фильм',
  53: 'Триллер',
  10752: 'Военный',
  37: 'Вестерн',
  10759: 'Боевик и приключения',
  10765: 'Фантастика и фэнтези',
};

export const TMDB_DISCOVER_GENRES: Array<{ id: string; label: string }> = [
  { id: '', label: 'Все жанры' },
  { id: '35', label: 'Комедия' },
  { id: '18', label: 'Драма' },
  { id: '878', label: 'Фантастика' },
  { id: '53', label: 'Триллер' },
  { id: '28', label: 'Боевик' },
  { id: '10749', label: 'Романтика' },
  { id: '12', label: 'Приключения' },
  { id: '9648', label: 'Детектив' },
  { id: '16', label: 'Анимация' },
  { id: '27', label: 'Ужасы' },
];

export function buildPosterUrl(posterPath?: string | null): string | null {
  if (!posterPath || typeof posterPath !== 'string') return null;
  return `${TMDB_IMAGE_BASE}${posterPath.startsWith('/') ? posterPath : `/${posterPath}`}`;
}

export function mapGenreIds(ids?: number[] | null): string[] {
  if (!Array.isArray(ids)) return [];
  return ids
    .map((id) => TMDB_MOVIE_GENRES_RU[id])
    .filter((v): v is string => Boolean(v));
}

export function formatCollectionTitle(title: string, originalTitle?: string | null): string {
  const cleanTitle = (title || '').trim();
  const cleanOrig = (originalTitle || '').trim();
  if (!cleanOrig || cleanOrig.toLowerCase() === cleanTitle.toLowerCase()) {
    return cleanTitle;
  }
  return `${cleanTitle} (${cleanOrig})`;
}

export function formatCollectionSubtitle(year?: string | null, genres?: string[] | null): string | null {
  const parts: string[] = [];
  if (year && year.trim()) parts.push(year.trim());
  if (genres && genres.length > 0) parts.push(genres.slice(0, 3).join(', '));
  return parts.length > 0 ? parts.join(' • ') : null;
}

export function getTmdbApiKey(): string {
  return (getServerEnv('TMDB_API_KEY') || '').trim();
}

/**
 * Fetches JSON from TMDB API v3 with automatic v3 api_key OR v4 Bearer token support
 * and 6-hour Cloudflare Cache API caching.
 */
export async function fetchTmdbJson<T = Record<string, unknown>>(
  path: string,
  params: Record<string, string | number | undefined> = {}
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const apiKey = getTmdbApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error:
        'TMDB_API_KEY не настроен в переменных окружения Cloudflare Worker (выполните wrangler secret put TMDB_API_KEY).',
    };
  }

  const isBearerToken = apiKey.startsWith('eyJ') || apiKey.length > 60;
  const url = new URL(`${TMDB_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }

  // Deterministic cache key without leaking the secret key
  const cacheUrl = new URL(url.toString());
  cacheUrl.searchParams.delete('api_key');
  const cacheRequest = new Request(cacheUrl.toString(), { method: 'GET' });

  // Try Cloudflare Cache API first
  const cfCache =
    typeof caches !== 'undefined' && 'default' in caches
      ? (caches as unknown as { default: Cache }).default
      : null;

  if (cfCache) {
    try {
      const hit = await cfCache.match(cacheRequest);
      if (hit) {
        const cachedData = (await hit.json()) as T;
        return { ok: true, data: cachedData };
      }
    } catch {
      // Cache miss or unsupported local runtime
    }
  }

  if (!isBearerToken) {
    url.searchParams.set('api_key', apiKey);
  }

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (isBearerToken) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
      cf: {
        cacheTtl: TMDB_CACHE_TTL_SEC,
        cacheEverything: true,
      },
    } as RequestInit);

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        error: `TMDB returned HTTP ${res.status}: ${txt.slice(0, 160)}`,
      };
    }

    const data = (await res.json()) as T;

    if (cfCache) {
      try {
        const toCache = new Response(JSON.stringify(data), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': `public, max-age=${TMDB_CACHE_TTL_SEC}`,
          },
        });
        await cfCache.put(cacheRequest, toCache);
      } catch {
        // Ignore cache write errors
      }
    }

    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `TMDB network error: ${String(err)}`,
    };
  }
}
