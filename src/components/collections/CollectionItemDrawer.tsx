'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import {
  Clock,
  Eye,
  FileText,
  Heart,
  Image as ImageIcon,
  Pencil,
  Sparkles,
  Star,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { MarkdownPreview } from '@/components/ui/MarkdownPreview';
import { CollectionCover } from './CollectionCover';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSheet } from '@/lib/motion';
import type { CollectionRow, CollectionStatus } from '@/lib/schema';
import {
  DEFAULT_MOOD_TAGS,
  normalizeCollectionStatus,
  parseCsvTags,
  toggleCsvTag,
  type CollectionMeta,
} from '@/lib/collection-utils';
import { cn } from '@/lib/utils';

interface CollectionItemDrawerProps {
  item: CollectionRow | null;
  meta: CollectionMeta;
  onClose: () => void;
}

const STATUS_ORDER: CollectionStatus[] = ['want', 'in_progress', 'done', 'favorite'];

export function CollectionItemDrawer({
  item,
  meta,
  onClose,
}: CollectionItemDrawerProps) {
  const collectionsTable = useTable('collections');

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [status, setStatus] = useState<CollectionStatus>('want');
  const [rating, setRating] = useState('');
  const [durationMin, setDurationMin] = useState('');
  const [categoryTags, setCategoryTags] = useState('');
  const [moodTags, setMoodTags] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [addedBy, setAddedBy] = useState('');
  const [notesMd, setNotesMd] = useState('');
  const [mdMode, setMdMode] = useState<'edit' | 'preview'>('edit');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentItemRef = useRef<CollectionRow | null>(item);
  currentItemRef.current = item;

  useEffect(() => {
    if (!item) return;
    setTitle(item.title || '');
    setSubtitle(item.subtitle || '');
    setStatus(normalizeCollectionStatus(item.status));
    setRating(item.rating != null ? String(item.rating) : '');
    setDurationMin(item.duration_min != null ? String(item.duration_min) : '');
    setCategoryTags(item.category_tags || '');
    setMoodTags(item.mood_tags || '');
    setCoverUrl(item.cover_url || '');
    setAddedBy(item.added_by || '');
    setNotesMd(item.notes_md || '');
    setSaveState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const persistPatch = useCallback(
    async (patch: Partial<CollectionRow>) => {
      const base = currentItemRef.current;
      if (!base) return;
      setSaveState('saving');
      try {
        await collectionsTable.upsert({
          ...base,
          ...patch,
        });
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    },
    [collectionsTable]
  );

  const scheduleSave = useCallback(
    (patch: Partial<CollectionRow>) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setSaveState('saving');
      debounceRef.current = setTimeout(() => {
        void persistPatch(patch);
      }, 800);
    },
    [persistPatch]
  );

  const handleDelete = async () => {
    if (!item) return;
    haptic(12);
    await collectionsTable.remove(item.id);
    onClose();
  };

  const handleDragEndMobile = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 100 || info.velocity.y > 450) {
      haptic(10);
      onClose();
    }
  };

  const activeMoodList = parseCsvTags(moodTags);

  return (
    <AnimatePresence>
      {item && (
        <div className="fixed inset-0 z-50 flex items-end justify-end md:items-stretch">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/25 backdrop-blur-[2px] dark:bg-black/65"
          />

          <motion.aside
            initial={{ opacity: 0, x: 40, y: 40 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: 40, y: 40 }}
            transition={springSheet}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.02, bottom: 0.35 }}
            onDragEnd={handleDragEndMobile}
            dragListener={false}
            className="relative z-10 flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface text-ink shadow-dock ring-1 ring-black/[0.06] dark:border-t dark:border-white/[0.10] dark:ring-0 md:h-dvh md:max-w-[540px] md:rounded-none md:rounded-l-[28px] md:border-l md:border-t-0 md:border-white/[0.08]"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            <div className="flex shrink-0 justify-center pb-1 pt-3 md:hidden">
              <span className="h-1.5 w-10 rounded-full bg-ink/15 dark:bg-white/20" />
            </div>

            {/* Top Bar */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-subtle px-5 py-3.5">
              <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                <span>{meta.title}</span>
                {saveState === 'saving' && (
                  <span className="rounded-pill bg-subtle px-2 py-0.5 text-[10px] text-secondary">
                    Сохранение…
                  </span>
                )}
                {saveState === 'saved' && (
                  <span className="rounded-pill bg-emerald-500/12 px-2 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                    Сохранено
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  title="Удалить из коллекции"
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-accent"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary transition-colors hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
              {/* Cover Preview + Title */}
              <div className="flex gap-4">
                <div className="w-24 shrink-0 sm:w-28">
                  <CollectionCover
                    title={title || item.title}
                    subtitle={subtitle}
                    coverUrl={coverUrl}
                    categoryTags={categoryTags}
                    aspectClass={meta.aspectClass}
                    compact
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      scheduleSave({ title: e.target.value.trim() || item.title });
                    }}
                    placeholder="Название..."
                    className="w-full bg-transparent text-xl font-semibold tracking-tight text-ink placeholder:text-muted focus:outline-none"
                  />
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => {
                      setSubtitle(e.target.value);
                      scheduleSave({ subtitle: e.target.value.trim() || null });
                    }}
                    placeholder={meta.subtitlePlaceholder}
                    className="w-full bg-transparent text-xs text-secondary placeholder:text-muted focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1 pt-1">
                    {STATUS_ORDER.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          haptic(10);
                          setStatus(st);
                          void persistPatch({ status: st });
                        }}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                          status === st
                            ? st === 'favorite'
                              ? 'bg-accent text-accent-fg'
                              : 'bg-ink text-canvas'
                            : 'bg-subtle text-secondary hover:text-ink'
                        )}
                      >
                        {st === 'favorite' && <Heart className="h-2.5 w-2.5" />}
                        <span>{meta.statusLabels[st]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mood Tags */}
              <div className="space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  Настроение
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DEFAULT_MOOD_TAGS.map((mood) => {
                    const active = activeMoodList.some(
                      (m) => m.toLowerCase() === mood.toLowerCase()
                    );
                    return (
                      <button
                        key={mood}
                        type="button"
                        onClick={() => {
                          haptic(8);
                          const next = toggleCsvTag(moodTags, mood);
                          setMoodTags(next);
                          void persistPatch({ mood_tags: next || null });
                        }}
                        className={cn(
                          'rounded-pill px-3 py-1 text-xs font-medium transition-colors',
                          active
                            ? 'bg-accent text-accent-fg'
                            : 'bg-subtle text-secondary hover:text-ink'
                        )}
                      >
                        {mood}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Properties Grid */}
              <div className="space-y-2.5 rounded-2xl bg-subtle/40 p-4 text-xs">
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Star className="h-3.5 w-3.5" />
                    Рейтинг (0–10)
                  </span>
                  <div className="col-span-2 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={rating}
                      onChange={(e) => {
                        setRating(e.target.value);
                        const num = e.target.value === '' ? null : Number(e.target.value);
                        scheduleSave({
                          rating: num !== null && !Number.isNaN(num) ? num : null,
                        });
                      }}
                      placeholder="8.5"
                      className="w-20 rounded-xl bg-surface px-3 py-1.5 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
                    />
                    {[7, 8, 9, 10].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          haptic(8);
                          setRating(String(r));
                          void persistPatch({ rating: r });
                        }}
                        className={cn(
                          'rounded-pill px-2 py-1 font-mono text-[10px]',
                          Number(rating) === r
                            ? 'bg-ink text-canvas'
                            : 'bg-surface text-secondary hover:text-ink'
                        )}
                      >
                        ★ {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Clock className="h-3.5 w-3.5" />
                    {meta.durationLabel}
                  </span>
                  <div className="col-span-2">
                    <input
                      type="number"
                      min={0}
                      step={5}
                      value={durationMin}
                      onChange={(e) => {
                        setDurationMin(e.target.value);
                        const num = e.target.value === '' ? null : Number(e.target.value);
                        scheduleSave({
                          duration_min: num !== null && !Number.isNaN(num) ? num : null,
                        });
                      }}
                      placeholder="115"
                      className="w-28 rounded-xl bg-surface px-3 py-1.5 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <Tag className="h-3.5 w-3.5" />
                    Жанры / теги
                  </span>
                  <div className="col-span-2">
                    <input
                      type="text"
                      value={categoryTags}
                      onChange={(e) => {
                        setCategoryTags(e.target.value);
                        scheduleSave({ category_tags: e.target.value.trim() || null });
                      }}
                      placeholder="Sci-Fi, Драма..."
                      className="w-full rounded-xl bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-muted focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <ImageIcon className="h-3.5 w-3.5" />
                    Обложка URL
                  </span>
                  <div className="col-span-2">
                    <input
                      type="url"
                      value={coverUrl}
                      onChange={(e) => {
                        setCoverUrl(e.target.value);
                        scheduleSave({ cover_url: e.target.value.trim() || null });
                      }}
                      placeholder="https://... (необязательно)"
                      className="w-full rounded-xl bg-surface px-3 py-1.5 font-mono text-[11px] text-ink placeholder:text-muted focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="flex items-center gap-1.5 text-muted">
                    <User className="h-3.5 w-3.5" />
                    Кто добавил
                  </span>
                  <div className="col-span-2">
                    <input
                      type="text"
                      value={addedBy}
                      onChange={(e) => {
                        setAddedBy(e.target.value);
                        scheduleSave({ added_by: e.target.value.trim() || null });
                      }}
                      placeholder="Имя или рекомендация"
                      className="w-full rounded-xl bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-muted focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Personal Impressions / Markdown Notes */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-muted">
                    <FileText className="h-3.5 w-3.5 text-accent" />
                    <span>Личные заметки и впечатления</span>
                  </div>
                  <div className="inline-flex rounded-xl bg-subtle p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setMdMode('edit')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors',
                        mdMode === 'edit' ? 'bg-surface text-ink shadow-gallery' : 'text-secondary'
                      )}
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Текст</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMdMode('preview')}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors',
                        mdMode === 'preview' ? 'bg-surface text-ink shadow-gallery' : 'text-secondary'
                      )}
                    >
                      <Eye className="h-3 w-3" />
                      <span>Превью</span>
                    </button>
                  </div>
                </div>

                {mdMode === 'edit' ? (
                  <textarea
                    rows={7}
                    value={notesMd}
                    onChange={(e) => {
                      setNotesMd(e.target.value);
                      scheduleSave({ notes_md: e.target.value || null });
                    }}
                    placeholder="Впечатления, цитаты, почему стоит посмотреть или вернуться..."
                    className="w-full resize-y rounded-2xl border border-hairline bg-canvas p-4 font-mono text-[13px] leading-relaxed text-ink caret-accent placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                ) : (
                  <div className="min-h-[150px] rounded-2xl border border-hairline bg-canvas p-4">
                    <MarkdownPreview content={notesMd} />
                  </div>
                )}
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
