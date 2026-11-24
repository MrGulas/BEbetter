'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Clock,
  Dices,
  FileText,
  Flame,
  Heart,
  Image as ImageIcon,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { useSuccessFeedback } from '@/components/ui/ApplePayFeedback';
import { CollectionCover } from './CollectionCover';
import { CollectionItemDrawer } from './CollectionItemDrawer';
import { CollectionRouletteModal } from './CollectionRouletteModal';
import { CollectionTinderModal, type SwipeDeckItem } from './CollectionTinderModal';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { CollectionRow, CollectionStatus } from '@/lib/schema';
import {
  DEFAULT_MOOD_TAGS,
  getCollectionMeta,
  normalizeCollectionStatus,
  parseCsvTags,
  toggleCsvTag,
} from '@/lib/collection-utils';
import {
  formatCollectionSubtitle,
  formatCollectionTitle,
  type TmdbSearchItem,
} from '@/lib/tmdb';
import { cn, formatMinutes } from '@/lib/utils';

type DurationFilter = 'all' | 'short' | 'medium' | 'long';

interface CollectionSpaceProps {
  collectionType: string;
}

export function CollectionSpace({ collectionType }: CollectionSpaceProps) {
  const searchParams = useSearchParams();
  const customTitleParam = searchParams?.get('title');
  const roomCodeParam = searchParams?.get('room');
  const meta = useMemo(
    () => getCollectionMeta(collectionType, customTitleParam),
    [collectionType, customTitleParam]
  );
  const isMovieCollection = meta.type === 'movie';

  const collectionsTable = useTable('collections');
  const { notify } = useSync();
  const { triggerSuccess } = useSuccessFeedback();

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CollectionStatus>('all');
  const [moodFilter, setMoodFilter] = useState<string>('ALL');
  const [durationFilter, setDurationFilter] = useState<DurationFilter>('all');

  // Modals / Drawers
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [rouletteOpen, setRouletteOpen] = useState(false);
  const [tinderOpen, setTinderOpen] = useState(false);

  const activeDetailedFilterCount =
    (moodFilter !== 'ALL' ? 1 : 0) + (durationFilter !== 'all' ? 1 : 0);

  // Auto-open Kino-Match when arriving via ?room=XXXX
  useEffect(() => {
    if (roomCodeParam && roomCodeParam.trim()) {
      setTinderOpen(true);
    }
  }, [roomCodeParam]);

  // TMDB Live Autocomplete in Add Modal
  const [tmdbResults, setTmdbResults] = useState<TmdbSearchItem[]>([]);
  const [tmdbSearching, setTmdbSearching] = useState(false);
  const [tmdbPickingId, setTmdbPickingId] = useState<number | null>(null);
  const [tmdbError, setTmdbError] = useState<string | null>(null);
  const tmdbDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Bulk poster refresh state
  const [refreshingPosters, setRefreshingPosters] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState('');

  // Add Form state
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newStatus, setNewStatus] = useState<CollectionStatus>('want');
  const [newDuration, setNewDuration] = useState('');
  const [newRating, setNewRating] = useState('');
  const [newCategories, setNewCategories] = useState('');
  const [newMoods, setNewMoods] = useState('');
  const [newCoverUrl, setNewCoverUrl] = useState('');
  const [newAddedBy, setNewAddedBy] = useState('');

  // Items belonging to this collection_type
  const typeItems = useMemo(() => {
    const target = meta.type.toLowerCase();
    return collectionsTable.rows.filter(
      (r) => (r.collection_type || '').toLowerCase() === target
    );
  }, [collectionsTable.rows, meta.type]);

  // All mood tags present + defaults
  const availableMoods = useMemo(() => {
    const set = new Set<string>(DEFAULT_MOOD_TAGS);
    for (const item of typeItems) {
      for (const m of parseCsvTags(item.mood_tags)) {
        set.add(m);
      }
    }
    return Array.from(set);
  }, [typeItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return typeItems.filter((item) => {
      const st = normalizeCollectionStatus(item.status);
      if (statusFilter !== 'all' && st !== statusFilter) return false;

      if (moodFilter !== 'ALL') {
        const moods = parseCsvTags(item.mood_tags).map((m) => m.toLowerCase());
        if (!moods.includes(moodFilter.toLowerCase())) return false;
      }

      if (durationFilter !== 'all') {
        const dur = Number(item.duration_min) || 0;
        if (dur <= 0) return false;
        if (durationFilter === 'short' && dur > 90) return false;
        if (durationFilter === 'medium' && (dur <= 90 || dur > 120)) return false;
        if (durationFilter === 'long' && dur <= 120) return false;
      }

      if (q) {
        const hay = [
          item.title,
          item.subtitle,
          item.category_tags,
          item.mood_tags,
          item.notes_md,
          item.added_by,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [durationFilter, moodFilter, search, statusFilter, typeItems]);

  // Candidates for Roulette & Kino-Tinder: 'want' from filtered list (fallback to all 'want' in collection)
  const wantCandidates = useMemo(() => {
    const fromFiltered = filteredItems.filter(
      (i) => normalizeCollectionStatus(i.status) === 'want'
    );
    if (fromFiltered.length > 0) return fromFiltered;
    return typeItems.filter((i) => normalizeCollectionStatus(i.status) === 'want');
  }, [filteredItems, typeItems]);

  const activeItem = useMemo(
    () => (activeItemId ? collectionsTable.rows.find((r) => r.id === activeItemId) ?? null : null),
    [activeItemId, collectionsTable.rows]
  );

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    haptic(12);
    const durNum = newDuration.trim() ? Number(newDuration) : null;
    const ratNum = newRating.trim() ? Number(newRating) : null;

    await collectionsTable.upsert({
      collection_type: meta.type,
      title: newTitle.trim(),
      subtitle: newSubtitle.trim() || null,
      status: newStatus,
      duration_min: durNum !== null && !Number.isNaN(durNum) ? durNum : null,
      rating: ratNum !== null && !Number.isNaN(ratNum) ? ratNum : null,
      category_tags: newCategories.trim() || null,
      mood_tags: newMoods.trim() || null,
      cover_url: newCoverUrl.trim() || null,
      added_by: newAddedBy.trim() || null,
      notes_md: null,
      created_at: new Date().toISOString(),
    });

    setNewTitle('');
    setNewSubtitle('');
    setNewDuration('');
    setNewRating('');
    setNewCategories('');
    setNewMoods('');
    setNewCoverUrl('');
    setNewAddedBy('');
    setAddOpen(false);
    notify('Добавлено в коллекцию', 'success');
  };

  const handleEveningChoice = async (chosen: CollectionRow) => {
    setRouletteOpen(false);
    setTinderOpen(false);
    await collectionsTable.upsert({ ...chosen, status: 'in_progress' });
    triggerSuccess(`Выбрано: ${chosen.title}`);
    setActiveItemId(chosen.id);
  };

  // Debounced live TMDB search as user types movie title in Add Modal
  useEffect(() => {
    if (!addOpen || !isMovieCollection) {
      setTmdbResults([]);
      setTmdbError(null);
      return;
    }
    const q = newTitle.trim();
    if (q.length < 2) {
      setTmdbResults([]);
      setTmdbError(null);
      return;
    }

    if (tmdbDebounceRef.current) clearTimeout(tmdbDebounceRef.current);
    tmdbDebounceRef.current = setTimeout(async () => {
      setTmdbSearching(true);
      setTmdbError(null);
      try {
        const res = await fetch(
          `/api/tmdb/search?q=${encodeURIComponent(q)}&type=multi`,
          { cache: 'no-store' }
        );
        const json = (await res.json()) as {
          ok?: boolean;
          results?: TmdbSearchItem[];
          error?: string;
        };
        if (!res.ok || !json.ok) {
          setTmdbResults([]);
          setTmdbError(json.error || null);
        } else {
          setTmdbResults(json.results || []);
        }
      } catch {
        setTmdbResults([]);
      } finally {
        setTmdbSearching(false);
      }
    }, 350);

    return () => {
      if (tmdbDebounceRef.current) clearTimeout(tmdbDebounceRef.current);
    };
  }, [addOpen, isMovieCollection, newTitle]);

  // Helper: fetch exact TMDB details and save into collections (D1 + Google Sheets)
  const saveTmdbMovieToCollection = async (
    tmdbId: number,
    mediaType: 'movie' | 'tv',
    fallback?: {
      title: string;
      originalTitle?: string | null;
      subtitle?: string | null;
      rating?: number | null;
      coverUrl?: string | null;
      overview?: string | null;
      categoryTags?: string | null;
    }
  ) => {
    let formattedTitle = fallback
      ? formatCollectionTitle(fallback.title, fallback.originalTitle)
      : 'Фильм';
    let subtitle = fallback?.subtitle ?? null;
    let rating = fallback?.rating ?? null;
    let runtime: number | null = null;
    let coverUrl = fallback?.coverUrl ?? null;
    let overview = fallback?.overview ?? null;
    let categoryTags = fallback?.categoryTags ?? null;

    try {
      const res = await fetch(`/api/tmdb/details/${mediaType}/${tmdbId}`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        details?: {
          formattedTitle?: string;
          subtitle?: string | null;
          categoryTags?: string | null;
          rating?: number | null;
          runtime?: number | null;
          posterUrl?: string | null;
          overview?: string | null;
        };
      };
      if (res.ok && json.ok && json.details) {
        if (json.details.formattedTitle) formattedTitle = json.details.formattedTitle;
        if (json.details.subtitle) subtitle = json.details.subtitle;
        if (json.details.categoryTags) categoryTags = json.details.categoryTags;
        if (json.details.rating != null) rating = json.details.rating;
        if (json.details.runtime != null) runtime = json.details.runtime;
        if (json.details.posterUrl) coverUrl = json.details.posterUrl;
        if (json.details.overview) overview = json.details.overview;
      }
    } catch {
      // Fall back to search snippet data
    }

    await collectionsTable.upsert({
      collection_type: meta.type,
      title: formattedTitle,
      subtitle,
      category_tags: categoryTags,
      mood_tags: newMoods.trim() || null,
      rating,
      duration_min: runtime,
      status: newStatus,
      cover_url: coverUrl,
      notes_md: overview || null,
      added_by: newAddedBy.trim() || null,
      created_at: new Date().toISOString(),
    });
  };

  const handleQuickAddFromTmdb = async (item: TmdbSearchItem) => {
    haptic(12);
    setTmdbPickingId(item.id);
    try {
      await saveTmdbMovieToCollection(item.id, item.mediaType, {
        title: item.title,
        originalTitle: item.originalTitle,
        subtitle: formatCollectionSubtitle(item.year, item.genres),
        rating: item.rating,
        coverUrl: item.posterUrl,
        overview: item.overview,
        categoryTags: item.genres.slice(0, 3).join(', '),
      });
      setNewTitle('');
      setTmdbResults([]);
      setAddOpen(false);
      triggerSuccess(`Добавлено: ${item.title}`);
    } finally {
      setTmdbPickingId(null);
    }
  };

  const handleSaveTmdbDeckItem = async (deckItem: SwipeDeckItem) => {
    haptic(12);
    if (deckItem.tmdbId && deckItem.tmdbMediaType) {
      await saveTmdbMovieToCollection(deckItem.tmdbId, deckItem.tmdbMediaType, {
        title: deckItem.title,
        originalTitle: deckItem.originalTitle,
        subtitle: deckItem.subtitle,
        rating: deckItem.rating,
        coverUrl: deckItem.cover_url,
        overview: deckItem.notes_md,
        categoryTags: deckItem.category_tags,
      });
    } else {
      await collectionsTable.upsert({
        collection_type: meta.type,
        title: deckItem.title,
        subtitle: deckItem.subtitle || null,
        category_tags: deckItem.category_tags || null,
        rating: deckItem.rating ?? null,
        duration_min: deckItem.duration_min ?? null,
        status: 'want',
        cover_url: deckItem.cover_url || null,
        notes_md: deckItem.notes_md || null,
        created_at: new Date().toISOString(),
      });
    }
    notify(`«${deckItem.title}» добавлен в коллекцию`, 'success');
  };

  const missingPosterItems = useMemo(
    () => typeItems.filter((item) => !item.cover_url || !item.cover_url.trim()),
    [typeItems]
  );

  const handleRefreshPostersFromTmdb = async () => {
    if (!isMovieCollection || refreshingPosters) return;
    if (missingPosterItems.length === 0) {
      notify('У всех фильмов уже есть постеры', 'neutral');
      return;
    }

    haptic(10);
    setRefreshingPosters(true);
    let updatedCount = 0;

    try {
      for (let i = 0; i < missingPosterItems.length; i++) {
        const item = missingPosterItems[i];
        setRefreshProgress(`${i + 1}/${missingPosterItems.length}`);
        // Strip "(Original Title)" when searching if needed for cleaner hit
        const cleanQuery = item.title.replace(/\s*\([^)]*\)\s*/g, ' ').trim() || item.title;

        const searchRes = await fetch(
          `/api/tmdb/search?q=${encodeURIComponent(cleanQuery)}&type=multi`,
          { cache: 'no-store' }
        );
        const searchJson = (await searchRes.json()) as {
          ok?: boolean;
          results?: TmdbSearchItem[];
          error?: string;
        };

        if (!searchRes.ok || !searchJson.ok) {
          notify(searchJson.error || 'TMDB_API_KEY не настроен', 'error');
          break;
        }

        const first = searchJson.results?.[0];
        if (!first) continue;

        let coverUrl = first.posterUrl;
        let subtitle = item.subtitle || formatCollectionSubtitle(first.year, first.genres);
        let rating = item.rating ?? first.rating;
        let durationMin = item.duration_min ?? null;
        let notesMd = item.notes_md || first.overview || null;
        let categoryTags = item.category_tags || first.genres.slice(0, 3).join(', ') || null;

        try {
          const detRes = await fetch(`/api/tmdb/details/${first.mediaType}/${first.id}`, {
            cache: 'no-store',
          });
          const detJson = (await detRes.json()) as {
            ok?: boolean;
            details?: {
              posterUrl?: string | null;
              subtitle?: string | null;
              rating?: number | null;
              runtime?: number | null;
              overview?: string | null;
              categoryTags?: string | null;
            };
          };
          if (detRes.ok && detJson.ok && detJson.details) {
            if (detJson.details.posterUrl) coverUrl = detJson.details.posterUrl;
            if (!item.subtitle && detJson.details.subtitle) subtitle = detJson.details.subtitle;
            if (item.rating == null && detJson.details.rating != null) rating = detJson.details.rating;
            if (!item.duration_min && detJson.details.runtime) durationMin = detJson.details.runtime;
            if (!item.notes_md && detJson.details.overview) notesMd = detJson.details.overview;
            if (!item.category_tags && detJson.details.categoryTags) {
              categoryTags = detJson.details.categoryTags;
            }
          }
        } catch {
          // Keep search snippet fields
        }

        if (coverUrl || notesMd) {
          await collectionsTable.upsert({
            ...item,
            cover_url: coverUrl || item.cover_url || null,
            subtitle,
            rating,
            duration_min: durationMin,
            notes_md: notesMd,
            category_tags: categoryTags,
          });
          updatedCount++;
        }
      }

      if (updatedCount > 0) {
        triggerSuccess(`Обновлено постеров: ${updatedCount}`);
      }
    } finally {
      setRefreshingPosters(false);
      setRefreshProgress('');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Compact Header: Title + Primary Accent CTA */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {meta.title}
            </h1>
            <span className="font-mono text-xs text-muted">{typeItems.length}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(10);
              setTinderOpen(true);
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-pill bg-accent px-4 text-sm font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
          >
            <Flame className="h-4 w-4" />
            <span>{isMovieCollection ? 'Кино-Мэтч' : meta.tinderLabel}</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(10);
              setAddOpen(true);
            }}
            aria-label="Добавить"
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-pill bg-ink px-3.5 text-sm font-medium text-canvas shadow-gallery transition-opacity hover:opacity-90 sm:px-4"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Добавить</span>
          </motion.button>
        </div>
      </header>

      {/* Unified Compact Control Bar (Search + Filters Sheet + Single Scrollable Status Row) */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Поиск в «${meta.title}»…`}
              className="min-h-[44px] w-full rounded-2xl bg-surface py-2.5 pl-10 pr-9 text-sm text-ink shadow-gallery placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(10);
              setFiltersOpen(true);
            }}
            className={cn(
              'relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-sm font-medium shadow-gallery transition-colors',
              activeDetailedFilterCount > 0
                ? 'bg-ink text-canvas'
                : 'bg-surface text-ink hover:bg-subtle'
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Фильтры</span>
            {activeDetailedFilterCount > 0 && (
              <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 font-mono text-[11px] font-semibold text-accent-fg">
                {activeDetailedFilterCount}
              </span>
            )}
          </motion.button>
        </div>

        {/* Single Horizontally Scrollable Status Row (min-h-[40px], text-sm) */}
        <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'want', label: meta.statusLabels.want },
              { id: 'in_progress', label: meta.statusLabels.in_progress },
              { id: 'done', label: meta.statusLabels.done },
              { id: 'favorite', label: meta.statusLabels.favorite },
            ] as const
          ).map((st) => {
            const active = statusFilter === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  haptic(8);
                  setStatusFilter(st.id);
                }}
                className={cn(
                  'min-h-[40px] shrink-0 rounded-pill px-4 text-sm font-medium transition-colors',
                  active
                    ? 'bg-ink text-canvas shadow-gallery'
                    : 'bg-surface text-secondary shadow-gallery hover:text-ink'
                )}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Gallery Grid — 2 columns on mobile with aspect-[2/3] */}
      {filteredItems.length === 0 ? (
        <div className="rounded-[28px] bg-surface px-6 py-14 text-center shadow-gallery">
          <p className="text-sm text-secondary">
            {typeItems.length === 0
              ? `В разделе «${meta.title}» пока пусто.`
              : 'По выбранным фильтрам ничего не найдено.'}
          </p>
          <button
            type="button"
            onClick={() => {
              if (typeItems.length === 0) setAddOpen(true);
              else {
                setSearch('');
                setStatusFilter('all');
                setMoodFilter('ALL');
                setDurationFilter('all');
              }
            }}
            className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-pill bg-ink px-5 text-sm font-medium text-canvas"
          >
            <Plus className="h-4 w-4" />
            <span>{typeItems.length === 0 ? 'Добавить первую карточку' : 'Сбросить фильтры'}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:gap-4">
          {filteredItems.map((item) => {
            const st = normalizeCollectionStatus(item.status);
            const moods = parseCsvTags(item.mood_tags);
            const hasNotes = Boolean(item.notes_md && item.notes_md.trim());

            return (
              <motion.button
                layout
                key={item.id}
                type="button"
                whileTap={{ scale: 0.98 }}
                transition={springSnappy}
                onClick={() => {
                  haptic(8);
                  setActiveItemId(item.id);
                }}
                className="group flex flex-col overflow-hidden rounded-[24px] bg-surface p-2.5 text-left shadow-gallery transition-all hover:ring-1 hover:ring-ink/10"
              >
                <div className="relative w-full">
                  <CollectionCover
                    title={item.title}
                    subtitle={item.subtitle}
                    coverUrl={item.cover_url}
                    categoryTags={item.category_tags}
                    aspectClass={meta.aspectClass}
                  />

                  {/* Top overlay badges */}
                  <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-1">
                    {st === 'favorite' && (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-fg shadow-gallery">
                        <Heart className="h-3 w-3 fill-current" />
                      </span>
                    )}
                    {item.rating != null && (
                      <span className="inline-flex items-center gap-0.5 rounded-pill bg-black/65 px-2 py-0.5 font-mono text-[10px] font-medium text-white backdrop-blur-md">
                        <Star className="h-2.5 w-2.5 text-amber-400" />
                        {item.rating}
                      </span>
                    )}
                  </div>

                  {hasNotes && (
                    <span
                      className="pointer-events-none absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/90 backdrop-blur-md"
                      title="Есть заметки"
                    >
                      <FileText className="h-3 w-3" />
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex flex-1 flex-col justify-between px-1 pb-1">
                  <div>
                    <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-ink">
                      {item.title}
                    </h3>
                    {item.subtitle && (
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-secondary">
                        {item.subtitle}
                      </p>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1 font-mono text-[10px] text-muted">
                    <span
                      className={cn(
                        'rounded-pill px-2 py-0.5',
                        st === 'done'
                          ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                          : st === 'in_progress'
                            ? 'bg-accent/12 text-accent'
                            : 'bg-subtle text-secondary'
                      )}
                    >
                      {meta.statusLabels[st]}
                    </span>
                    {item.duration_min != null && item.duration_min > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-muted">
                        <Clock className="h-2.5 w-2.5" />
                        {formatMinutes(item.duration_min)}
                      </span>
                    )}
                    {moods.slice(0, 1).map((m) => (
                      <span key={m} className="text-accent/85">
                        · {m}
                      </span>
                    ))}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      )}

      {/* Filter & Actions Bottom Sheet (Progressive Disclosure) */}
      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        maxWidthClass="sm:max-w-md"
      >
        <div className="space-y-5 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-ink">Фильтры и действия</h3>
            {activeDetailedFilterCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  haptic(8);
                  setMoodFilter('ALL');
                  setDurationFilter('all');
                }}
                className="text-xs font-medium text-accent"
              >
                Сбросить
              </button>
            )}
          </div>

          {/* Mood */}
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
              Настроение
            </div>
            <div className="flex flex-wrap gap-2">
              {['ALL', ...availableMoods].map((mood) => {
                const active = moodFilter === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    onClick={() => {
                      haptic(8);
                      setMoodFilter(mood);
                    }}
                    className={cn(
                      'min-h-[40px] rounded-pill px-4 text-sm font-medium transition-colors',
                      active ? 'bg-accent text-accent-fg' : 'bg-subtle text-ink'
                    )}
                  >
                    {mood === 'ALL' ? 'Любое' : mood}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Duration */}
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-wider text-muted">
              Длительность
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'all', label: 'Любая' },
                  { id: 'short', label: '≤ 90 мин' },
                  { id: 'medium', label: '90–120 мин' },
                  { id: 'long', label: '120+ мин' },
                ] as const
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    haptic(8);
                    setDurationFilter(d.id);
                  }}
                  className={cn(
                    'min-h-[40px] rounded-2xl text-sm font-medium transition-colors',
                    durationFilter === d.id ? 'bg-ink text-canvas' : 'bg-subtle text-ink'
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          {/* Secondary Actions */}
          <div className="space-y-2 border-t border-subtle pt-4">
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setFiltersOpen(false);
                setRouletteOpen(true);
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-subtle text-sm font-medium text-ink"
            >
              <Dices className="h-4 w-4 text-accent" />
              <span>🎲 Случайный выбор на вечер</span>
            </button>

            {isMovieCollection && missingPosterItems.length > 0 && (
              <button
                type="button"
                disabled={refreshingPosters}
                onClick={() => {
                  setFiltersOpen(false);
                  void handleRefreshPostersFromTmdb();
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-subtle text-sm font-medium text-ink disabled:opacity-50"
              >
                {refreshingPosters ? (
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                ) : (
                  <ImageIcon className="h-4 w-4 text-accent" />
                )}
                <span>
                  {refreshingPosters
                    ? `Обновляем ${refreshProgress}…`
                    : `Обновить постеры из TMDB (${missingPosterItems.length})`}
                </span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen(false)}
            className="min-h-[46px] w-full rounded-2xl bg-accent text-sm font-semibold text-accent-fg shadow-gallery"
          >
            Показать {filteredItems.length} результатов
          </button>
        </div>
      </BottomSheet>

      {/* Add Item BottomSheet */}
      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} maxWidthClass="sm:max-w-lg">
        <form onSubmit={handleAddSubmit} className="space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-ink">Добавить в «{meta.title}»</h3>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div className="relative">
              <input
                type="text"
                autoFocus
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={
                  isMovieCollection
                    ? 'Начните вводить название (поиск TMDB)...'
                    : 'Название...'
                }
                className="w-full rounded-2xl bg-subtle px-4 py-2.5 pr-9 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35"
              />
              {isMovieCollection && tmdbSearching && (
                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-accent" />
              )}

              {/* Live TMDB Autocomplete Dropdown */}
              {isMovieCollection && tmdbResults.length > 0 && (
                <div className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-2xl border border-hairline bg-canvas p-1.5 shadow-dock">
                  <div className="flex items-center gap-1 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-muted">
                    <Sparkles className="h-3 w-3 text-accent" />
                    <span>TMDB · кликните, чтобы добавить в 1 касание</span>
                  </div>
                  {tmdbResults.map((item) => (
                    <button
                      key={`${item.mediaType}-${item.id}`}
                      type="button"
                      disabled={tmdbPickingId !== null}
                      onClick={() => void handleQuickAddFromTmdb(item)}
                      className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-subtle disabled:opacity-60"
                    >
                      {item.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.posterUrl}
                          alt={item.title}
                          className="h-12 w-8 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-muted">
                          <ImageIcon className="h-3.5 w-3.5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-ink">
                          {item.title}
                        </div>
                        <div className="truncate font-mono text-[10px] text-secondary">
                          {[
                            item.year,
                            item.mediaType === 'tv' ? 'Сериал' : 'Фильм',
                            item.originalTitle && item.originalTitle !== item.title
                              ? item.originalTitle
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      {tmdbPickingId === item.id ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />
                      ) : item.rating != null ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-pill bg-surface px-2 py-0.5 font-mono text-[10px] font-medium text-ink shadow-gallery">
                          <Star className="h-2.5 w-2.5 text-amber-500" />
                          {item.rating}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}

              {isMovieCollection && tmdbError && (
                <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                  {tmdbError}
                </p>
              )}
            </div>

            <input
              type="text"
              value={newSubtitle}
              onChange={(e) => setNewSubtitle(e.target.value)}
              placeholder={meta.subtitlePlaceholder}
              className="w-full rounded-2xl bg-subtle px-4 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none"
            />

            <div className="grid grid-cols-3 gap-2">
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as CollectionStatus)}
                className="rounded-2xl bg-subtle px-3 py-2 text-xs text-ink focus:outline-none"
              >
                <option value="want">{meta.statusLabels.want}</option>
                <option value="in_progress">{meta.statusLabels.in_progress}</option>
                <option value="done">{meta.statusLabels.done}</option>
                <option value="favorite">{meta.statusLabels.favorite}</option>
              </select>

              <input
                type="number"
                min={0}
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                placeholder="Мин (115)"
                className="rounded-2xl bg-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
              />

              <input
                type="number"
                min={0}
                max={10}
                step={0.5}
                value={newRating}
                onChange={(e) => setNewRating(e.target.value)}
                placeholder="★ (8.5)"
                className="rounded-2xl bg-subtle px-3 py-2 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                Настроение
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DEFAULT_MOOD_TAGS.map((m) => {
                  const active = parseCsvTags(newMoods).includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        haptic(8);
                        setNewMoods(toggleCsvTag(newMoods, m));
                      }}
                      className={cn(
                        'rounded-pill px-3 py-1 text-xs font-medium transition-colors',
                        active ? 'bg-accent text-accent-fg' : 'bg-subtle text-secondary'
                      )}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newCategories}
                onChange={(e) => setNewCategories(e.target.value)}
                placeholder="Жанры / теги (через запятую)"
                className="rounded-2xl bg-subtle px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
              />
              <input
                type="text"
                value={newAddedBy}
                onChange={(e) => setNewAddedBy(e.target.value)}
                placeholder="Кто добавил (необяз.)"
                className="rounded-2xl bg-subtle px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
              />
            </div>

            <input
              type="url"
              value={newCoverUrl}
              onChange={(e) => setNewCoverUrl(e.target.value)}
              placeholder="URL обложки (необяз. — иначе будет типографическая)"
              className="w-full rounded-2xl bg-subtle px-4 py-2 font-mono text-[11px] text-ink placeholder:text-muted focus:outline-none"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-2xl bg-ink py-3 text-xs font-medium text-canvas shadow-gallery"
          >
            Сохранить карточку
          </button>
        </form>
      </BottomSheet>

      {/* Side-Peek Notes & Details Drawer */}
      <CollectionItemDrawer
        item={activeItem}
        meta={meta}
        onClose={() => setActiveItemId(null)}
      />

      {/* Roulette Modal */}
      <CollectionRouletteModal
        open={rouletteOpen}
        candidates={wantCandidates}
        meta={meta}
        onClose={() => setRouletteOpen(false)}
        onChoose={(chosen) => void handleEveningChoice(chosen)}
      />

      {/* Fullscreen Kino-Match (TMDB + Collection + 2-Phone Watch Rooms) */}
      <CollectionTinderModal
        open={tinderOpen}
        candidates={wantCandidates}
        meta={meta}
        initialRoomCode={roomCodeParam}
        onClose={() => setTinderOpen(false)}
        onChoose={(chosen) => void handleEveningChoice(chosen)}
        onSaveTmdbItem={handleSaveTmdbDeckItem}
      />
    </div>
  );
}
