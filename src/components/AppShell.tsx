'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Activity,
  CheckSquare,
  Command,
  Compass,
  LayoutGrid,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  WifiOff,
} from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { useTheme } from './ThemeProvider';
import { useSync } from './SyncProvider';
import { usePinAuth } from './PinGuard';
import { CommandPalette } from './CommandPalette';
import { QuickCaptureModal, type QuickCaptureTab } from './QuickCaptureModal';
import { DynamicIslandTimer } from './DynamicIslandTimer';

const NAV_ITEMS = [
  { href: '/', label: 'Фокус', desktopLabel: 'Сегодня и Фокус', group: 'focus', icon: LayoutGrid },
  { href: '/tasks', label: 'Задачи', desktopLabel: 'Задачи и Дневник', group: 'focus', icon: CheckSquare },
  { href: '/body', label: 'Движение', desktopLabel: 'Спорт, Gear и Походы', group: 'life', icon: Activity },
  { href: '/life', label: 'Жизнь', desktopLabel: 'Чай, Рецепты, Финансы', group: 'life', icon: Compass },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { isOnline, pendingCount, isPulling, pullFromAI } = useSync();
  const { lock } = usePinAuth();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureTab, setCaptureTab] = useState<QuickCaptureTab>('inbox');

  const isPublicTrip = pathname?.startsWith('/trip/');

  const openCapture = useCallback((tab: QuickCaptureTab = 'inbox') => {
    haptic(10);
    setCaptureTab(tab);
    setCaptureOpen(true);
  }, []);

  // Global Cmd+K / Ctrl+K listener
  useEffect(() => {
    if (isPublicTrip) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        haptic(10);
        setCmdOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPublicTrip]);

  if (isPublicTrip) {
    return <main className="min-h-dvh bg-canvas text-ink">{children}</main>;
  }

  const leftMobileNav = NAV_ITEMS.slice(0, 2);
  const rightMobileNav = NAV_ITEMS.slice(2, 4);

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      {/* Apple Dynamic Island Work Timer */}
      <DynamicIslandTimer />

      {/* Desktop Minimalist Left Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col justify-between bg-canvas px-5 py-7 md:flex">
        <div>
          {/* Wordmark */}
          <div className="mb-8 flex items-center justify-between px-2">
            <Link
              href="/"
              onClick={() => haptic(10)}
              className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-ink"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-accent" />
              <span>BEbetter</span>
            </Link>
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
              OS · 01
            </span>
          </div>

          {/* Cmd+K Trigger */}
          <button
            type="button"
            onClick={() => {
              haptic(10);
              setCmdOpen(true);
            }}
            className="mb-6 flex w-full items-center justify-between rounded-2xl bg-surface px-3.5 py-2.5 text-xs text-secondary shadow-gallery transition-colors hover:text-ink"
          >
            <span className="flex items-center gap-2">
              <Command className="h-3.5 w-3.5 text-muted" />
              <span>Команды</span>
            </span>
            <kbd className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted">
              ⌘K
            </kbd>
          </button>

          {/* Navigation Links grouped cleanly into 2 spaces */}
          <nav className="space-y-5">
            {(
              [
                { id: 'focus', title: 'Фокус и Развитие' },
                { id: 'life', title: 'Жизнь и Движение' },
              ] as const
            ).map((grp) => (
              <div key={grp.id} className="space-y-1">
                <div className="px-3.5 pb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  {grp.title}
                </div>
                {NAV_ITEMS.filter((i) => i.group === grp.id).map((item) => {
                  const Icon = item.icon;
                  const active =
                    item.href === '/' ? pathname === '/' : pathname?.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => haptic(10)}
                      className={cn(
                        'relative flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-colors',
                        active ? 'text-ink' : 'text-secondary hover:text-ink'
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={springSnappy}
                          className="absolute inset-0 rounded-2xl bg-surface shadow-gallery"
                        />
                      )}
                      <Icon
                        className={cn(
                          'relative z-10 h-4 w-4 shrink-0',
                          active ? 'text-accent' : 'text-muted'
                        )}
                      />
                      <span className="relative z-10 truncate">{item.desktopLabel}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Desktop Quick Capture CTA */}
          <motion.button
            whileTap={{ scale: 0.97 }}
            transition={springSnappy}
            type="button"
            onClick={() => openCapture('inbox')}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-2.5 text-xs font-medium text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
          >
            <Plus className="h-4 w-4" strokeWidth={2.2} />
            <span>Быстрая запись</span>
          </motion.button>
        </div>

        {/* Sidebar Footer: AI Sync + System Controls */}
        <div className="space-y-3">
          <motion.button
            whileTap={{ scale: 0.97 }}
            transition={springSnappy}
            type="button"
            disabled={isPulling}
            onClick={() => void pullFromAI()}
            className="flex w-full items-center justify-between rounded-2xl bg-surface px-3.5 py-3 text-left shadow-gallery transition-colors hover:bg-subtle disabled:opacity-60"
          >
            <div className="flex items-center gap-2.5">
              <RefreshCw
                className={cn(
                  'h-3.5 w-3.5 text-accent',
                  isPulling && 'animate-spin'
                )}
              />
              <div>
                <div className="text-xs font-medium text-ink">Синхронизировать с AI</div>
                <div className="font-mono text-[10px] text-muted">
                  {!isOnline
                    ? 'Офлайн · очередь активна'
                    : pendingCount > 0
                      ? `В очереди: ${pendingCount}`
                      : 'D1 ↔ Google Sheets'}
                </div>
              </div>
            </div>
            {!isOnline && <WifiOff className="h-3.5 w-3.5 text-accent" />}
          </motion.button>

          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs text-secondary transition-colors hover:bg-surface hover:text-ink"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{theme === 'dark' ? 'Бумага' : 'Графит'}</span>
            </button>
            <button
              type="button"
              onClick={lock}
              title="Заблокировать PIN"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-secondary transition-colors hover:bg-surface hover:text-ink"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between bg-canvas/85 px-5 pb-3 pt-16 backdrop-blur-md md:hidden">
        <Link
          href="/"
          onClick={() => haptic(10)}
          className="flex items-center gap-2 text-sm font-semibold tracking-tight text-ink"
        >
          <span className="h-2 w-2 rounded-full bg-accent" />
          <span>BEbetter</span>
          {!isOnline && (
            <span className="ml-1 rounded-pill bg-subtle px-2 py-0.5 font-mono text-[10px] text-accent">
              offline
            </span>
          )}
        </Link>

        <div className="flex items-center gap-1.5">
          <motion.button
            whileTap={{ scale: 0.93 }}
            transition={springSnappy}
            type="button"
            disabled={isPulling}
            onClick={() => void pullFromAI()}
            className="flex items-center gap-1.5 rounded-pill bg-surface px-3 py-1.5 text-[11px] font-medium text-ink shadow-gallery"
          >
            <RefreshCw className={cn('h-3 w-3 text-accent', isPulling && 'animate-spin')} />
            <span>AI Sync</span>
            {pendingCount > 0 && (
              <span className="font-mono text-[10px] text-accent">({pendingCount})</span>
            )}
          </motion.button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Переключить тему"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Main Gallery Canvas */}
      <main className="mx-auto max-w-5xl px-5 pb-32 pt-3 md:ml-64 md:px-12 md:pb-16 md:pt-20">
        {children}
      </main>

      {/* Mobile Frosted-Glass Bottom Dock Bar (4 Sections + Central Accent + Button) */}
      <nav
        aria-label="Основная навигация"
        className="fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 md:hidden"
      >
        <div className="grid grid-cols-5 items-center rounded-[28px] bg-surface/80 px-2 py-2 shadow-dock backdrop-blur-xl supports-[backdrop-filter]:bg-surface/75">
          {leftMobileNav.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/' ? pathname === '/' : pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => haptic(10)}
                className="relative flex flex-col items-center justify-center gap-1 py-1.5"
              >
                <Icon
                  className={cn(
                    'h-5 w-5 transition-colors',
                    active ? 'text-ink' : 'text-muted'
                  )}
                  strokeWidth={active ? 2 : 1.7}
                />
                <span
                  className={cn(
                    'text-[10px] font-medium transition-colors',
                    active ? 'text-ink' : 'text-muted'
                  )}
                >
                  {item.label}
                </span>
                {active && (
                  <motion.span
                    layoutId="mobile-dock-dot"
                    transition={springSnappy}
                    className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-accent"
                  />
                )}
              </Link>
            );
          })}

          {/* Central Accent + Action Button */}
          <div className="flex items-center justify-center">
            <motion.button
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              type="button"
              onClick={() => openCapture('inbox')}
              aria-label="Быстрое действие"
              className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-fg shadow-gallery"
            >
              <Plus className="h-5 w-5" strokeWidth={2.4} />
            </motion.button>
          </div>

          {rightMobileNav.map((item) => {
            const Icon = item.icon;
            const active = pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => haptic(10)}
                className="relative flex flex-col items-center justify-center gap-1 py-1.5"
              >
                <Icon
                  className={cn(
                    'h-5 w-5 transition-colors',
                    active ? 'text-ink' : 'text-muted'
                  )}
                  strokeWidth={active ? 2 : 1.7}
                />
                <span
                  className={cn(
                    'text-[10px] font-medium transition-colors',
                    active ? 'text-ink' : 'text-muted'
                  )}
                >
                  {item.label}
                </span>
                {active && (
                  <motion.span
                    layoutId="mobile-dock-dot"
                    transition={springSnappy}
                    className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-accent"
                  />
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onOpenCapture={openCapture}
      />
      <QuickCaptureModal
        open={captureOpen}
        initialTab={captureTab}
        onClose={() => setCaptureOpen(false)}
      />
    </div>
  );
}
