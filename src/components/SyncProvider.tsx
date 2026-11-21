'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  flushSyncQueue,
  readSyncQueue,
  refreshAllActiveTables,
  subscribeQueue,
} from '@/lib/offline-store';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';

export interface SyncToast {
  id: string;
  message: string;
  tone: 'neutral' | 'success' | 'error';
}

interface SyncContextValue {
  isOnline: boolean;
  pendingCount: number;
  isPulling: boolean;
  isFlushing: boolean;
  lastSyncedAt: string | null;
  pullFromAI: () => Promise<void>;
  flushNow: () => Promise<void>;
  notify: (message: string, tone?: SyncToast['tone']) => void;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [isFlushing, setIsFlushing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<SyncToast | null>(null);

  const notify = useCallback((message: string, tone: SyncToast['tone'] = 'neutral') => {
    const id = crypto.randomUUID();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3200);
  }, []);

  const flushNow = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setIsFlushing(true);
    try {
      const res = await flushSyncQueue();
      setPendingCount(res.remaining);
      if (res.processed > 0) {
        setLastSyncedAt(new Date().toISOString());
      }
    } finally {
      setIsFlushing(false);
    }
  }, []);

  const pullFromAI = useCallback(async () => {
    haptic(10);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      notify('Нет сети — синхронизация с AI доступна онлайн', 'error');
      return;
    }

    setIsPulling(true);
    try {
      // First push any pending local offline edits
      await flushSyncQueue();

      const res = await fetch('/api/sync/pull', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        totalUpserted?: number;
        error?: string;
        timestamp?: string;
      };

      if (!res.ok || !data.ok) {
        notify(data.error || 'Не удалось синхронизироваться с Google Таблицей', 'error');
        return;
      }

      await refreshAllActiveTables();
      setLastSyncedAt(data.timestamp || new Date().toISOString());
      haptic([10, 30, 10]);
      notify(`Синхронизировано с AI · обновлено записей: ${data.totalUpserted ?? 0}`, 'success');
    } catch {
      notify('Ошибка сети при синхронизации с AI', 'error');
    } finally {
      setIsPulling(false);
    }
  }, [notify]);

  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);

    readSyncQueue().then((q) => setPendingCount(q.length));
    const unsub = subscribeQueue((q) => setPendingCount(q.length));

    const handleOnline = () => {
      setIsOnline(true);
      void flushNow().then(() => refreshAllActiveTables());
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void flushNow();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    // Flush any leftover offline mutations on boot
    if (navigator.onLine) {
      void flushNow();
    }

    return () => {
      unsub();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushNow]);

  return (
    <SyncContext.Provider
      value={{
        isOnline,
        pendingCount,
        isPulling,
        isFlushing,
        lastSyncedAt,
        pullFromAI,
        flushNow,
        notify,
      }}
    >
      {children}

      {/* Minimalist Gallery Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={springSnappy}
            className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 md:bottom-8 md:left-auto md:right-8 md:translate-x-0"
          >
            <div className="flex items-center gap-2.5 rounded-pill bg-ink px-4 py-2.5 text-xs font-medium text-canvas shadow-dock">
              <span
                className={
                  toast.tone === 'success'
                    ? 'h-2 w-2 rounded-full bg-emerald-400'
                    : toast.tone === 'error'
                      ? 'h-2 w-2 rounded-full bg-accent'
                      : 'h-2 w-2 rounded-full bg-canvas/50'
                }
              />
              <span>{toast.message}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </SyncContext.Provider>
  );
}

export function useSync() {
  const ctx = useContext(SyncContext);
  if (!ctx) {
    throw new Error('useSync must be used within SyncProvider');
  }
  return ctx;
}
