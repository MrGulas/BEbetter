'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import {
  AlertCircle,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useSuccessFeedback } from '@/components/ui/ApplePayFeedback';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Card } from '@/components/ui/Card';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import {
  cancelPhotoJob,
  clearFinishedUploads,
  enqueueTripPhotos,
  formatBytes,
  initPhotoUploadQueue,
  onPhotoUploaded,
  retryFailedUploads,
  subscribePhotoUploads,
  type PhotoBatchSnapshot,
  type PhotoQualityMode,
} from '@/lib/photo-upload-queue';
import type { TripMetadataEnvelope, TripPhoto } from '@/lib/trip-utils';
import { cn } from '@/lib/utils';

interface TripPhotosTabProps {
  tripId: string;
  token: string;
  folderId: string;
  meta: TripMetadataEnvelope;
  onPhotosUpdated: (photos: TripPhoto[]) => void;
  onDeletePhoto: (fileId: string) => Promise<void>;
  onAddParticipant: (name: string) => Promise<void>;
}

function formatEta(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  if (seconds < 60) return `~${seconds} с`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `~${m}м ${s}с`;
}

export function TripPhotosTab({
  tripId,
  token,
  folderId,
  meta,
  onPhotosUpdated,
  onDeletePhoto,
  onAddParticipant,
}: TripPhotosTabProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const deletedSet = new Set(meta.deletedPhotoIds ?? []);
  const initialFiltered = meta.photos.filter((p) => !deletedSet.has(p.id));
  const [photos, setPhotos] = useState<TripPhoto[]>(initialFiltered);

  // Author MUST be explicitly selected before uploading (no auto-filled default!)
  const [selectedAuthor, setSelectedAuthor] = useState<string | null>(null);
  const [authorShake, setAuthorShake] = useState(0);
  const [addingName, setAddingName] = useState(false);
  const [newAuthorName, setNewAuthorName] = useState('');
  const [qualityMode, setQualityMode] = useState<PhotoQualityMode>('fast');
  const [authorFilter, setAuthorFilter] = useState<string>('ALL');

  // Multi-select & batch download / delete state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [downloadingBatch, setDownloadingBatch] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [deleteConfirmTargets, setDeleteConfirmTargets] = useState<TripPhoto[] | null>(null);
  const { triggerSuccess } = useSuccessFeedback();

  // Desktop Shift+click anchor & Mobile iPhone-style swipe-to-select state
  const lastSelectedIndexRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const swipeSelectRef = useRef<{
    startIdx: number;
    startX: number;
    startY: number;
    mode: 'add' | 'remove';
    active: boolean;
    baseSet: Set<string>;
    lastIdx: number;
  } | null>(null);

  // Swipeable Lightbox state (index into `photos`)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [swipeDir, setSwipeDir] = useState<1 | -1>(1);

  const [loadingList, setLoadingList] = useState(false);
  const [queueSnap, setQueueSnap] = useState<PhotoBatchSnapshot>({
    items: [],
    totalBytes: 0,
    loadedBytes: 0,
    overallPct: 0,
    speedBytesPerSec: 0,
    etaSeconds: null,
    activeCount: 0,
    doneCount: 0,
    errorCount: 0,
    backgroundSyncSupported: false,
  });

  const participants = meta.participants.length > 0 ? meta.participants : ['Vanya'];

  useEffect(() => {
    const delSet = new Set(meta.deletedPhotoIds ?? []);
    setPhotos(meta.photos.filter((p) => !delSet.has(p.id)));
  }, [meta.deletedPhotoIds, meta.photos]);

  useEffect(() => {
    void initPhotoUploadQueue();

    const unsubQueue = subscribePhotoUploads(tripId, (snap) => {
      setQueueSnap(snap);
    });

    const unsubComplete = onPhotoUploaded((completedTripId, photo) => {
      if (completedTripId !== tripId) return;
      haptic([10, 20, 10]);
      setPhotos((prev) => {
        const next = [photo, ...prev.filter((p) => p.id !== photo.id)];
        onPhotosUpdated(next);
        return next;
      });
    });

    return () => {
      unsubQueue();
      unsubComplete();
    };
  }, [onPhotosUpdated, tripId]);

  const refreshFromDrive = async () => {
    setLoadingList(true);
    try {
      const res = await fetch(
        `/api/drive/photos?tripId=${encodeURIComponent(tripId)}&token=${encodeURIComponent(token)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const json = (await res.json()) as { photos?: TripPhoto[] };
        if (Array.isArray(json.photos)) {
          setPhotos(json.photos);
          onPhotosUpdated(json.photos);
        }
      }
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void refreshFromDrive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, token]);

  // Author filter list & visible photos (used by grid, selection & lightbox)
  const authorCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of photos) {
      const key = p.uploadedBy?.trim() || 'Без имени';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [photos]);

  const visiblePhotos = useMemo(() => {
    if (authorFilter === 'ALL') return photos;
    return photos.filter((p) => (p.uploadedBy?.trim() || 'Без имени') === authorFilter);
  }, [authorFilter, photos]);

  // Reset filter to ALL if selected author no longer has photos
  useEffect(() => {
    if (authorFilter !== 'ALL' && visiblePhotos.length === 0) {
      setAuthorFilter('ALL');
    }
  }, [authorFilter, visiblePhotos.length]);

  // Lightbox navigation helpers
  const goPrev = useCallback(() => {
    if (lightboxIndex === null || visiblePhotos.length <= 1) return;
    haptic(10);
    setSwipeDir(-1);
    setLightboxIndex((i) =>
      i === null ? null : (i - 1 + visiblePhotos.length) % visiblePhotos.length
    );
  }, [lightboxIndex, visiblePhotos.length]);

  const goNext = useCallback(() => {
    if (lightboxIndex === null || visiblePhotos.length <= 1) return;
    haptic(10);
    setSwipeDir(1);
    setLightboxIndex((i) => (i === null ? null : (i + 1) % visiblePhotos.length));
  }, [lightboxIndex, visiblePhotos.length]);

  // Keyboard navigation in Lightbox
  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, lightboxIndex]);

  const handleDragEnd = (_evt: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (visiblePhotos.length <= 1) return;
    if (info.offset.x < -55 || info.velocity.x < -400) {
      goNext();
    } else if (info.offset.x > 55 || info.velocity.x > 400) {
      goPrev();
    }
  };

  const handleUploadButtonClick = () => {
    if (!selectedAuthor) {
      haptic([20, 30, 20]);
      setAuthorShake((c) => c + 1);
      return;
    }
    haptic(10);
    inputRef.current?.click();
  };

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0 || !selectedAuthor) return;
    haptic(10);

    await enqueueTripPhotos({
      files,
      tripId,
      token,
      folderId,
      uploadedBy: selectedAuthor,
      qualityMode,
    });

    if (inputRef.current) inputRef.current.value = '';
  };

  const handleAddNewAuthor = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newAuthorName.trim();
    if (!trimmed) return;
    haptic(10);
    await onAddParticipant(trimmed);
    setSelectedAuthor(trimmed);
    setNewAuthorName('');
    setAddingName(false);
  };

  const handlePhotoClick = (photo: TripPhoto, idx: number, e: React.MouseEvent) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    // Desktop Shift+Click range selection (auto-enables selectMode if needed)
    if (e.shiftKey) {
      e.preventDefault();
      haptic(10);
      if (!selectMode) setSelectMode(true);
      const anchor = lastSelectedIndexRef.current;
      if (anchor !== null && anchor >= 0 && anchor < visiblePhotos.length) {
        const from = Math.min(anchor, idx);
        const to = Math.max(anchor, idx);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (let i = from; i <= to; i++) {
            next.add(visiblePhotos[i].id);
          }
          return next;
        });
      } else {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.add(photo.id);
          return next;
        });
        lastSelectedIndexRef.current = idx;
      }
      return;
    }

    // Ctrl/Cmd+Click on desktop also toggles selection directly
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      haptic(10);
      if (!selectMode) setSelectMode(true);
      lastSelectedIndexRef.current = idx;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(photo.id)) next.delete(photo.id);
        else next.add(photo.id);
        return next;
      });
      return;
    }

    if (selectMode) {
      haptic(10);
      lastSelectedIndexRef.current = idx;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(photo.id)) next.delete(photo.id);
        else next.add(photo.id);
        return next;
      });
      return;
    }

    haptic(10);
    setLightboxIndex(idx);
  };

  // Mobile iPhone-style swipe-to-select across the photo grid when selectMode is ON
  const handleGridTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!selectMode || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const el = (e.target as HTMLElement | null)?.closest('[data-photo-index]') as HTMLElement | null;
    if (!el) return;
    const idx = Number(el.dataset.photoIndex);
    if (!Number.isFinite(idx) || !visiblePhotos[idx]) return;

    const id = visiblePhotos[idx].id;
    swipeSelectRef.current = {
      startIdx: idx,
      startX: touch.clientX,
      startY: touch.clientY,
      mode: selectedIds.has(id) ? 'remove' : 'add',
      active: false,
      baseSet: new Set(selectedIds),
      lastIdx: idx,
    };
  };

  const handleGridTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = swipeSelectRef.current;
    if (!selectMode || !st || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - st.startX);
    const dy = Math.abs(touch.clientY - st.startY);

    // Activate drag-selection when finger glides horizontally/diagonally; leave vertical scroll untouched
    if (!st.active) {
      if (dx > 12 && dx >= dy * 0.75) {
        st.active = true;
      } else if (dy > 16) {
        swipeSelectRef.current = null;
        return;
      } else {
        return;
      }
    }

    if (st.active) {
      const targetEl = document
        .elementFromPoint(touch.clientX, touch.clientY)
        ?.closest('[data-photo-index]') as HTMLElement | null;
      if (!targetEl) return;
      const currIdx = Number(targetEl.dataset.photoIndex);
      if (!Number.isFinite(currIdx) || currIdx === st.lastIdx) return;

      st.lastIdx = currIdx;
      haptic(8);

      const from = Math.min(st.startIdx, currIdx);
      const to = Math.max(st.startIdx, currIdx);
      const next = new Set(st.baseSet);
      for (let i = from; i <= to; i++) {
        const p = visiblePhotos[i];
        if (!p) continue;
        if (st.mode === 'add') next.add(p.id);
        else next.delete(p.id);
      }
      setSelectedIds(next);
      lastSelectedIndexRef.current = currIdx;
    }
  };

  const handleGridTouchEnd = () => {
    if (swipeSelectRef.current?.active) {
      suppressNextClickRef.current = true;
    }
    swipeSelectRef.current = null;
  };

  const buildDownloadUrl = (photo: TripPhoto) =>
    `/api/drive/download?fileId=${encodeURIComponent(photo.id)}&name=${encodeURIComponent(
      photo.name
    )}&tripId=${encodeURIComponent(tripId)}&token=${encodeURIComponent(token)}`;

  const triggerSingleDownload = (photo: TripPhoto) => {
    const a = document.createElement('a');
    a.href = buildDownloadUrl(photo);
    a.download = photo.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadSelected = async () => {
    const targets = photos.filter((p) => selectedIds.has(p.id));
    if (targets.length === 0) return;
    haptic([10, 25, 10]);
    setDownloadingBatch(true);

    try {
      for (let i = 0; i < targets.length; i++) {
        triggerSingleDownload(targets[i]);
        // Small gap so browsers allow sequential multi-file downloads cleanly
        if (i < targets.length - 1) {
          await new Promise((r) => setTimeout(r, 450));
        }
      }
      setSelectMode(false);
      setSelectedIds(new Set());
    } finally {
      setDownloadingBatch(false);
    }
  };

  const requestDeleteSelected = () => {
    const targets = photos.filter((p) => selectedIds.has(p.id));
    if (targets.length === 0) return;
    haptic(10);
    setDeleteConfirmTargets(targets);
  };

  const requestDeleteSingle = (photo: TripPhoto) => {
    haptic(10);
    setDeleteConfirmTargets([photo]);
  };

  const executeConfirmedDelete = async () => {
    const targets = deleteConfirmTargets;
    if (!targets || targets.length === 0) return;

    const targetIds = new Set(targets.map((p) => p.id));
    haptic([15, 30, 15]);
    setDeletingBatch(true);
    setDeleteConfirmTargets(null);

    try {
      const nextPhotos = photos.filter((p) => !targetIds.has(p.id));
      setPhotos(nextPhotos);

      if (lightboxIndex !== null) {
        if (nextPhotos.length === 0) {
          setLightboxIndex(null);
        } else {
          setLightboxIndex(Math.min(lightboxIndex, nextPhotos.length - 1));
        }
      }

      for (const p of targets) {
        await onDeletePhoto(p.id);
      }

      setSelectedIds((prev) => {
        const next = new Set(prev);
        targetIds.forEach((id) => next.delete(id));
        return next;
      });
      if (selectMode && nextPhotos.length === 0) {
        setSelectMode(false);
      }
      triggerSuccess(
        targets.length === 1 ? 'Фото удалено' : `Удалено фото: ${targets.length}`
      );
    } finally {
      setDeletingBatch(false);
    }
  };

  const hasQueue = queueSnap.items.length > 0;
  const isUploading = queueSnap.activeCount > 0;
  const allFinishedCleanly =
    hasQueue && !isUploading && queueSnap.errorCount === 0 && queueSnap.doneCount > 0;

  const pendingPreviews = queueSnap.items.filter(
    (i) => i.stage !== 'done' && Boolean(i.previewUrl)
  );

  const activeLightboxPhoto =
    lightboxIndex !== null && visiblePhotos[lightboxIndex] ? visiblePhotos[lightboxIndex] : null;

  return (
    <div className="space-y-6">
      {/* UPLOAD COMPOSER: Clean, aligned, zero visual clutter */}
      <Card className="p-5 sm:p-6">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">
                Загрузить фотографии
              </h2>
              <p className="mt-0.5 text-xs text-secondary">
                Сохраняются в папку этой поездки на Google Диске
              </p>
            </div>
            {folderId && (
              <a
                href={`https://drive.google.com/drive/folders/${folderId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-pill bg-subtle px-3.5 text-xs font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Drive</span>
              </a>
            )}
          </div>

          {/* Author Selection — left-aligned, crystal clear */}
          <motion.div
            key={authorShake}
            animate={authorShake > 0 ? { x: [0, -8, 8, -5, 5, 0] } : { x: 0 }}
            transition={{ duration: 0.32 }}
            className={cn(
              'space-y-2.5 rounded-2xl p-4 transition-colors',
              !selectedAuthor && authorShake > 0
                ? 'bg-accent/10 ring-1 ring-accent'
                : 'bg-subtle/60'
            )}
          >
            <div className="flex items-center gap-2 text-xs font-medium text-ink">
              <UserCheck
                className={cn(
                  'h-4 w-4 shrink-0',
                  selectedAuthor ? 'text-emerald-500' : 'text-accent'
                )}
              />
              <span>
                {selectedAuthor ? `От имени: ${selectedAuthor}` : 'Кто загружает?'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {participants.map((person) => {
                const active = selectedAuthor === person;
                return (
                  <motion.button
                    key={person}
                    whileTap={{ scale: 0.94 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setSelectedAuthor(person);
                    }}
                    className={cn(
                      'inline-flex h-10 items-center gap-1.5 rounded-pill px-4 text-sm font-medium transition-colors',
                      active
                        ? 'bg-ink text-canvas shadow-gallery'
                        : 'bg-surface text-ink shadow-gallery hover:bg-subtle'
                    )}
                  >
                    {active && <Check className="h-3.5 w-3.5 text-accent" />}
                    <span>{person}</span>
                  </motion.button>
                );
              })}

              {!addingName ? (
                <button
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setAddingName(true);
                  }}
                  className="inline-flex h-10 items-center gap-1 rounded-pill border border-dashed border-muted/50 px-3.5 text-xs font-medium text-secondary transition-colors hover:border-ink hover:text-ink"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Добавить имя</span>
                </button>
              ) : (
                <form onSubmit={handleAddNewAuthor} className="flex items-center gap-1.5">
                  <input
                    autoFocus
                    type="text"
                    value={newAuthorName}
                    onChange={(e) => setNewAuthorName(e.target.value)}
                    placeholder="Ваше имя..."
                    className="h-10 w-36 rounded-pill bg-surface px-3.5 text-base text-ink shadow-gallery focus:outline-none focus:ring-2 focus:ring-accent sm:text-sm"
                  />
                  <button
                    type="submit"
                    className="flex h-10 items-center justify-center rounded-pill bg-ink px-3.5 text-xs font-medium text-canvas"
                  >
                    ОК
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingName(false)}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-muted"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </form>
              )}
            </div>
          </motion.div>

          {/* Quality Mode Switcher — full-width balanced 2-column pill */}
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-subtle/60 p-1">
            {(
              [
                { id: 'fast', label: 'Быстро · HD' },
                { id: 'original', label: 'Оригинал 100%' },
              ] as Array<{ id: PhotoQualityMode; label: string }>
            ).map((opt) => {
              const active = qualityMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setQualityMode(opt.id);
                  }}
                  className={cn(
                    'h-9 rounded-xl text-xs font-medium transition-colors',
                    active ? 'bg-surface text-ink shadow-gallery' : 'text-secondary hover:text-ink'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Primary Upload Button */}
          <div>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleSelectFiles}
              className="hidden"
            />
            <motion.button
              whileTap={{ scale: 0.98 }}
              transition={springSnappy}
              type="button"
              onClick={handleUploadButtonClick}
              className={cn(
                'flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl text-sm font-medium transition-all',
                selectedAuthor
                  ? 'bg-accent text-accent-fg shadow-gallery hover:opacity-95'
                  : 'bg-subtle text-secondary hover:text-ink'
              )}
            >
              {isUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>
                {!selectedAuthor
                  ? 'Сначала выберите ваше имя выше'
                  : isUploading
                    ? 'Добавить ещё фото в очередь'
                    : 'Выбрать и загрузить фото'}
              </span>
            </motion.button>
          </div>
        </div>
      </Card>

      {/* Live Batch Upload Progress Card + Prominent "OK" button on completion */}
      <AnimatePresence>
        {hasQueue && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={springSnappy}
          >
            <Card className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                      allFinishedCleanly
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-accent/15 text-accent'
                    )}
                  >
                    {allFinishedCleanly ? (
                      <Check className="h-5 w-5" />
                    ) : (
                      <CloudUpload className="h-5 w-5 animate-pulse" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-medium text-ink">
                      {isUploading
                        ? `Загрузка: ${queueSnap.doneCount} из ${queueSnap.items.length}`
                        : queueSnap.errorCount > 0
                          ? `Загружено ${queueSnap.doneCount} · Ошибок: ${queueSnap.errorCount}`
                          : `Готово · загружено ${queueSnap.doneCount} фото`}
                    </div>
                    <div className="mt-0.5 font-mono text-xs text-secondary">
                      {formatBytes(queueSnap.loadedBytes)} /{' '}
                      <strong className="text-ink">{formatBytes(queueSnap.totalBytes)}</strong>
                      {queueSnap.speedBytesPerSec > 0 && isUploading && (
                        <span className="text-accent">
                          {' '}
                          · {formatBytes(queueSnap.speedBytesPerSec)}/с
                        </span>
                      )}
                      {queueSnap.etaSeconds != null && isUploading && (
                        <span> · {formatEta(queueSnap.etaSeconds)}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-xl font-semibold text-ink">
                    {queueSnap.overallPct}%
                  </span>
                </div>
              </div>

              {/* Overall Progress Bar */}
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                <motion.div
                  initial={false}
                  animate={{ width: `${queueSnap.overallPct}%` }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                  className={cn(
                    'h-full rounded-full',
                    allFinishedCleanly ? 'bg-emerald-500' : 'bg-accent'
                  )}
                />
              </div>

              {isUploading && (
                <p className="text-xs text-muted">
                  {queueSnap.backgroundSyncSupported
                    ? 'Фоновая очередь активна — можно переключать вкладки или свернуть страницу.'
                    : 'Файлы сохранены в кэше браузера — можно переключать вкладки, при перезагрузке догрузка продолжится.'}
                </p>
              )}

              {/* Per-File Rows */}
              <div className="max-h-48 space-y-2 overflow-y-auto">
                {queueSnap.items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-subtle/55 px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        {item.stage === 'done' ? (
                          <Check className="h-4 w-4 shrink-0 text-emerald-500" />
                        ) : item.stage === 'error' ? (
                          <AlertCircle className="h-4 w-4 shrink-0 text-accent" />
                        ) : (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />
                        )}
                        <span className="truncate font-medium text-ink">{item.fileName}</span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 font-mono text-xs">
                        <span className="text-muted">{formatBytes(item.sizeBytes)}</span>
                        <span
                          className={cn(
                            item.stage === 'done'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.stage === 'error'
                                ? 'text-accent'
                                : 'text-ink'
                          )}
                        >
                          {item.stage === 'queued'
                            ? 'Очередь'
                            : item.stage === 'uploading'
                              ? `${item.progressPct}%`
                              : item.stage === 'saving_drive'
                                ? 'Drive…'
                                : item.stage === 'done'
                                  ? 'ОК'
                                  : 'Ошибка'}
                        </span>
                        {item.stage !== 'done' && (
                          <button
                            type="button"
                            onClick={() => void cancelPhotoJob(item.id)}
                            aria-label="Удалить из очереди"
                            className="p-1 text-muted hover:text-accent"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.stage !== 'done' && item.stage !== 'error' && (
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface">
                        <div
                          style={{ width: `${item.progressPct}%` }}
                          className="h-full rounded-full bg-accent transition-all duration-200"
                        />
                      </div>
                    )}

                    {item.error && (
                      <p className="mt-1.5 text-xs text-accent">{item.error}</p>
                    )}
                  </div>
                ))}
              </div>

              {/* Action Footer: Retry or Prominent "ОК" to dismiss */}
              {!isUploading && (
                <div className="flex items-center justify-end gap-2 pt-1">
                  {queueSnap.errorCount > 0 && (
                    <motion.button
                      whileTap={{ scale: 0.95 }}
                      transition={springSnappy}
                      type="button"
                      onClick={() => {
                        haptic(10);
                        void retryFailedUploads();
                      }}
                      className="inline-flex h-11 items-center gap-1.5 rounded-pill bg-subtle px-4 text-xs font-medium text-ink"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Повторить ошибки</span>
                    </motion.button>
                  )}

                  {queueSnap.doneCount > 0 && (
                    <motion.button
                      whileTap={{ scale: 0.95 }}
                      transition={springSnappy}
                      type="button"
                      onClick={() => {
                        haptic(10);
                        clearFinishedUploads(tripId);
                      }}
                      className="inline-flex h-11 min-w-[110px] items-center justify-center gap-2 rounded-pill bg-ink px-6 text-sm font-medium text-canvas shadow-gallery"
                    >
                      <Check className="h-4 w-4 text-accent" />
                      <span>ОК</span>
                    </motion.button>
                  )}
                </div>
              )}
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* GALLERY GRID + AUTHOR FILTERS + MULTI-SELECT */}
      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight text-ink sm:text-xl">
            Альбом поездки{' '}
            <span className="font-mono text-base font-normal text-muted">
              ({visiblePhotos.length})
            </span>
          </h2>

          <div className="flex items-center gap-2">
            {visiblePhotos.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  if (selectMode) {
                    setSelectMode(false);
                    setSelectedIds(new Set());
                  } else {
                    setSelectMode(true);
                  }
                }}
                className={cn(
                  'inline-flex h-10 items-center gap-1.5 rounded-pill px-4 text-xs font-medium transition-colors',
                  selectMode
                    ? 'bg-ink text-canvas'
                    : 'bg-subtle text-ink hover:bg-ink hover:text-canvas'
                )}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{selectMode ? 'Готово' : 'Выбрать'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void refreshFromDrive()}
              aria-label="Обновить фото"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
            >
              <RefreshCw className={`h-4 w-4 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Author Filter Pills (clean left-aligned row) */}
        {authorCounts.length > 1 && (
          <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setAuthorFilter('ALL');
                setLightboxIndex(null);
              }}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-pill px-3.5 text-xs font-medium transition-colors',
                authorFilter === 'ALL'
                  ? 'bg-ink text-canvas shadow-gallery'
                  : 'bg-subtle text-secondary hover:text-ink'
              )}
            >
              <span>Все</span>
              <span className="font-mono text-[11px] opacity-75">{photos.length}</span>
            </button>

            {authorCounts.map((a) => {
              const active = authorFilter === a.name;
              return (
                <button
                  key={a.name}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setAuthorFilter(a.name);
                    setLightboxIndex(null);
                  }}
                  className={cn(
                    'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-pill px-3.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-accent text-accent-fg shadow-gallery'
                      : 'bg-subtle text-secondary hover:text-ink'
                  )}
                >
                  <span>{a.name}</span>
                  <span className="font-mono text-[11px] opacity-80">{a.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Select Mode Helper Bar */}
        {selectMode && visiblePhotos.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-subtle/70 px-4 py-3">
            <div className="flex flex-col gap-0.5 text-xs">
              <div className="flex items-center gap-3">
                <span className="font-medium text-ink">
                  Выбрано: <span className="font-mono">{selectedIds.size}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    haptic(10);
                    const allVisibleSelected = visiblePhotos.every((p) => selectedIds.has(p.id));
                    if (allVisibleSelected) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(visiblePhotos.map((p) => p.id)));
                    }
                  }}
                  className="font-medium text-accent"
                >
                  {visiblePhotos.every((p) => selectedIds.has(p.id))
                    ? 'Снять все'
                    : 'Выбрать все'}
                </button>
              </div>
              <span className="text-[11px] text-muted">
                <span className="sm:hidden">Проведите пальцем по фото для выделения</span>
                <span className="hidden sm:inline">Shift + клик — выделить диапазон</span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <motion.button
                whileTap={{ scale: 0.95 }}
                transition={springSnappy}
                type="button"
                disabled={selectedIds.size === 0 || deletingBatch}
                onClick={requestDeleteSelected}
                className="inline-flex h-10 items-center gap-1.5 rounded-pill bg-surface px-3.5 text-xs font-medium text-accent shadow-gallery disabled:opacity-45"
              >
                {deletingBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <span>Удалить ({selectedIds.size})</span>
              </motion.button>

              <motion.button
                whileTap={{ scale: 0.95 }}
                transition={springSnappy}
                type="button"
                disabled={selectedIds.size === 0 || downloadingBatch}
                onClick={() => void handleDownloadSelected()}
                className="inline-flex h-10 items-center gap-2 rounded-pill bg-accent px-4 text-xs font-medium text-accent-fg shadow-gallery disabled:opacity-45"
              >
                {downloadingBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Скачать ({selectedIds.size})</span>
              </motion.button>
            </div>
          </div>
        )}

        {photos.length === 0 && pendingPreviews.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-hairline py-14 text-center">
            <ImageIcon className="mb-3 h-8 w-8 text-muted" />
            <p className="text-sm font-medium text-ink">Фотографий пока нет</p>
            <p className="mt-1 max-w-xs text-xs text-secondary">
              Выберите своё имя выше и добавьте первые фото из поездки.
            </p>
          </div>
        ) : (
          <div
            onTouchStart={handleGridTouchStart}
            onTouchMove={handleGridTouchMove}
            onTouchEnd={handleGridTouchEnd}
            onTouchCancel={handleGridTouchEnd}
            className={cn(
              'grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4',
              selectMode && 'select-none'
            )}
          >
            {/* Optimistic previews of uploading photos */}
            {pendingPreviews.map((item) => (
              <div
                key={`pending-${item.id}`}
                className="relative aspect-square overflow-hidden rounded-2xl bg-subtle shadow-gallery"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.previewUrl}
                  alt={item.fileName}
                  className="h-full w-full object-cover opacity-65"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 p-3 text-white">
                  <span className="font-mono text-base font-semibold">{item.progressPct}%</span>
                  <span className="mt-0.5 font-mono text-xs text-white/85">
                    {item.stage === 'saving_drive' ? 'В Drive…' : formatBytes(item.sizeBytes)}
                  </span>
                  <div className="mt-2 h-1.5 w-3/4 overflow-hidden rounded-full bg-white/25">
                    <div
                      style={{ width: `${item.progressPct}%` }}
                      className="h-full rounded-full bg-[#FF6B35] transition-all duration-200"
                    />
                  </div>
                </div>
              </div>
            ))}

            {/* Uploaded Photos (filtered by selected author) */}
            {visiblePhotos.map((photo, idx) => {
              const isSelected = selectedIds.has(photo.id);
              return (
                <motion.button
                  key={photo.id}
                  data-photo-index={idx}
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={(e) => handlePhotoClick(photo, idx, e)}
                  className={cn(
                    'group relative aspect-square overflow-hidden rounded-2xl bg-subtle shadow-gallery transition-all',
                    selectMode && isSelected && 'ring-2 ring-accent ring-offset-2 ring-offset-surface'
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={(photo.thumbUrl || photo.url).replace(/sz=w\d+/i, 'sz=w640')}
                    alt={photo.name}
                    loading="lazy"
                    decoding="async"
                    className={cn(
                      'h-full w-full object-cover transition-transform duration-300',
                      selectMode && isSelected ? 'scale-95' : 'group-hover:scale-105'
                    )}
                  />

                  {selectMode && (
                    <span
                      className={cn(
                        'absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full border-2 shadow-dock transition-colors',
                        isSelected
                          ? 'border-accent bg-accent text-white'
                          : 'border-white/90 bg-black/35 text-transparent'
                      )}
                    >
                      <Check className="h-4 w-4" strokeWidth={2.8} />
                    </span>
                  )}

                  {photo.uploadedBy && (
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent px-3 pb-2.5 pt-8 text-left">
                      <span className="block truncate text-xs font-medium text-white">
                        {photo.uploadedBy}
                      </span>
                    </div>
                  )}
                </motion.button>
              );
            })}
          </div>
        )}
      </Card>

      {/* SWIPEABLE FULLSCREEN LIGHTBOX */}
      <AnimatePresence>
        {activeLightboxPhoto && lightboxIndex !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col justify-between bg-black/95 text-white backdrop-blur-md"
          >
            {/* Lightbox Top Bar */}
            <div className="flex items-center justify-between px-4 pb-2 pt-4 sm:px-6">
              <div className="min-w-0">
                <div className="font-mono text-xs text-white/70">
                  {lightboxIndex + 1} / {visiblePhotos.length}
                  {activeLightboxPhoto.uploadedBy ? ` · ${activeLightboxPhoto.uploadedBy}` : ''}
                </div>
                <div className="truncate text-sm font-medium text-white">
                  {activeLightboxPhoto.name}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                aria-label="Закрыть просмотр"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Swipeable Image Stage */}
            <div className="relative flex flex-1 items-center justify-center overflow-hidden px-3 py-2">
              {visiblePhotos.length > 1 && (
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Предыдущее фото"
                  className="absolute left-3 z-20 hidden h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25 sm:flex"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
              )}

              <AnimatePresence mode="popLayout" initial={false} custom={swipeDir}>
                <motion.div
                  key={activeLightboxPhoto.id}
                  drag={visiblePhotos.length > 1 ? 'x' : false}
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={0.25}
                  onDragEnd={handleDragEnd}
                  initial={{ opacity: 0, x: swipeDir * 80 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -swipeDir * 80 }}
                  transition={springSnappy}
                  className="flex h-full w-full cursor-grab items-center justify-center active:cursor-grabbing"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeLightboxPhoto.thumbUrl || activeLightboxPhoto.url}
                    alt={activeLightboxPhoto.name}
                    draggable={false}
                    className="max-h-[72dvh] max-w-full select-none rounded-xl object-contain"
                  />
                </motion.div>
              </AnimatePresence>

              {visiblePhotos.length > 1 && (
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Следующее фото"
                  className="absolute right-3 z-20 hidden h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25 sm:flex"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              )}
            </div>

            {/* Lightbox Bottom Bar (Prev/Next on mobile + Download Original) */}
            <div className="flex items-center justify-between gap-3 px-4 pb-6 pt-2 sm:justify-center sm:px-6">
              {visiblePhotos.length > 1 && (
                <div className="flex items-center gap-2 sm:hidden">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Предыдущее"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Следующее"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <a
                  href={buildDownloadUrl(activeLightboxPhoto)}
                  download={activeLightboxPhoto.name}
                  className="inline-flex h-11 items-center gap-2 rounded-pill bg-white px-5 text-sm font-medium text-[#141413]"
                >
                  <Download className="h-4 w-4" />
                  <span>Скачать</span>
                </a>
                <button
                  type="button"
                  onClick={() => requestDeleteSingle(activeLightboxPhoto)}
                  className="inline-flex h-11 items-center gap-1.5 rounded-pill bg-white/15 px-4 text-sm font-medium text-white transition-colors hover:bg-[#FF6B35]"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Удалить</span>
                </button>
                <a
                  href={activeLightboxPhoto.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Открыть в Google Drive"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* DELETE CONFIRMATION MODAL / NATIVE BOTTOM SHEET */}
      <BottomSheet
        open={Boolean(deleteConfirmTargets && deleteConfirmTargets.length > 0)}
        onClose={() => setDeleteConfirmTargets(null)}
        maxWidthClass="sm:max-w-sm"
      >
        {deleteConfirmTargets && deleteConfirmTargets.length > 0 && (
          <div className="space-y-5 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent/12 text-accent">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold tracking-tight text-ink">
                  {deleteConfirmTargets.length === 1
                    ? 'Удалить эту фотографию?'
                    : `Удалить ${deleteConfirmTargets.length} фото?`}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-secondary">
                  Фото будет удалено из альбома поездки и перемещено в корзину Google Диска.
                </p>
              </div>
            </div>

            {/* Thumbnail Preview Strip */}
            <div className="flex items-center gap-2 overflow-hidden">
              {deleteConfirmTargets.slice(0, 4).map((p) => (
                <div
                  key={p.id}
                  className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-subtle"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={(p.thumbUrl || p.url).replace(/sz=w\d+/i, 'sz=w240')}
                    alt={p.name}
                    className="h-full w-full object-cover"
                  />
                </div>
              ))}
              {deleteConfirmTargets.length > 4 && (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-subtle font-mono text-xs font-semibold text-secondary">
                  +{deleteConfirmTargets.length - 4}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <motion.button
                whileTap={{ scale: 0.96 }}
                transition={springSnappy}
                type="button"
                onClick={() => {
                  haptic(10);
                  setDeleteConfirmTargets(null);
                }}
                className="flex h-12 items-center justify-center rounded-2xl bg-subtle text-sm font-medium text-ink transition-colors hover:bg-ink/10"
              >
                Отмена
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.96 }}
                transition={springSnappy}
                type="button"
                onClick={() => void executeConfirmedDelete()}
                className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-[#E05A2B] text-sm font-semibold text-white shadow-gallery hover:opacity-95"
              >
                <Trash2 className="h-4 w-4" />
                <span>Удалить</span>
              </motion.button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
