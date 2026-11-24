'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'framer-motion';
import {
  Check,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Film,
  Flame,
  Heart,
  Link2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Smartphone,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import { CollectionCover } from './CollectionCover';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { CollectionRow } from '@/lib/schema';
import { parseCsvTags, type CollectionMeta } from '@/lib/collection-utils';
import {
  formatCollectionSubtitle,
  formatCollectionTitle,
  TMDB_DISCOVER_GENRES,
  type TmdbSearchItem,
} from '@/lib/tmdb';
import { cn, formatMinutes } from '@/lib/utils';

type SwipeVote = 'skip' | 'like' | 'super';
type MatchMode = 'solo' | 'pass_play' | 'room';
type DeckSource = 'collection' | 'tmdb';
type YearPreset = 'all' | '2024+' | '2020+' | '2010+' | 'before2010';

const DECK_SIZE_OPTIONS = [10, 15, 20, 30] as const;

const YEAR_PRESETS: Array<{ id: YearPreset; label: string }> = [
  { id: 'all', label: 'Все годы' },
  { id: '2024+', label: 'Новинки 2024–2026' },
  { id: '2020+', label: '2020–2026' },
  { id: '2010+', label: '2010–2026' },
  { id: 'before2010', label: 'До 2010' },
];

export interface SwipeDeckItem {
  id: string;
  title: string;
  originalTitle?: string | null;
  year?: string | null;
  subtitle?: string | null;
  rating?: number | null;
  duration_min?: number | null;
  cover_url?: string | null;
  category_tags?: string | null;
  mood_tags?: string | null;
  notes_md?: string | null;
  tmdbId?: number;
  tmdbMediaType?: 'movie' | 'tv';
  fromCollectionRow?: CollectionRow;
}

interface RoomParticipant {
  id: string;
  name: string;
  is_host: boolean;
  finished: boolean;
}

interface MultiplayerRoomState {
  code: string;
  source: string;
  status: 'lobby' | 'playing' | 'finished';
  deckSize: number;
  deck: SwipeDeckItem[];
  participants: RoomParticipant[];
  votesByParticipant: Record<string, Record<string, SwipeVote>>;
  updatedAt: string;
}

interface CollectionTinderModalProps {
  open: boolean;
  candidates: CollectionRow[];
  meta: CollectionMeta;
  initialRoomCode?: string | null;
  onClose: () => void;
  onChoose: (item: CollectionRow) => void;
  onSaveTmdbItem?: (item: SwipeDeckItem) => Promise<void>;
}

function extractYearFromSubtitle(subtitle?: string | null): number | null {
  if (!subtitle) return null;
  const m = subtitle.match(/\b(19\d{2}|20\d{2})\b/);
  return m ? Number(m[1]) : null;
}

function matchesYearPreset(yearNum: number | null, preset: YearPreset): boolean {
  if (preset === 'all') return true;
  if (!yearNum) return false;
  if (preset === '2024+') return yearNum >= 2024;
  if (preset === '2020+') return yearNum >= 2020;
  if (preset === '2010+') return yearNum >= 2010;
  if (preset === 'before2010') return yearNum < 2010;
  return true;
}

function rowToDeckItem(r: CollectionRow): SwipeDeckItem {
  const yr = extractYearFromSubtitle(r.subtitle);
  return {
    id: r.id,
    title: r.title,
    year: yr ? String(yr) : null,
    subtitle: r.subtitle,
    rating: r.rating,
    duration_min: r.duration_min,
    cover_url: r.cover_url,
    category_tags: r.category_tags,
    mood_tags: r.mood_tags,
    notes_md: r.notes_md,
    fromCollectionRow: r,
  };
}

function tmdbToDeckItem(t: TmdbSearchItem): SwipeDeckItem {
  return {
    id: `tmdb-${t.mediaType}-${t.id}`,
    title: formatCollectionTitle(t.title, t.originalTitle),
    originalTitle: t.originalTitle,
    year: t.year || null,
    subtitle: formatCollectionSubtitle(t.year, t.genres),
    rating: t.rating,
    duration_min: t.runtime,
    cover_url: t.posterUrl,
    category_tags: t.genres.slice(0, 4).join(', '),
    notes_md: t.overview,
    tmdbId: t.id,
    tmdbMediaType: t.mediaType,
  };
}

function SwipeCard3D({
  item,
  isSaved,
  isSaving,
  onSwipe,
  onSaveToCollection,
}: {
  item: SwipeDeckItem;
  isSaved: boolean;
  isSaving: boolean;
  onSwipe: (vote: SwipeVote) => void;
  onSaveToCollection: (item: SwipeDeckItem) => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [extraRuntime, setExtraRuntime] = useState<number | null>(item.duration_min ?? null);
  const [extraOverview, setExtraOverview] = useState<string>(item.notes_md || '');
  const [extraGenres, setExtraGenres] = useState<string[]>(parseCsvTags(item.category_tags));
  const [loadingDetails, setLoadingDetails] = useState(false);

  const draggedDistanceRef = useRef(0);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], [-14, 0, 14]);
  const likeOpacity = useTransform(x, [35, 120], [0, 1]);
  const skipOpacity = useTransform(x, [-120, -35], [1, 0]);
  const superOpacity = useTransform(y, [-110, -35], [1, 0]);

  // Reset flip & hydrate when card changes
  useEffect(() => {
    setFlipped(false);
    setExtraRuntime(item.duration_min ?? null);
    setExtraOverview(item.notes_md || '');
    setExtraGenres(parseCsvTags(item.category_tags));
    setLoadingDetails(false);
  }, [item]);

  // Lazily enrich runtime/full overview on first flip for TMDB items
  useEffect(() => {
    if (!flipped || !item.tmdbId || !item.tmdbMediaType) return;
    if (extraRuntime != null && extraOverview.length > 40) return;

    let cancelled = false;
    setLoadingDetails(true);
    fetch(`/api/tmdb/details/${item.tmdbMediaType}/${item.tmdbId}`)
      .then((r) => r.json())
      .then((raw) => {
        const json = raw as {
          ok?: boolean;
          details?: { runtime?: number | null; overview?: string; genres?: string[] };
        };
        if (cancelled || !json.ok || !json.details) return;
        if (json.details.runtime != null) setExtraRuntime(json.details.runtime);
        if (json.details.overview) setExtraOverview(json.details.overview);
        if (Array.isArray(json.details.genres) && json.details.genres.length > 0) {
          setExtraGenres(json.details.genres);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [extraOverview.length, extraRuntime, flipped, item.tmdbId, item.tmdbMediaType]);

  const handleDragStart = () => {
    draggedDistanceRef.current = 0;
  };

  const handleDrag = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const dist = Math.max(Math.abs(info.offset.x), Math.abs(info.offset.y));
    if (dist > draggedDistanceRef.current) {
      draggedDistanceRef.current = dist;
    }
  };

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const { offset, velocity } = info;
    if (offset.y < -85 || (velocity.y < -500 && Math.abs(offset.x) < 100)) {
      onSwipe('super');
      return;
    }
    if (offset.x > 90 || velocity.x > 500) {
      onSwipe('like');
      return;
    }
    if (offset.x < -90 || velocity.x < -500) {
      onSwipe('skip');
      return;
    }
  };

  const handleFrontTap = () => {
    if (draggedDistanceRef.current > 12) return;
    haptic(8);
    setFlipped(true);
  };

  const trailerUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${item.title} ${item.year || ''} трейлер`.trim()
  )}`;

  return (
    <motion.div
      key={item.id}
      style={{ x, y, rotate, perspective: 1200 }}
      drag={!flipped}
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      dragElastic={0.85}
      onDragStart={handleDragStart}
      onDrag={handleDrag}
      onDragEnd={handleDragEnd}
      initial={{ scale: 0.94, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ opacity: 0, scale: 0.88, transition: { duration: 0.16 } }}
      transition={springSnappy}
      className={cn(
        'relative h-[500px] w-full max-w-[350px] select-none sm:h-[530px]',
        !flipped && 'cursor-grab touch-none active:cursor-grabbing'
      )}
    >
      {/* Dynamic Swipe Stamps (visible on front while dragging) */}
      {!flipped && (
        <>
          <motion.div
            style={{ opacity: likeOpacity }}
            className="pointer-events-none absolute left-5 top-6 z-30 -rotate-12 rounded-2xl border-2 border-emerald-400 bg-emerald-500/20 px-3.5 py-1.5 font-mono text-sm font-bold tracking-wider text-emerald-300 backdrop-blur-md"
          >
            ♥ СЕГОДНЯ
          </motion.div>
          <motion.div
            style={{ opacity: skipOpacity }}
            className="pointer-events-none absolute right-5 top-6 z-30 rotate-12 rounded-2xl border-2 border-rose-400 bg-rose-500/20 px-3.5 py-1.5 font-mono text-sm font-bold tracking-wider text-rose-300 backdrop-blur-md"
          >
            ✕ ПРОПУСТИТЬ
          </motion.div>
          <motion.div
            style={{ opacity: superOpacity }}
            className="pointer-events-none absolute inset-x-0 bottom-28 z-30 mx-auto w-fit rounded-2xl border-2 border-amber-400 bg-amber-500/25 px-4 py-1.5 font-mono text-sm font-bold tracking-wider text-amber-200 backdrop-blur-md"
          >
            ★ В ПРИОРИТЕТ
          </motion.div>
        </>
      )}

      {/* 3D Flip Container */}
      <div
        className="relative h-full w-full"
        style={{
          transformStyle: 'preserve-3d',
          transition: 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)',
          transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
        }}
      >
        {/* FRONT FACE */}
        <div
          onClick={handleFrontTap}
          className="absolute inset-0 flex flex-col overflow-hidden rounded-[30px] bg-surface shadow-dock ring-1 ring-black/[0.06] dark:ring-white/[0.10]"
          style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
        >
          <div className="relative flex-1 overflow-hidden">
            <CollectionCover
              title={item.title}
              subtitle={item.subtitle}
              coverUrl={item.cover_url}
              categoryTags={item.category_tags}
              aspectClass="h-full w-full"
              className="h-full rounded-none"
            />
            <span className="pointer-events-none absolute right-3 top-3 rounded-pill bg-black/55 px-2.5 py-1 font-mono text-[10px] text-white/90 backdrop-blur-md">
              Нажмите для описания ↻
            </span>
          </div>

          <div className="shrink-0 space-y-1.5 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="line-clamp-2 text-base font-semibold leading-snug tracking-tight text-ink">
                  {item.title}
                </h3>
                {item.subtitle && (
                  <p className="mt-0.5 truncate text-xs text-secondary">{item.subtitle}</p>
                )}
              </div>
              {item.rating != null && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-subtle px-2.5 py-1 font-mono text-xs font-medium text-ink">
                  <Star className="h-3 w-3 text-accent" />
                  {item.rating}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* BACK FACE (180deg rotated) */}
        <div
          className="absolute inset-0 flex flex-col overflow-hidden rounded-[30px] bg-surface shadow-dock ring-1 ring-black/[0.08] dark:ring-white/[0.12]"
          style={{
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            transform: 'rotateY(180deg)',
          }}
        >
          {/* Back Header — tap to flip back */}
          <button
            type="button"
            onClick={() => {
              haptic(8);
              setFlipped(false);
            }}
            className="flex shrink-0 items-center justify-between border-b border-subtle px-5 py-3.5 text-left transition-colors hover:bg-subtle"
          >
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              О фильме
            </span>
            <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink">
              ↺ Вернуть постер
            </span>
          </button>

          {/* Scrollable Details Body */}
          <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
            <div>
              <h3 className="text-lg font-semibold leading-snug tracking-tight text-ink">
                {item.title}
              </h3>
              {item.originalTitle &&
                item.originalTitle.toLowerCase() !== item.title.toLowerCase() && (
                  <p className="mt-0.5 text-xs text-secondary">{item.originalTitle}</p>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              {item.rating != null && (
                <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-0.5 font-medium text-ink">
                  <Star className="h-3 w-3 text-accent" />
                  {item.rating}
                </span>
              )}
              {item.year && (
                <span className="rounded-pill bg-subtle px-2.5 py-0.5 text-secondary">
                  {item.year}
                </span>
              )}
              {extraRuntime != null && extraRuntime > 0 && (
                <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-0.5 text-secondary">
                  <Clock className="h-3 w-3" />
                  {formatMinutes(extraRuntime)}
                </span>
              )}
              {loadingDetails && <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />}
            </div>

            {extraGenres.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {extraGenres.map((g) => (
                  <span
                    key={g}
                    className="rounded-pill bg-canvas px-2.5 py-0.5 text-[11px] text-secondary"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}

            <div className="text-xs leading-relaxed text-ink">
              {extraOverview ? (
                extraOverview
              ) : (
                <span className="italic text-muted">Описание отсутствует.</span>
              )}
            </div>
          </div>

          {/* Back Footer Actions */}
          <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-subtle p-4">
            <a
              href={trailerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-subtle py-2.5 text-xs font-medium text-ink transition-colors hover:opacity-90"
            >
              <Play className="h-3.5 w-3.5 text-accent" />
              <span>Трейлер</span>
              <ExternalLink className="h-3 w-3 text-muted" />
            </a>
            <button
              type="button"
              disabled={isSaving || isSaved}
              onClick={() => onSaveToCollection(item)}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-accent py-2.5 text-xs font-semibold text-accent-fg transition-opacity hover:opacity-95 disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isSaved ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>{isSaved ? 'В коллекции' : '+ В коллекцию'}</span>
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function CollectionTinderModal({
  open,
  candidates,
  meta,
  initialRoomCode,
  onClose,
  onChoose,
  onSaveTmdbItem,
}: CollectionTinderModalProps) {
  const isMovieCollection = meta.type === 'movie';

  const [phase, setPhase] = useState<
    'setup' | 'join_name' | 'lobby' | 'p1' | 'handoff' | 'p2' | 'results'
  >('setup');
  const [mode, setMode] = useState<MatchMode>('solo');
  const [source, setSource] = useState<DeckSource>(
    candidates.length > 0 ? 'collection' : isMovieCollection ? 'tmdb' : 'collection'
  );

  // Filters & Deck Settings
  const [tmdbGenre, setTmdbGenre] = useState('');
  const [yearPreset, setYearPreset] = useState<YearPreset>('all');
  const [minRating, setMinRating] = useState<number>(6.5);
  const [deckSize, setDeckSize] = useState<number>(15);
  const [tmdbSort, setTmdbSort] = useState<'popularity.desc' | 'vote_average.desc'>(
    'popularity.desc'
  );

  // Deck & Local Solo / Pass-Play votes
  const [deck, setDeck] = useState<SwipeDeckItem[]>([]);
  const [index, setIndex] = useState(0);
  const [p1Votes, setP1Votes] = useState<Record<string, SwipeVote>>({});
  const [p2Votes, setP2Votes] = useState<Record<string, SwipeVote>>({});

  // Multiplayer Room (2+ phones) state
  const [playerName, setPlayerName] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem('bebetter_player_name') || '';
  });
  const [roomCode, setRoomCode] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [myParticipantId, setMyParticipantId] = useState('');
  const [roomState, setRoomState] = useState<MultiplayerRoomState | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Live 100% Match toast during multiplayer swiping
  const [liveMatchBanner, setLiveMatchBanner] = useState<string | null>(null);
  const seenFullMatchesRef = useRef<Set<string>>(new Set());

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Lock background page scroll while modal is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  // Reset when modal opens
  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }
    setErrorMsg(null);
    setSavedIds(new Set());
    setLiveMatchBanner(null);
    seenFullMatchesRef.current = new Set();

    if (initialRoomCode && initialRoomCode.trim()) {
      setMode('room');
      setRoomCode(initialRoomCode.trim().toUpperCase());
      setJoinCodeInput(initialRoomCode.trim().toUpperCase());
      setPhase('join_name');
    } else {
      setPhase('setup');
      setRoomCode('');
      setRoomState(null);
      setJoinCodeInput('');
    }
  }, [initialRoomCode, open, stopPolling]);

  // 2-second polling in Lobby and during Playing/Results for Multiplayer Rooms
  useEffect(() => {
    stopPolling();
    if (!open || mode !== 'room' || !roomCode || phase === 'setup' || phase === 'join_name') {
      return;
    }

    const poll = async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as { ok?: boolean; room?: MultiplayerRoomState };
        if (!json.ok || !json.room) return;

        setRoomState(json.room);
        if (json.room.deck.length > 0 && deck.length === 0) {
          setDeck(json.room.deck);
        }

        // Automatically transition all lobby participants when host starts the game!
        if (phase === 'lobby' && json.room.status === 'playing') {
          haptic([15, 30, 15]);
          setDeck(json.room.deck);
          setIndex(0);
          setPhase('p1');
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    void poll();
    pollTimerRef.current = setInterval(() => void poll(), 2000);
    return () => stopPolling();
  }, [deck.length, mode, open, phase, roomCode, stopPolling]);

  // Compute multiplayer rankings (100% matches + top by votes)
  const roomRankings = useMemo(() => {
    if (mode !== 'room' || !roomState) return { fullMatches: [], topByVotes: [] };
    const totalPlayers = Math.max(1, roomState.participants.length);
    const votesMap = roomState.votesByParticipant || {};

    const scored = roomState.deck
      .map((item) => {
        let likes = 0;
        let supers = 0;
        for (const p of roomState.participants) {
          const v = votesMap[p.id]?.[item.id];
          if (v === 'super') {
            likes++;
            supers++;
          } else if (v === 'like') {
            likes++;
          }
        }
        return { item, likes, supers, totalPlayers };
      })
      .filter((x) => x.likes > 0)
      .sort((a, b) => b.likes - a.likes || b.supers - a.supers);

    const fullMatches =
      totalPlayers >= 2 ? scored.filter((x) => x.likes === totalPlayers) : [];
    const topByVotes = scored.filter((x) => !fullMatches.some((f) => f.item.id === x.item.id));
    return { fullMatches, topByVotes };
  }, [mode, roomState]);

  // Trigger celebratory toast when a new 100% Match happens live!
  useEffect(() => {
    if (mode !== 'room' || phase !== 'p1') return;
    for (const fm of roomRankings.fullMatches) {
      if (!seenFullMatchesRef.current.has(fm.item.id)) {
        seenFullMatchesRef.current.add(fm.item.id);
        haptic([20, 40, 20]);
        setLiveMatchBanner(`100% Мэтч! Всем понравился «${fm.item.title}»`);
        const t = setTimeout(() => setLiveMatchBanner(null), 4500);
        return () => clearTimeout(t);
      }
    }
  }, [mode, phase, roomRankings.fullMatches]);

  const loadDeckItems = async (): Promise<SwipeDeckItem[] | null> => {
    if (source === 'collection') {
      const filtered = candidates.filter((c) => {
        const yr = extractYearFromSubtitle(c.subtitle);
        if (!matchesYearPreset(yr, yearPreset)) return false;
        if (minRating > 5 && c.rating != null && c.rating < minRating) return false;
        return true;
      });
      const pool = filtered.length > 0 ? filtered : candidates;
      if (pool.length === 0) {
        setErrorMsg(`В коллекции нет карточек со статусом «${meta.statusLabels.want}».`);
        return null;
      }
      return [...pool]
        .sort(() => Math.random() - 0.5)
        .slice(0, deckSize)
        .map(rowToDeckItem);
    }

    const params = new URLSearchParams({
      sort: tmdbSort,
      page: String(1 + Math.floor(Math.random() * 2)),
      limit: String(deckSize),
      type: 'movie',
    });
    if (tmdbGenre) params.set('genre', tmdbGenre);
    if (yearPreset !== 'all') params.set('year_preset', yearPreset);
    if (minRating > 5) params.set('min_rating', String(minRating));

    const res = await fetch(`/api/tmdb/discover?${params.toString()}`, {
      cache: 'no-store',
    });
    const json = (await res.json()) as {
      ok?: boolean;
      results?: TmdbSearchItem[];
      error?: string;
    };
    if (!res.ok || !json.ok || !Array.isArray(json.results) || json.results.length === 0) {
      setErrorMsg(
        json.error || 'По этим фильтрам ничего не найдено — попробуйте снизить рейтинг или выбрать «Все годы».'
      );
      return null;
    }
    return json.results.sort(() => Math.random() - 0.5).slice(0, deckSize).map(tmdbToDeckItem);
  };

  const persistPlayerName = (name: string) => {
    setPlayerName(name);
    try {
      window.localStorage.setItem('bebetter_player_name', name);
    } catch {
      // Ignore
    }
  };

  const handleStartFromSetup = async () => {
    haptic(12);
    setLoading(true);
    setErrorMsg(null);
    try {
      const items = await loadDeckItems();
      if (!items || items.length === 0) return;

      setDeck(items);
      setIndex(0);
      setP1Votes({});
      setP2Votes({});

      if (mode === 'room') {
        const cleanName = playerName.trim() || 'Хост';
        persistPlayerName(cleanName);
        const createRes = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source,
            deck: items,
            deckSize: items.length,
            hostName: cleanName,
          }),
        });
        const createJson = (await createRes.json()) as {
          ok?: boolean;
          code?: string;
          participantId?: string;
          room?: MultiplayerRoomState;
          error?: string;
        };
        if (!createRes.ok || !createJson.ok || !createJson.code || !createJson.room) {
          setErrorMsg(createJson.error || 'Не удалось создать комнату.');
          return;
        }
        setRoomCode(createJson.code);
        setMyParticipantId(createJson.participantId || '');
        setRoomState(createJson.room);
        setPhase('lobby');
      } else {
        setPhase('p1');
      }
    } catch {
      setErrorMsg('Ошибка сети при запуске Кино-Мэтча.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = (roomCode || joinCodeInput).trim().toUpperCase();
    const cleanName = playerName.trim() || 'Участник';
    if (!cleanCode) return;

    haptic(12);
    persistPlayerName(cleanName);
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          name: cleanName,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        participantId?: string;
        room?: MultiplayerRoomState;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.room) {
        setErrorMsg(json.error || 'Комната не найдена.');
        return;
      }
      setMode('room');
      setRoomCode(json.room.code);
      setMyParticipantId(json.participantId || '');
      setRoomState(json.room);
      setDeck(json.room.deck);
      setIndex(0);
      setPhase(json.room.status === 'playing' ? 'p1' : 'lobby');
    } catch {
      setErrorMsg('Ошибка сети при входе в комнату.');
    } finally {
      setLoading(false);
    }
  };

  const handleHostStartGame = async () => {
    if (!roomCode) return;
    haptic([12, 25]);
    setLoading(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/start`, {
        method: 'POST',
      });
      if (res.ok) {
        setIndex(0);
        setPhase('p1');
      }
    } finally {
      setLoading(false);
    }
  };

  const currentItem = deck[index] ?? null;

  const castVote = useCallback(
    (vote: SwipeVote) => {
      if (!currentItem || (phase !== 'p1' && phase !== 'p2')) return;
      haptic(vote === 'super' ? [12, 25, 12] : 10);

      if (mode === 'room' && roomCode && myParticipantId) {
        void fetch(`/api/rooms/${encodeURIComponent(roomCode)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'vote',
            participantId: myParticipantId,
            itemId: currentItem.id,
            vote,
          }),
        })
          .then((r) => r.json())
          .then((raw) => {
            const j = raw as { ok?: boolean; room?: MultiplayerRoomState };
            if (j.ok && j.room) setRoomState(j.room);
          })
          .catch(() => {});
      } else if (phase === 'p1') {
        setP1Votes((prev) => ({ ...prev, [currentItem.id]: vote }));
      } else {
        setP2Votes((prev) => ({ ...prev, [currentItem.id]: vote }));
      }

      if (index + 1 < deck.length) {
        setIndex((i) => i + 1);
      } else if (phase === 'p1' && mode === 'pass_play') {
        setPhase('handoff');
        setIndex(0);
      } else {
        if (mode === 'room' && roomCode && myParticipantId) {
          void fetch(`/api/rooms/${encodeURIComponent(roomCode)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'finish',
              participantId: myParticipantId,
            }),
          }).catch(() => {});
        }
        setPhase('results');
      }
    },
    [currentItem, deck.length, index, mode, myParticipantId, phase, roomCode]
  );

  // Keyboard controls
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (phase === 'p1' || phase === 'p2') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          castVote('skip');
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          castVote('super');
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          castVote('like');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [castVote, onClose, open, phase]);

  // Pass & Play / Solo results
  const passPlayMatches = useMemo(() => {
    if (mode !== 'pass_play') return [];
    const score = (v?: SwipeVote) => (v === 'super' ? 2 : v === 'like' ? 1 : 0);
    return deck
      .filter((item) => score(p1Votes[item.id]) > 0 && score(p2Votes[item.id]) > 0)
      .sort(
        (a, b) =>
          score(p1Votes[b.id]) +
          score(p2Votes[b.id]) -
          (score(p1Votes[a.id]) + score(p2Votes[a.id]))
      );
  }, [deck, mode, p1Votes, p2Votes]);

  const soloSuper = useMemo(
    () => deck.filter((item) => p1Votes[item.id] === 'super'),
    [deck, p1Votes]
  );
  const soloLike = useMemo(
    () => deck.filter((item) => p1Votes[item.id] === 'like'),
    [deck, p1Votes]
  );

  const shareRoomLink = async () => {
    if (!roomCode || typeof window === 'undefined') return;
    const url = `${window.location.origin}/?room=${roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      haptic(10);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Ignore
    }
  };

  const handleSaveToCollection = async (item: SwipeDeckItem) => {
    if (item.fromCollectionRow) {
      onChoose(item.fromCollectionRow);
      return;
    }
    if (!onSaveTmdbItem) return;
    setSavingId(item.id);
    try {
      await onSaveTmdbItem(item);
      setSavedIds((prev) => new Set(prev).add(item.id));
    } finally {
      setSavingId(null);
    }
  };

  const amIHost = Boolean(
    roomState?.participants.find((p) => p.id === myParticipantId)?.is_host
  );

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 m-0 z-[99999] flex h-dvh w-screen flex-col overflow-y-auto bg-[#F5F5F7] text-ink dark:bg-[#0A0A0B]"
          style={{
            paddingTop: 'calc(1rem + env(safe-area-inset-top, 0px))',
            paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          {/* Top Bar */}
          <div className="mx-auto flex w-full max-w-xl shrink-0 items-center justify-between gap-2 px-5 pb-3">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-accent" />
              <span className="text-sm font-semibold tracking-tight">Кино-Мэтч</span>
              {(phase === 'p1' || phase === 'p2') && deck.length > 0 && (
                <span className="rounded-pill bg-subtle px-2.5 py-0.5 font-mono text-[10px] text-secondary tabular-nums">
                  {index + 1}/{deck.length}
                </span>
              )}
              {mode === 'room' && roomCode && phase !== 'join_name' && (
                <button
                  type="button"
                  onClick={() => void shareRoomLink()}
                  className="inline-flex items-center gap-1 rounded-pill bg-accent/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-accent"
                >
                  <span>#{roomCode}</span>
                  {copiedLink ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {mode === 'room' &&
                roomRankings.fullMatches.length > 0 &&
                phase === 'p1' && (
                  <button
                    type="button"
                    onClick={() => setPhase('results')}
                    className="inline-flex items-center gap-1 rounded-pill bg-emerald-500/15 px-3 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Мэтч: {roomRankings.fullMatches.length}</span>
                  </button>
                )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Live 100% Match Toast */}
          <AnimatePresence>
            {liveMatchBanner && (
              <motion.div
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="mx-auto mb-2 flex w-fit items-center gap-2 rounded-pill bg-emerald-500 px-4 py-2 text-xs font-semibold text-white shadow-dock"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{liveMatchBanner}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Center Stage */}
          <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 py-2">
            {/* SETUP SCREEN */}
            {phase === 'setup' && (
              <div className="w-full max-w-md space-y-5 rounded-[30px] bg-surface p-6 shadow-dock">
                <div>
                  <h2 className="text-xl font-semibold tracking-tight text-ink">
                    Настройка Кино-Мэтча
                  </h2>
                  <p className="mt-1 text-xs text-secondary">
                    Выберите колоду, фильтры и формат — соло или в компании.
                  </p>
                </div>

                {/* Deck Source */}
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    Источник колоды
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        haptic(8);
                        setSource('collection');
                      }}
                      className={cn(
                        'flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition-colors',
                        source === 'collection'
                          ? 'bg-ink text-canvas'
                          : 'bg-subtle text-ink hover:opacity-90'
                      )}
                    >
                      <Film className="h-4 w-4" />
                      <span className="text-xs font-semibold">Моя коллекция</span>
                      <span className="font-mono text-[10px] opacity-75">
                        {candidates.length} в «{meta.statusLabels.want}»
                      </span>
                    </button>

                    {isMovieCollection && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic(8);
                          setSource('tmdb');
                        }}
                        className={cn(
                          'flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition-colors',
                          source === 'tmdb'
                            ? 'bg-ink text-canvas'
                            : 'bg-subtle text-ink hover:opacity-90'
                        )}
                      >
                        <Sparkles className="h-4 w-4" />
                        <span className="text-xs font-semibold">Каталог TMDB</span>
                        <span className="font-mono text-[10px] opacity-75">
                          Новинки и топ (RU)
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Filters: Year, Genre, Sort, Rating Slider, Deck Size */}
                <div className="space-y-3 rounded-2xl bg-canvas p-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={yearPreset}
                      onChange={(e) => setYearPreset(e.target.value as YearPreset)}
                      className="rounded-xl bg-surface px-2.5 py-2 text-xs text-ink focus:outline-none"
                    >
                      {YEAR_PRESETS.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.label}
                        </option>
                      ))}
                    </select>

                    {source === 'tmdb' ? (
                      <select
                        value={tmdbGenre}
                        onChange={(e) => setTmdbGenre(e.target.value)}
                        className="rounded-xl bg-surface px-2.5 py-2 text-xs text-ink focus:outline-none"
                      >
                        {TMDB_DISCOVER_GENRES.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="flex items-center justify-center rounded-xl bg-surface px-2.5 py-2 font-mono text-[11px] text-secondary">
                        {meta.title}
                      </div>
                    )}
                  </div>

                  {source === 'tmdb' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'popularity.desc', label: 'Популярные' },
                          { id: 'vote_average.desc', label: 'Топ рейтинга' },
                        ] as const
                      ).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setTmdbSort(s.id)}
                          className={cn(
                            'rounded-xl py-1.5 text-[11px] font-medium transition-colors',
                            tmdbSort === s.id
                              ? 'bg-ink text-canvas'
                              : 'bg-surface text-secondary hover:text-ink'
                          )}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Rating Range Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-secondary">Рейтинг от</span>
                      <span className="font-mono font-semibold text-ink">
                        ★ {minRating.toFixed(1)}+
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={9}
                      step={0.5}
                      value={minRating}
                      onChange={(e) => setMinRating(Number(e.target.value))}
                      className="w-full accent-[var(--accent)]"
                    />
                  </div>

                  {/* Deck Size Pills */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-secondary">Карточек</span>
                    <div className="flex gap-1">
                      {DECK_SIZE_OPTIONS.map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setDeckSize(sz);
                          }}
                          className={cn(
                            'rounded-pill px-2.5 py-1 font-mono text-[11px] font-medium transition-colors',
                            deckSize === sz
                              ? 'bg-ink text-canvas'
                              : 'bg-surface text-secondary hover:text-ink'
                          )}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Mode Selector */}
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    Режим игры
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'solo', label: 'Соло', icon: Flame },
                        { id: 'pass_play', label: '1 телефон', icon: Users },
                        { id: 'room', label: 'Компания 2+', icon: Smartphone },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            haptic(8);
                            setMode(m.id);
                          }}
                          className={cn(
                            'flex flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-medium transition-colors',
                            mode === m.id
                              ? 'bg-accent text-accent-fg'
                              : 'bg-subtle text-secondary hover:text-ink'
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Host Name + Join Existing Room in Company mode */}
                {mode === 'room' && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={playerName}
                      onChange={(e) => persistPlayerName(e.target.value)}
                      placeholder="Ваше имя в лобби (напр. Иван)"
                      className="w-full rounded-2xl bg-canvas px-4 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
                    />
                    <div className="flex items-center gap-2 rounded-2xl bg-canvas p-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(e.target.value)}
                        placeholder="Есть код комнаты? (напр. 4829)"
                        className="flex-1 bg-transparent px-2 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!joinCodeInput.trim() || loading}
                        onClick={() => {
                          setRoomCode(joinCodeInput.trim().toUpperCase());
                          setPhase('join_name');
                        }}
                        className="rounded-xl bg-ink px-3 py-1.5 text-[11px] font-medium text-canvas disabled:opacity-40"
                      >
                        Войти
                      </button>
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <p className="rounded-2xl bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-500">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleStartFromSetup()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-3 text-xs font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95 disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Готовим колоду…</span>
                    </>
                  ) : (
                    <span>
                      {mode === 'room' ? 'Создать лобби' : 'Начать свайпы'}
                    </span>
                  )}
                </button>
              </div>
            )}

            {/* JOIN ROOM NAME PROMPT (for guests arriving via ?room=XXXX) */}
            {phase === 'join_name' && (
              <form
                onSubmit={handleJoinRoomSubmit}
                className="w-full max-w-sm space-y-5 rounded-[30px] bg-surface p-6 text-center shadow-dock"
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
                  <Users className="h-6 w-6" />
                </div>
                <div>
                  <div className="font-mono text-xs uppercase tracking-[0.16em] text-muted">
                    Комната #{roomCode}
                  </div>
                  <h3 className="mt-1 text-xl font-semibold text-ink">Как вас подписать?</h3>
                </div>
                <input
                  type="text"
                  autoFocus
                  required
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Ваше имя (напр. Анна)"
                  className="w-full rounded-2xl bg-canvas px-4 py-3 text-center text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
                {errorMsg && (
                  <p className="rounded-xl bg-rose-500/12 px-3 py-2 text-xs text-rose-500">
                    {errorMsg}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-3 text-xs font-semibold text-accent-fg shadow-gallery disabled:opacity-60"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Войти в лобби</span>
                </button>
              </form>
            )}

            {/* MULTIPLAYER LOBBY SCREEN */}
            {phase === 'lobby' && roomState && (
              <div className="w-full max-w-md space-y-5 rounded-[30px] bg-surface p-6 text-center shadow-dock">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                    Код комнаты · {roomState.deckSize} карточек
                  </div>
                  <div className="mt-2 font-mono text-5xl font-bold tracking-[0.18em] text-ink">
                    {roomState.code}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void shareRoomLink()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-subtle py-3 text-xs font-medium text-ink transition-colors hover:opacity-90"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-500" />
                      <span>Ссылка скопирована!</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="h-4 w-4 text-accent" />
                      <span>Скопировать ссылку приглашения</span>
                    </>
                  )}
                </button>

                {/* Live Participants List */}
                <div className="space-y-2 text-left">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    <span>Участники ({roomState.participants.length})</span>
                    <span className="inline-flex items-center gap-1 text-emerald-500">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                      онлайн
                    </span>
                  </div>
                  <ul className="space-y-1.5">
                    {roomState.participants.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between rounded-2xl bg-canvas px-3.5 py-2.5 text-sm"
                      >
                        <span className="flex items-center gap-2 font-medium text-ink">
                          {p.is_host && <Crown className="h-3.5 w-3.5 text-amber-500" />}
                          <span>{p.name}</span>
                          {p.id === myParticipantId && (
                            <span className="font-mono text-[10px] text-muted">(вы)</span>
                          )}
                        </span>
                        <span className="font-mono text-[10px] text-emerald-500">готов</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {amIHost ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleHostStartGame()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-3.5 text-xs font-semibold text-accent-fg shadow-gallery disabled:opacity-60"
                  >
                    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>Начать игру для всех ({roomState.participants.length})</span>
                  </button>
                ) : (
                  <div className="flex items-center justify-center gap-2 rounded-2xl bg-canvas py-3 text-xs text-secondary">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    <span>Ждём, когда хост нажмёт «Начать игру»…</span>
                  </div>
                )}
              </div>
            )}

            {/* HANDOFF SCREEN (Pass & Play) */}
            {phase === 'handoff' && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-sm space-y-5 rounded-[30px] bg-surface p-7 text-center shadow-dock"
              >
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent">
                  <Users className="h-7 w-7" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold tracking-tight text-ink">
                    Передайте экран второму игроку
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-secondary">
                    Выбор первого игрока скрыт. Теперь второй игрок свайпает те же {deck.length}{' '}
                    карточек — в конце покажем совпадения.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    haptic(12);
                    setIndex(0);
                    setPhase('p2');
                  }}
                  className="w-full rounded-2xl bg-ink py-3 text-xs font-medium text-canvas shadow-gallery"
                >
                  Готов — начать свайпы
                </button>
              </motion.div>
            )}

            {/* RESULTS SCREEN */}
            {phase === 'results' && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full max-w-md space-y-5 py-2"
              >
                {mode === 'room' && roomState ? (
                  <>
                    <div className="text-center">
                      <div className="inline-flex items-center gap-1.5 rounded-pill bg-accent/15 px-3 py-1 font-mono text-[11px] font-medium text-accent">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Итоги комнаты #{roomState.code}</span>
                      </div>
                      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
                        {roomRankings.fullMatches.length > 0
                          ? `100% совпадений: ${roomRankings.fullMatches.length}`
                          : 'Топ по голосам компании'}
                      </h2>
                      <p className="mt-1 font-mono text-[11px] text-muted">
                        Завершили:{' '}
                        {roomState.participants.filter((p) => p.finished).length}/
                        {roomState.participants.length} участников
                      </p>
                    </div>

                    {/* 100% Matches */}
                    {roomRankings.fullMatches.length > 0 && (
                      <div className="space-y-2">
                        <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-500">
                          ★ 100% совпадение (понравилось всем)
                        </div>
                        {roomRankings.fullMatches.map(({ item, likes, totalPlayers }) => {
                          const isSaved = savedIds.has(item.id);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 shadow-gallery ring-1 ring-emerald-500/30"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="w-12 shrink-0">
                                  <CollectionCover
                                    title={item.title}
                                    coverUrl={item.cover_url}
                                    aspectClass="aspect-[2/3]"
                                    compact
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-semibold text-ink">
                                    {item.title}
                                  </div>
                                  <div className="font-mono text-[11px] text-emerald-500">
                                    ♥ {likes}/{totalPlayers} голосов
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={savingId === item.id || isSaved}
                                onClick={() => void handleSaveToCollection(item)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-accent px-3 py-1.5 text-[11px] font-medium text-accent-fg disabled:opacity-60"
                              >
                                {savingId === item.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : isSaved ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Plus className="h-3 w-3" />
                                )}
                                <span>{isSaved ? 'В коллекции' : '+ В коллекцию'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Top by Votes */}
                    {roomRankings.topByVotes.length > 0 && (
                      <div className="space-y-2">
                        <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                          Топ по голосам
                        </div>
                        {roomRankings.topByVotes.slice(0, 8).map(({ item, likes, totalPlayers }) => {
                          const isSaved = savedIds.has(item.id);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 shadow-gallery"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-ink">
                                  {item.title}
                                </div>
                                <div className="font-mono text-[11px] text-secondary">
                                  ♥ {likes}/{totalPlayers}
                                  {item.subtitle ? ` · ${item.subtitle}` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={savingId === item.id || isSaved}
                                onClick={() => void handleSaveToCollection(item)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-ink px-3 py-1.5 text-[11px] font-medium text-canvas disabled:opacity-60"
                              >
                                {isSaved ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                                <span>{isSaved ? 'Добавлено' : '+ В коллекцию'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {roomRankings.fullMatches.length === 0 &&
                      roomRankings.topByVotes.length === 0 && (
                        <p className="rounded-2xl bg-surface p-6 text-center text-xs text-secondary shadow-gallery">
                          Пока никто не поставил лайк. Результаты обновляются автоматически каждые 2 секунды.
                        </p>
                      )}
                  </>
                ) : mode === 'pass_play' ? (
                  <>
                    <div className="text-center">
                      <div className="inline-flex items-center gap-1.5 rounded-pill bg-accent/15 px-3 py-1 font-mono text-[11px] font-medium text-accent">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Совпадения (Мэтч!)</span>
                      </div>
                      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
                        {passPlayMatches.length > 0
                          ? `Найдено совпадений: ${passPlayMatches.length}`
                          : 'Совпадений пока нет'}
                      </h2>
                    </div>
                    <div className="space-y-2.5">
                      {passPlayMatches.map((item) => {
                        const isSaved = savedIds.has(item.id);
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 shadow-gallery"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-ink">
                                {item.title}
                              </div>
                              {item.subtitle && (
                                <div className="truncate text-[11px] text-secondary">
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={savingId === item.id || isSaved}
                              onClick={() => void handleSaveToCollection(item)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-accent px-3 py-1.5 text-[11px] font-medium text-accent-fg disabled:opacity-60"
                            >
                              {isSaved ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                              <span>{item.fromCollectionRow ? 'Выбрать' : isSaved ? 'Добавлено' : '+ В коллекцию'}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-center">
                      <h2 className="text-2xl font-semibold tracking-tight text-ink">
                        {soloSuper.length + soloLike.length > 0
                          ? 'Ваш выбор на вечер'
                          : 'Ничего не выбрано'}
                      </h2>
                    </div>
                    <div className="space-y-4">
                      {[
                        { label: '★ В приоритете на вечер', items: soloSuper },
                        { label: '♥ Хочу сегодня', items: soloLike },
                      ]
                        .filter((g) => g.items.length > 0)
                        .map((grp) => (
                          <div key={grp.label} className="space-y-2">
                            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                              {grp.label}
                            </div>
                            {grp.items.map((item) => {
                              const isSaved = savedIds.has(item.id);
                              return (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 shadow-gallery"
                                >
                                  <div className="min-w-0">
                                    <div className="truncate text-sm font-medium text-ink">
                                      {item.title}
                                    </div>
                                    {item.subtitle && (
                                      <div className="truncate text-[11px] text-secondary">
                                        {item.subtitle}
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={savingId === item.id || isSaved}
                                    onClick={() => void handleSaveToCollection(item)}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-ink px-3 py-1.5 text-[11px] font-medium text-canvas disabled:opacity-60"
                                  >
                                    {isSaved ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                                    <span>{item.fromCollectionRow ? 'Выбрать' : isSaved ? 'Добавлено' : '+ В коллекцию'}</span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setPhase('setup')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-subtle py-3 text-xs font-medium text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Новый раунд</span>
                </button>
              </motion.div>
            )}

            {/* ACTIVE SWIPE DECK WITH 3D CARD FLIP */}
            {(phase === 'p1' || phase === 'p2') && currentItem && (
              <div className="flex w-full flex-col items-center gap-5">
                <div className="relative flex w-full items-center justify-center">
                  <AnimatePresence mode="wait">
                    <SwipeCard3D
                      key={`${phase}-${currentItem.id}`}
                      item={currentItem}
                      isSaved={savedIds.has(currentItem.id)}
                      isSaving={savingId === currentItem.id}
                      onSwipe={castVote}
                      onSaveToCollection={(it) => void handleSaveToCollection(it)}
                    />
                  </AnimatePresence>
                </div>

                <div className="flex items-center justify-center gap-5">
                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => castVote('skip')}
                    title="Пропустить (←)"
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-surface text-rose-500 shadow-dock ring-1 ring-black/[0.05] transition-transform hover:scale-105 dark:ring-white/[0.08]"
                  >
                    <X className="h-6 w-6" />
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => castVote('super')}
                    title="В приоритет на вечер (↑)"
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-amber-500 shadow-dock ring-1 ring-black/[0.05] transition-transform hover:scale-105 dark:ring-white/[0.08]"
                  >
                    <Star className="h-5 w-5" />
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => castVote('like')}
                    title="Хочу смотреть сегодня (→)"
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-accent text-accent-fg shadow-dock transition-transform hover:scale-105"
                  >
                    <Heart className="h-6 w-6" />
                  </motion.button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
