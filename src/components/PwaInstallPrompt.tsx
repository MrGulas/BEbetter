'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Share, X } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'bebetter_pwa_install_dismissed_v1';

/**
 * Clean iOS / Android PWA install prompt shown only on mobile browsers
 * when the app is not yet installed in standalone mode.
 */
export function PwaInstallPrompt({ bottomOffsetClass = 'bottom-4' }: { bottomOffsetClass?: string }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosHint, setIsIosHint] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Never show if already running as installed PWA
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isStandalone) return;

    // Respect user dismissal for 7 days
    try {
      const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0);
      if (dismissedAt && Date.now() - dismissedAt < 7 * 24 * 60 * 60 * 1000) {
        return;
      }
    } catch {
      // ignore storage errors
    }

    const ua = window.navigator.userAgent || '';
    const isMobile = /Android|iPhone|iPad|iPod/i.test(ua) || window.innerWidth < 768;
    if (!isMobile) return;

    const isIos = /iPhone|iPad|iPod/i.test(ua);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setIsIosHint(false);
      setVisible(true);
    };

    const onAppInstalled = () => {
      setVisible(false);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    // On iOS Safari there is no beforeinstallprompt event — show native 1-line guide after a short pause
    let iosTimer: ReturnType<typeof setTimeout> | null = null;
    if (isIos) {
      iosTimer = setTimeout(() => {
        setIsIosHint(true);
        setVisible(true);
      }, 1800);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      if (iosTimer) clearTimeout(iosTimer);
    };
  }, []);

  const dismiss = () => {
    haptic(10);
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    haptic([10, 20, 10]);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setVisible(false);
      }
      setDeferredPrompt(null);
    } catch {
      setVisible(false);
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: 28, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.96 }}
          transition={springSheet}
          className={`fixed inset-x-4 z-50 mx-auto max-w-md md:hidden ${bottomOffsetClass}`}
          style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="flex items-center gap-3 rounded-[24px] bg-white/92 p-3.5 shadow-dock ring-1 ring-black/[0.06] backdrop-blur-2xl dark:border-t dark:border-white/[0.12] dark:bg-[#171719]/92 dark:ring-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/apple-touch-icon.png"
              alt="BEbetter"
              className="h-11 w-11 shrink-0 rounded-2xl object-cover shadow-gallery ring-1 ring-black/[0.05]"
            />

            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold tracking-tight text-ink">
                Установить BEbetter
              </div>
              {isIosHint ? (
                <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs leading-snug text-secondary">
                  <span>Нажмите</span>
                  <Share className="inline h-3.5 w-3.5 text-accent" />
                  <span>«Поделиться» → «На экран „Домой“»</span>
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-secondary">
                  Быстрый доступ офлайн как обычное приложение
                </p>
              )}
            </div>

            {!isIosHint && deferredPrompt && (
              <motion.button
                whileTap={{ scale: 0.94 }}
                transition={springSnappy}
                type="button"
                onClick={() => void handleInstallClick()}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-pill bg-ink px-4 text-xs font-semibold text-canvas"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Установить</span>
              </motion.button>
            )}

            <button
              type="button"
              onClick={dismiss}
              aria-label="Скрыть предложение установки"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
