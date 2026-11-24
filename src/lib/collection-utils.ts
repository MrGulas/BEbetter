import type { CollectionStatus } from './schema';

export const DEFAULT_MOOD_TAGS = ['Лёгкое', 'Подумать', 'Вдвоём', 'Драйв'] as const;

export interface CollectionMeta {
  type: string;
  title: string;
  eyebrow: string;
  subtitlePlaceholder: string;
  durationLabel: string;
  aspectClass: string;
  tinderLabel: string;
  statusLabels: Record<CollectionStatus, string>;
}

const BUILTIN_META: Record<string, CollectionMeta> = {
  movie: {
    type: 'movie',
    title: 'Фильмы',
    eyebrow: 'Cinema & Watchlist',
    subtitlePlaceholder: 'Режиссёр / год (напр. Дени Вильнёв · 2024)',
    durationLabel: 'Длительность (мин)',
    aspectClass: 'aspect-[2/3]',
    tinderLabel: 'Кино-Tinder',
    statusLabels: {
      inbox: 'Входящие',
      want: 'Хочу посмотреть',
      in_progress: 'Смотрю',
      done: 'Посмотрено',
      favorite: 'Избранное',
    },
  },
  book: {
    type: 'book',
    title: 'Книги',
    eyebrow: 'Library & Reading',
    subtitlePlaceholder: 'Автор / год',
    durationLabel: 'Чтение (мин)',
    aspectClass: 'aspect-[2/3]',
    tinderLabel: 'Свайп-выбор',
    statusLabels: {
      inbox: 'Входящие',
      want: 'Хочу прочитать',
      in_progress: 'Читаю',
      done: 'Прочитано',
      favorite: 'Избранное',
    },
  },
  place: {
    type: 'place',
    title: 'Места',
    eyebrow: 'Places & Discovery',
    subtitlePlaceholder: 'Город / район или адрес',
    durationLabel: 'Визит (мин)',
    aspectClass: 'aspect-[4/3]',
    tinderLabel: 'Свайп-выбор',
    statusLabels: {
      inbox: 'Входящие',
      want: 'Хочу посетить',
      in_progress: 'В планах',
      done: 'Посещено',
      favorite: 'Избранное',
    },
  },
};

export function getCollectionMeta(type: string, customTitle?: string | null): CollectionMeta {
  const key = (type || 'movie').toLowerCase();
  if (key in BUILTIN_META) {
    return BUILTIN_META[key];
  }
  const readableTitle =
    customTitle?.trim() ||
    key
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

  return {
    type: key,
    title: readableTitle,
    eyebrow: 'Personal Collection',
    subtitlePlaceholder: 'Подзаголовок / автор / год',
    durationLabel: 'Длительность (мин)',
    aspectClass: 'aspect-[3/4]',
    tinderLabel: 'Свайп-выбор',
    statusLabels: {
      inbox: 'Входящие',
      want: 'Хочу',
      in_progress: 'В процессе',
      done: 'Готово',
      favorite: 'Избранное',
    },
  };
}

export function normalizeCollectionStatus(raw?: string | null): CollectionStatus {
  if (raw === 'in_progress' || raw === 'done' || raw === 'favorite') return raw;
  return 'want';
}

export function parseCsvTags(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function toggleCsvTag(raw: string | null | undefined, tag: string): string {
  const current = parseCsvTags(raw);
  const exists = current.some((t) => t.toLowerCase() === tag.toLowerCase());
  const next = exists
    ? current.filter((t) => t.toLowerCase() !== tag.toLowerCase())
    : [...current, tag];
  return next.join(', ');
}

/**
 * Refined editorial gradients for typographic fallback covers (Dieter Rams / Apple Books vibe).
 */
const COVER_PALETTES = [
  'from-[#1E242B] via-[#2B3440] to-[#14181D] text-[#F5F4F0]',
  'from-[#2D2422] via-[#463632] to-[#1D1716] text-[#FAF7F2]',
  'from-[#1E2B26] via-[#2B4037] to-[#141D1A] text-[#F4F7F5]',
  'from-[#262333] via-[#3A344D] to-[#181621] text-[#F6F5FA]',
  'from-[#31281E] via-[#4A3B2B] to-[#1E1812] text-[#FBF8F3]',
  'from-[#1D2833] via-[#2B3C4D] to-[#121920] text-[#F4F8FB]',
] as const;

export function getTypographicCoverClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COVER_PALETTES[hash % COVER_PALETTES.length];
}
