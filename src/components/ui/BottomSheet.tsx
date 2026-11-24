'use client';

import React, { useEffect } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { haptic } from '@/lib/haptics';
import { springSheet } from '@/lib/motion';
import { cn } from '@/lib/utils';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  maxWidthClass?: string;
  showHandle?: boolean;
}

/**
 * Native iOS 18–style Bottom Sheet on mobile (< 640px) with top pill handle,
 * backdrop blur, swipe-down drag="y" dismissal, and safe-area-inset-bottom support.
 * Gracefully centers as a clean gallery panel on desktop.
 */
export function BottomSheet({
  open,
  onClose,
  children,
  className,
  maxWidthClass = 'sm:max-w-lg',
  showHandle = true,
}: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 420) {
      haptic(10);
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/30 backdrop-blur-sm dark:bg-black/70"
          />

          {/* Sheet Container */}
          <motion.div
            initial={{ opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: '100%' }}
            transition={springSheet}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.35 }}
            onDragEnd={handleDragEnd}
            className={cn(
              'relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface text-ink shadow-dock ring-1 ring-black/[0.05] dark:border-t dark:border-white/[0.10] dark:ring-0 sm:rounded-[28px]',
              maxWidthClass,
              className
            )}
            style={{
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }}
          >
            {/* iOS Pill Handle */}
            {showHandle && (
              <div className="flex shrink-0 cursor-grab justify-center pb-1 pt-3 active:cursor-grabbing sm:hidden">
                <span className="h-1.5 w-10 rounded-full bg-ink/15 dark:bg-white/20" />
              </div>
            )}

            <div className="overflow-y-auto overscroll-contain">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
