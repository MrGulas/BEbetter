import type { FinanceRow } from '@/lib/schema';

export type FinanceCategoryIconKey =
  | 'home'
  | 'cart'
  | 'utensils'
  | 'receipt'
  | 'bike'
  | 'train'
  | 'bag'
  | 'gift'
  | 'gamepad'
  | 'sparkles'
  | 'plane'
  | 'income'
  | 'transfer'
  | 'tag';

export interface CategoryVisual {
  key: string;
  label: string;
  icon: FinanceCategoryIconKey;
  color: string; // Hex color for SVG charts & bars
  badgeClass: string;
}

export const QUICK_EXPENSE_CATEGORIES: Array<{ value: string; label: string; icon: FinanceCategoryIconKey; color: string }> = [
  { value: 'Potraviny', label: 'Продукты', icon: 'cart', color: '#10B981' },
  { value: 'Stravování', label: 'Кафе и еда', icon: 'utensils', color: '#F97316' },
  { value: 'Bydlení', label: 'Жильё', icon: 'home', color: '#6366F1' },
  { value: 'Účty a poplatky', label: 'Счета и подписки', icon: 'receipt', color: '#A855F7' },
  { value: 'Tranzit', label: 'Транспорт', icon: 'train', color: '#38BDF8' },
  { value: 'Nakupování', label: 'Покупки', icon: 'bag', color: '#EC4899' },
  { value: 'Kolo', label: 'Спорт / Вело', icon: 'bike', color: '#14B8A6' },
  { value: 'Zábava', label: 'Досуг', icon: 'gamepad', color: '#84CC16' },
  { value: 'Dárky', label: 'Подарки', icon: 'gift', color: '#F59E0B' },
  { value: 'Krása', label: 'Уход', icon: 'sparkles', color: '#D946EF' },
  { value: 'Cestování', label: 'Путешествия', icon: 'plane', color: '#0EA5E9' },
];

