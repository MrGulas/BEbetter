'use client';

import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

interface FeedbackPayload {
  id: number;
  label?: string;
}

interface SuccessFeedbackContextValue {
  triggerSuccess: (label?: string) => void;
}

const SuccessFeedbackContext = createContext<SuccessFeedbackContextValue>({
  triggerSuccess: () => {},
});

export function useSuccessFeedback() {
  return useContext(SuccessFeedbackContext);
}

/**
 * Apple Pay–inspired micro-reward overlay:
 * Spring-pulsing circle (stiffness 400, damping 22), smooth SVG checkmark draw,
 * soft radial glow, and tactile vibration pattern [12, 40, 20].
 */
export function SuccessFeedbackProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<FeedbackPayload | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerSuccess = useCallback((label?: string) => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([12, 40, 20]);
      } catch {
        // ignore unsupported browsers
      }
    }

    if (timerRef.current) clearTimeout(timerRef.current);
    const id = Date.now();
    setActive({ id, label });
    timerRef.current = setTimeout(() => {
      setActive((prev) => (prev?.id === id ? null : prev));
    }, 1150);
  }, []);

  return (
    <SuccessFeedbackContext.Provider value={{ triggerSuccess }}>
      {children}

      <AnimatePresence>
        {active && (
          <motion.div
            key={active.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="pointer-events-none fixed inset-0 z-[120] flex items-center justify-center px-6"
          >
            <motion.div
              initial={{ scale: 0.72, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.88, opacity: 0, y: -6 }}
              transition={{ type: 'spring', stiffness: 400, damping: 22 }}
              className="relative flex flex-col items-center gap-3 rounded-[28px] border border-white/15 bg-[#161618]/95 px-8 py-6 shadow-dock backdrop-blur-xl"
            >
              {/* Soft radial glow behind checkmark */}
              <motion.div
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1.35, opacity: [0, 0.55, 0.25] }}
                transition={{ duration: 0.65, ease: 'easeOut' }}
                className="pointer-events-none absolute top-4 h-20 w-20 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle, rgba(16,185,129,0.45) 0%, rgba(16,185,129,0) 70%)',
                }}
              />

              {/* Spring-pulsing Circle + Animated SVG Checkmark */}
              <motion.div
                initial={{ scale: 0.6 }}
                animate={{ scale: [0.6, 1.08, 1] }}
                transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                className="relative flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 ring-1 ring-emerald-500/35"
              >
                <svg
                  viewBox="0 0 48 48"
                  className="h-10 w-10 text-emerald-400"
                  fill="none"
                  aria-hidden="true"
                >
                  <motion.circle
                    cx="24"
                    cy="24"
                    r="20"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    initial={{ pathLength: 0, opacity: 0.3 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                  />
                  <motion.path
                    d="M15.5 24.5 L21.5 30.5 L33 18.5"
                    stroke="currentColor"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ delay: 0.14, duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  />
                </svg>
              </motion.div>

              {active.label && (
                <motion.span
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.12, duration: 0.2 }}
                  className="max-w-[260px] text-center text-sm font-medium tracking-tight text-white"
                >
                  {active.label}
                </motion.span>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </SuccessFeedbackContext.Provider>
  );
}
