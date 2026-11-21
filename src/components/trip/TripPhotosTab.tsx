'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ExternalLink, Image as ImageIcon, Loader2, RefreshCw, Upload, X } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { TripMetadataEnvelope, TripPhoto } from '@/lib/trip-utils';

interface TripPhotosTabProps {
  tripId: string;
  token: string;
  folderId: string;
  meta: TripMetadataEnvelope;
  onPhotosUpdated: (photos: TripPhoto[]) => void;
}

export function TripPhotosTab({
  tripId,
  token,
  folderId,
  meta,
  onPhotosUpdated,
}: TripPhotosTabProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [photos, setPhotos] = useState<TripPhoto[]>(meta.photos);
  const [uploaderName, setUploaderName] = useState(meta.participants[0] || 'Vanya');
  const [uploading, setUploading] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<TripPhoto | null>(null);

  useEffect(() => {
    setPhotos(meta.photos);
  }, [meta.photos]);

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

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    haptic(10);
    setUploading(true);
    setStatusMessage(null);

    let uploadedCount = 0;
    const addedPhotos: TripPhoto[] = [];

    for (const file of files) {
      setStatusMessage(`Загружаю оригинал (${uploadedCount + 1}/${files.length}): ${file.name}`);
      const formData = new FormData();
      formData.append('file', file); // Original quality, no compression!
      formData.append('tripId', tripId);
      formData.append('token', token);
      formData.append('folderId', folderId);
      formData.append('uploadedBy', uploaderName);

      try {
        const res = await fetch('/api/drive/photos', {
          method: 'POST',
          body: formData,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          photo?: TripPhoto;
          error?: string;
        };
        if (res.ok && json.ok && json.photo) {
          uploadedCount += 1;
          addedPhotos.push(json.photo);
        } else {
          setStatusMessage(json.error || `Ошибка загрузки ${file.name}`);
        }
      } catch {
        setStatusMessage('Ошибка сети при загрузке фото в Google Drive.');
      }
    }

    if (addedPhotos.length > 0) {
      const next = [...addedPhotos, ...photos];
      setPhotos(next);
      onPhotosUpdated(next);
      haptic([10, 25, 10]);
      setStatusMessage(`Загружено оригиналов в Google Drive: ${uploadedCount}`);
    }

    setUploading(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      <Card>
        <SectionLabel
          action={
            <div className="flex flex-wrap items-center gap-2">
              {folderId && (
                <a
                  href={`https://drive.google.com/drive/folders/${folderId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-pill bg-subtle px-3 py-1.5 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Папка Drive</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => void refreshFromDrive()}
                aria-label="Обновить галерею"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              </button>
            </div>
          }
        >
          Фотогалерея · Оригиналы в Google Drive ({photos.length})
        </SectionLabel>

        {/* Upload Bar */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-subtle/55 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs text-secondary">Автор:</span>
            <select
              value={uploaderName}
              onChange={(e) => setUploaderName(e.target.value)}
              className="rounded-pill bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-gallery focus:outline-none"
            >
              {(meta.participants.length > 0 ? meta.participants : ['Vanya']).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <span className="font-mono text-[10px] text-muted">
              без сжатия · до 20 МБ / файл
            </span>
          </div>

          <div>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleUploadFiles}
              className="hidden"
            />
            <motion.button
              whileTap={{ scale: 0.94 }}
              transition={springSnappy}
              type="button"
              disabled={uploading}
              onClick={() => {
                haptic(10);
                inputRef.current?.click();
              }}
              className="inline-flex items-center gap-2 rounded-pill bg-accent px-4 py-2 text-xs font-medium text-accent-fg shadow-gallery disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{uploading ? 'Загрузка...' : 'Загрузить фото (оригинал)'}</span>
            </motion.button>
          </div>
        </div>

        {statusMessage && (
          <div className="mb-5 rounded-2xl bg-subtle px-4 py-2.5 font-mono text-xs text-ink">
            {statusMessage}
          </div>
        )}

        {/* Photo Preview Grid */}
        {photos.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-hairline py-14 text-center">
            <ImageIcon className="mb-3 h-7 w-7 text-muted" />
            <p className="text-sm font-medium text-ink">Пока нет загруженных фото</p>
            <p className="mt-1 max-w-sm text-xs text-muted">
              Загрузите оригиналы фотографий с похода — они сохранятся в общую папку Google Drive и
              появятся здесь в сетке.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {photos.map((photo) => (
              <motion.button
                key={photo.id}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => {
                  haptic(10);
                  setLightbox(photo);
                }}
                className="group relative aspect-square overflow-hidden rounded-2xl bg-subtle shadow-gallery"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.thumbUrl || photo.url}
                  alt={photo.name}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-6 text-left">
                  <div className="truncate text-[11px] font-medium text-white">{photo.name}</div>
                  {photo.uploadedBy && (
                    <div className="font-mono text-[9px] text-white/75">{photo.uploadedBy}</div>
                  )}
                </div>
              </motion.button>
            ))}
          </div>
        )}
      </Card>

      {/* Lightbox */}
      <AnimatePresence>
        {lightbox && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setLightbox(null)}
              className="fixed inset-0 bg-black/85 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative z-10 flex max-h-[90dvh] max-w-4xl flex-col items-center gap-3"
            >
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="self-end rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.url}
                alt={lightbox.name}
                className="max-h-[75dvh] rounded-2xl object-contain"
              />
              <div className="flex items-center gap-3 text-xs text-white/80">
                <span>{lightbox.name}</span>
                <a
                  href={lightbox.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-pill bg-white/15 px-3 py-1 text-white hover:bg-white/25"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Оригинал</span>
                </a>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
