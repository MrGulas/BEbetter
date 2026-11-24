import type { ComponentType } from 'react';
import {
  Activity,
  Backpack,
  Bookmark,
  BookOpen,
  Briefcase,
  CheckSquare,
  Coffee,
  Compass,
  FileText,
  Film,
  Folder,
  Layers,
  LayoutGrid,
  MapPin,
  Mountain,
  Music,
  Sparkles,
  Star,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';

export type NavIconName =
  | 'layout-grid'
  | 'check-square'
  | 'briefcase'
  | 'file-text'
  | 'activity'
  | 'backpack'
  | 'mountain'
  | 'coffee'
  | 'utensils'
  | 'wallet'
  | 'folder'
  | 'bookmark'
  | 'sparkles'
  | 'book-open'
  | 'film'
  | 'music'
  | 'star'
  | 'compass'
  | 'layers'
  | 'map-pin';

export const NAV_ICON_MAP: Record<NavIconName, ComponentType<{ className?: string }>> = {
  'layout-grid': LayoutGrid,
  'check-square': CheckSquare,
  briefcase: Briefcase,
  'file-text': FileText,
  activity: Activity,
  backpack: Backpack,
  mountain: Mountain,
  coffee: Coffee,
  utensils: UtensilsCrossed,
  wallet: Wallet,
  folder: Folder,
  bookmark: Bookmark,
  sparkles: Sparkles,
  'book-open': BookOpen,
  film: Film,
  music: Music,
  star: Star,
  compass: Compass,
  layers: Layers,
  'map-pin': MapPin,
};

export const PICKABLE_NAV_ICONS: Array<{ id: NavIconName; label: string }> = [
  { id: 'layers', label: 'Коллекция' },
  { id: 'film', label: 'Кино' },
  { id: 'book-open', label: 'Книги' },
  { id: 'map-pin', label: 'Места' },
  { id: 'music', label: 'Музыка' },
  { id: 'folder', label: 'Папка' },
  { id: 'file-text', label: 'Заметки' },
  { id: 'bookmark', label: 'Закладки' },
  { id: 'sparkles', label: 'Идеи' },
  { id: 'star', label: 'Избранное' },
  { id: 'compass', label: 'Направление' },
];

export interface NavPageItem {
  id: string;
  label: string;
  href: string;
  icon: NavIconName;
  custom?: boolean;
}

export interface NavCategory {
  id: string;
  title: string;
  collapsed?: boolean;
  custom?: boolean;
  items: NavPageItem[];
}

export interface SidebarConfig {
  version: number;
  categories: NavCategory[];
}

export const SIDEBAR_STORAGE_KEY = 'bebetter_sidebar_config_v1';
export const SIDEBAR_D1_SETTING_ID = 'sidebar_nav_v1';

export const DEFAULT_SIDEBAR_CONFIG: SidebarConfig = {
  version: 1,
  categories: [
    {
      id: 'focus',
      title: 'Фокус и развитие',
      collapsed: false,
      items: [
        { id: 'home', label: 'Сегодня и Фокус', href: '/', icon: 'layout-grid' },
        { id: 'tasks', label: 'Задачи и Цели', href: '/tasks', icon: 'check-square' },
        { id: 'business', label: 'Бизнес', href: '/business', icon: 'briefcase' },
        { id: 'notes', label: 'Заметки', href: '/notes', icon: 'file-text' },
      ],
    },
    {
      id: 'life',
      title: 'Жизнь и движение',
      collapsed: false,
      items: [
        { id: 'sport', label: 'Спорт', href: '/sport', icon: 'activity' },
        { id: 'gear', label: 'Снаряжение', href: '/gear', icon: 'backpack' },
        { id: 'trips', label: 'Походы', href: '/trips', icon: 'mountain' },
      ],
    },
    {
      id: 'leisure',
      title: 'Досуг и медиа',
      collapsed: false,
      items: [
        { id: 'knowledge', label: 'База знаний', href: '/knowledge', icon: 'sparkles' },
        { id: 'col-movie', label: 'Фильмы', href: '/collections/movie', icon: 'film' },
        { id: 'col-book', label: 'Книги', href: '/collections/book', icon: 'book-open' },
        { id: 'col-place', label: 'Места', href: '/collections/place', icon: 'map-pin' },
      ],
    },
    {
      id: 'daily',
      title: 'Быт',
      collapsed: false,
      items: [
        { id: 'tea', label: 'Чай', href: '/tea', icon: 'coffee' },
        { id: 'recipes', label: 'Рецепты', href: '/recipes', icon: 'utensils' },
        { id: 'finances', label: 'Финансы', href: '/finances', icon: 'wallet' },
      ],
    },
  ],
};

const REQUIRED_BUILTINS: Array<{ defaultCatId: string; item: NavPageItem }> = [
  { defaultCatId: 'focus', item: { id: 'home', label: 'Сегодня и Фокус', href: '/', icon: 'layout-grid' } },
  { defaultCatId: 'focus', item: { id: 'tasks', label: 'Задачи и Цели', href: '/tasks', icon: 'check-square' } },
  { defaultCatId: 'focus', item: { id: 'business', label: 'Бизнес', href: '/business', icon: 'briefcase' } },
  { defaultCatId: 'focus', item: { id: 'notes', label: 'Заметки', href: '/notes', icon: 'file-text' } },
  { defaultCatId: 'life', item: { id: 'sport', label: 'Спорт', href: '/sport', icon: 'activity' } },
  { defaultCatId: 'life', item: { id: 'gear', label: 'Снаряжение', href: '/gear', icon: 'backpack' } },
  { defaultCatId: 'life', item: { id: 'trips', label: 'Походы', href: '/trips', icon: 'mountain' } },
  { defaultCatId: 'leisure', item: { id: 'knowledge', label: 'База знаний', href: '/knowledge', icon: 'sparkles' } },
  { defaultCatId: 'leisure', item: { id: 'col-movie', label: 'Фильмы', href: '/collections/movie', icon: 'film' } },
  { defaultCatId: 'leisure', item: { id: 'col-book', label: 'Книги', href: '/collections/book', icon: 'book-open' } },
  { defaultCatId: 'leisure', item: { id: 'col-place', label: 'Места', href: '/collections/place', icon: 'map-pin' } },
  { defaultCatId: 'daily', item: { id: 'tea', label: 'Чай', href: '/tea', icon: 'coffee' } },
  { defaultCatId: 'daily', item: { id: 'recipes', label: 'Рецепты', href: '/recipes', icon: 'utensils' } },
  { defaultCatId: 'daily', item: { id: 'finances', label: 'Финансы', href: '/finances', icon: 'wallet' } },
];

const DEPRECATED_BUILTIN_IDS = new Set(['media']);

export function normalizeSidebarConfig(raw: unknown): SidebarConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_SIDEBAR_CONFIG;
  const obj = raw as Partial<SidebarConfig>;
  if (!Array.isArray(obj.categories) || obj.categories.length === 0) {
    return DEFAULT_SIDEBAR_CONFIG;
  }

  const seenItemIds = new Set<string>();
  const categories: NavCategory[] = obj.categories
    .filter((c): c is NavCategory => Boolean(c && typeof c === 'object' && typeof c.id === 'string' && typeof c.title === 'string'))
    .map((cat) => {
      const items: NavPageItem[] = Array.isArray(cat.items)
        ? cat.items
            .filter(
              (item): item is NavPageItem =>
                Boolean(
                  item &&
                    typeof item === 'object' &&
                    typeof item.id === 'string' &&
                    typeof item.label === 'string' &&
                    typeof item.href === 'string' &&
                    !DEPRECATED_BUILTIN_IDS.has(item.id) &&
                    !seenItemIds.has(item.id)
                )
            )
            .map((item) => {
              seenItemIds.add(item.id);
              const icon: NavIconName = item.icon && item.icon in NAV_ICON_MAP ? item.icon : 'folder';
              return {
                id: item.id,
                label: item.label,
                href: item.href,
                icon,
                custom: Boolean(item.custom),
              };
            })
        : [];
      return {
        id: cat.id,
        title: cat.title,
        collapsed: Boolean(cat.collapsed),
        custom: Boolean(cat.custom),
        items,
      };
    });

  if (categories.length === 0) return DEFAULT_SIDEBAR_CONFIG;

  // Ensure all required built-in pages exist even after app updates
  for (const req of REQUIRED_BUILTINS) {
    if (!seenItemIds.has(req.item.id)) {
      const targetCat = categories.find((c) => c.id === req.defaultCatId) ?? categories[0];
      targetCat.items.push(req.item);
      seenItemIds.add(req.item.id);
    }
  }

  return { version: 1, categories };
}

