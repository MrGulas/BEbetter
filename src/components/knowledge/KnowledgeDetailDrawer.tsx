'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Clock,
  ExternalLink,
  Pencil,
  Play,
  Plus,
  Star,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { MarkdownPreview } from '@/components/ui/MarkdownPreview';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSheet } from '@/lib/motion';
import type { CollectionRow } from '@/lib/schema';
import {
  getDriveViewUrl,
  getMediaPosterUrl,
  isVideoMediaItem,
  KNOWLEDGE_STATUS_META,
  KNOWLEDGE_TYPES,
  KNOWLEDGE_TYPE_META,
  normalizeKnowledgeStatus,
  normalizeKnowledgeType,
  type KnowledgeType,
} from '@/lib/knowledge-utils';
import { cn, formatDateDMY, formatMinutes } from '@/lib/utils';

interface KnowledgeDetailDrawerProps {
  item: CollectionRow | null;
  onClose: () => void;
  onUpdate: (updated: CollectionRow) => Promise<void>;
  onDelete: (item: CollectionRow) => Promise<void>;
  onAddToTasks: (item: CollectionRow) => Promise<void>;
  onStartFocus: (item: CollectionRow) => void;
}

export function KnowledgeDetailDrawer({
  item,
  onClose,
  onUpdate,
  onDelete,
  onAddToTasks,
  onStartFocus,
}: KnowledgeDetailDrawerProps) {
  const [mounted, setMounted] = useState(false);
  const [editing, setEditing] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const tasksTable = useTable('tasks');
  const timeLogsTable = useTable('time_logs');

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [notesMd, setNotesMd] = useState('');
  const [tags, setTags] = useState('');
  const [durationMin, setDurationMin] = useState(15);
  const [rating, setRating] = useState(0);
  const [status, setStatus] = useState<'inbox' | 'want' | 'in_progress' | 'done'>('want');
  const [colType, setColType] = useState<KnowledgeType>('resource');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title || '');
    setSubtitle(item.subtitle || '');
    setCoverUrl(item.cover_url || '');
    setNotesMd(item.notes_md || '');
    setTags(item.category_tags || '');
    setDurationMin(Number(item.duration_min) || 15);
    setRating(Number(item.rating) || 0);
    setStatus(normalizeKnowledgeStatus(item.status));
    setColType(normalizeKnowledgeType(item.collection_type));
    setEditing(false);
    setZoomed(false);
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomed) setZoomed(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose, zoomed]);

  // Linked tasks and focus sessions matching this resource's title
  const linkedHistory = useMemo(() => {
    if (!item?.title) return { tasks: [], logs: [] };
    const needle = item.title.trim().toLowerCase();
    const matchedTasks = tasksTable.rows.filter(
      (t) =>
        t.title.trim().toLowerCase() === needle ||
        (t.description_md && t.description_md.toLowerCase().includes(needle))
    );
    const matchedLogs = timeLogsTable.rows.filter(
      (l) =>
        (l.notes && l.notes.toLowerCase().includes(needle)) ||
        (l.project && l.project.toLowerCase() === needle)
    );
    return { tasks: matchedTasks, logs: matchedLogs };
  }, [item?.title, tasksTable.rows, timeLogsTable.rows]);

  if (!mounted) return null;

  const handleSave = async () => {
    if (!item) return;
    haptic(10);
    await onUpdate({
      ...item,
      title: title.trim() || item.title,
      subtitle: subtitle.trim() || null,
      cover_url: coverUrl.trim() || null,
      notes_md: notesMd.trim() || null,
      category_tags: tags.trim() || null,
      duration_min: durationMin,
      rating: rating || null,
      status,
      collection_type: colType,
    });
    setEditing(false);
  };

  return createPortal(
    <AnimatePresence>
      {item && (
        <div className="fixed inset-0 z-[9999] flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={springSheet}
            className="relative z-10 flex h-dvh w-full max-w-2xl flex-col border-l border-white/10 bg-[#0E0E10] text-white shadow-2xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-white/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/75">
                  {KNOWLEDGE_TYPE_META[colType].badge}
                </span>
                <span
                  className={cn(
                    'rounded-lg px-2 py-0.5 font-mono text-[10px] font-medium',
                    KNOWLEDGE_STATUS_META[status].badgeClass
                  )}
                >
                  {KNOWLEDGE_STATUS_META[status].emoji} {KNOWLEDGE_STATUS_META[status].label}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors',
                    editing
                      ? 'bg-orange-500 text-white'
                      : 'bg-white/10 text-white/80 hover:bg-white/15'
                  )}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>{editing ? 'Просмотр' : 'Редактировать'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/70 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Video Player or Zoomable Screenshot */}
              {coverUrl && isVideoMediaItem({ collection_type: colType, cover_url: coverUrl, subtitle }) ? (
                <div className="space-y-2">
                  <video
                    key={item.id}
                    controls
                    playsInline
                    preload="metadata"
                    poster={getMediaPosterUrl(coverUrl, 'w1200') || undefined}
                    src={coverUrl}
                    className="max-h-[70vh] w-full rounded-xl border border-white/10 bg-black"
                  />
                  {getDriveViewUrl(coverUrl) && (
                    <a
                      href={getDriveViewUrl(coverUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-orange-400" />
                      <span>Открыть в Google Drive</span>
                    </a>
                  )}
                </div>
              ) : coverUrl ? (
                <div className="space-y-2">
                  <div
                    onClick={() => setZoomed(true)}
                    className="group relative cursor-zoom-in overflow-hidden rounded-2xl border border-white/10 bg-black/50"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getMediaPosterUrl(coverUrl, 'w1600') || coverUrl}
                      alt={title}
                      className="max-h-[340px] w-full object-contain"
                    />
                    <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-xl bg-black/75 px-2.5 py-1 font-mono text-[10px] text-white/90">
                      <ZoomIn className="h-3 w-3" />
                      Открыть с зумом
                    </span>
                  </div>
                  {getDriveViewUrl(coverUrl) && (
                    <a
                      href={getDriveViewUrl(coverUrl)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-orange-400" />
                      <span>Открыть в Google Drive</span>
                    </a>
                  )}
                </div>
              ) : null}

              {editing ? (
                <div className="space-y-3.5">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Заголовок"
                    className="w-full rounded-xl border border-white/10 bg-[#141416] px-3.5 py-2.5 text-base font-semibold text-white focus:border-orange-500/60 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <select
                      value={colType}
                      onChange={(e) => setColType(e.target.value as KnowledgeType)}
                      className="rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-white focus:outline-none"
                    >
                      {KNOWLEDGE_TYPES.map((t) => (
                        <option key={t} value={t} className="bg-[#141416]">
                          {KNOWLEDGE_TYPE_META[t].label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value as 'inbox' | 'want' | 'in_progress' | 'done')
                      }
                      className="rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-white focus:outline-none"
                    >
                      <option value="inbox" className="bg-[#141416]">📥 Не разобрано</option>
                      <option value="want" className="bg-[#141416]">📌 В очереди</option>
                      <option value="in_progress" className="bg-[#141416]">⚡ В процессе</option>
                      <option value="done" className="bg-[#141416]">✅ Внедрено</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                      placeholder="Теги через запятую (AI, UI/UX...)"
                      className="rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-white focus:outline-none"
                    />
                    <input
                      type="number"
                      min={1}
                      value={durationMin}
                      onChange={(e) => setDurationMin(Math.max(1, Number(e.target.value) || 15))}
                      placeholder="Минуты"
                      className="rounded-xl border border-white/10 bg-[#141416] px-3 py-2 font-mono text-xs text-white focus:outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder="URL скриншота / обложки"
                    className="w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 font-mono text-xs text-white focus:outline-none"
                  />
                  <textarea
                    rows={8}
                    value={notesMd}
                    onChange={(e) => setNotesMd(e.target.value)}
                    placeholder="Markdown-заметки, выжимка, ссылки…"
                    className="w-full rounded-xl border border-white/10 bg-[#141416] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-white focus:border-orange-500/60 focus:outline-none"
                  />
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRating(n === rating ? 0 : n)}
                          className="p-1"
                        >
                          <Star
                            className={cn(
                              'h-4 w-4',
                              n <= rating ? 'fill-orange-400 text-orange-400' : 'text-white/25'
                            )}
                          />
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSave()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Сохранить
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <h2 className="text-xl font-semibold leading-snug text-white">{title}</h2>
                    {subtitle && <p className="mt-1 text-xs text-white/55">{subtitle}</p>}
                    <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[11px] text-white/60">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1">
                        <Clock className="h-3 w-3 text-orange-400" />
                        {durationMin} мин
                      </span>
                      {rating > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-orange-300">
                          ★ {rating}/5
                        </span>
                      )}
                      {item.created_at && (
                        <span className="rounded-lg bg-white/5 px-2 py-1">
                          {formatDateDMY(item.created_at)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Action Bar */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onStartFocus(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Запустить фокус</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onAddToTasks(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>В задачи на сегодня</span>
                    </button>
                    {status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => void onUpdate({ ...item, status: 'done' })}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Внедрено</span>
                      </button>
                    )}
                  </div>

                  {/* Rendered Markdown */}
                  <div className="rounded-2xl border border-white/10 bg-[#141416] p-4">
                    {notesMd ? (
                      <MarkdownPreview content={notesMd} />
                    ) : (
                      <p className="text-xs text-white/40">
                        Нет заметок. Нажмите «Редактировать», чтобы добавить выжимку или ссылки.
                      </p>
                    )}
                  </div>

                  {/* Linked Tasks & Focus Sessions History */}
                  {(linkedHistory.tasks.length > 0 || linkedHistory.logs.length > 0) && (
                    <div className="space-y-2 rounded-2xl border border-white/10 bg-[#141416] p-4">
                      <h4 className="font-mono text-[10px] uppercase tracking-wider text-white/45">
                        Связанные задачи и фокус-сессии
                      </h4>
                      {linkedHistory.tasks.map((t) => (
                        <div
                          key={t.id}
                          className="flex items-center justify-between text-xs text-white/80"
                        >
                          <span className="truncate">✅ {t.title}</span>
                          <span className="font-mono text-[10px] text-white/45">{t.status}</span>
                        </div>
                      ))}
                      {linkedHistory.logs.map((l) => (
                        <div
                          key={l.id}
                          className="flex items-center justify-between text-xs text-white/80"
                        >
                          <span className="truncate">⏱ {l.notes || l.project}</span>
                          <span className="font-mono text-[10px] text-orange-300">
                            {formatMinutes(Number(l.duration_min) || 0)} · {formatDateDMY(l.date)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex shrink-0 items-center justify-between border-t border-white/10 px-5 py-3">
              <button
                type="button"
                onClick={async () => {
                  await onDelete(item);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Удалить</span>
              </button>
              <span className="font-mono text-[10px] text-white/40">
                collections · {item.collection_type}
              </span>
            </div>
          </motion.aside>

          {/* Zoom Lightbox */}
          {zoomed && coverUrl && (
            <div
              onClick={() => setZoomed(false)}
              className="fixed inset-0 z-[100000] flex cursor-zoom-out items-center justify-center bg-black/95 p-4"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coverUrl}
                alt={title}
                className="max-h-[95dvh] max-w-[95vw] rounded-xl object-contain"
              />
            </div>
          )}
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
