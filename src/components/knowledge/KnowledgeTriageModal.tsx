'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bookmark,
  CheckSquare,
  Clock,
  ExternalLink,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSheet } from '@/lib/motion';
import type { CollectionRow } from '@/lib/schema';
import { toggleCsvTag, parseCsvTags } from '@/lib/collection-utils';
import {
  getDriveViewUrl,
  getMediaPosterUrl,
  isVideoMediaItem,
} from '@/lib/knowledge-utils';
import { cn } from '@/lib/utils';

const QUICK_TAGS = ['Бизнес', 'UI/UX', 'AI', 'Здоровье', 'Продуктивность', 'Код'];
const QUICK_DURATIONS = [10, 20, 45];

interface KnowledgeTriageModalProps {
  open: boolean;
  items: CollectionRow[];
  onClose: () => void;
  onSaveToQueue: (item: CollectionRow, patch: Partial<CollectionRow>) => Promise<void>;
  onMoveToTasks: (item: CollectionRow, patch: Partial<CollectionRow>) => Promise<void>;
  onDeleteItem: (item: CollectionRow) => Promise<void>;
}

export function KnowledgeTriageModal({
  open,
  items,
  onClose,
  onSaveToQueue,
  onMoveToTasks,
  onDeleteItem,
}: KnowledgeTriageModalProps) {
  const [mounted, setMounted] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [busy, setBusy] = useState(false);

  const current = items[0] ?? null;

  const [title, setTitle] = useState('');
  const [notesMd, setNotesMd] = useState('');
  const [tags, setTags] = useState('');
  const [durationMin, setDurationMin] = useState<number>(15);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!current) return;
    setTitle(current.title || '');
    setNotesMd(current.notes_md || '');
    setTags(current.category_tags || '');
    setDurationMin(Number(current.duration_min) || 15);
    setZoomed(false);
  }, [current?.id]);

  // Lock body scroll
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const buildPatch = (): Partial<CollectionRow> => ({
    title: title.trim() || current?.title || 'Без названия',
    notes_md: notesMd.trim() || null,
    category_tags: tags.trim() || null,
    duration_min: durationMin,
  });

  const handleQueue = async () => {
    if (!current || busy) return;
    setBusy(true);
    haptic(10);
    try {
      await onSaveToQueue(current, buildPatch());
    } finally {
      setBusy(false);
    }
  };

  const handleToTasks = async () => {
    if (!current || busy) return;
    setBusy(true);
    haptic([10, 20]);
    try {
      await onMoveToTasks(current, buildPatch());
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async () => {
    if (!current || busy) return;
    setBusy(true);
    haptic(10);
    try {
      await onDeleteItem(current);
    } finally {
      setBusy(false);
    }
  };

  // Keyboard shortcuts (when not typing inside input/textarea)
  useEffect(() => {
    if (!open || !current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomed) setZoomed(false);
        else onClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '1') {
        e.preventDefault();
        void handleQueue();
      } else if (e.key === '2') {
        e.preventDefault();
        void handleToTasks();
      } else if (e.key === '3' || e.key === 'Delete') {
        e.preventDefault();
        void handleArchive();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open || !mounted) return null;

  const activeTags = parseCsvTags(tags);

  return createPortal(
    <div className="fixed inset-0 z-[99999] m-0 flex h-dvh w-screen flex-col bg-[#0A0A0B] text-white">
      {/* Top Bar */}
      <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-white">Быстрый разбор (Triage)</h2>
            <p className="font-mono text-[11px] text-white/50">
              {items.length > 0
                ? `Осталось разобрать: ${items.length} · клавиши 1 / 2 / 3`
                : 'Все входящие разобраны'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Main Content */}
      <div className="flex flex-1 items-center justify-center overflow-y-auto p-4 sm:p-6">
        {!current ? (
          <div className="max-w-sm space-y-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <CheckSquare className="h-7 w-7" />
            </div>
            <h3 className="text-lg font-semibold">Inbox Zero!</h3>
            <p className="text-sm text-white/60">
              Все входящие ресурсы и скриншоты разобраны.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-orange-500 px-5 py-2.5 text-xs font-semibold text-white"
            >
              Вернуться в Базу знаний
            </button>
          </div>
        ) : (
          <motion.div
            key={current.id}
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={springSheet}
            className="grid w-full max-w-5xl grid-cols-1 gap-5 rounded-3xl border border-white/10 bg-[#121214] p-4 shadow-2xl lg:grid-cols-12 lg:p-6"
          >
            {/* Left: Large Video Player or Screenshot Preview */}
            <div className="flex flex-col gap-2 lg:col-span-6">
              {current.cover_url && isVideoMediaItem(current) ? (
                <div className="flex flex-col gap-2">
                  <video
                    key={current.id}
                    controls
                    playsInline
                    preload="metadata"
                    poster={getMediaPosterUrl(current.cover_url, 'w1200') || undefined}
                    src={current.cover_url}
                    className="max-h-[70vh] w-full rounded-xl border border-white/10 bg-black"
                  />
                  {getDriveViewUrl(current.cover_url) && (
                    <a
                      href={getDriveViewUrl(current.cover_url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-fit items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-orange-400" />
                      <span>Открыть в Google Drive</span>
                    </a>
                  )}
                </div>
              ) : current.cover_url ? (
                <div className="flex h-full flex-col gap-2">
                  <div
                    onClick={() => setZoomed(true)}
                    className="group relative flex h-full min-h-[240px] cursor-zoom-in items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-black/50 lg:min-h-[380px]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getMediaPosterUrl(current.cover_url, 'w1600') || current.cover_url}
                      alt={current.title}
                      className="max-h-[440px] w-full object-contain"
                    />
                    <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-xl bg-black/70 px-2.5 py-1 font-mono text-[10px] text-white/85 opacity-80 group-hover:opacity-100">
                      <ZoomIn className="h-3 w-3" />
                      Увеличить
                    </span>
                  </div>
                  {getDriveViewUrl(current.cover_url) && (
                    <a
                      href={getDriveViewUrl(current.cover_url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-fit items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-orange-400" />
                      <span>Открыть в Google Drive</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-[#1D1A18] via-[#27201A] to-[#111112] p-6 text-center">
                  <Sparkles className="h-10 w-10 text-orange-400/70" />
                  <p className="mt-3 text-sm font-medium text-white/80">{current.title}</p>
                  <p className="mt-1 font-mono text-[11px] text-white/40">Без скриншота</p>
                </div>
              )}
            </div>

            {/* Right: Editable Title, Summary, Tags, Time */}
            <div className="flex flex-col justify-between space-y-4 lg:col-span-6">
              <div className="space-y-3.5">
                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-white/45">
                    Заголовок
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#0A0A0B] px-3.5 py-2.5 text-sm font-medium text-white focus:border-orange-500/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-white/45">
                    Выжимка / Заметки (Markdown)
                  </label>
                  <textarea
                    rows={5}
                    value={notesMd}
                    onChange={(e) => setNotesMd(e.target.value)}
                    placeholder="Главная мысль, ссылка или шаги внедрения…"
                    className="w-full resize-none rounded-xl border border-white/10 bg-[#0A0A0B] px-3.5 py-2.5 text-xs leading-relaxed text-white/90 placeholder:text-white/30 focus:border-orange-500/60 focus:outline-none"
                  />
                </div>

                {/* Quick Time Presets */}
                <div>
                  <label className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-white/45">
                    <Clock className="h-3 w-3 text-orange-400" />
                    Время на изучение
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_DURATIONS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDurationMin(d)}
                        className={cn(
                          'rounded-xl px-3 py-1.5 font-mono text-xs font-medium transition-colors',
                          durationMin === d
                            ? 'bg-orange-500 text-white'
                            : 'bg-white/10 text-white/70 hover:bg-white/15'
                        )}
                      >
                        {d}m
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={600}
                      value={durationMin}
                      onChange={(e) => setDurationMin(Math.max(1, Number(e.target.value) || 15))}
                      className="w-20 rounded-xl border border-white/10 bg-[#0A0A0B] px-2.5 py-1.5 font-mono text-xs text-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Quick Category Tags */}
                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-white/45">
                    Направления / Теги
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_TAGS.map((tag) => {
                      const active = activeTags.some(
                        (t) => t.toLowerCase() === tag.toLowerCase()
                      );
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setTags((prev) => toggleCsvTag(prev, tag))}
                          className={cn(
                            'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                            active
                              ? 'bg-orange-500/20 text-orange-300 ring-1 ring-orange-400/40'
                              : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
                          )}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3 Large Decision Buttons */}
              <div className="grid grid-cols-1 gap-2 border-t border-white/10 pt-4 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleQueue()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 px-3 py-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
                >
                  <Bookmark className="h-3.5 w-3.5 text-sky-400" />
                  <span>В очередь</span>
                  <kbd className="ml-1 hidden rounded bg-white/10 px-1 font-mono text-[10px] text-white/60 sm:inline">
                    1
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToTasks()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-orange-500 px-3 py-3 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-50"
                >
                  <span>В задачи</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                  <kbd className="ml-1 hidden rounded bg-black/20 px-1 font-mono text-[10px] text-white/90 sm:inline">
                    2
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleArchive()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-rose-500/15 px-3 py-3 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Удалить</span>
                  <kbd className="ml-1 hidden rounded bg-rose-500/20 px-1 font-mono text-[10px] text-rose-200 sm:inline">
                    3
                  </kbd>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </div>

      {/* Fullscreen Screenshot Zoom Overlay */}
      {zoomed && current?.cover_url && (
        <div
          onClick={() => setZoomed(false)}
          className="fixed inset-0 z-[100000] flex cursor-zoom-out items-center justify-center bg-black/95 p-4"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={current.cover_url}
            alt={current.title}
            className="max-h-[94dvh] max-w-[94vw] rounded-xl object-contain"
          />
        </div>
      )}
    </div>,
    document.body
  );
}
