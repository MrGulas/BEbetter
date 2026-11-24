'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  CheckSquare,
  Command,
  Compass,
  Inbox,
  LayoutGrid,
  Lock,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  Timer,
  WifiOff,
  X,
} from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { useTheme } from './ThemeProvider';
import { useSync } from './SyncProvider';
import { usePinAuth } from './PinGuard';
import { useWorkTimer } from './TimerProvider';
import { CommandPalette } from './CommandPalette';
import { QuickCaptureModal, type QuickCaptureTab } from './QuickCaptureModal';
import { DynamicIslandTimer } from './DynamicIslandTimer';
import { PwaInstallPrompt } from './PwaInstallPrompt';
import { DynamicSidebar } from './DynamicSidebar';

const MOBILE_DOCK_LEFT = [
  { href: '/', label: 'Фокус', icon: LayoutGrid, matchPrefixes: ['/'] },
  { href: '/tasks', label: 'Задачи', icon: CheckSquare, matchPrefixes: ['/tasks'] },
] as const;

const MOBILE_DOCK_RIGHT = [
  {
    href: '/body',
    label: 'Движение',
    icon: Activity,
    matchPrefixes: ['/body', '/sport', '/gear', '/trips'],
  },
  {
    href: '/life',
    label: 'Жизнь',
    icon: Compass,
    matchPrefixes: ['/life', '/tea', '/recipes', '/finances'],
  },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { isOnline, pendingCount, isPulling, pullFromAI } = useSync();
  const { lock } = usePinAuth();
  const { startTimer, isTimerExpanded } = useWorkTimer();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureTab, setCaptureTab] = useState<QuickCaptureTab>('inbox');
  const [radialOpen, setRadialOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dockHidden, setDockHidden] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastScrollYRef = useRef(0);

  const isPublicTrip = Boolean(
    pathname &&
      (pathname.startsWith('/trip/') ||
        pathname === '/kinomatch' ||
        pathname.startsWith('/kinomatch/'))
  );
  const isSecondaryScreen = Boolean(pathname && pathname !== '/' && !isPublicTrip);

  const openCapture = useCallback((tab: QuickCaptureTab = 'inbox') => {
    haptic(10);
    setRadialOpen(false);
    setCaptureTab(tab);
    setCaptureOpen(true);
  }, []);

  // Close radial menu & reveal dock on route change
  useEffect(() => {
    setRadialOpen(false);
    setDockHidden(false);
    lastScrollYRef.current = 0;
  }, [pathname]);

  // Smart Auto-Hide Bottom Dock on mobile scroll down, instant reveal on scroll up
  useEffect(() => {
    if (isPublicTrip) return;

    const onScroll = () => {
      const y = window.scrollY || 0;
      const last = lastScrollYRef.current;
      if (y <= 32) {
        setDockHidden(false);
      } else if (y > last + 8 && y > 64) {
        setDockHidden(true);
        setRadialOpen(false);
      } else if (y < last - 4) {
        setDockHidden(false);
      }
      lastScrollYRef.current = y;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [isPublicTrip]);

  // iOS-style left-edge swipe gesture: Back on secondary screens, open Sidebar Drawer on home (/)
  useEffect(() => {
    if (isPublicTrip) return;

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t && t.clientX <= 28) {
        swipeStartRef.current = { x: t.clientX, y: t.clientY };
      } else {
        swipeStartRef.current = null;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - start.x;
      const dy = Math.abs(t.clientY - start.y);
      if (dx > 70 && dy < 60) {
        haptic(10);
        if (isSecondaryScreen) {
          router.back();
        } else {
          setMobileMenuOpen(true);
        }
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [isPublicTrip, isSecondaryScreen, router]);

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
    return (
      <main className="min-h-dvh bg-canvas text-ink">
        {children}
        <PwaInstallPrompt bottomOffsetClass="bottom-4" />
      </main>
    );
  }

  const isMobileDockActive = (prefixes: readonly string[]) => {
    if (!pathname) return false;
    return prefixes.some((p) => (p === '/' ? pathname === '/' : pathname.startsWith(p)));
  };

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      {/* Apple Dynamic Island Work Timer */}
      <DynamicIslandTimer />

      {/* Desktop Minimalist Left Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col justify-between bg-canvas px-5 py-7 md:flex">
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Wordmark */}
          <div className="mb-6 flex shrink-0 items-center justify-between px-2">
            <Link
              href="/"
              onClick={() => haptic(10)}
              className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-ink"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo-mark.png"
                alt="BEbetter"
                className="h-7 w-7 rounded-lg object-contain"
              />
              <span>BEbetter</span>
            </Link>
          </div>

          {/* Cmd+K Trigger */}
          <button
            type="button"
            onClick={() => {
              haptic(10);
              setCmdOpen(true);
            }}
            className="mb-5 flex w-full shrink-0 items-center justify-between rounded-2xl bg-surface px-3.5 py-2.5 text-xs text-secondary shadow-gallery transition-colors hover:text-ink"
          >
            <span className="flex items-center gap-2">
              <Command className="h-3.5 w-3.5 text-muted" />
              <span>Команды</span>
            </span>
            <kbd className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted">
              ⌘K
            </kbd>
          </button>

          {/* Dynamic Categorized Navigation with Drag & Drop */}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <Suspense fallback={null}>
              <DynamicSidebar layoutIdPrefix="desktop-sidebar-pill" />
            </Suspense>
          </div>

          {/* Desktop Quick Capture CTA */}
          <motion.button
            whileTap={{ scale: 0.97 }}
            transition={springSnappy}
            type="button"
            onClick={() => openCapture('inbox')}
            className="mt-4 flex w-full shrink-0 items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-2.5 text-xs font-medium text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
          >
            <Plus className="h-4 w-4" strokeWidth={2.2} />
            <span>Быстрая запись</span>
          </motion.button>
        </div>

        {/* Sidebar Footer: System Controls */}
        <div className="mt-5 shrink-0 space-y-2 border-t border-subtle/80 pt-3">
          {(!isOnline || pendingCount > 0) && (
            <div className="flex items-center justify-between rounded-xl bg-surface px-3 py-2 font-mono text-[10px] text-muted">
              <span>{!isOnline ? 'Офлайн · очередь активна' : `В очереди: ${pendingCount}`}</span>
              {!isOnline && <WifiOff className="h-3.5 w-3.5 text-accent" />}
            </div>
          )}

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

      {/* Mobile Compact 1-Row Header (dynamic clearance when Dynamic Island pill collapses to Ambient Edge Line) */}
      <header
        className="sticky top-0 z-20 border-b border-hairline bg-canvas/85 backdrop-blur-xl transition-all duration-300 md:hidden"
        style={{
          paddingTop: isTimerExpanded
            ? 'calc(3.25rem + env(safe-area-inset-top, 0px))'
            : 'calc(0.5rem + env(safe-area-inset-top, 0px))',
        }}
      >
        <div className="flex h-[52px] items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="button"
              onClick={() => {
                haptic(10);
                setMobileMenuOpen(true);
              }}
              aria-label="Открыть боковое меню"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-ink transition-colors active:bg-subtle"
            >
              <Menu className="h-5 w-5" />
            </motion.button>
            <Link
              href="/"
              onClick={() => haptic(10)}
              className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo-mark.png"
                alt="BEbetter"
                className="h-6 w-6 rounded-md object-contain"
              />
              <span>BEbetter</span>
            </Link>
          </div>

          <div className="flex items-center gap-1.5">
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="button"
              disabled={isPulling}
              onClick={() => void pullFromAI()}
              aria-label="Синхронизировать с AI"
              className="relative flex h-10 w-10 items-center justify-center rounded-full text-secondary transition-colors active:bg-subtle"
            >
              {!isOnline ? (
                <WifiOff className="h-4 w-4 text-accent" />
              ) : (
                <RefreshCw className={cn('h-4 w-4 text-accent', isPulling && 'animate-spin')} />
              )}
              {pendingCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent" />
              )}
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="button"
              onClick={toggleTheme}
              aria-label="Переключить тему"
              className="flex h-10 w-10 items-center justify-center rounded-full text-secondary transition-colors active:bg-subtle"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="button"
              onClick={() => openCapture('inbox')}
              aria-label="Быстрая запись"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-fg shadow-gallery"
            >
              <Plus className="h-4 w-4" strokeWidth={2.4} />
            </motion.button>
          </div>
        </div>
      </header>

      {/* Main Widescreen Bento Canvas (unified max-w-[1600px] on desktop, zero horizontal overflow on mobile) */}
      <main
        className="w-full overflow-x-hidden px-4 pb-24 pt-4 sm:px-5 md:ml-64 md:w-[calc(100%-16rem)] md:px-6 md:pb-16 md:pt-16 xl:px-8"
        style={{
          paddingBottom: 'calc(7.5rem + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div className="mx-auto w-full max-w-[1600px]">{children}</div>
      </main>

      {/* Radial Quick Actions Backdrop */}
      <AnimatePresence>
        {radialOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setRadialOpen(false)}
            className="fixed inset-0 z-30 bg-ink/20 backdrop-blur-[3px] dark:bg-black/60 md:hidden"
          />
        )}
      </AnimatePresence>

      {/* Radial / Fan Quick Actions Menu emerging from central + button */}
      <AnimatePresence>
        {radialOpen && (
          <div
            className="pointer-events-none fixed left-1/2 z-40 -translate-x-1/2 md:hidden"
            style={{ bottom: 'calc(6.4rem + env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="relative flex items-end justify-center gap-2.5">
              {(
                [
                  {
                    id: 'inbox',
                    label: 'Мысль',
                    icon: Inbox,
                    yOffset: 10,
                    onClick: () => openCapture('inbox'),
                  },
                  {
                    id: 'ai',
                    label: 'AI-день',
                    icon: Sparkles,
                    yOffset: -8,
                    onClick: () => openCapture('ai_parse'),
                  },
                  {
                    id: 'timer',
                    label: '50 мин',
                    icon: Timer,
                    yOffset: -8,
                    onClick: () => {
                      haptic([10, 25, 10]);
                      setRadialOpen(false);
                      startTimer({ mode: 'pomodoro50', project: 'Deep Work' });
                    },
                  },
                  {
                    id: 'sync',
                    label: 'AI Sync',
                    icon: RefreshCw,
                    yOffset: 10,
                    onClick: () => {
                      haptic(10);
                      setRadialOpen(false);
                      void pullFromAI();
                    },
                  },
                ] as const
              ).map((act, idx) => {
                const Icon = act.icon;
                return (
                  <motion.button
                    key={act.id}
                    type="button"
                    initial={{ opacity: 0, scale: 0.4, y: 36 }}
                    animate={{ opacity: 1, scale: 1, y: act.yOffset }}
                    exit={{ opacity: 0, scale: 0.4, y: 28 }}
                    whileTap={{ scale: 0.92 }}
                    transition={{
                      type: 'spring',
                      stiffness: 420,
                      damping: 24,
                      delay: idx * 0.03,
                    }}
                    onClick={act.onClick}
                    className="pointer-events-auto flex w-[76px] flex-col items-center gap-1.5 rounded-2xl bg-white/92 px-2 py-3 text-ink shadow-dock ring-1 ring-black/[0.06] backdrop-blur-2xl dark:border-t dark:border-white/[0.12] dark:bg-[#171719]/92 dark:ring-0"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent/12 text-accent">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-[11px] font-medium tracking-tight">{act.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Mobile Smart Auto-Hide Apple Glassmorphism Floating Dock Bar */}
      <nav
        aria-label="Основная навигация"
        className={cn(
          'fixed left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 transition-all duration-200 ease-out md:hidden',
          dockHidden && !radialOpen
            ? 'pointer-events-none translate-y-[140%] opacity-0'
            : 'translate-y-0 opacity-100'
        )}
        style={{ bottom: 'calc(0.85rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="grid grid-cols-5 items-center rounded-[30px] bg-white/80 px-2 py-2 shadow-dock ring-1 ring-black/[0.05] backdrop-blur-2xl dark:border-t dark:border-white/[0.1] dark:bg-[#171719]/80 dark:ring-0">
          {MOBILE_DOCK_LEFT.map((item) => {
            const Icon = item.icon;
            const active = isMobileDockActive(item.matchPrefixes);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => haptic(10)}
                className="relative flex flex-col items-center justify-center gap-1 rounded-2xl py-2"
              >
                {active && (
                  <motion.span
                    layoutId="nav-pill"
                    transition={springSnappy}
                    className="absolute inset-0.5 rounded-[20px] bg-ink/[0.07] dark:bg-white/[0.1]"
                  />
                )}
                <Icon
                  className={cn(
                    'relative z-10 h-5 w-5 transition-colors',
                    active ? 'text-accent' : 'text-muted'
                  )}
                  strokeWidth={active ? 2.1 : 1.7}
                />
                <span
                  className={cn(
                    'relative z-10 text-[10px] font-medium transition-colors',
                    active ? 'text-ink' : 'text-muted'
                  )}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}

          {/* Central Accent + Radial Menu Button */}
          <div className="flex items-center justify-center">
            <motion.button
              whileTap={{ scale: 0.88 }}
              transition={springSnappy}
              type="button"
              onClick={() => {
                haptic([10, 20]);
                setRadialOpen((v) => !v);
              }}
              aria-label={radialOpen ? 'Закрыть быстрые действия' : 'Быстрые действия'}
              aria-expanded={radialOpen}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-fg shadow-dock"
            >
              <motion.span
                animate={{ rotate: radialOpen ? 45 : 0 }}
                transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                className="flex items-center justify-center"
              >
                <Plus className="h-5 w-5" strokeWidth={2.5} />
              </motion.span>
            </motion.button>
          </div>

          {MOBILE_DOCK_RIGHT.map((item) => {
            const Icon = item.icon;
            const active = isMobileDockActive(item.matchPrefixes);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => haptic(10)}
                className="relative flex flex-col items-center justify-center gap-1 rounded-2xl py-2"
              >
                {active && (
                  <motion.span
                    layoutId="nav-pill"
                    transition={springSnappy}
                    className="absolute inset-0.5 rounded-[20px] bg-ink/[0.07] dark:bg-white/[0.1]"
                  />
                )}
                <Icon
                  className={cn(
                    'relative z-10 h-5 w-5 transition-colors',
                    active ? 'text-accent' : 'text-muted'
                  )}
                  strokeWidth={active ? 2.1 : 1.7}
                />
                <span
                  className={cn(
                    'relative z-10 text-[10px] font-medium transition-colors',
                    active ? 'text-ink' : 'text-muted'
                  )}
                >
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mobile Slide-Over Dynamic Sidebar Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-ink/30 backdrop-blur-sm dark:bg-black/70"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={springSnappy}
              className="relative z-10 flex h-full w-[82vw] max-w-[300px] flex-col bg-canvas px-4 pb-6 shadow-dock"
              style={{
                paddingTop: 'calc(1.25rem + env(safe-area-inset-top, 0px))',
                paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))',
              }}
            >
              <div className="mb-4 flex items-center justify-between px-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/logo-mark.png"
                    alt="BEbetter"
                    className="h-6 w-6 rounded-md object-contain"
                  />
                  <span>Разделы</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Закрыть меню"
                  className="flex h-8 w-8 items-center justify-center rounded-xl bg-surface text-secondary"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                <Suspense fallback={null}>
                  <DynamicSidebar
                    layoutIdPrefix="mobile-sidebar-pill"
                    onNavigate={() => setMobileMenuOpen(false)}
                  />
                </Suspense>
              </div>
              <div className="mt-4 shrink-0 space-y-2.5 border-t border-subtle/80 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openCapture('inbox');
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent py-2.5 text-xs font-medium text-accent-fg shadow-gallery"
                >
                  <Plus className="h-4 w-4" />
                  <span>Быстрая запись</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Modals & Mobile PWA Install Prompt */}
      <PwaInstallPrompt bottomOffsetClass={isSecondaryScreen ? 'bottom-24' : 'bottom-4'} />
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
