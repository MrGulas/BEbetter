'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'framer-motion';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Film,
  Heart,
  Link2,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import {
  filterFallbackCatalog,
  KINO_DURATIONS,
  KINO_ERAS,
  KINO_GENRES,
  KINO_MOODS,
  KINO_RATINGS,
  type KinoDeckConfig,
  type KinoDurationId,
  type KinoEraId,
  type KinoGenreId,
  type KinoItem,
  type KinoMediaType,
  type KinoMoodId,
  type KinoSortBy,
} from '@/lib/kinomatch-catalog';
import { cn } from '@/lib/utils';

const SOLO_LIST_KEY = 'bebetter_public_kinomatch_solo_v1';
const PARTICIPANT_KEY = 'bebetter_public_kinomatch_pid_v1';

interface RoomState {
  code: string;
  config: KinoDeckConfig;
  deck: KinoItem[];
  likes: Record<string, string[]>;
  matches: string[];
  participants: string[];
  updatedAt: number;
}

function getOrCreateParticipantId(): string {
  if (typeof window === 'undefined') return 'guest';
  try {
    const existing = window.localStorage.getItem(PARTICIPANT_KEY);
    if (existing) return existing;
    const next = `u-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(PARTICIPANT_KEY, next);
    return next;
  } catch {
    return `u-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function SwipeCard({
  item,
  isTop,
  onSwipe,
}: {
  item: KinoItem;
  isTop: boolean;
  onSwipe: (dir: 'left' | 'right') => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [showInlineTrailer, setShowInlineTrailer] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [extraOverview, setExtraOverview] = useState(item.overview);
  const [extraRuntime, setExtraRuntime] = useState<number | null>(item.durationMin);
  const [extraGenres, setExtraGenres] = useState<string[]>(item.genres);
  const [originalTitle, setOriginalTitle] = useState<string | null>(null);
  const [tagline, setTagline] = useState<string | null>(null);
  const [seasons, setSeasons] = useState<number | null>(null);
  const [trailerKey, setTrailerKey] = useState<string | null>(null);
  const fetchedDetailsRef = useRef(false);

  const draggedDistanceRef = useRef(0);
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], [-14, 0, 14]);
  const likeOpacity = useTransform(x, [35, 110], [0, 1]);
  const passOpacity = useTransform(x, [-110, -35], [1, 0]);

  useEffect(() => {
    setFlipped(false);
    setShowInlineTrailer(false);
    setExtraOverview(item.overview);
    setExtraRuntime(item.durationMin);
    setExtraGenres(item.genres);
    setOriginalTitle(null);
    setTagline(null);
    setSeasons(null);
    setTrailerKey(null);
    fetchedDetailsRef.current = false;
  }, [item]);

  // Lazily fetch TMDB details + YouTube trailer key on first flip
  useEffect(() => {
    if (!flipped || !isTop || fetchedDetailsRef.current) return;
    const numericId = item.id.replace(/^(?:m|tv)-/, '');
    if (!/^\d+$/.test(numericId)) return;

    fetchedDetailsRef.current = true;
    let cancelled = false;
    setLoadingDetails(true);
    fetch(`/api/public/kinomatch/details/${item.mediaType}/${numericId}`)
      .then((r) => r.json())
      .then((raw) => {
        const json = raw as {
          ok?: boolean;
          details?: {
            originalTitle?: string | null;
            tagline?: string | null;
            overview?: string;
            runtime?: number | null;
            seasons?: number | null;
            genres?: string[];
            trailerKey?: string | null;
          };
        };
        if (cancelled || !json.ok || !json.details) return;
        const d = json.details;
        if (d.overview) setExtraOverview(d.overview);
        if (d.runtime != null && d.runtime > 0) setExtraRuntime(d.runtime);
        if (Array.isArray(d.genres) && d.genres.length > 0) setExtraGenres(d.genres);
        if (d.originalTitle) setOriginalTitle(d.originalTitle);
        if (d.tagline) setTagline(d.tagline);
        if (d.seasons) setSeasons(d.seasons);
        if (d.trailerKey) setTrailerKey(d.trailerKey);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [flipped, isTop, item.id, item.mediaType]);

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
    if (info.offset.x > 105 || info.velocity.x > 550) {
      onSwipe('right');
    } else if (info.offset.x < -105 || info.velocity.x < -550) {
      onSwipe('left');
    }
  };

  const handleFrontTap = () => {
    if (!isTop || draggedDistanceRef.current > 12) return;
    haptic(8);
    setFlipped(true);
  };

  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${item.title} ${item.year || ''} трейлер`.trim()
  )}`;
  const trailerExternalUrl = trailerKey
    ? `https://www.youtube.com/watch?v=${trailerKey}`
    : youtubeSearchUrl;

  return (
    <motion.div
      style={isTop ? { x, rotate, perspective: 1200 } : { perspective: 1200 }}
      drag={isTop && !flipped ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.85}
      onDragStart={isTop ? handleDragStart : undefined}
      onDrag={isTop ? handleDrag : undefined}
      onDragEnd={isTop ? handleDragEnd : undefined}
      initial={isTop ? { scale: 0.96, opacity: 0 } : { scale: 0.94, y: 12, opacity: 0.7 }}
      animate={isTop ? { scale: 1, y: 0, opacity: 1 } : { scale: 0.95, y: 10, opacity: 0.55 }}
      exit={{
        x: x.get() >= 0 ? 360 : -360,
        opacity: 0,
        rotate: x.get() >= 0 ? 18 : -18,
        transition: { duration: 0.22 },
      }}
      transition={springSnappy}
      className={cn(
        'absolute inset-0 select-none',
        isTop
          ? flipped
            ? 'z-20'
            : 'z-20 cursor-grab touch-none active:cursor-grabbing'
          : 'pointer-events-none z-10'
      )}
    >
      {/* Dynamic Swipe Stamp Overlays (Front only while dragging) */}
      {isTop && !flipped && (
        <>
          <motion.div
            style={{ opacity: likeOpacity }}
            className="pointer-events-none absolute left-5 top-14 z-30 -rotate-12 rounded-2xl border-2 border-emerald-400 bg-emerald-500/20 px-4 py-1.5 font-mono text-lg font-bold tracking-wider text-emerald-300 backdrop-blur-md"
          >
            ♥ ХОЧУ
          </motion.div>
          <motion.div
            style={{ opacity: passOpacity }}
            className="pointer-events-none absolute right-5 top-14 z-30 rotate-12 rounded-2xl border-2 border-rose-400 bg-rose-500/20 px-4 py-1.5 font-mono text-lg font-bold tracking-wider text-rose-300 backdrop-blur-md"
          >
            ✕ МИМО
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
          className="absolute inset-0 overflow-hidden rounded-[28px] border border-white/15 bg-[#121214] shadow-2xl"
          style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
        >
          {/* Poster Image */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.posterUrl}
            alt={item.title}
            draggable={false}
            className="h-full w-full object-cover"
          />

          {/* Gradient Scrim */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/55 via-45% to-black/30" />

          {/* Top Metadata Badges + Flip Hint */}
          <div className="absolute inset-x-4 top-4 flex items-center justify-between gap-2">
            <span className="rounded-xl bg-black/60 px-2.5 py-1 font-mono text-[11px] font-medium text-white/95 backdrop-blur-md">
              {item.mediaType === 'tv' ? '📺 Сериал' : '🎬 Фильм'} · {item.year}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 px-2.5 py-1 font-mono text-xs font-semibold text-amber-300 ring-1 ring-amber-400/30 backdrop-blur-md">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {item.rating.toFixed(1)}
              </span>
            </div>
          </div>

          <span className="pointer-events-none absolute right-4 top-13 rounded-full bg-black/55 px-2.5 py-1 font-mono text-[10px] text-white/90 backdrop-blur-md">
            Нажмите для трейлера и описания ↻
          </span>

          {/* Bottom Info */}
          <div className="absolute inset-x-0 bottom-0 space-y-2.5 p-5">
            <div className="flex flex-wrap items-center gap-1.5">
              {item.durationMin && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/90 backdrop-blur-md">
                  <Clock className="h-3 w-3 text-orange-400" />
                  {item.mediaType === 'tv' ? `~${item.durationMin} мин/сер.` : `${item.durationMin} мин`}
                </span>
              )}
              {item.genres.slice(0, 3).map((g) => (
                <span
                  key={g}
                  className="rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/85 backdrop-blur-md"
                >
                  {g}
                </span>
              ))}
            </div>

            <h2 className="text-2xl font-bold leading-tight tracking-tight text-white drop-shadow-sm">
              {item.title}
            </h2>

            <p className="line-clamp-3 text-xs leading-relaxed text-white/75 sm:text-[13px]">
              {item.overview}
            </p>
          </div>
        </div>

        {/* BACK FACE (180deg rotated: Trailer + Full Overview + Details) */}
        <div
          className="absolute inset-0 flex flex-col overflow-hidden rounded-[28px] border border-white/15 bg-[#121214] shadow-2xl"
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
              setShowInlineTrailer(false);
              setFlipped(false);
            }}
            className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#0E0E10] px-5 py-3.5 text-left transition-colors hover:bg-white/[0.04]"
          >
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">
              {item.mediaType === 'tv' ? 'О сериале' : 'О фильме'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white">
              ↺ Вернуть постер
            </span>
          </button>

          {/* Scrollable Details + Embedded Trailer */}
          <div className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-4">
            {/* Embedded YouTube Trailer */}
            {trailerKey && showInlineTrailer ? (
              <div className="aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-black">
                <iframe
                  src={`https://www.youtube.com/embed/${trailerKey}?autoplay=1&rel=0`}
                  title={`Трейлер: ${item.title}`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full"
                />
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B0B0D]">
                <div className="relative flex h-32 items-center justify-center overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.posterUrl}
                    alt={item.title}
                    className="h-full w-full object-cover opacity-35 blur-[1px]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 to-black/30" />
                  {trailerKey ? (
                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setShowInlineTrailer(true);
                      }}
                      className="relative z-10 inline-flex items-center gap-2 rounded-full bg-orange-500 px-4 py-2 text-xs font-semibold text-white shadow-lg transition-transform hover:scale-105"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Смотреть трейлер</span>
                    </button>
                  ) : (
                    <a
                      href={trailerExternalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="relative z-10 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/25"
                    >
                      <Play className="h-3.5 w-3.5 fill-current text-orange-400" />
                      <span>Найти трейлер на YouTube</span>
                      <ExternalLink className="h-3 w-3 opacity-75" />
                    </a>
                  )}
                </div>
              </div>
            )}

            <div>
              <h3 className="text-lg font-bold leading-snug tracking-tight text-white">
                {item.title}
              </h3>
              {originalTitle && originalTitle.toLowerCase() !== item.title.toLowerCase() && (
                <p className="mt-0.5 text-xs text-white/50">{originalTitle}</p>
              )}
              {tagline && (
                <p className="mt-1 text-xs italic text-orange-300/90">«{tagline}»</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-300">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                {item.rating.toFixed(1)}
              </span>
              <span className="rounded-lg bg-white/10 px-2 py-0.5 text-white/85">{item.year}</span>
              {extraRuntime != null && extraRuntime > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-white/85">
                  <Clock className="h-3 w-3 text-orange-400" />
                  {item.mediaType === 'tv' ? `~${extraRuntime} мин/сер.` : `${extraRuntime} мин`}
                </span>
              )}
              {seasons != null && seasons > 0 && (
                <span className="rounded-lg bg-white/10 px-2 py-0.5 text-white/85">
                  {seasons} {seasons === 1 ? 'сезон' : seasons < 5 ? 'сезона' : 'сезонов'}
                </span>
              )}
              {loadingDetails && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />}
            </div>

            {extraGenres.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {extraGenres.map((g) => (
                  <span
                    key={g}
                    className="rounded-lg border border-white/10 bg-[#0B0B0D] px-2.5 py-0.5 text-[11px] text-white/75"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}

            <p className="text-[13px] leading-relaxed text-white/80">
              {extraOverview || 'Описание отсутствует.'}
            </p>
          </div>

          {/* Back Footer Actions */}
          <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#0E0E10] p-3.5">
            <a
              href={trailerExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] py-2.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
            >
              <Play className="h-3.5 w-3.5 text-orange-400" />
              <span>YouTube</span>
              <ExternalLink className="h-3 w-3 text-white/50" />
            </a>
            <button
              type="button"
              onClick={() => onSwipe('left')}
              className="inline-flex h-10 w-11 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
              aria-label="Пропустить"
            >
              <X className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSwipe('right')}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-bold text-black hover:opacity-95"
            >
              <Heart className="h-3.5 w-3.5 fill-black/20" />
              <span>Хочу</span>
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function KinoDetailModal({
  item,
  onClose,
}: {
  item: KinoItem | null;
  onClose: () => void;
}) {
  const [showInlineTrailer, setShowInlineTrailer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState('');
  const [runtime, setRuntime] = useState<number | null>(null);
  const [seasons, setSeasons] = useState<number | null>(null);
  const [genres, setGenres] = useState<string[]>([]);
  const [originalTitle, setOriginalTitle] = useState<string | null>(null);
  const [tagline, setTagline] = useState<string | null>(null);
  const [trailerKey, setTrailerKey] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setShowInlineTrailer(false);
    setOverview(item.overview || '');
    setRuntime(item.durationMin);
    setSeasons(null);
    setGenres(item.genres || []);
    setOriginalTitle(null);
    setTagline(null);
    setTrailerKey(null);

    const numericId = item.id.replace(/^(?:m|tv)-/, '');
    if (!/^\d+$/.test(numericId)) return;

    let cancelled = false;
    setLoading(true);
    fetch(`/api/public/kinomatch/details/${item.mediaType}/${numericId}`)
      .then((r) => r.json())
      .then((raw) => {
        const json = raw as {
          ok?: boolean;
          details?: {
            originalTitle?: string | null;
            tagline?: string | null;
            overview?: string;
            runtime?: number | null;
            seasons?: number | null;
            genres?: string[];
            trailerKey?: string | null;
          };
        };
        if (cancelled || !json.ok || !json.details) return;
        const d = json.details;
        if (d.overview) setOverview(d.overview);
        if (d.runtime != null && d.runtime > 0) setRuntime(d.runtime);
        if (d.seasons) setSeasons(d.seasons);
        if (Array.isArray(d.genres) && d.genres.length > 0) setGenres(d.genres);
        if (d.originalTitle) setOriginalTitle(d.originalTitle);
        if (d.tagline) setTagline(d.tagline);
        if (d.trailerKey) setTrailerKey(d.trailerKey);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  const youtubeSearchUrl = item
    ? `https://www.youtube.com/results?search_query=${encodeURIComponent(
        `${item.title} ${item.year || ''} трейлер`.trim()
      )}`
    : '#';
  const trailerExternalUrl = trailerKey
    ? `https://www.youtube.com/watch?v=${trailerKey}`
    : youtubeSearchUrl;

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-md sm:items-center sm:p-5"
        >
          <motion.div
            initial={{ scale: 0.92, y: 24, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.94, y: 16, opacity: 0 }}
            transition={springSnappy}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-[28px] border border-white/15 bg-[#121214] shadow-2xl"
          >
            {/* Header with Poster or Inline Trailer */}
            <div className="relative shrink-0 bg-black">
              {trailerKey && showInlineTrailer ? (
                <div className="aspect-video w-full">
                  <iframe
                    src={`https://www.youtube.com/embed/${trailerKey}?autoplay=1&rel=0`}
                    title={`Трейлер: ${item.title}`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full"
                  />
                </div>
              ) : (
                <div className="relative h-52 w-full overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.posterUrl}
                    alt={item.title}
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#121214] via-[#121214]/45 to-black/30" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    {trailerKey ? (
                      <button
                        type="button"
                        onClick={() => {
                          haptic(10);
                          setShowInlineTrailer(true);
                        }}
                        className="inline-flex items-center gap-2 rounded-full bg-orange-500 px-4 py-2.5 text-xs font-semibold text-white shadow-lg transition-transform hover:scale-105"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Смотреть трейлер</span>
                      </button>
                    ) : (
                      <a
                        href={trailerExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-full bg-black/65 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/20 backdrop-blur-md hover:bg-black/80"
                      >
                        <Play className="h-3.5 w-3.5 fill-current text-orange-400" />
                        <span>Трейлер на YouTube</span>
                        <ExternalLink className="h-3 w-3 opacity-70" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-xl bg-black/60 text-white/85 backdrop-blur-md transition-colors hover:bg-black/85 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-5 py-4">
              <div>
                <h3 className="text-xl font-bold leading-snug tracking-tight text-white">
                  {item.title}
                </h3>
                {originalTitle && originalTitle.toLowerCase() !== item.title.toLowerCase() && (
                  <p className="mt-0.5 text-xs text-white/50">{originalTitle}</p>
                )}
                {tagline && (
                  <p className="mt-1 text-xs italic text-orange-300/90">«{tagline}»</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                <span className="rounded-lg bg-white/10 px-2 py-0.5 text-white/90">
                  {item.mediaType === 'tv' ? '📺 Сериал' : '🎬 Фильм'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-300">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {item.rating.toFixed(1)}
                </span>
                <span className="rounded-lg bg-white/10 px-2 py-0.5 text-white/85">{item.year}</span>
                {runtime != null && runtime > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-white/85">
                    <Clock className="h-3 w-3 text-orange-400" />
                    {item.mediaType === 'tv' ? `~${runtime} мин/сер.` : `${runtime} мин`}
                  </span>
                )}
                {seasons != null && seasons > 0 && (
                  <span className="rounded-lg bg-white/10 px-2 py-0.5 text-white/85">
                    {seasons} {seasons === 1 ? 'сезон' : seasons < 5 ? 'сезона' : 'сезонов'}
                  </span>
                )}
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />}
              </div>

              {genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {genres.map((g) => (
                    <span
                      key={g}
                      className="rounded-lg border border-white/10 bg-[#0B0B0D] px-2.5 py-0.5 text-[11px] text-white/75"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              <p className="text-[13.5px] leading-relaxed text-white/85">
                {overview || 'Описание отсутствует.'}
              </p>
            </div>

            {/* Footer */}
            <div className="flex shrink-0 items-center gap-2 border-t border-white/10 bg-[#0E0E10] px-5 py-3.5">
              <a
                href={trailerExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] py-2.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
              >
                <Play className="h-3.5 w-3.5 text-orange-400" />
                <span>Открыть на YouTube</span>
                <ExternalLink className="h-3 w-3 text-white/50" />
              </a>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-orange-500 px-5 py-2.5 text-xs font-semibold text-white hover:opacity-95"
              >
                Закрыть
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function PublicKinoMatch() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlRoomCode = (searchParams.get('room') || '').trim().toUpperCase();

  const [participantId, setParticipantId] = useState('guest');
  const [mode, setMode] = useState<'solo' | 'room'>('solo');
  const [view, setView] = useState<'setup' | 'swipe' | 'list'>('setup');

  // 6 Independent Deck Filters
  const [mediaType, setMediaType] = useState<KinoMediaType>('all');
  const [selectedGenres, setSelectedGenres] = useState<KinoGenreId[]>([]);
  const [selectedMoods, setSelectedMoods] = useState<KinoMoodId[]>([]);
  const [minRating, setMinRating] = useState<number>(0);
  const [eraId, setEraId] = useState<KinoEraId>('any');
  const [durationId, setDurationId] = useState<KinoDurationId>('any');
  const [sortBy, setSortBy] = useState<KinoSortBy>('shuffle');

  const activeConfig: KinoDeckConfig = useMemo(() => {
    const era = KINO_ERAS.find((e) => e.id === eraId) ?? KINO_ERAS[0];
    const dur = KINO_DURATIONS.find((d) => d.id === durationId) ?? KINO_DURATIONS[0];
    return {
      type: mediaType,
      genres: selectedGenres,
      moods: selectedMoods,
      minRating,
      yearFrom: era.yearFrom,
      yearTo: era.yearTo,
      minDuration: dur.minDuration,
      maxDuration: dur.maxDuration,
      sortBy,
    };
  }, [durationId, eraId, mediaType, minRating, selectedGenres, selectedMoods, sortBy]);

  const hasActiveFilters =
    mediaType !== 'all' ||
    selectedGenres.length > 0 ||
    selectedMoods.length > 0 ||
    minRating > 0 ||
    eraId !== 'any' ||
    durationId !== 'any' ||
    sortBy !== 'shuffle';

  const resetAllFilters = useCallback(() => {
    haptic(8);
    setMediaType('all');
    setSelectedGenres([]);
    setSelectedMoods([]);
    setMinRating(0);
    setEraId('any');
    setDurationId('any');
    setSortBy('shuffle');
    setErrorMsg(null);
  }, []);

  const toggleGenre = (id: KinoGenreId) => {
    haptic(6);
    setSelectedGenres((prev) =>
      prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]
    );
  };

  const toggleMood = (id: KinoMoodId) => {
    haptic(6);
    setSelectedMoods((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  // Instant local match count + debounced live API count
  const localMatchCount = useMemo(
    () => filterFallbackCatalog(activeConfig, 'preview').length,
    [activeConfig]
  );
  const [liveCount, setLiveCount] = useState<number>(localMatchCount);
  const [countingLive, setCountingLive] = useState(false);

  const buildDeckQueryParams = useCallback(
    (cfg: KinoDeckConfig, extra?: Record<string, string>) => {
      const params = new URLSearchParams();
      params.set('type', cfg.type);
      if (cfg.genres.length > 0) params.set('genres', cfg.genres.join(','));
      if (cfg.moods.length > 0) params.set('moods', cfg.moods.join(','));
      if (cfg.minRating > 0) params.set('minRating', String(cfg.minRating));
      if (cfg.yearFrom !== null) params.set('yearFrom', String(cfg.yearFrom));
      if (cfg.yearTo !== null) params.set('yearTo', String(cfg.yearTo));
      if (cfg.minDuration !== null) params.set('minDuration', String(cfg.minDuration));
      if (cfg.maxDuration !== null) params.set('maxDuration', String(cfg.maxDuration));
      params.set('sortBy', cfg.sortBy);
      if (extra) {
        for (const [k, v] of Object.entries(extra)) params.set(k, v);
      }
      return params;
    },
    []
  );

  useEffect(() => {
    setLiveCount(localMatchCount);
    if (view !== 'setup') return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setCountingLive(true);
      try {
        const params = buildDeckQueryParams(activeConfig, { countOnly: '1', seed: 'count' });
        const res = await fetch(`/api/public/kinomatch/deck?${params.toString()}`, {
          cache: 'no-store',
          signal: ctrl.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as { ok?: boolean; total?: number };
          if (json.ok && typeof json.total === 'number') {
            setLiveCount(json.total);
          }
        }
      } catch {
        // Keep instant localMatchCount on abort/network error
      } finally {
        setCountingLive(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [activeConfig, buildDeckQueryParams, localMatchCount, view]);

  // Solo state
  const [deck, setDeck] = useState<KinoItem[]>([]);
  const [deckIdx, setDeckIdx] = useState(0);
  const [soloSeed, setSoloSeed] = useState('');
  const [soloPage, setSoloPage] = useState(1);
  const [soloLikes, setSoloLikes] = useState<KinoItem[]>([]);
  const [deckSource, setDeckSource] = useState<'tmdb' | 'catalog'>('tmdb');

  // Room state
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [matchModalItem, setMatchModalItem] = useState<KinoItem | null>(null);
  const [detailModalItem, setDetailModalItem] = useState<KinoItem | null>(null);
  const celebratedMatchesRef = useRef<Set<string>>(new Set());

  // UI feedback
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2600);
  }, []);

  // Init participantId & Solo likes from localStorage
  useEffect(() => {
    setParticipantId(getOrCreateParticipantId());
    try {
      const raw = window.localStorage.getItem(SOLO_LIST_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as KinoItem[];
        if (Array.isArray(parsed)) setSoloLikes(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  // Persist Solo likes to localStorage
  const saveSoloLikes = useCallback((next: KinoItem[]) => {
    setSoloLikes(next);
    try {
      window.localStorage.setItem(SOLO_LIST_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  // Join existing room by code
  const joinRoomByCode = useCallback(
    async (codeRaw: string, pid: string) => {
      const code = codeRaw.trim().toUpperCase();
      if (!code) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/public/kinomatch/rooms/${encodeURIComponent(code)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'join', participantId: pid }),
        });
        const json = (await res.json()) as { ok?: boolean; room?: RoomState; error?: string };
        if (!res.ok || !json.ok || !json.room) {
          setErrorMsg(json.error || 'Комната не найдена.');
          return;
        }
        setMode('room');
        setRoom(json.room);
        setDeck(json.room.deck);
        setDeckIdx(0);
        celebratedMatchesRef.current = new Set(json.room.matches);
        setView('swipe');
        if (urlRoomCode !== code) {
          router.replace(`/kinomatch?room=${encodeURIComponent(code)}`, { scroll: false });
        }
      } catch {
        setErrorMsg('Ошибка сети при подключении к комнате.');
      } finally {
        setLoading(false);
      }
    },
    [router, urlRoomCode]
  );

  // Auto-join if ?room=CODE is in URL
  useEffect(() => {
    if (!urlRoomCode || room?.code === urlRoomCode) return;
    const pid = getOrCreateParticipantId();
    setParticipantId(pid);
    void joinRoomByCode(urlRoomCode, pid);
  }, [joinRoomByCode, room?.code, urlRoomCode]);

  // Poll room state every 3s in Room mode to detect partner's likes & matches
  useEffect(() => {
    if (mode !== 'room' || !room?.code) return;
    const code = room.code;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/public/kinomatch/rooms/${encodeURIComponent(code)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as { ok?: boolean; room?: RoomState };
        if (!json.ok || !json.room) return;
        const fresh = json.room;
        setRoom(fresh);

        // Celebrate any newly discovered match
        for (const matchId of fresh.matches) {
          if (!celebratedMatchesRef.current.has(matchId)) {
            celebratedMatchesRef.current.add(matchId);
            const matchedItem = fresh.deck.find((d) => d.id === matchId);
            if (matchedItem) {
              haptic([15, 40, 20]);
              setMatchModalItem(matchedItem);
              break;
            }
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [mode, room?.code]);

  // Start Solo Swipe
  const startSolo = async (pageNum = 1, reuseSeed?: string) => {
    haptic(10);
    setLoading(true);
    setErrorMsg(null);
    const seed = reuseSeed || `solo-${Date.now()}`;
    try {
      const params = buildDeckQueryParams(activeConfig, {
        seed,
        page: String(pageNum),
      });
      const res = await fetch(`/api/public/kinomatch/deck?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        items?: KinoItem[];
        source?: 'tmdb' | 'catalog';
      };
      if (!res.ok || !json.ok || !json.items?.length) {
        setErrorMsg('По выбранным фильтрам ничего не найдено. Попробуйте ослабить условия.');
        return;
      }
      setMode('solo');
      setRoom(null);
      setSoloSeed(seed);
      setSoloPage(pageNum);
      setDeck(json.items);
      setDeckIdx(0);
      setDeckSource(json.source || 'tmdb');
      setView('swipe');
      if (urlRoomCode) {
        router.replace('/kinomatch', { scroll: false });
      }
    } catch {
      setErrorMsg('Ошибка сети при загрузке фильмов.');
    } finally {
      setLoading(false);
    }
  };

  // Create 2-Player Room
  const createRoom = async () => {
    haptic(12);
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/public/kinomatch/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          participantId,
          config: activeConfig,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        code?: string;
        room?: RoomState;
        source?: 'tmdb' | 'catalog';
        error?: string;
      };
      if (!res.ok || !json.ok || !json.room || !json.code) {
        setErrorMsg(json.error || 'Не удалось создать комнату.');
        return;
      }
      setMode('room');
      setRoom(json.room);
      setDeck(json.room.deck);
      setDeckIdx(0);
      setDeckSource(json.source || 'tmdb');
      celebratedMatchesRef.current = new Set();
      setView('swipe');
      router.replace(`/kinomatch?room=${encodeURIComponent(json.code)}`, { scroll: false });
      showToast(`Комната #${json.code} создана — отправьте ссылку другу!`);
    } catch {
      setErrorMsg('Ошибка сети при создании комнаты.');
    } finally {
      setLoading(false);
    }
  };

  const currentItem = deck[deckIdx] ?? null;
  const nextItem = deck[deckIdx + 1] ?? null;

  // Handle Swipe (left = pass, right = like)
  const handleSwipe = useCallback(
    async (dir: 'left' | 'right') => {
      if (!currentItem) return;
      haptic(dir === 'right' ? [10, 20] : 8);
      const swipedItem = currentItem;
      setDeckIdx((prev) => prev + 1);

      if (mode === 'solo') {
        if (dir === 'right') {
          setSoloLikes((prev) => {
            if (prev.some((x) => x.id === swipedItem.id)) return prev;
            const next = [swipedItem, ...prev];
            try {
              window.localStorage.setItem(SOLO_LIST_KEY, JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
        }
        return;
      }

      // Room mode -> send swipe to isolated D1 kinomatch_rooms
      if (room?.code) {
        try {
          const res = await fetch(`/api/public/kinomatch/rooms/${encodeURIComponent(room.code)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'swipe',
              participantId,
              movieId: swipedItem.id,
              decision: dir === 'right' ? 'like' : 'pass',
            }),
          });
          const json = (await res.json()) as {
            ok?: boolean;
            newMatch?: KinoItem | null;
            room?: RoomState;
          };
          if (json.ok && json.room) {
            setRoom(json.room);
          }
          if (json.newMatch && !celebratedMatchesRef.current.has(json.newMatch.id)) {
            celebratedMatchesRef.current.add(json.newMatch.id);
            haptic([15, 45, 20]);
            setMatchModalItem(json.newMatch);
          }
        } catch {
          // Non-fatal
        }
      }
    },
    [currentItem, mode, participantId, room?.code]
  );

  // Desktop ArrowLeft / ArrowRight hotkeys
  useEffect(() => {
    if (view !== 'swipe' || !currentItem || matchModalItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void handleSwipe('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        void handleSwipe('right');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentItem, handleSwipe, matchModalItem, view]);

  const roomMatchedItems = useMemo(() => {
    if (!room) return [];
    const set = new Set(room.matches);
    return room.deck.filter((d) => set.has(d.id));
  }, [room]);

  const copyRoomLink = async () => {
    if (!room?.code) return;
    const url = `${window.location.origin}/kinomatch?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(url);
      haptic(10);
      showToast('Ссылка на комнату скопирована!');
    } catch {
      showToast(url);
    }
  };

  const copySoloList = async () => {
    const items = mode === 'room' ? roomMatchedItems : soloLikes;
    if (items.length === 0) return;
    const text = [
      mode === 'room' && room ? `🎬 Наши мэтчи в Киномейтч (#${room.code}):` : '🎬 Мой список из Киномейтч:',
      ...items.map(
        (m, i) => `${i + 1}. ${m.title} (${m.year}) — ★ ${m.rating.toFixed(1)}`
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      haptic(10);
      showToast('Список скопирован в буфер обмена!');
    } catch {
      showToast('Не удалось скопировать');
    }
  };

  const savedListCount = mode === 'room' ? roomMatchedItems.length : soloLikes.length;

  return (
    <div className="min-h-dvh bg-[#09090B] text-white">
      {/* Subtle Ambient Background */}
      <div
        className="pointer-events-none fixed inset-0 opacity-40"
        style={{
          background:
            'radial-gradient(circle at 20% 10%, rgba(249,115,22,0.16) 0%, transparent 45%), radial-gradient(circle at 80% 90%, rgba(16,185,129,0.12) 0%, transparent 45%)',
        }}
      />

      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 pb-8 pt-4 sm:px-6">
        {/* Top Navigation Bar */}
        <header className="mb-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              haptic(8);
              setView('setup');
            }}
            className="flex items-center gap-2 rounded-2xl border border-white/10 bg-[#141417] px-3 py-2 text-left transition-colors hover:border-white/20"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-orange-500/20 text-sm">
              🎬
            </span>
            <div>
              <div className="text-sm font-semibold leading-none tracking-tight text-white">
                Киномейтч
              </div>
              <div className="mt-0.5 font-mono text-[9px] uppercase tracking-wider text-white/45">
                {mode === 'room' && room ? `Комната #${room.code}` : 'Публичный режим'}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5">
            {mode === 'room' && room && (
              <button
                type="button"
                onClick={() => void copyRoomLink()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-orange-500/35 bg-orange-500/15 px-3 text-xs font-medium text-orange-300 transition-colors hover:bg-orange-500/25"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ссылка другу</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                haptic(8);
                setView((v) => (v === 'list' ? (deck.length > 0 ? 'swipe' : 'setup') : 'list'));
              }}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors',
                view === 'list'
                  ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                  : 'border-white/10 bg-[#141417] text-white/85 hover:border-white/20'
              )}
            >
              <Heart className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                {mode === 'room' ? 'Мэтчи' : 'Мой список'} ({savedListCount})
              </span>
            </button>
          </div>
        </header>

        {/* SETUP VIEW */}
        {view === 'setup' && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={springSnappy}
            className="flex flex-1 flex-col justify-between space-y-5"
          >
            <div className="space-y-5">
              <div className="space-y-1.5 pt-1">
                <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  Что посмотреть сегодня?
                </h1>
                <p className="text-sm text-white/60">
                  Свайпай фильмы и сериалы в соло или создай комнату, чтобы найти общий мэтч с другом. Без регистрации.
                </p>
              </div>

              {/* Mode Selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    haptic(8);
                    setMode('solo');
                  }}
                  className={cn(
                    'flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all',
                    mode === 'solo'
                      ? 'border-orange-500/60 bg-orange-500/10'
                      : 'border-white/10 bg-[#141417] hover:border-white/20'
                  )}
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-orange-400">
                    <User className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-white">В соло</div>
                    <div className="mt-0.5 text-[11px] text-white/55">
                      Подобрать себе и сохранить список
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    haptic(8);
                    setMode('room');
                  }}
                  className={cn(
                    'flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all',
                    mode === 'room'
                      ? 'border-orange-500/60 bg-orange-500/10'
                      : 'border-white/10 bg-[#141417] hover:border-white/20'
                  )}
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-emerald-400">
                    <Users className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-white">С другом</div>
                    <div className="mt-0.5 text-[11px] text-white/55">
                      Общая комната и мэтч лайков
                    </div>
                  </div>
                </button>
              </div>

              {/* Join existing room quick bar */}
              {mode === 'room' && (
                <div className="rounded-2xl border border-white/10 bg-[#141417] p-3.5">
                  <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-white/45">
                    Уже есть код комнаты?
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void joinRoomByCode(joinCodeInput, participantId);
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      maxLength={6}
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      placeholder="Например: K7M2"
                      className="h-10 flex-1 rounded-xl border border-white/10 bg-[#0B0B0D] px-3.5 font-mono text-sm uppercase tracking-widest text-white placeholder:text-white/30 focus:border-orange-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={loading || joinCodeInput.trim().length < 3}
                      className="h-10 rounded-xl bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-40"
                    >
                      Войти
                    </button>
                  </form>
                </div>
              )}

              {/* 6 Independent Deck Filters */}
              <div className="space-y-4 rounded-2xl border border-white/10 bg-[#141417] p-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">
                    Настройка колоды
                  </span>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-white/70 transition-colors hover:bg-white/15 hover:text-white"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      Сбросить всё
                    </button>
                  )}
                </div>

                {/* 1. Format */}
                <div className="space-y-1.5">
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-white/45">
                    1. Формат
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#0B0B0D] p-1">
                    {(
                      [
                        ['all', 'Всё'],
                        ['movie', 'Фильмы'],
                        ['tv', 'Сериалы'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          haptic(6);
                          setMediaType(id);
                        }}
                        className={cn(
                          'rounded-lg py-2 text-xs font-medium transition-colors',
                          mediaType === id
                            ? 'bg-orange-500 text-white shadow'
                            : 'text-white/60 hover:text-white'
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Genres (Multi-select chips) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-[10px] uppercase tracking-wider text-white/45">
                      2. Жанры {selectedGenres.length > 0 ? `(${selectedGenres.length})` : ''}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(6);
                        setSelectedGenres([]);
                      }}
                      className={cn(
                        'rounded-lg px-2 py-0.5 font-mono text-[10px] transition-colors',
                        selectedGenres.length === 0
                          ? 'bg-orange-500/20 text-orange-300'
                          : 'text-white/50 hover:text-white'
                      )}
                    >
                      Все жанры
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {KINO_GENRES.map((g) => {
                      const active = selectedGenres.includes(g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => toggleGenre(g.id)}
                          className={cn(
                            'rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors',
                            active
                              ? 'border-orange-500/60 bg-orange-500/20 text-orange-200'
                              : 'border-white/10 bg-[#0B0B0D] text-white/70 hover:border-white/20 hover:text-white'
                          )}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Mood / Vibe (Multi-select) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-[10px] uppercase tracking-wider text-white/45">
                      3. Настроение / Вайб {selectedMoods.length > 0 ? `(${selectedMoods.length})` : ''}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(6);
                        setSelectedMoods([]);
                      }}
                      className={cn(
                        'rounded-lg px-2 py-0.5 font-mono text-[10px] transition-colors',
                        selectedMoods.length === 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'text-white/50 hover:text-white'
                      )}
                    >
                      Любое
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {KINO_MOODS.map((m) => {
                      const active = selectedMoods.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMood(m.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors',
                            active
                              ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                              : 'border-white/10 bg-[#0B0B0D] text-white/70 hover:border-white/20 hover:text-white'
                          )}
                        >
                          <span>{m.emoji}</span>
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Min Rating (IMDb / TMDB) */}
                <div className="space-y-1.5">
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-white/45">
                    4. Минимальная оценка
                  </label>
                  <div className="grid grid-cols-5 gap-1.5 rounded-xl bg-[#0B0B0D] p-1">
                    {KINO_RATINGS.map((r) => {
                      const active = minRating === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setMinRating(r);
                          }}
                          className={cn(
                            'inline-flex items-center justify-center gap-0.5 rounded-lg py-1.5 font-mono text-[11px] font-medium transition-colors',
                            active
                              ? 'bg-amber-500/25 text-amber-300 ring-1 ring-amber-400/40'
                              : 'text-white/60 hover:text-white'
                          )}
                        >
                          {r === 0 ? (
                            <span>Любая</span>
                          ) : (
                            <>
                              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                              <span>{r.toFixed(1)}+</span>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 5. Release Era */}
                <div className="space-y-1.5">
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-white/45">
                    5. Годы выхода
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {KINO_ERAS.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => {
                          haptic(6);
                          setEraId(e.id);
                        }}
                        className={cn(
                          'rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors',
                          eraId === e.id
                            ? 'border-white/30 bg-white/15 text-white'
                            : 'border-white/10 bg-[#0B0B0D] text-white/65 hover:border-white/20 hover:text-white'
                        )}
                      >
                        {e.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 6. Duration & Sort */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="block font-mono text-[10px] uppercase tracking-wider text-white/45">
                      6. Длительность
                    </label>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0B0B0D] p-1">
                      {KINO_DURATIONS.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setDurationId(d.id);
                          }}
                          className={cn(
                            'rounded-lg py-1.5 text-[11px] font-medium transition-colors',
                            durationId === d.id
                              ? 'bg-white/15 text-white'
                              : 'text-white/55 hover:text-white'
                          )}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-mono text-[10px] uppercase tracking-wider text-white/45">
                      Сортировка колоды
                    </label>
                    <div className="grid grid-cols-1 gap-1 rounded-xl bg-[#0B0B0D] p-1">
                      {(
                        [
                          ['shuffle', '🎲 Вперемешку'],
                          ['rating', '⭐ По рейтингу'],
                          ['newest', '🆕 Сначала новые'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setSortBy(id);
                          }}
                          className={cn(
                            'rounded-lg px-2.5 py-1 text-left text-[11px] font-medium transition-colors',
                            sortBy === id
                              ? 'bg-white/15 text-white'
                              : 'text-white/55 hover:text-white'
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {liveCount === 0 && !countingLive && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                  <span>По такой комбинации фильтров ничего не нашлось.</span>
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="shrink-0 rounded-xl bg-amber-500 px-3 py-1.5 font-semibold text-black hover:opacity-95"
                  >
                    Сбросить фильтры
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                  {errorMsg}
                </div>
              )}
            </div>

            {/* Start CTA with Live Match Count */}
            <div className="space-y-3 pt-2">
              <motion.button
                whileTap={{ scale: 0.97 }}
                transition={springSnappy}
                type="button"
                disabled={loading || liveCount === 0}
                onClick={() => (mode === 'solo' ? void startSolo(1) : void createRoom())}
                className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-orange-500 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 transition-opacity hover:opacity-95 disabled:opacity-45"
              >
                {loading || countingLive ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {mode === 'solo'
                    ? `Начать свайпать (${liveCount})`
                    : `Создать комнату и получить ссылку (${liveCount})`}
                </span>
              </motion.button>

              <div className="text-center">
                <Link
                  href="/"
                  className="font-mono text-[11px] text-white/35 transition-colors hover:text-white/70"
                >
                  ← Вернуться ко входу в BEbetter
                </Link>
              </div>
            </div>
          </motion.div>
        )}

        {/* SWIPE VIEW */}
        {view === 'swipe' && (
          <div className="flex flex-1 flex-col justify-between space-y-4">
            {/* Room / Deck Status Strip */}
            <div className="flex items-center justify-between text-xs text-white/55">
              <span className="font-mono text-[11px] tabular-nums">
                {deckIdx < deck.length
                  ? `Карточка ${deckIdx + 1} из ${deck.length}`
                  : 'Колода просмотрена'}
              </span>
              {mode === 'room' && room ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1 font-mono text-[11px] text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Участников: {Math.max(1, room.participants.length)}
                </span>
              ) : (
                <span className="font-mono text-[10px] uppercase tracking-wider text-white/40">
                  {deckSource === 'tmdb' ? 'TMDB Live' : 'Топ-каталог'}
                </span>
              )}
            </div>

            {/* Card Stack */}
            <div className="relative mx-auto w-full max-w-[390px] flex-1 min-h-[460px] max-h-[560px]">
              {currentItem ? (
                <AnimatePresence>
                  {nextItem && (
                    <SwipeCard
                      key={nextItem.id}
                      item={nextItem}
                      isTop={false}
                      onSwipe={handleSwipe}
                    />
                  )}
                  <SwipeCard
                    key={currentItem.id}
                    item={currentItem}
                    isTop={true}
                    onSwipe={handleSwipe}
                  />
                </AnimatePresence>
              ) : (
                <div className="flex h-full flex-col items-center justify-center rounded-[28px] border border-white/10 bg-[#141417] p-6 text-center">
                  <Film className="h-10 w-10 text-orange-400/80" />
                  <h3 className="mt-3 text-lg font-semibold text-white">Колода закончилась!</h3>
                  <p className="mt-1 text-xs text-white/60">
                    {mode === 'room'
                      ? `Найдено общих мэтчей: ${roomMatchedItems.length}.`
                      : `В вашем списке сохранено: ${soloLikes.length}.`}
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {mode === 'solo' && (
                      <button
                        type="button"
                        onClick={() => void startSolo(soloPage + 1, soloSeed)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2.5 text-xs font-semibold text-white"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Ещё фильмы
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setView('list')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 px-4 py-2.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/35"
                    >
                      <Heart className="h-3.5 w-3.5" />
                      Открыть список
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('setup')}
                      className="rounded-xl bg-white/10 px-4 py-2.5 text-xs font-medium text-white/85"
                    >
                      Новые фильтры
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Tactile Swipe Action Buttons */}
            {currentItem && (
              <div className="mx-auto flex w-full max-w-[390px] items-center justify-center gap-5 pt-1">
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  transition={springSnappy}
                  type="button"
                  onClick={() => void handleSwipe('left')}
                  aria-label="Пропустить (стрелка влево)"
                  className="flex h-16 w-16 items-center justify-center rounded-full border border-rose-500/35 bg-rose-500/10 text-rose-400 shadow-lg transition-colors hover:bg-rose-500/20"
                >
                  <X className="h-7 w-7" strokeWidth={2.4} />
                </motion.button>

                <button
                  type="button"
                  onClick={() => setView('setup')}
                  className="rounded-xl border border-white/10 bg-[#141417] px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-white/55 hover:text-white"
                >
                  Фильтры
                </button>

                <motion.button
                  whileTap={{ scale: 0.9 }}
                  transition={springSnappy}
                  type="button"
                  onClick={() => void handleSwipe('right')}
                  aria-label="Хочу посмотреть (стрелка вправо)"
                  className="flex h-16 w-16 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 text-emerald-400 shadow-lg transition-colors hover:bg-emerald-500/25"
                >
                  <Heart className="h-7 w-7 fill-emerald-400/25" strokeWidth={2.2} />
                </motion.button>
              </div>
            )}
          </div>
        )}

        {/* LIST / MATCHES VIEW */}
        {view === 'list' && (
          <div className="flex flex-1 flex-col space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView(deck.length > 0 ? 'swipe' : 'setup')}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <h2 className="text-lg font-semibold text-white">
                  {mode === 'room'
                    ? `Общие мэтчи (${roomMatchedItems.length})`
                    : `Мой список (${soloLikes.length})`}
                </h2>
              </div>

              <div className="flex items-center gap-1.5">
                {savedListCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void copySoloList()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Скопировать список</span>
                  </button>
                )}
                {mode === 'solo' && soloLikes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      saveSoloLikes([]);
                    }}
                    className="rounded-xl bg-white/[0.08] px-2.5 py-1.5 text-xs text-white/60 hover:text-rose-300"
                    title="Очистить список"
                  >
                    Очистить
                  </button>
                )}
              </div>
            </div>

            {savedListCount === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#141417] p-8 text-center">
                <Heart className="h-9 w-9 text-white/25" />
                <p className="mt-3 text-sm text-white/65">
                  {mode === 'room'
                    ? 'Пока нет общих мэтчей. Свайпайте дальше — как только вы с другом лайкнете один фильм, он появится здесь!'
                    : 'Список пока пуст. Свайпайте понравившиеся фильмы вправо!'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {(mode === 'room' ? roomMatchedItems : soloLikes).map((item) => (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      haptic(8);
                      setDetailModalItem(item);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setDetailModalItem(item);
                      }
                    }}
                    className="group flex cursor-pointer items-center gap-3 rounded-2xl border border-white/10 bg-[#141417] p-2.5 transition-colors hover:border-orange-500/40 hover:bg-[#18181C]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.posterUrl}
                      alt={item.title}
                      className="h-20 w-14 shrink-0 rounded-xl object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-mono text-[10px] text-white/50">
                        <span>{item.mediaType === 'tv' ? 'Сериал' : 'Фильм'}</span>
                        <span>·</span>
                        <span>{item.year}</span>
                        <span>·</span>
                        <span className="text-amber-300">★ {item.rating.toFixed(1)}</span>
                      </div>
                      <h3 className="mt-0.5 truncate text-sm font-semibold text-white transition-colors group-hover:text-orange-200">
                        {item.title}
                      </h3>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-white/55">
                        {item.overview}
                      </p>
                      <span className="mt-1 inline-block font-mono text-[10px] text-orange-400/80">
                        Подробнее и трейлер →
                      </span>
                    </div>
                    {mode === 'solo' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          haptic(8);
                          saveSoloLikes(soloLikes.filter((x) => x.id !== item.id));
                        }}
                        aria-label="Удалить из списка"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white/40 hover:bg-white/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Celebratory Match Modal */}
      <AnimatePresence>
        {matchModalItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-5 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={springSnappy}
              className="w-full max-w-sm overflow-hidden rounded-[28px] border border-emerald-500/35 bg-[#141417] shadow-2xl"
            >
              <div className="relative h-64 w-full overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={matchModalItem.posterUrl}
                  alt={matchModalItem.title}
                  className="h-full w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141417] via-[#141417]/30 to-transparent" />
                <div className="absolute left-4 top-4 rounded-xl bg-emerald-500 px-3 py-1 font-mono text-xs font-bold uppercase tracking-wider text-black shadow-lg">
                  🎉 МЭТЧ!
                </div>
              </div>

              <div className="space-y-4 p-5 text-center">
                <div>
                  <p className="text-xs font-medium text-emerald-400">
                    Вы оба выбрали этот {matchModalItem.mediaType === 'tv' ? 'сериал' : 'фильм'}!
                  </p>
                  <h3 className="mt-1 text-xl font-bold text-white">{matchModalItem.title}</h3>
                  <p className="mt-1 font-mono text-xs text-white/60">
                    {matchModalItem.year} · ★ {matchModalItem.rating.toFixed(1)}
                  </p>
                  {matchModalItem.overview && (
                    <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-white/75">
                      {matchModalItem.overview}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptic(8);
                      const chosen = matchModalItem;
                      setMatchModalItem(null);
                      setDetailModalItem(chosen);
                    }}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-orange-500/35 bg-orange-500/15 text-xs font-semibold text-orange-300 hover:bg-orange-500/25"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Подробнее и трейлер
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setMatchModalItem(null);
                      setView('list');
                    }}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 text-xs font-bold text-black hover:opacity-95"
                  >
                    <Check className="h-4 w-4" />
                    Остановиться на этом
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(8);
                      setMatchModalItem(null);
                    }}
                    className="h-11 w-full rounded-xl bg-white/10 text-xs font-medium text-white hover:bg-white/15"
                  >
                    Продолжить свайпать
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Movie / Series Detail & Trailer Modal (for Matches & My List) */}
      <KinoDetailModal
        item={detailModalItem}
        onClose={() => setDetailModalItem(null)}
      />

      {/* Subtle Dark Toast */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2"
          >
            <div className="rounded-full border border-white/15 bg-[#161618]/95 px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-md">
              {toastMsg}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
