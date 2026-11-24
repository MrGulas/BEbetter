'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { BookOpen, Film, Search, Star } from 'lucide-react';
import { CollectionSpace } from '@/components/collections/CollectionSpace';
import { CollectionCover } from '@/components/collections/CollectionCover';
import { CollectionItemDrawer } from '@/components/collections/CollectionItemDrawer';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { getCollectionMeta, normalizeCollectionStatus } from '@/lib/collection-utils';
import type { CollectionRow } from '@/lib/schema';
import { cn } from '@/lib/utils';

type MediaTab = 'all' | 'movie' | 'book';

function UnifiedMediaAllView() {
  const collections = useTable('collections');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'want' | 'in_progress' | 'done'>('all');
  const [activeItem, setActiveItem] = useState<CollectionRow | null>(null);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return collections.rows.filter((row) => {
      const t = (row.collection_type || '').toLowerCase();
      if (t !== 'movie' && t !== 'book') return false;
      if (statusFilter !== 'all' && normalizeCollectionStatus(row.status) !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${row.title} ${row.subtitle || ''} ${row.category_tags || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [collections.rows, query, statusFilter]);

  const activeMeta = useMemo(
    () => getCollectionMeta(activeItem?.collection_type || 'movie'),
    [activeItem?.collection_type]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'want', label: 'В планах' },
              { id: 'in_progress', label: 'В процессе' },
              { id: 'done', label: 'Готово' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              className={cn(
                'rounded-xl px-3 py-1.5 text-xs font-medium transition-colors',
                statusFilter === s.id
                  ? 'bg-accent text-accent-fg'
                  : 'bg-surface text-secondary hover:bg-subtle hover:text-ink'
              )}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск фильмов и книг…"
            className="w-full rounded-xl border border-hairline bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-muted focus:border-accent/50 focus:outline-none"
          />
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/10 bg-surface/50 py-14 text-center text-sm text-muted">
          Нет фильмов или книг по выбранному фильтру. Переключитесь на вкладку «Фильмы» или «Книги», чтобы добавить.
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
          {items.map((item) => {
            const isBook = (item.collection_type || '').toLowerCase() === 'book';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  haptic(8);
                  setActiveItem(item);
                }}
                className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface text-left transition-all hover:border-accent/40 hover:shadow-card"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden">
                  <CollectionCover
                    title={item.title}
                    subtitle={item.subtitle}
                    coverUrl={item.cover_url}
                    categoryTags={item.category_tags}
                    aspectClass="aspect-[2/3]"
                  />
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-0.5 font-mono text-[10px] text-white backdrop-blur-md">
                    {isBook ? <BookOpen className="h-2.5 w-2.5 text-amber-300" /> : <Film className="h-2.5 w-2.5 text-orange-400" />}
                    {isBook ? 'Книга' : 'Фильм'}
                  </span>
                  {Number(item.rating) > 0 && (
                    <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-lg bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 backdrop-blur-md">
                      <Star className="h-2.5 w-2.5 fill-current" />
                      {item.rating}
                    </span>
                  )}
                </div>
                <div className="p-3">
                  <p className="line-clamp-1 text-xs font-semibold text-ink">{item.title}</p>
                  {item.subtitle && (
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-muted">{item.subtitle}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <CollectionItemDrawer
        item={activeItem}
        meta={activeMeta}
        onClose={() => setActiveItem(null)}
      />
    </div>
  );
}

export default function MediaPage() {
  const [tab, setTab] = useState<MediaTab>('all');

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-5">
      {/* Unified Media Shelf Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
            Cinema &amp; Library
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Фильмы и Книги
          </h1>
        </div>

        <div className="inline-grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1 shadow-gallery">
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'movie', label: 'Фильмы' },
              { id: 'book', label: 'Книги' },
            ] as Array<{ id: MediaTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                haptic(8);
                setTab(t.id);
              }}
              className={cn(
                'rounded-xl px-4 py-1.5 text-xs font-medium transition-colors',
                tab === t.id
                  ? 'bg-accent text-accent-fg'
                  : 'text-secondary hover:text-ink'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'all' ? (
        <UnifiedMediaAllView />
      ) : (
        <Suspense fallback={null}>
          <CollectionSpace key={tab} collectionType={tab} />
        </Suspense>
      )}
    </div>
  );
}