export function loadLocalSidebarConfig(): SidebarConfig {
  if (typeof window === 'undefined') return DEFAULT_SIDEBAR_CONFIG;
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (!raw) return DEFAULT_SIDEBAR_CONFIG;
    return normalizeSidebarConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_SIDEBAR_CONFIG;
  }
}

export function saveLocalSidebarConfig(config: SidebarConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Pure helper to move an item from its current category/index to a target category/index.
 */
export function moveNavItem(
  config: SidebarConfig,
  itemId: string,
  targetCategoryId: string,
  targetIndex: number
): SidebarConfig {
  let movingItem: NavPageItem | null = null;
  let sourceCategoryId = '';
  let sourceIndex = -1;

  for (const cat of config.categories) {
    const idx = cat.items.findIndex((i) => i.id === itemId);
    if (idx !== -1) {
      movingItem = cat.items[idx];
      sourceCategoryId = cat.id;
      sourceIndex = idx;
      break;
    }
  }

  if (!movingItem) return config;

  // Adjust index when moving down inside the same category
  let adjustedIndex = targetIndex;
  if (sourceCategoryId === targetCategoryId && sourceIndex < targetIndex) {
    adjustedIndex = Math.max(0, targetIndex - 1);
  }

  const nextCategories = config.categories.map((cat) => {
    const filtered = cat.items.filter((i) => i.id !== itemId);
    if (cat.id !== targetCategoryId) {
      return { ...cat, items: filtered };
    }
    const clamped = Math.max(0, Math.min(filtered.length, adjustedIndex));
    const inserted = [...filtered];
    inserted.splice(clamped, 0, movingItem!);
    return { ...cat, collapsed: false, items: inserted };
  });

  return { ...config, categories: nextCategories };
}

const CYR_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function slugifyCollectionType(label: string): string {
  const lower = label.trim().toLowerCase();
  let translit = '';
  for (const ch of lower) {
    translit += ch in CYR_MAP ? CYR_MAP[ch] : ch;
  }
  const slug = translit
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || `col-${Date.now().toString(36)}`;
}