export function getCategoryVisual(rawCategory?: string | null): CategoryVisual {
  const raw = (rawCategory || '').trim();
  const c = raw.toLowerCase();

  if (c.includes('bydlen') || c.includes('жиль') || c.includes('аренд') || c.includes('rent')) {
    return {
      key: raw || 'Bydlení',
      label: 'Жильё',
      icon: 'home',
      color: '#6366F1',
      badgeClass: 'bg-indigo-500/15 text-indigo-300',
    };
  }
  if (c.includes('potravin') || c.includes('продукт') || c.includes('grocer')) {
    return {
      key: raw || 'Potraviny',
      label: 'Продукты',
      icon: 'cart',
      color: '#10B981',
      badgeClass: 'bg-emerald-500/15 text-emerald-300',
    };
  }
  if (c.includes('stravov') || c.includes('кафе') || c.includes('еда') || c === 'food' || c.includes('рестор')) {
    return {
      key: raw || 'Stravování',
      label: 'Кафе и еда',
      icon: 'utensils',
      color: '#F97316',
      badgeClass: 'bg-orange-500/15 text-orange-300',
    };
  }
  if (c.includes('účty') || c.includes('ucty') || c.includes('poplat') || c.includes('счет') || c.includes('подпис') || c.includes('bill')) {
    return {
      key: raw || 'Účty a poplatky',
      label: 'Счета и подписки',
      icon: 'receipt',
      color: '#A855F7',
      badgeClass: 'bg-purple-500/15 text-purple-300',
    };
  }
  if (c.includes('kolo') || c.includes('спорт') || c.includes('вело') || c.includes('sport') || c.includes('gym')) {
    return {
      key: raw || 'Kolo',
      label: 'Спорт',
      icon: 'bike',
      color: '#14B8A6',
      badgeClass: 'bg-teal-500/15 text-teal-300',
    };
  }
  if (c.includes('tranzit') || c.includes('транспорт') || c.includes('transport') || c.includes('такси')) {
    return {
      key: raw || 'Tranzit',
      label: 'Транспорт',
      icon: 'train',
      color: '#38BDF8',
      badgeClass: 'bg-sky-500/15 text-sky-300',
    };
  }
  if (c.includes('nakupov') || c.includes('покупк') || c.includes('shop') || c.includes('одежд')) {
    return {
      key: raw || 'Nakupování',
      label: 'Покупки',
      icon: 'bag',
      color: '#EC4899',
      badgeClass: 'bg-pink-500/15 text-pink-300',
    };
  }
  if (c.includes('dárk') || c.includes('dark') || c.includes('подар') || c.includes('gift')) {
    return {
      key: raw || 'Dárky',
      label: 'Подарки',
      icon: 'gift',
      color: '#F59E0B',
      badgeClass: 'bg-amber-500/15 text-amber-300',
    };
  }
  if (c.includes('zábav') || c.includes('zabav') || c.includes('досуг') || c.includes('развлеч') || c.includes('entertain')) {
    return {
      key: raw || 'Zábava',
      label: 'Досуг',
      icon: 'gamepad',
      color: '#84CC16',
      badgeClass: 'bg-lime-500/15 text-lime-300',
    };
  }
  if (c.includes('krás') || c.includes('kras') || c.includes('уход') || c.includes('здоров') || c.includes('health')) {
    return {
      key: raw || 'Krása',
      label: 'Уход и здоровье',
      icon: 'sparkles',
      color: '#D946EF',
      badgeClass: 'bg-fuchsia-500/15 text-fuchsia-300',
    };
  }
  if (c.includes('cestov') || c.includes('путеш') || c.includes('поход') || c.includes('travel')) {
    return {
      key: raw || 'Cestování',
      label: 'Путешествия',
      icon: 'plane',
      color: '#0EA5E9',
      badgeClass: 'bg-sky-500/15 text-sky-300',
    };
  }
  if (c.includes('korekce') || c.includes('převod') || c.includes('transfer') || c.includes('перевод')) {
    return {
      key: raw || 'Korekce rovnováhy',
      label: 'Перевод / Коррекция',
      icon: 'transfer',
      color: '#64748B',
      badgeClass: 'bg-slate-500/15 text-slate-300',
    };
  }
  if (c.includes('příjem') || c.includes('prijem') || c.includes('доход') || c.includes('income') || c.includes('mzda') || c.includes('výplata')) {
    return {
      key: raw || 'Příjem',
      label: 'Доход',
      icon: 'income',
      color: '#22C55E',
      badgeClass: 'bg-emerald-500/15 text-emerald-300',
    };
  }

  return {
    key: raw || 'Другое',
    label: raw || 'Без категории',
    icon: 'tag',
    color: '#94A3B8',
    badgeClass: 'bg-white/10 text-white/70',
  };
}

export const FX_TO_CZK: Record<string, number> = {
  CZK: 1,
  EUR: 25.2,
  USD: 23.5,
  GBP: 29.8,
};

export function toCZK(amount: number, currency?: string | null): number {
  const rate = FX_TO_CZK[(currency || 'CZK').toUpperCase()] ?? 1;
  return Math.round(amount * rate * 100) / 100;
}

export function classifyFinanceRow(
  row: Pick<FinanceRow, 'type' | 'category' | 'note'>
): 'income' | 'expense' | 'transfer' {
  const t = (row.type || '').trim().toLowerCase();
  const cat = (row.category || '').trim().toLowerCase();
  const note = (row.note || '').trim().toLowerCase();

  if (
    t === 'transfer' ||
    cat.includes('korekce') ||
    cat.includes('převod') ||
    cat.includes('prevod') ||
    cat.includes('transfer') ||
    cat.includes('перевод') ||
    note.includes('transferred balance')
  ) {
    return 'transfer';
  }

  if (
    t === 'income' ||
    t.includes('inc') ||
    t.includes('доход') ||
    t.includes('příjem') ||
    cat === 'příjem' ||
    cat === 'prijem' ||
    cat === 'income' ||
    cat === 'доход' ||
    cat === 'mzda' ||
    cat === 'výplata'
  ) {
    return 'income';
  }

  return 'expense';
}

export function shiftMonthYM(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabelRU(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  try {
    const raw = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(
      new Date(y, (m || 1) - 1, 1)
    );
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  } catch {
    return `${String(m).padStart(2, '0')}.${y}`;
  }
}
