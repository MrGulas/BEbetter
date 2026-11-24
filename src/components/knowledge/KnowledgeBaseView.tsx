'use client';

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Check,
  Clock,
  Dices,
  Film,
  Inbox,
  Lightbulb,
  Play,
  Plus,
  Search,
  Sparkles,
  Upload,
  Wrench,
  X,
  ZoomIn,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { useSync } from '@/components/SyncProvider';
import { useWorkTimer } from '@/components/TimerProvider';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { CollectionRow } from '@/lib/schema';
import {
  extractCleanExcerpt,
  getAllItemTags,
  getMediaPosterUrl,
  isKnowledgeItem,
  isVideoMediaItem,
  KNOWLEDGE_STATUS_META,
  KNOWLEDGE_TYPES,
  KNOWLEDGE_TYPE_META,
  normalizeKnowledgeStatus,
  normalizeKnowledgeType,
  type KnowledgeType,
} from '@/lib/knowledge-utils';
import { cn, todayISO } from '@/lib/utils';
import { KnowledgeTriageModal } from './KnowledgeTriageModal';
import { KnowledgeDetailDrawer } from './KnowledgeDetailDrawer';
import { KnowledgeUploadModal } from './KnowledgeUploadModal';

type StatusFilter = 'all' | 'inbox' | 'want' | 'in_progress' | 'done';
type TimeFilter = 'all' | 'short' | 'medium' | 'long';

function matchesTimeFilter(durationMin: number | null | undefined, filter: TimeFilter): boolean {
  if (filter === 'all') return true;
  const d = Number(durationMin) || 15;
  if (filter === 'short') return d <= 10;
  if (filter === 'medium') return d > 10 && d <= 35;
  return d > 35;
}

function TypePlaceholderIcon({ type }: { type: KnowledgeType }) {
  if (type === 'video') return <Film className="h-9 w-9 text-violet-300/80" />;
  if (type === 'idea') return <Lightbulb className="h-9 w-9 text-violet-300/80" />;
  if (type === 'article') return <BookOpen className="h-9 w-9 text-sky-300/80" />;
  if (type === 'tool') return <Wrench className="h-9 w-9 text-emerald-300/80" />;
  return <Sparkles className="h-9 w-9 text-orange-300/80" />;
}

