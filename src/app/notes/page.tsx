'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ChevronLeft,
  FileText,
  Folder,
  Hash,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { MarkdownEditor } from '@/components/ui/MarkdownEditor';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { NoteRow } from '@/lib/schema';
import { cn, formatDateTimeDMY } from '@/lib/utils';

function parseTags(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

function NotesWorkspace() {
  const searchParams = useSearchParams();
  const urlCategory = searchParams?.get('cat') || '';

  const notesTable = useTable('notes');
  const { notify } = useSync();

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(urlCategory || 'ALL');
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [mobileShowEditor, setMobileShowEditor] = useState(false);

  // Sync URL ?cat=... when navigating from custom sidebar folders
  useEffect(() => {
    setSelectedCategory(urlCategory || 'ALL');
  }, [urlCategory]);

  // Local editor draft state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [contentMd, setContentMd] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Categories & tags derived from notes + current URL category
  const allCategories = useMemo(() => {
    const set = new Set<string>();
    if (urlCategory) set.add(urlCategory);
    for (const n of notesTable.rows) {
      if (n.category && n.category.trim()) set.add(n.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notesTable.rows, urlCategory]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const n of notesTable.rows) {
      for (const t of parseTags(n.tags)) {
        set.add(t);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notesTable.rows]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...notesTable.rows]
      .filter((n) => {
        if (selectedCategory !== 'ALL' && (n.category?.trim() || '') !== selectedCategory) {
          return false;
        }
        if (selectedTag !== 'ALL' && !parseTags(n.tags).includes(selectedTag)) {
          return false;
        }
        if (!q) return true;
        return (
          (n.title || '').toLowerCase().includes(q) ||
          (n.content_md || '').toLowerCase().includes(q) ||
          (n.tags || '').toLowerCase().includes(q) ||
          (n.category || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pinDiff = (Number(b.is_pinned) || 0) - (Number(a.is_pinned) || 0);
        if (pinDiff !== 0) return pinDiff;
        return (b.updated_at || '').localeCompare(a.updated_at || '');
      });
  }, [notesTable.rows, search, selectedCategory, selectedTag]);

  const pinnedNotes = useMemo(
    () => filteredNotes.filter((n) => Boolean(n.is_pinned)),
    [filteredNotes]
  );
  const regularNotes = useMemo(
    () => filteredNotes.filter((n) => !n.is_pinned),
    [filteredNotes]
  );

  const activeNote = useMemo(
    () => (activeNoteId ? notesTable.rows.find((n) => n.id === activeNoteId) ?? null : null),
    [activeNoteId, notesTable.rows]
  );

  // Auto-select first note on desktop when none selected
  useEffect(() => {
    if (!activeNoteId && filteredNotes.length > 0) {
      setActiveNoteId(filteredNotes[0].id);
    }
  }, [activeNoteId, filteredNotes]);

  // Hydrate editor when switching active note
  useEffect(() => {
    if (!activeNote) return;
    setTitle(activeNote.title || '');
    setCategory(activeNote.category || '');
    setTagsInput(activeNote.tags || '');
    setContentMd(activeNote.content_md || '');
    setIsPinned(Boolean(activeNote.is_pinned));
    setSaveState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNote?.id]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const activeNoteRef = useRef<NoteRow | null>(activeNote);
  activeNoteRef.current = activeNote;

  const persistNote = useCallback(
    async (patch: Partial<NoteRow>) => {
      const base = activeNoteRef.current;
      if (!base) return;
      setSaveState('saving');
      try {
        await notesTable.upsert({
          ...base,
          ...patch,
          updated_at: new Date().toISOString(),
        });
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    },
    [notesTable]
  );

  const scheduleSave = useCallback(
    (patch: Partial<NoteRow>) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setSaveState('saving');
      debounceRef.current = setTimeout(() => {
        void persistNote(patch);
      }, 800);
    },
    [persistNote]
  );

  const handleCreateNote = async () => {
    haptic(12);
    const id = crypto.randomUUID();
    const defaultCat = selectedCategory !== 'ALL' ? selectedCategory : urlCategory || 'Общее';
    const created = await notesTable.upsert({
      id,
      title: 'Новая заметка',
      category: defaultCat,
      tags: selectedTag !== 'ALL' ? selectedTag : null,
      content_md: '',
      is_pinned: 0,
      updated_at: new Date().toISOString(),
    });
    setActiveNoteId(created.id);
    setMobileShowEditor(true);
  };

  const handleDeleteActive = async () => {
    if (!activeNote) return;
    haptic(12);
    const deletingId = activeNote.id;
    await notesTable.remove(deletingId);
    setActiveNoteId(null);
    setMobileShowEditor(false);
    notify('Заметка удалена', 'neutral');
  };

  const handleSelectNote = (note: NoteRow) => {
    haptic(8);
    setActiveNoteId(note.id);
    setMobileShowEditor(true);
  };

  const renderNoteCard = (note: NoteRow) => {
    const selected = note.id === activeNote?.id;
    const excerpt = (note.content_md || '')
      .replace(/[#*_`>-]/g, '')
      .trim()
      .slice(0, 90);
    const noteTags = parseTags(note.tags);

    return (
      <button
        key={note.id}
        type="button"
        onClick={() => handleSelectNote(note)}
        className={cn(
          'w-full rounded-2xl p-3.5 text-left transition-all',
          selected
            ? 'bg-subtle shadow-gallery ring-1 ring-accent/40'
            : 'bg-canvas hover:bg-subtle'
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="truncate text-sm font-medium text-ink">
            {note.title || 'Без названия'}
          </span>
          {Boolean(note.is_pinned) && (
            <Pin className="mt-0.5 h-3 w-3 shrink-0 text-accent" />
          )}
        </div>
        {excerpt && (
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-secondary">
            {excerpt}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted">
          {note.category && (
            <span className="rounded-pill bg-canvas px-2 py-0.5 text-secondary">
              {note.category}
            </span>
          )}
          {noteTags.slice(0, 2).map((tag) => (
            <span key={tag} className="text-accent/80">
              #{tag}
            </span>
          ))}
          {note.updated_at && (
            <span className="ml-auto">{formatDateTimeDMY(note.updated_at)}</span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Knowledge &amp; Thoughts
          </p>
          <h1 className="mt-1.5 text-3xl font-medium tracking-tight text-ink">
            {selectedCategory !== 'ALL' ? selectedCategory : 'Заметки'}
          </h1>
        </div>

        <motion.button
          whileTap={{ scale: 0.96 }}
          transition={springSnappy}
          type="button"
          onClick={() => void handleCreateNote()}
          className="inline-flex items-center justify-center gap-2 rounded-pill bg-ink px-4 py-2.5 text-xs font-medium text-canvas shadow-gallery transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          <span>Новая заметка</span>
        </motion.button>
      </header>

      {/* Two-Column Split Workspace */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        {/* LEFT COLUMN: Search, Filters, Pinned & List */}
        <section
          className={cn(
            'flex flex-col gap-4 rounded-[28px] bg-surface p-4 shadow-gallery md:col-span-5 lg:col-span-4',
            mobileShowEditor ? 'hidden md:flex' : 'flex'
          )}
        >
          {/* Search Input */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по заметкам и тегам..."
              className="w-full rounded-2xl bg-subtle py-2.5 pl-9 pr-8 text-xs text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Category Filter Pills */}
          {allCategories.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {['ALL', ...allCategories].map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      haptic(8);
                      setSelectedCategory(cat);
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[11px] font-medium transition-colors',
                      active
                        ? 'bg-ink text-canvas'
                        : 'bg-subtle text-secondary hover:text-ink'
                    )}
                  >
                    {cat !== 'ALL' && <Folder className="h-2.5 w-2.5" />}
                    <span>{cat === 'ALL' ? 'Все' : cat}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Tag Filter Pills */}
          {allTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedTag !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedTag('ALL')}
                  className="inline-flex items-center gap-1 rounded-pill bg-accent/15 px-2.5 py-0.5 font-mono text-[10px] text-accent"
                >
                  <span>#{selectedTag}</span>
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
              {allTags
                .filter((t) => t !== selectedTag)
                .slice(0, 8)
                .map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      haptic(8);
                      setSelectedTag(tag);
                    }}
                    className="inline-flex items-center gap-0.5 rounded-pill bg-subtle/70 px-2 py-0.5 font-mono text-[10px] text-muted transition-colors hover:text-ink"
                  >
                    <Hash className="h-2.5 w-2.5" />
                    <span>{tag}</span>
                  </button>
                ))}
            </div>
          )}

          {/* Notes List */}
          <div className="max-h-[65dvh] space-y-4 overflow-y-auto pr-0.5">
            {filteredNotes.length === 0 ? (
              <div className="py-12 text-center">
                <FileText className="mx-auto h-7 w-7 text-muted/50" />
                <p className="mt-2 text-xs text-muted">Заметок пока нет</p>
                <button
                  type="button"
                  onClick={() => void handleCreateNote()}
                  className="mt-3 rounded-pill bg-subtle px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-ink hover:text-canvas"
                >
                  + Создать первую
                </button>
              </div>
            ) : (
              <>
                {pinnedNotes.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                      <Pin className="h-3 w-3 text-accent" />
                      <span>Закреплённые</span>
                    </div>
                    {pinnedNotes.map(renderNoteCard)}
                  </div>
                )}

                {regularNotes.length > 0 && (
                  <div className="space-y-1.5">
                    {pinnedNotes.length > 0 && (
                      <div className="px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                        Все заметки
                      </div>
                    )}
                    {regularNotes.map(renderNoteCard)}
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Clean Markdown Editor */}
        <section
          className={cn(
            'flex min-h-[65dvh] flex-col rounded-[28px] bg-surface p-5 shadow-gallery sm:p-6 md:col-span-7 lg:col-span-8',
            mobileShowEditor ? 'flex' : 'hidden md:flex'
          )}
        >
          {!activeNote ? (
            <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
              <FileText className="h-10 w-10 text-muted/40" />
              <p className="mt-3 text-sm text-secondary">
                Выберите заметку слева или создайте новую
              </p>
              <button
                type="button"
                onClick={() => void handleCreateNote()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-pill bg-ink px-4 py-2 text-xs font-medium text-canvas"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Создать заметку</span>
              </button>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col space-y-4">
              {/* Editor Top Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptic(8);
                      setMobileShowEditor(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-1 text-xs font-medium text-ink md:hidden"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Список</span>
                  </button>

                  {saveState === 'saving' && (
                    <span className="rounded-pill bg-subtle px-2.5 py-0.5 font-mono text-[10px] text-secondary">
                      Сохранение…
                    </span>
                  )}
                  {saveState === 'saved' && (
                    <span className="rounded-pill bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      Сохранено
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      const nextPin = !isPinned;
                      setIsPinned(nextPin);
                      void persistNote({ is_pinned: nextPin ? 1 : 0 });
                    }}
                    title={isPinned ? 'Открепить' : 'Закрепить сверху'}
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-xl transition-colors',
                      isPinned
                        ? 'bg-accent text-accent-fg'
                        : 'bg-subtle text-secondary hover:text-ink'
                    )}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteActive()}
                    title="Удалить заметку"
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary transition-colors hover:text-accent"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Note Title */}
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  const val = e.target.value;
                  setTitle(val);
                  scheduleSave({ title: val.trim() || 'Без названия' });
                }}
                placeholder="Заголовок заметки..."
                className="w-full bg-transparent text-2xl font-semibold tracking-tight text-ink placeholder:text-muted focus:outline-none"
              />

              {/* Category & Tags Row */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex items-center gap-1.5 rounded-xl bg-subtle px-2.5 py-1.5">
                  <Folder className="h-3.5 w-3.5 text-muted" />
                  <input
                    type="text"
                    list="note-category-list"
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      scheduleSave({ category: e.target.value.trim() || null });
                    }}
                    placeholder="Папка / категория"
                    className="w-32 bg-transparent text-xs text-ink placeholder:text-muted focus:outline-none"
                  />
                  <datalist id="note-category-list">
                    {allCategories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div className="flex flex-1 items-center gap-1.5 rounded-xl bg-subtle px-2.5 py-1.5">
                  <Hash className="h-3.5 w-3.5 text-muted" />
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => {
                      setTagsInput(e.target.value);
                      scheduleSave({ tags: e.target.value.trim() || null });
                    }}
                    placeholder="Теги через запятую (идеи, книги, проект)..."
                    className="w-full bg-transparent font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
                  />
                </div>
              </div>

              {/* Markdown Body with Toolbar & Split/Preview */}
              <MarkdownEditor
                value={contentMd}
                onChange={(val) => {
                  setContentMd(val);
                  scheduleSave({ content_md: val });
                }}
                minHeightClass="min-h-[360px]"
                allowSplit
                placeholder="Пишите свободно в Markdown (# Заголовок, **жирный**, - список, - [ ] чекбокс)..."
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function NotesPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-muted">Загрузка заметок…</div>}>
      <NotesWorkspace />
    </Suspense>
  );
}
