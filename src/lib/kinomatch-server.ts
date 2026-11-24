import { fetchTmdbJson, getTmdbApiKey } from '@/lib/tmdb';
import {
  DEFAULT_KINO_CONFIG,
  filterFallbackCatalog,
  hashSeed,
  KINO_GENRES,
  KINO_MOODS,
  sortKinoItems,
  TMDB_GENRE_RU,
  type KinoDeckConfig,
  type KinoGenreId,
  type KinoItem,
  type KinoMediaType,
  type KinoMoodId,
  type KinoSortBy,
} from '@/lib/kinomatch-catalog';

interface TmdbDiscoverResult {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
}

const VALID_TYPES = new Set<KinoMediaType>(['all', 'movie', 'tv']);
const VALID_GENRES = new Set<KinoGenreId>(KINO_GENRES.map((g) => g.id));
const VALID_MOODS = new Set<KinoMoodId>(KINO_MOODS.map((m) => m.id));
const VALID_SORTS = new Set<KinoSortBy>(['shuffle', 'rating', 'newest']);

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

export async function purgeExpiredKinomatchRooms(db: D1Database): Promise<void> {
  const cutoff = Date.now() - ROOM_TTL_MS;
  try {
    await db.prepare('DELETE FROM kinomatch_rooms WHERE updated_at < ?').bind(cutoff).run();
  } catch {
    // Non-fatal
  }
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export function sanitizeDeckConfig(raw?: Partial<KinoDeckConfig> | null): KinoDeckConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_KINO_CONFIG };
  const type = VALID_TYPES.has(raw.type as KinoMediaType)
    ? (raw.type as KinoMediaType)
    : 'all';
  const genres = Array.isArray(raw.genres)
    ? Array.from(new Set(raw.genres.filter((g): g is KinoGenreId => VALID_GENRES.has(g as KinoGenreId))))
    : [];
  const moods = Array.isArray(raw.moods)
    ? Array.from(new Set(raw.moods.filter((m): m is KinoMoodId => VALID_MOODS.has(m as KinoMoodId))))
    : [];
  const minRatingNum = Number(raw.minRating ?? 0);
  const minRating = Number.isFinite(minRatingNum) && minRatingNum > 0
    ? Math.max(5, Math.min(9.5, minRatingNum))
    : 0;
  const yearFrom =
    raw.yearFrom != null && Number.isFinite(Number(raw.yearFrom)) ? Number(raw.yearFrom) : null;
  const yearTo =
    raw.yearTo != null && Number.isFinite(Number(raw.yearTo)) ? Number(raw.yearTo) : null;
  const minDuration =
    raw.minDuration != null && Number.isFinite(Number(raw.minDuration))
      ? Number(raw.minDuration)
      : null;
  const maxDuration =
    raw.maxDuration != null && Number.isFinite(Number(raw.maxDuration))
      ? Number(raw.maxDuration)
      : null;
  const sortBy = VALID_SORTS.has(raw.sortBy as KinoSortBy)
    ? (raw.sortBy as KinoSortBy)
    : 'shuffle';

  return {
    type,
    genres,
    moods,
    minRating,
    yearFrom,
    yearTo,
    minDuration,
    maxDuration,
    sortBy,
  };
}

function resolveTmdbGenreIds(mediaType: 'movie' | 'tv', config: KinoDeckConfig): number[] {
  const effectiveGenres = new Set<KinoGenreId>(config.genres);
  if (effectiveGenres.size === 0 && config.moods.length > 0) {
    for (const moodId of config.moods) {
      const m = KINO_MOODS.find((x) => x.id === moodId);
      if (m) m.fallbackGenres.forEach((g) => effectiveGenres.add(g));
    }
  }
  const tmdbIds = new Set<number>();
  for (const gid of effectiveGenres) {
    const spec = KINO_GENRES.find((g) => g.id === gid);
    if (!spec) continue;
    const list = mediaType === 'movie' ? spec.tmdbMovieIds : spec.tmdbTvIds;
    list.forEach((n) => tmdbIds.add(n));
  }
  return Array.from(tmdbIds);
}