export function KnowledgeBaseView() {
  const collections = useTable('collections');
  const tasks = useTable('tasks');
  const { notify } = useSync();
  const { startTimer } = useWorkTimer();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [query, setQuery] = useState('');

  const [triageOpen, setTriageOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [activeItem, setActiveItem] = useState<CollectionRow | null>(null);
  const [randomStepItem, setRandomStepItem] = useState<CollectionRow | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Add Resource modal state
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<KnowledgeType>('resource');
  const [newStatus, setNewStatus] = useState<'inbox' | 'want'>('want');
  const [newDuration, setNewDuration] = useState('15');
  const [newTags, setNewTags] = useState('');
  const [newCoverUrl, setNewCoverUrl] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // All knowledge base records
  const knowledgeItems = useMemo(
    () => collections.rows.filter(isKnowledgeItem),
    [collections.rows]
  );

  const inboxItems = useMemo(
    () => knowledgeItems.filter((i) => normalizeKnowledgeStatus(i.status) === 'inbox'),
    [knowledgeItems]
  );

  const statusCounts = useMemo(() => {
    const counts = { all: knowledgeItems.length, inbox: 0, want: 0, in_progress: 0, done: 0 };
    for (const item of knowledgeItems) {
      counts[normalizeKnowledgeStatus(item.status)] += 1;
    }
    return counts;
  }, [knowledgeItems]);

  // Dynamic tag chips from DB
  const allTags = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const item of knowledgeItems) {
      for (const tag of getAllItemTags(item)) {
        const key = tag.toLowerCase();
        const prev = map.get(key);
        map.set(key, { label: prev?.label ?? tag, count: (prev?.count ?? 0) + 1 });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 14)
      .map((x) => x.label);
  }, [knowledgeItems]);

  // Filtered showcase
  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return knowledgeItems.filter((item) => {
      const st = normalizeKnowledgeStatus(item.status);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!matchesTimeFilter(item.duration_min, timeFilter)) return false;
      if (selectedTag !== 'ALL') {
        const itemTags = getAllItemTags(item).map((t) => t.toLowerCase());
        if (!itemTags.includes(selectedTag.toLowerCase())) return false;
      }
      if (q) {
        const hay = `${item.title} ${item.subtitle || ''} ${item.notes_md || ''} ${
          item.category_tags || ''
        } ${item.mood_tags || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [knowledgeItems, query, selectedTag, statusFilter, timeFilter]);

  const handleAddToTasks = async (item: CollectionRow, extraPatch?: Partial<CollectionRow>) => {
    haptic(10);
    const mergedTitle = (extraPatch?.title || item.title).trim();
    const mergedNotes = extraPatch?.notes_md !== undefined ? extraPatch.notes_md : item.notes_md;
    const mergedDur = Number(extraPatch?.duration_min ?? item.duration_min) || 15;
    const firstTag = getAllItemTags({ ...item, ...extraPatch })[0] || 'База знаний';

    await tasks.upsert({
      title: mergedTitle,
      project: firstTag,
      priority: 'medium',
      status: 'todo',
      due_date: todayISO(),
      est_min: mergedDur,
      total_min: 0,
      description_md: mergedNotes || null,
    });
    await collections.upsert({
      ...item,
      ...extraPatch,
      status: 'in_progress',
    });
    notify(`«${mergedTitle}» добавлено в задачи на сегодня`, 'success');
  };

  const handleStartFocus = (item: CollectionRow) => {
    haptic([10, 20]);
    const firstTag = getAllItemTags(item)[0] || 'База знаний';
    startTimer({
      project: firstTag,
      taskId: null,
      taskTitle: item.title,
      goalId: null,
      goalTitle: null,
      notes: item.title,
    });
    if (normalizeKnowledgeStatus(item.status) === 'want') {
      void collections.upsert({ ...item, status: 'in_progress' });
    }
    notify(`Фокус запущен: ${item.title}`, 'success');
  };

  const handleMarkDone = async (item: CollectionRow) => {
    haptic(10);
    await collections.upsert({ ...item, status: 'done' });
    notify(`Отмечено как «Внедрено»`, 'success');
  };

  const pickRandomStep = () => {
    haptic([10, 25]);
    const pool = knowledgeItems.filter(
      (i) =>
        normalizeKnowledgeStatus(i.status) === 'want' &&
        matchesTimeFilter(i.duration_min, timeFilter)
    );
    if (pool.length === 0) {
      notify('Нет ресурсов в очереди под выбранный фильтр времени', 'neutral');
      return;
    }
    const candidates =
      pool.length > 1 && randomStepItem
        ? pool.filter((p) => p.id !== randomStepItem.id)
        : pool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    setRandomStepItem(chosen);
  };

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    haptic(10);
    await collections.upsert({
      collection_type: newType,
      title: newTitle.trim(),
      status: newStatus,
      duration_min: Math.max(1, Number(newDuration) || 15),
      category_tags: newTags.trim() || null,
      cover_url: newCoverUrl.trim() || null,
      notes_md: newNotes.trim() || null,
      added_by: 'owner',
      created_at: new Date().toISOString(),
    });
    setNewTitle('');
    setNewTags('');
    setNewCoverUrl('');
    setNewNotes('');
    setAddOpen(false);
    notify('Ресурс добавлен в Базу знаний', 'success');
  };

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
            Knowledge &amp; Action Hub
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            База знаний
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {inboxItems.length > 0 && (
            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              type="button"
              onClick={() => {
                haptic(10);
                setTriageOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3.5 text-xs font-semibold text-sky-300 transition-colors hover:bg-sky-500/25"
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Разобрать входящие ({inboxItems.length})</span>
            </motion.button>
          )}

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(8);
              setUploadOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-surface px-3.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle"
          >
            <Upload className="h-3.5 w-3.5 text-accent" />
            <span>Загрузить медиа</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={pickRandomStep}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
          >
            <Dices className="h-3.5 w-3.5" />
            <span>Случайный шаг</span>
          </motion.button>

          <button
            type="button"
            onClick={() => {
              haptic(8);
              setAddOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:bg-subtle"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ресурс</span>
          </button>
        </div>
      </header>

      {/* 2-Row Energy & Time Navigator */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-surface p-3.5 shadow-gallery">
        {/* Row 1: Status Tabs + Live Search */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `Все (${statusCounts.all})` },
                { id: 'inbox', label: `📥 Не разобрано (${statusCounts.inbox})` },
                { id: 'want', label: `📌 В очереди (${statusCounts.want})` },
                { id: 'in_progress', label: `⚡ В процессе (${statusCounts.in_progress})` },
                { id: 'done', label: `✅ Внедрено (${statusCounts.done})` },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    haptic(6);
                    setStatusFilter(tab.id);
                  }}
                  className={cn(
                    'rounded-xl px-3 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-accent text-accent-fg'
                      : 'bg-canvas text-secondary hover:bg-subtle hover:text-ink'
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по заголовку и заметкам…"
              className="w-full rounded-xl border border-hairline bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-muted focus:border-accent/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Row 2: Time Filter + Dynamic Direction/Tag Chips */}
        <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-canvas p-0.5 ring-1 ring-hairline">
            {(
              [
                { id: 'all', label: 'Любое время' },
                { id: 'short', label: '⚡ 5–10 мин' },
                { id: 'medium', label: '⏱ 15–30 мин' },
                { id: 'long', label: '🧠 1+ час' },
              ] as Array<{ id: TimeFilter; label: string }>
            ).map((tf) => {
              const active = timeFilter === tf.id;
              return (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => {
                    haptic(6);
                    setTimeFilter(tf.id);
                  }}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                    active ? 'bg-surface text-ink shadow-gallery' : 'text-muted hover:text-ink'
                  )}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          {allTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedTag('ALL')}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                  selectedTag === 'ALL'
                    ? 'bg-ink text-canvas'
                    : 'bg-canvas text-secondary hover:text-ink'
                )}
              >
                Все темы
              </button>
              {allTags.map((tag) => {
                const active = selectedTag.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(active ? 'ALL' : tag)}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                      active
                        ? 'bg-accent/20 text-accent ring-1 ring-accent/40'
                        : 'bg-canvas text-secondary hover:bg-subtle hover:text-ink'
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Resource Showcase Grid (3 cols desktop, 2 tablet, 1 mobile) */}
      {filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/10 bg-surface/60 px-6 py-16 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-accent/60" />
          <h3 className="mt-3 text-base font-semibold text-ink">Пока нет материалов по фильтру</h3>
          <p className="mt-1 text-xs text-muted">
            Сохраняй полезные скриншоты, AI-инструменты, статьи и бизнес-идеи — и превращай их в задачи в 1 клик.
          </p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить первый ресурс</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => {
            const type = normalizeKnowledgeType(item.collection_type);
            const st = normalizeKnowledgeStatus(item.status);
            const stMeta = KNOWLEDGE_STATUS_META[st];
            const typeMeta = KNOWLEDGE_TYPE_META[type];
            const tags = getAllItemTags(item);
            const excerpt = extractCleanExcerpt(item.notes_md, 150);
            const dur = Number(item.duration_min) || 15;
            const isVideo = isVideoMediaItem(item);
            const posterUrl = getMediaPosterUrl(item.cover_url, 'w1200');

            return (
              <article
                key={item.id}
                onClick={() => {
                  haptic(8);
                  setActiveItem(item);
                }}
                className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121214] transition-all hover:border-orange-500/35 hover:shadow-card"
              >
                {/* Visual Card Header */}
                <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-white/10 bg-[#0A0A0B]">
                  {posterUrl ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={posterUrl}
                        alt={item.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      {isVideo ? (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/35">
                          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/25 backdrop-blur-md transition-transform group-hover:scale-110">
                            <Play className="ml-0.5 h-5 w-5 fill-current" />
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLightboxUrl(getMediaPosterUrl(item.cover_url, 'w2000') || item.cover_url || null);
                          }}
                          aria-label="Открыть скриншот на весь экран"
                          className="absolute bottom-2.5 right-2.5 flex h-7 w-7 items-center justify-center rounded-lg bg-black/70 text-white/85 opacity-0 backdrop-blur-sm transition-opacity hover:bg-black group-hover:opacity-100"
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    <div
                      className={cn(
                        'flex h-full w-full flex-col items-center justify-center bg-gradient-to-br p-5',
                        typeMeta.gradient
                      )}
                    >
                      <TypePlaceholderIcon type={type} />
                      <span className="mt-2 font-mono text-[10px] uppercase tracking-widest text-white/40">
                        {typeMeta.badge}
                      </span>
                    </div>
                  )}

                  {/* Top-left Status Badge */}
                  <span
                    className={cn(
                      'absolute left-2.5 top-2.5 rounded-lg px-2 py-0.5 font-mono text-[10px] font-medium backdrop-blur-md',
                      stMeta.badgeClass
                    )}
                  >
                    {stMeta.emoji} {stMeta.label}
                  </span>

                  {/* Bottom-left Media Kind Badge (Video / Screenshot) */}
                  {item.cover_url && (
                    <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-black/70 px-2 py-0.5 font-mono text-[10px] font-medium text-white/90 backdrop-blur-md">
                      {isVideo ? '🎬 Видео' : '🖼 Скрин'}
                    </span>
                  )}

                  {/* Top-right Duration Badge */}
                  <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-0.5 font-mono text-[10px] font-medium text-white/90 backdrop-blur-md tabular-nums">
                    <Clock className="h-2.5 w-2.5 text-orange-400" />
                    {dur} мин
                  </span>
                </div>

                {/* Card Body */}
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div className="space-y-2">
                    <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-white">
                      {item.title}
                    </h3>
                    {excerpt ? (
                      <p className="line-clamp-3 text-xs leading-relaxed text-white/60">
                        {excerpt}
                      </p>
                    ) : item.subtitle ? (
                      <p className="line-clamp-2 text-xs text-white/50">{item.subtitle}</p>
                    ) : null}

                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {tags.slice(0, 4).map((t) => (
                          <span
                            key={t}
                            className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-white/65"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quick Actions Footer (1 click -> action) */}
                  <div
                    className="mt-4 flex items-center justify-between gap-1.5 border-t border-white/10 pt-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void handleAddToTasks(item)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-white/[0.07] px-2.5 py-1.5 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/15"
                    >
                      <Plus className="h-3 w-3" />
                      <span>В задачи</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStartFocus(item)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-orange-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-orange-300 transition-colors hover:bg-orange-500 hover:text-white"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Фокус</span>
                    </button>

                    <button
                      type="button"
                      disabled={st === 'done'}
                      onClick={() => void handleMarkDone(item)}
                      title="Отметить как внедрено"
                      className={cn(
                        'inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                        st === 'done'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/[0.07] text-white/75 hover:bg-emerald-500/25 hover:text-emerald-300'
                      )}
                    >
                      <Check className="h-3 w-3" />
                      <span className="hidden sm:inline">Готово</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Triage Mode Modal */}
      <KnowledgeTriageModal
        open={triageOpen}
        items={inboxItems}
        onClose={() => setTriageOpen(false)}
        onSaveToQueue={async (item, patch) => {
          await collections.upsert({ ...item, ...patch, status: 'want' });
          notify('Отправлено в очередь изучения', 'success');
        }}
        onMoveToTasks={async (item, patch) => {
          await handleAddToTasks(item, patch);
        }}
        onDeleteItem={async (item) => {
          await collections.remove(item.id);
          notify('Удалено из входящих', 'neutral');
        }}
      />

      {/* Batch Media Upload Modal (Google Drive Knowledge_Media) */}
      <KnowledgeUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onOpenTriage={() => setTriageOpen(true)}
      />

      {/* Detail View / Edit Drawer */}
      <KnowledgeDetailDrawer
        item={activeItem}
        onClose={() => setActiveItem(null)}
        onUpdate={async (updated) => {
          await collections.upsert({ ...updated });
          setActiveItem(updated);
          notify('Сохранено', 'success');
        }}
        onDelete={async (item) => {
          await collections.remove(item.id);
          notify('Удалено', 'neutral');
        }}
        onAddToTasks={(item) => handleAddToTasks(item)}
        onStartFocus={handleStartFocus}
      />

      {/* Random Step Focus Modal */}
      {randomStepItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={springSnappy}
              className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/10 bg-[#121214] text-white shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-orange-400">
                  <Dices className="h-4 w-4" />
                  Случайный полезный шаг
                </span>
                <button
                  type="button"
                  onClick={() => setRandomStepItem(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white/70 hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {randomStepItem.cover_url && (
                <div className="max-h-56 overflow-hidden border-b border-white/10 bg-black/40">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={randomStepItem.cover_url}
                    alt={randomStepItem.title}
                    className="h-56 w-full object-cover"
                  />
                </div>
              )}

              <div className="space-y-4 p-5">
                <div>
                  <div className="mb-1.5 flex items-center gap-2 font-mono text-[11px] text-white/50">
                    <Clock className="h-3 w-3 text-orange-400" />
                    <span>{Number(randomStepItem.duration_min) || 15} мин</span>
                  </div>
                  <h3 className="text-lg font-semibold leading-snug">{randomStepItem.title}</h3>
                  {randomStepItem.notes_md && (
                    <p className="mt-2 text-xs leading-relaxed text-white/65">
                      {extractCleanExcerpt(randomStepItem.notes_md, 240)}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      handleStartFocus(randomStepItem);
                      setRandomStepItem(null);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2.5 text-xs font-semibold text-white hover:opacity-95"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Начать сейчас ({Number(randomStepItem.duration_min) || 15}м)</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await handleAddToTasks(randomStepItem);
                      setRandomStepItem(null);
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-white/10 px-3.5 py-2.5 text-xs font-medium text-white hover:bg-white/15"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>В задачи</span>
                  </button>
                  <button
                    type="button"
                    onClick={pickRandomStep}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-white/10 px-3.5 py-2.5 text-xs font-medium text-white/80 hover:bg-white/15"
                  >
                    <Dices className="h-3.5 w-3.5" />
                    <span>Другой</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>,
          document.body
        )}

      {/* Fullscreen Image Lightbox */}
      {lightboxUrl &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            onClick={() => setLightboxUrl(null)}
            className="fixed inset-0 z-[100000] flex cursor-zoom-out items-center justify-center bg-black/95 p-4"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxUrl}
              alt="Превью"
              className="max-h-[95dvh] max-w-[95vw] rounded-xl object-contain"
            />
          </div>,
          document.body
        )}

      {/* Add New Resource BottomSheet */}
      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} maxWidthClass="sm:max-w-lg">
        <form onSubmit={handleCreateResource} className="space-y-3.5 p-6">
          <h3 className="text-base font-semibold text-ink">Добавить в Базу знаний</h3>
          <input
            autoFocus
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Название ресурса, идеи или AI-инструмента…"
            className="w-full rounded-xl bg-subtle px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none"
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as KnowledgeType)}
              className="rounded-xl bg-subtle px-3 py-2 text-xs text-ink focus:outline-none"
            >
              {KNOWLEDGE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {KNOWLEDGE_TYPE_META[t].label}
                </option>
              ))}
            </select>
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as 'inbox' | 'want')}
              className="rounded-xl bg-subtle px-3 py-2 text-xs text-ink focus:outline-none"
            >
              <option value="want">📌 В очередь</option>
              <option value="inbox">📥 Во входящие</option>
            </select>
            <input
              type="number"
              min={1}
              value={newDuration}
              onChange={(e) => setNewDuration(e.target.value)}
              placeholder="Мин"
              className="rounded-xl bg-subtle px-3 py-2 font-mono text-xs text-ink focus:outline-none"
            />
          </div>
          <input
            type="text"
            value={newTags}
            onChange={(e) => setNewTags(e.target.value)}
            placeholder="Теги через запятую (AI, UI/UX, Бизнес…)"
            className="w-full rounded-xl bg-subtle px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
          />
          <input
            type="text"
            value={newCoverUrl}
            onChange={(e) => setNewCoverUrl(e.target.value)}
            placeholder="URL скриншота / обложки (опционально)"
            className="w-full rounded-xl bg-subtle px-3.5 py-2 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
          />
          <textarea
            rows={4}
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Ключевая выжимка, ссылка или план внедрения (Markdown)…"
            className="w-full rounded-xl bg-subtle px-3.5 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none"
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-xl bg-subtle px-4 py-2 text-xs text-secondary"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-xl bg-accent px-5 py-2 text-xs font-semibold text-accent-fg"
            >
              Сохранить
            </button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
