'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronRight,
  FolderPlus,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import {
  DEFAULT_SIDEBAR_CONFIG,
  loadLocalSidebarConfig,
  moveNavItem,
  NAV_ICON_MAP,
  normalizeSidebarConfig,
  PICKABLE_NAV_ICONS,
  saveLocalSidebarConfig,
  SIDEBAR_D1_SETTING_ID,
  slugifyCollectionType,
  type NavIconName,
  type NavPageItem,
  type SidebarConfig,
} from '@/lib/navigation-config';
import { cn } from '@/lib/utils';

interface DynamicSidebarProps {
  onNavigate?: () => void;
  layoutIdPrefix?: string;
}

interface DropTarget {
  categoryId: string;
  index: number;
}

export function DynamicSidebar({
  onNavigate,
  layoutIdPrefix = 'sidebar-active-pill',
}: DynamicSidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentCatParam = searchParams?.get('cat') || '';

  const uiSettings = useTable('ui_settings');

  // Instant local read for 0ms render
  const [config, setConfig] = useState<SidebarConfig>(() => loadLocalSidebarConfig());
  const lastRemoteTimestampRef = useRef<string>('');
  const localDirtyAtRef = useRef<number>(0);

  // Hydrate from D1 ui_settings when it arrives (unless user just edited locally)
  useEffect(() => {
    const row = uiSettings.rows.find((r) => r.id === SIDEBAR_D1_SETTING_ID);
    if (!row?.value_json) return;
    const remoteTs = row.updated_at || '';
    if (remoteTs && remoteTs === lastRemoteTimestampRef.current) return;
    if (Date.now() - localDirtyAtRef.current < 2500) return;

    try {
      const parsed = normalizeSidebarConfig(JSON.parse(row.value_json));
      lastRemoteTimestampRef.current = remoteTs;
      setConfig(parsed);
      saveLocalSidebarConfig(parsed);
    } catch {
      // Ignore malformed JSON
    }
  }, [uiSettings.rows]);

  const persistConfig = useCallback(
    (next: SidebarConfig) => {
      const nowIso = new Date().toISOString();
      localDirtyAtRef.current = Date.now();
      lastRemoteTimestampRef.current = nowIso;
      setConfig(next);
      saveLocalSidebarConfig(next);
      void uiSettings.upsert({
        id: SIDEBAR_D1_SETTING_ID,
        value_json: JSON.stringify(next),
        updated_at: nowIso,
      });
    },
    [uiSettings]
  );

  // Protected reorder mode (disabled by default to prevent accidental drag on clicks)
  const [editMode, setEditMode] = useState(false);

  // Pointer-based Drag & Drop (works seamlessly on both desktop mouse and mobile touch)
  const navContainerRef = useRef<HTMLElement | null>(null);
  const [draggingItem, setDraggingItem] = useState<NavPageItem | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const dropTargetRef = useRef<DropTarget | null>(null);
  const draggingItemRef = useRef<NavPageItem | null>(null);

  const computeDropTarget = useCallback((clientY: number): DropTarget | null => {
    const container = navContainerRef.current;
    if (!container) return null;

    const categoryEls = Array.from(
      container.querySelectorAll<HTMLElement>('[data-nav-category]')
    );
    if (categoryEls.length === 0) return null;

    // Find which category vertical band the pointer is inside (or closest to)
    let matchedCatEl: HTMLElement | null = null;
    let bestDist = Infinity;

    for (const el of categoryEls) {
      const rect = el.getBoundingClientRect();
      if (clientY >= rect.top - 6 && clientY <= rect.bottom + 6) {
        matchedCatEl = el;
        break;
      }
      const dist = Math.min(Math.abs(clientY - rect.top), Math.abs(clientY - rect.bottom));
      if (dist < bestDist) {
        bestDist = dist;
        matchedCatEl = el;
      }
    }

    if (!matchedCatEl) return null;
    const categoryId = matchedCatEl.dataset.navCategory || '';
    if (!categoryId) return null;

    const itemEls = Array.from(
      matchedCatEl.querySelectorAll<HTMLElement>('[data-nav-item]')
    );
    let targetIndex = itemEls.length;
    for (let i = 0; i < itemEls.length; i++) {
      const rect = itemEls[i].getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (clientY < midY) {
        targetIndex = i;
        break;
      }
    }

    return { categoryId, index: targetIndex };
  }, []);

  useEffect(() => {
    if (!draggingItem) return;

    const onPointerMove = (e: PointerEvent) => {
      e.preventDefault();
      setDragPos({ x: e.clientX, y: e.clientY });
      const target = computeDropTarget(e.clientY);
      dropTargetRef.current = target;
      setDropTarget(target);
    };

    const finishDrag = () => {
      const item = draggingItemRef.current;
      const target = dropTargetRef.current;
      if (item && target) {
        haptic(12);
        persistConfig(moveNavItem(config, item.id, target.categoryId, target.index));
      }
      draggingItemRef.current = null;
      dropTargetRef.current = null;
      setDraggingItem(null);
      setDragPos(null);
      setDropTarget(null);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [computeDropTarget, config, draggingItem, persistConfig]);

  const startDrag = (e: React.PointerEvent, item: NavPageItem) => {
    e.preventDefault();
    e.stopPropagation();
    haptic(10);
    draggingItemRef.current = item;
    setDraggingItem(item);
    setDragPos({ x: e.clientX, y: e.clientY });
    const initialTarget = computeDropTarget(e.clientY);
    dropTargetRef.current = initialTarget;
    setDropTarget(initialTarget);
  };

  // Add Category / Page Modal state
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'page' | 'category'>('page');
  const [newCategoryTitle, setNewCategoryTitle] = useState('');
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageCatId, setNewPageCatId] = useState<string>(config.categories[0]?.id || 'focus');
  const [newPageIcon, setNewPageIcon] = useState<NavIconName>('layers');
  const [newPageKind, setNewPageKind] = useState<'collection' | 'notes_folder' | 'custom_link'>('collection');
  const [newPageHref, setNewPageHref] = useState('');

  const toggleCategoryCollapse = (catId: string) => {
    haptic(8);
    const next: SidebarConfig = {
      ...config,
      categories: config.categories.map((c) =>
        c.id === catId ? { ...c, collapsed: !c.collapsed } : c
      ),
    };
    persistConfig(next);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (addMode === 'category') {
      const title = newCategoryTitle.trim();
      if (!title) return;
      haptic(12);
      const id = `cat-${Date.now().toString(36)}`;
      persistConfig({
        ...config,
        categories: [
          ...config.categories,
          { id, title, collapsed: false, custom: true, items: [] },
        ],
      });
      setNewCategoryTitle('');
      setAddOpen(false);
      return;
    }

    const label = newPageTitle.trim();
    if (!label) return;
    haptic(12);
    const href =
      newPageKind === 'collection'
        ? `/collections/${slugifyCollectionType(label)}?title=${encodeURIComponent(label)}`
        : newPageKind === 'notes_folder'
          ? `/notes?cat=${encodeURIComponent(label)}`
          : newPageHref.trim().startsWith('/')
            ? newPageHref.trim()
            : `/notes?cat=${encodeURIComponent(label)}`;

    const newItem: NavPageItem = {
      id: `page-${Date.now().toString(36)}`,
      label,
      href,
      icon: newPageIcon,
      custom: true,
    };

    const targetCatId = config.categories.some((c) => c.id === newPageCatId)
      ? newPageCatId
      : config.categories[0].id;

    persistConfig({
      ...config,
      categories: config.categories.map((c) =>
        c.id === targetCatId ? { ...c, collapsed: false, items: [...c.items, newItem] } : c
      ),
    });
    setNewPageTitle('');
    setNewPageHref('');
    setAddOpen(false);
  };

  const removeCustomItem = (catId: string, itemId: string) => {
    haptic(10);
    persistConfig({
      ...config,
      categories: config.categories.map((c) =>
        c.id === catId ? { ...c, items: c.items.filter((i) => i.id !== itemId) } : c
      ),
    });
  };

  const removeEmptyCustomCategory = (catId: string) => {
    haptic(10);
    persistConfig({
      ...config,
      categories: config.categories.filter((c) => c.id !== catId),
    });
  };

  const isItemActive = useCallback(
    (item: NavPageItem) => {
      if (!pathname) return false;
      if (item.href === '/') return pathname === '/';
      if (item.href.startsWith('/notes?cat=')) {
        const expected = decodeURIComponent(item.href.slice('/notes?cat='.length));
        return pathname === '/notes' && currentCatParam === expected;
      }
      if (item.href === '/notes') {
        return pathname === '/notes' && !currentCatParam;
      }
      const cleanHref = item.href.split('?')[0];
      return pathname === cleanHref || pathname.startsWith(`${cleanHref}/`);
    },
    [currentCatParam, pathname]
  );

  const DragGhostIcon = useMemo(
    () => (draggingItem ? NAV_ICON_MAP[draggingItem.icon] ?? NAV_ICON_MAP.folder : null),
    [draggingItem]
  );

  return (
    <>
      <div className="mb-2 flex items-center justify-between px-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
          Навигация
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              haptic(8);
              setEditMode((v) => !v);
            }}
            title={editMode ? 'Завершить сортировку' : 'Изменить порядок'}
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-lg px-1.5 font-mono text-[10px] font-medium transition-colors',
              editMode
                ? 'bg-accent text-accent-fg'
                : 'text-muted hover:bg-surface hover:text-ink'
            )}
          >
            {editMode ? (
              <>
                <Check className="h-3 w-3" />
                <span>Готово</span>
              </>
            ) : (
              <Pencil className="h-3 w-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              haptic(10);
              setNewPageCatId(config.categories[0]?.id || 'focus');
              setAddMode('page');
              setAddOpen(true);
            }}
            title="Добавить страницу или категорию"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-ink"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <nav
        ref={navContainerRef}
        className="space-y-4 overflow-y-auto pr-0.5 select-none"
      >
        {config.categories.map((cat) => {
          const isCatDropTarget =
            Boolean(draggingItem) && dropTarget?.categoryId === cat.id;

          return (
            <div
              key={cat.id}
              data-nav-category={cat.id}
              className={cn(
                'space-y-0.5 rounded-2xl transition-colors',
                isCatDropTarget && 'bg-accent/[0.05] p-1 -mx-1'
              )}
            >
              {/* Category Header */}
              <div className="group flex items-center justify-between px-2 py-1">
                <button
                  type="button"
                  onClick={() => toggleCategoryCollapse(cat.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-ink"
                >
                  <ChevronRight
                    className={cn(
                      'h-3 w-3 shrink-0 transition-transform duration-150',
                      !cat.collapsed && 'rotate-90'
                    )}
                  />
                  <span className="truncate">{cat.title}</span>
                </button>

                {cat.custom && cat.items.length === 0 && (
                  <button
                    type="button"
                    onClick={() => removeEmptyCustomCategory(cat.id)}
                    title="Удалить пустую категорию"
                    className="rounded-md p-0.5 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Category Items */}
              <AnimatePresence initial={false}>
                {!cat.collapsed && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-0.5 overflow-hidden"
                  >
                    {cat.items.length === 0 && (
                      <div className="px-3.5 py-2 text-[11px] text-muted/70">
                        {draggingItem ? 'Отпустите здесь' : 'Перетащите страницу сюда'}
                      </div>
                    )}

                    {cat.items.map((item, idx) => {
                      const Icon = NAV_ICON_MAP[item.icon] ?? NAV_ICON_MAP.folder;
                      const active = isItemActive(item);
                      const isBeingDragged = draggingItem?.id === item.id;
                      const showIndicatorBefore =
                        Boolean(draggingItem) &&
                        dropTarget?.categoryId === cat.id &&
                        dropTarget.index === idx;

                      return (
                        <div key={item.id} data-nav-item={item.id}>
                          {showIndicatorBefore && (
                            <div className="mx-3 my-0.5 h-0.5 rounded-full bg-accent" />
                          )}
                          <motion.div
                            layout
                            transition={springSnappy}
                            className={cn(
                              'group relative flex items-center rounded-2xl transition-opacity',
                              isBeingDragged && 'opacity-35'
                            )}
                          >
                            {active && !draggingItem && (
                              <motion.span
                                layoutId={layoutIdPrefix}
                                transition={springSnappy}
                                className="pointer-events-none absolute inset-0 rounded-2xl bg-surface shadow-gallery"
                              />
                            )}

                            {/* Drag Handle — visible & active ONLY in editMode */}
                            {editMode && (
                              <button
                                type="button"
                                onPointerDown={(e) => startDrag(e, item)}
                                aria-label={`Перетащить ${item.label}`}
                                title="Перетащить"
                                className="relative z-10 flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted hover:text-ink active:cursor-grabbing"
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </button>
                            )}

                            <Link
                              href={item.href}
                              onClick={() => {
                                haptic(10);
                                onNavigate?.();
                              }}
                              className={cn(
                                'relative z-10 flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-2.5 text-[13.5px] font-medium transition-colors',
                                !editMode && 'pl-3',
                                active ? 'text-ink' : 'text-secondary hover:text-ink'
                              )}
                            >
                              <Icon
                                className={cn(
                                  'h-4 w-4 shrink-0',
                                  active ? 'text-accent' : 'text-muted'
                                )}
                              />
                              <span className="truncate">{item.label}</span>
                            </Link>

                            {item.custom && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeCustomItem(cat.id, item.id);
                                }}
                                title="Удалить страницу из меню"
                                className="relative z-10 mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </motion.div>
                        </div>
                      );
                    })}

                    {/* Indicator at end of category */}
                    {Boolean(draggingItem) &&
                      dropTarget?.categoryId === cat.id &&
                      dropTarget.index >= cat.items.length && (
                        <div className="mx-3 my-0.5 h-0.5 rounded-full bg-accent" />
                      )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>

      {/* Floating Drag Ghost Pill */}
      {draggingItem && dragPos && DragGhostIcon && (
        <div
          className="pointer-events-none fixed z-[100] flex items-center gap-2 rounded-2xl bg-surface/95 px-3.5 py-2 text-xs font-medium text-ink shadow-dock ring-1 ring-accent/40 backdrop-blur-xl"
          style={{
            left: dragPos.x + 12,
            top: dragPos.y - 18,
          }}
        >
          <DragGhostIcon className="h-3.5 w-3.5 text-accent" />
          <span>{draggingItem.label}</span>
        </div>
      )}

      {/* Add Category / Custom Page Modal */}
      <BottomSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderPlus className="h-4 w-4 text-accent" />
              <h3 className="text-base font-medium text-ink">Настройка меню</h3>
            </div>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                persistConfig(DEFAULT_SIDEBAR_CONFIG);
                setAddOpen(false);
              }}
              title="Сбросить порядок по умолчанию"
              className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-1 text-[11px] text-secondary hover:text-ink"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Сбросить</span>
            </button>
          </div>

          {/* Mode switch */}
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-subtle p-1">
            {(
              [
                { id: 'page', label: 'Новая страница' },
                { id: 'category', label: 'Новая категория' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  haptic(8);
                  setAddMode(tab.id);
                }}
                className={cn(
                  'rounded-xl py-2 text-xs font-medium transition-colors',
                  addMode === tab.id
                    ? 'bg-surface text-ink shadow-gallery'
                    : 'text-secondary hover:text-ink'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAddSubmit} className="space-y-4">
            {addMode === 'category' ? (
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                  Название категории
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newCategoryTitle}
                  onChange={(e) => setNewCategoryTitle(e.target.value)}
                  placeholder="Например: Проекты, Учёба, Досуг..."
                  className="w-full rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                    Название страницы / папки
                  </label>
                  <input
                    type="text"
                    autoFocus
                    value={newPageTitle}
                    onChange={(e) => setNewPageTitle(e.target.value)}
                    placeholder="Например: Книги, Идеи, Рецепты кофе..."
                    className="w-full rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                      Категория
                    </label>
                    <select
                      value={newPageCatId}
                      onChange={(e) => setNewPageCatId(e.target.value)}
                      className="w-full rounded-2xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none"
                    >
                      {config.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                      Тип
                    </label>
                    <select
                      value={newPageKind}
                      onChange={(e) =>
                        setNewPageKind(
                          e.target.value as 'collection' | 'notes_folder' | 'custom_link'
                        )
                      }
                      className="w-full rounded-2xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none"
                    >
                      <option value="collection">Коллекция (галерея)</option>
                      <option value="notes_folder">Папка заметок</option>
                      <option value="custom_link">Ссылка / раздел</option>
                    </select>
                  </div>
                </div>

                {newPageKind === 'custom_link' && (
                  <div>
                    <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                      Путь внутри приложения
                    </label>
                    <input
                      type="text"
                      value={newPageHref}
                      onChange={(e) => setNewPageHref(e.target.value)}
                      placeholder="/notes?cat=Проекты"
                      className="w-full rounded-2xl bg-subtle px-4 py-2 font-mono text-xs text-ink placeholder:text-muted focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                    Иконка
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {PICKABLE_NAV_ICONS.map((ic) => {
                      const Ic = NAV_ICON_MAP[ic.id];
                      const selected = newPageIcon === ic.id;
                      return (
                        <button
                          key={ic.id}
                          type="button"
                          onClick={() => {
                            haptic(8);
                            setNewPageIcon(ic.id);
                          }}
                          title={ic.label}
                          className={cn(
                            'flex h-9 w-9 items-center justify-center rounded-xl transition-colors',
                            selected
                              ? 'bg-ink text-canvas'
                              : 'bg-subtle text-secondary hover:text-ink'
                          )}
                        >
                          <Ic className="h-4 w-4" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              className="w-full rounded-2xl bg-accent py-2.5 text-xs font-medium text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
            >
              {addMode === 'category' ? 'Создать категорию' : 'Добавить в меню'}
            </button>
          </form>
        </div>
      </BottomSheet>
    </>
  );
}