async function fetchTmdbDiscover(
  mediaType: 'movie' | 'tv',
  config: KinoDeckConfig,
  pages: number[]
): Promise<{ items: KinoItem[]; totalResults: number }> {
  const tmdbGenres = resolveTmdbGenreIds(mediaType, config);
  const sortParam =
    config.sortBy === 'rating'
      ? 'vote_average.desc'
      : config.sortBy === 'newest'
        ? mediaType === 'movie'
          ? 'primary_release_date.desc'
          : 'first_air_date.desc'
        : 'popularity.desc';

  const collected: KinoItem[] = [];
  const seen = new Set<string>();
  let totalResults = 0;

  await Promise.all(
    pages.map(async (page) => {
      const params: Record<string, string | number | undefined> = {
        language: 'ru-RU',
        sort_by: sortParam,
        include_adult: 'false',
        'vote_count.gte': config.sortBy === 'newest' ? 40 : 150,
        page,
      };

      if (config.minRating > 0) {
        params['vote_average.gte'] = config.minRating;
      }
      if (tmdbGenres.length > 0) {
        params.with_genres = tmdbGenres.join('|');
      }
      if (config.yearFrom !== null) {
        const key = mediaType === 'movie' ? 'primary_release_date.gte' : 'first_air_date.gte';
        params[key] = `${config.yearFrom}-01-01`;
      }
      if (config.yearTo !== null) {
        const key = mediaType === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte';
        params[key] = `${config.yearTo}-12-31`;
      }
      if (mediaType === 'movie') {
        if (config.maxDuration !== null) {
          params['with_runtime.lte'] = config.maxDuration;
        }
        if (config.minDuration !== null) {
          params['with_runtime.gte'] = config.minDuration;
        }
      }

      const res = await fetchTmdbJson<{
        results?: TmdbDiscoverResult[];
        total_results?: number;
      }>(`/discover/${mediaType}`, params);

      if (!res.ok) return;
      const json = res.data;
      if (typeof json.total_results === 'number' && json.total_results > totalResults) {
        totalResults = json.total_results;
      }
      for (const r of json.results ?? []) {
        if (!r.poster_path) continue;
        const title = (r.title || r.name || '').trim();
        if (!title) continue;
        const id = `${mediaType === 'movie' ? 'm' : 'tv'}-${r.id}`;
        if (seen.has(id)) continue;
        seen.add(id);

        const dateStr = r.release_date || r.first_air_date || '';
        const year = Number(dateStr.slice(0, 4)) || 2024;
        const genres = (r.genre_ids ?? [])
          .map((gid) => TMDB_GENRE_RU[gid])
          .filter(Boolean)
          .slice(0, 3);

        collected.push({
          id,
          mediaType,
          title,
          year,
          rating: Math.round((Number(r.vote_average) || 7.0) * 10) / 10,
          durationMin:
            mediaType === 'tv'
              ? 45
              : config.maxDuration !== null
                ? Math.min(config.maxDuration, 110)
                : null,
          genres: genres.length > 0 ? genres : [mediaType === 'tv' ? 'Сериал' : 'Кино'],
          genreIds: config.genres,
          moods: config.moods,
          overview: (r.overview || '').trim() || 'Популярный выбор зрителей с высоким рейтингом.',
          posterUrl: `https://image.tmdb.org/t/p/w500${r.poster_path}`,
        });
      }
    })
  );

  return { items: collected, totalResults };
}

export async function buildPublicKinomatchDeck(
  config: KinoDeckConfig,
  seed: string,
  pageOffset = 1,
  countOnly = false
): Promise<{ items: KinoItem[]; total: number; source: 'tmdb' | 'catalog' }> {
  const apiKey = getTmdbApiKey();
  const basePage =
    config.sortBy === 'shuffle'
      ? Math.max(1, Math.min(10, ((hashSeed(seed) % 4) + 1) + (pageOffset - 1) * 2))
      : Math.max(1, (pageOffset - 1) * 2 + 1);

  if (apiKey) {
    const pages = countOnly ? [1] : [basePage, basePage + 1];
    let tmdbItems: KinoItem[] = [];
    let tmdbTotal = 0;

    if (config.type === 'movie') {
      const res = await fetchTmdbDiscover('movie', config, pages);
      tmdbItems = res.items;
      tmdbTotal = res.totalResults;
    } else if (config.type === 'tv') {
      const res = await fetchTmdbDiscover('tv', config, pages);
      tmdbItems = res.items;
      tmdbTotal = res.totalResults;
    } else {
      const [mRes, tRes] = await Promise.all([
        fetchTmdbDiscover('movie', config, pages),
        fetchTmdbDiscover('tv', config, [pages[0]]),
      ]);
      tmdbItems = [...mRes.items, ...tRes.items];
      tmdbTotal = mRes.totalResults + tRes.totalResults;
    }

    if (tmdbTotal > 0 || tmdbItems.length > 0) {
      const ordered = sortKinoItems(tmdbItems, config.sortBy, `${seed}:${pageOffset}`).slice(0, 36);
      return {
        items: countOnly ? [] : ordered,
        total: Math.max(ordered.length, tmdbTotal),
        source: 'tmdb',
      };
    }
  }

  const fallback = filterFallbackCatalog(config, `${seed}:${pageOffset}`);
  return {
    items: countOnly ? [] : fallback,
    total: fallback.length,
    source: 'catalog',
  };
}
