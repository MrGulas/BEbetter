'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Backpack,
  BookOpen,
  CheckSquare,
  Coffee,
  FileText,
  Film,
  Inbox,
  LayoutGrid,
  Lock,
  MapPin,
  Moon,
  Mountain,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { useTheme } from './ThemeProvider';
import { useSync } from './SyncProvider';
import { usePinAuth } from './PinGuard';
import { useWorkTimer } from './TimerProvider';
import type { QuickCaptureTab } from './QuickCaptureModal';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenCapture: (tab: QuickCaptureTab) => void;
}

interface CommandItem {
  id: string;
  label: string;
  section: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function CommandPalette({ open, onClose, onOpenCapture }: CommandPaletteProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { pullFromAI } = useSync();
  const { lock } = usePinAuth();
  const { startTimer, state: timerState, toggleTimer } = useWorkTimer();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const items = useMemo<CommandItem[]>(
    () => [
      {
        id: 'act-ai-parse',
        label: 'AI-разбор дня (Gemini 2.5 Flash)',
        section: 'Быстрый ввод',
        shortcut: 'AI',
        icon: Sparkles,
        action: () => onOpenCapture('ai_parse'),
      },
      {
        id: 'act-inbox',
        label: 'Быстрая мысль в Inbox',
        section: 'Быстрый ввод',
        icon: Inbox,
        action: () => onOpenCapture('inbox'),
      },
      {
        id: 'act-timer-toggle',
        label: timerState.isRunning
          ? 'Поставить Work Timer на паузу'
          : 'Запустить Work Timer (Секундомер)',
        section: 'Таймер',
        icon: Play,
        action: () => toggleTimer(),
      },
      {
        id: 'act-timer-50',
        label: 'Запустить фокус-блок 50 минут',
        section: 'Таймер',
        shortcut: '50m',
        icon: Play,
        action: () => startTimer({ mode: 'pomodoro50', project: timerState.project || 'Deep Work' }),
      },
      {
        id: 'nav-home',
        label: 'Перейти: Сегодня и Фокус',
        section: 'Навигация',
        shortcut: 'G H',
        icon: LayoutGrid,
        action: () => router.push('/'),
      },
      {
        id: 'nav-tasks',
        label: 'Перейти: Задачи, Цели и Дневник',
        section: 'Навигация',
        shortcut: 'G T',
        icon: CheckSquare,
        action: () => router.push('/tasks'),
      },
      {
        id: 'nav-notes',
        label: 'Перейти: Заметки',
        section: 'Навигация',
        shortcut: 'G N',
        icon: FileText,
        action: () => router.push('/notes'),
      },
      {
        id: 'nav-movies',
        label: 'Перейти: Фильмы (Галерея и Кино-Tinder)',
        section: 'Навигация',
        icon: Film,
        action: () => router.push('/collections/movie'),
      },
      {
        id: 'nav-books',
        label: 'Перейти: Книги',
        section: 'Навигация',
        icon: BookOpen,
        action: () => router.push('/collections/book'),
      },
      {
        id: 'nav-places',
        label: 'Перейти: Места',
        section: 'Навигация',
        icon: MapPin,
        action: () => router.push('/collections/place'),
      },
      {
        id: 'nav-sport',
        label: 'Перейти: Спорт (Polar и Тренировки)',
        section: 'Навигация',
        icon: Activity,
        action: () => router.push('/sport'),
      },
      {
        id: 'nav-gear',
        label: 'Перейти: Снаряжение',
        section: 'Навигация',
        icon: Backpack,
        action: () => router.push('/gear'),
      },
      {
        id: 'nav-trips',
        label: 'Перейти: Походы',
        section: 'Навигация',
        icon: Mountain,
        action: () => router.push('/trips'),
      },
      {
        id: 'nav-tea',
        label: 'Перейти: Чай',
        section: 'Навигация',
        icon: Coffee,
        action: () => router.push('/tea'),
      },
      {
        id: 'nav-recipes',
        label: 'Перейти: Рецепты',
        section: 'Навигация',
        icon: UtensilsCrossed,
        action: () => router.push('/recipes'),
      },
      {
        id: 'nav-finances',
        label: 'Перейти: Финансы',
        section: 'Навигация',
        icon: Wallet,
        action: () => router.push('/finances'),
      },
      {
        id: 'sys-sync',
        label: 'Синхронизировать с AI (Google Таблица → D1)',
        section: 'Система',
        shortcut: 'S',
        icon: RefreshCw,
        action: () => void pullFromAI(),
      },
      {
        id: 'sys-theme',
        label:
          theme === 'dark'
            ? 'Включить светлую тему (Теплая бумага)'
            : 'Включить темную тему (Графит)',
        section: 'Система',
        icon: theme === 'dark' ? Sun : Moon,
        action: () => toggleTheme(),
      },
      {
        id: 'sys-lock',
        label: 'Заблокировать PIN-кодом',
        section: 'Система',
        icon: Lock,
        action: () => lock(),
      },
    ],
    [lock, onOpenCapture, pullFromAI, router, startTimer, theme, timerState.isRunning, timerState.project, toggleTheme, toggleTimer]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.section.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        haptic(10);
        const chosen = filtered[selectedIndex];
        onClose();
        chosen.action();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filtered, onClose, open, selectedIndex]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[14vh]">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/25 backdrop-blur-sm dark:bg-black/65"
          />

          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={springSnappy}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-3xl bg-surface shadow-dock"
          >
            <div className="flex items-center gap-3 px-5 py-4">
              <Search className="h-4 w-4 text-muted" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Команда, AI-разбор или раздел..."
                className="w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
              />
              <kbd className="rounded-lg bg-subtle px-2 py-0.5 font-mono text-[10px] text-muted">
                ESC
              </kbd>
            </div>

            <div className="h-px bg-hairline" />

            <div className="max-h-[380px] overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted">Ничего не найдено</div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === selectedIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => {
                        haptic(10);
                        onClose();
                        item.action();
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition-colors',
                        active ? 'bg-subtle text-ink' : 'text-secondary hover:text-ink'
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className={cn('h-4 w-4', active ? 'text-accent' : 'text-muted')} />
                        <div>
                          <div className="text-sm font-medium">{item.label}</div>
                          <div className="text-[11px] text-muted">{item.section}</div>
                        </div>
                      </div>
                      {item.shortcut && (
                        <kbd className="rounded-md bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {item.shortcut}
                        </kbd>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
