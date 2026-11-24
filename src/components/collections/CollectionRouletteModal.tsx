'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Clock, Dices, RefreshCw, Star, X } from 'lucide-react';
import { CollectionCover } from './CollectionCover';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import type { CollectionRow } from '@/lib/schema';
import { parseCsvTags, type CollectionMeta } from '@/lib/collection-utils';
import { formatMinutes } from '@/lib/utils';

interface CollectionRouletteModalProps {
  open: boolean;
  candidates: CollectionRow[];
  meta: CollectionMeta;
  onClose: () => void;
  onChoose: (item: CollectionRow) => void;
}

export function CollectionRouletteModal({
  open,
  candidates,
  meta,
  onClose,
  onChoose,
}: CollectionRouletteModalProps) {
  const [current, setCurrent] = useState<CollectionRow | null>(null);
  const [isSpinning, setIsSpinning] = useState(false);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const lastPickedIdRef = useRef<string | null>(null);

  const clearTimers = () => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  };

  const spin = useCallback(() => {
    if (candidates.length === 0) {
      setCurrent(null);
      return;
    }
    clearTimers();
    setIsSpinning(true);
    haptic([10, 20]);

    if (candidates.length === 1) {
      setCurrent(candidates[0]);
      lastPickedIdRef.current = candidates[0].id;
      setIsSpinning(false);
      return;
    }

    // Pick final winner avoiding immediate repeat when possible
    const pool = candidates.filter((c) => c.id !== lastPickedIdRef.current);
    const finalItem = pool[Math.floor(Math.random() * pool.length)] ?? candidates[0];

    // Smooth decelerating shuffle ticks
    const delays = [60, 130, 210, 310, 430, 580, 760, 960];
    delays.forEach((delay, idx) => {
      const t = setTimeout(() => {
        if (idx === delays.length - 1) {
          setCurrent(finalItem);
          lastPickedIdRef.current = finalItem.id;
          setIsSpinning(false);
          haptic([15, 30, 15]);
        } else {
          const rnd = candidates[Math.floor(Math.random() * candidates.length)];
          setCurrent(rnd);
          haptic(6);
        }
      }, delay);
      timersRef.current.push(t);
    });
  }, [candidates]);

  useEffect(() => {
    if (open) {
      spin();
    } else {
      clearTimers();
    }
    return () => clearTimers();
  }, [open, spin]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/40 backdrop-blur-md dark:bg-black/75"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={springSheet}
            className="relative z-10 w-full max-w-sm overflow-hidden rounded-[30px] bg-surface p-6 text-ink shadow-dock ring-1 ring-black/[0.06] dark:border dark:border-white/[0.10] dark:ring-0"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
                <Dices className="h-4 w-4 text-accent" />
                <span>Случайный выбор</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-subtle text-secondary hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {candidates.length === 0 || !current ? (
              <div className="py-10 text-center">
                <p className="text-sm text-secondary">
                  В текущем фильтре нет карточек со статусом «{meta.statusLabels.want}».
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <motion.div
                  key={current.id}
                  initial={{ opacity: 0.6, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={springSnappy}
                  className="mx-auto w-52 sm:w-56"
                >
                  <CollectionCover
                    title={current.title}
                    subtitle={current.subtitle}
                    coverUrl={current.cover_url}
                    categoryTags={current.category_tags}
                    aspectClass={meta.aspectClass}
                  />
                </motion.div>

                <div className="text-center">
                  <h3 className="text-lg font-semibold tracking-tight text-ink">
                    {current.title}
                  </h3>
                  {current.subtitle && (
                    <p className="mt-0.5 text-xs text-secondary">{current.subtitle}</p>
                  )}
                  <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 font-mono text-[11px] text-muted">
                    {current.rating != null && (
                      <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-0.5 text-ink">
                        <Star className="h-3 w-3 text-accent" />
                        {current.rating}
                      </span>
                    )}
                    {current.duration_min != null && current.duration_min > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-0.5">
                        <Clock className="h-3 w-3" />
                        {formatMinutes(current.duration_min)}
                      </span>
                    )}
                    {parseCsvTags(current.mood_tags).map((m) => (
                      <span
                        key={m}
                        className="rounded-pill bg-accent/12 px-2.5 py-0.5 text-accent"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    transition={springSnappy}
                    type="button"
                    disabled={isSpinning}
                    onClick={spin}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-subtle py-3 text-xs font-medium text-ink transition-colors hover:bg-subtle/80 disabled:opacity-50"
                  >
                    <RefreshCw className={isSpinning ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
                    <span>Крутить ещё</span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    transition={springSnappy}
                    type="button"
                    disabled={isSpinning}
                    onClick={() => {
                      haptic([12, 25]);
                      onChoose(current);
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-accent py-3 text-xs font-medium text-accent-fg shadow-gallery transition-opacity hover:opacity-95 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" />
                    <span>Выбрать</span>
                  </motion.button>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
