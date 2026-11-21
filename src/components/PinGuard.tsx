'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Delete, Lock } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';

const PIN_STORAGE_KEY = 'bebetter_pin_verified_v1';
const EXPECTED_PIN = (process.env.NEXT_PUBLIC_APP_PIN ?? '').trim();

interface AuthContextValue {
  isUnlocked: boolean;
  lock: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  isUnlocked: true,
  lock: () => {},
});

export function usePinAuth() {
  return useContext(AuthContext);
}

function isPublicRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return pathname.startsWith('/trip/');
}

export function PinGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublic = isPublicRoute(pathname);

  const [mounted, setMounted] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [digits, setDigits] = useState('');
  const [shakeCount, setShakeCount] = useState(0);

  const pinLength = Math.max(4, EXPECTED_PIN.length || 4);

  useEffect(() => {
    setMounted(true);
    if (!EXPECTED_PIN) {
      setUnlocked(true);
      return;
    }
    try {
      const saved = localStorage.getItem(PIN_STORAGE_KEY);
      if (saved === EXPECTED_PIN) {
        setUnlocked(true);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const lock = useCallback(() => {
    haptic(10);
    try {
      localStorage.removeItem(PIN_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setDigits('');
    setUnlocked(false);
  }, []);

  const handleDigit = useCallback(
    (d: string) => {
      haptic(10);
      setDigits((prev) => {
        if (prev.length >= pinLength) return prev;
        const next = prev + d;
        if (next.length === pinLength) {
          if (next === EXPECTED_PIN) {
            try {
              localStorage.setItem(PIN_STORAGE_KEY, EXPECTED_PIN);
            } catch {
              // Ignore
            }
            haptic([10, 25, 10]);
            setTimeout(() => setUnlocked(true), 120);
          } else {
            haptic([25, 40, 25]);
            setShakeCount((c) => c + 1);
            setTimeout(() => setDigits(''), 340);
          }
        }
        return next;
      });
    },
    [pinLength]
  );

  const handleBackspace = useCallback(() => {
    haptic(10);
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  // Desktop keyboard input for PIN
  useEffect(() => {
    if (isPublic || unlocked || !mounted) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleDigit, isPublic, mounted, unlocked]);

  if (isPublic) {
    return <AuthContext.Provider value={{ isUnlocked: true, lock }}>{children}</AuthContext.Provider>;
  }

  return (
    <AuthContext.Provider value={{ isUnlocked: unlocked, lock }}>
      {mounted && unlocked ? (
        children
      ) : (
        <div className="fixed inset-0 z-50 flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 text-ink">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={springSnappy}
            className="flex w-full max-w-[320px] flex-col items-center"
          >
            {/* Minimalist Dieter Rams status header */}
            <div className="mb-8 flex flex-col items-center gap-3 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface shadow-gallery">
                <Lock className="h-5 w-5 text-ink" strokeWidth={1.75} />
              </div>
              <div>
                <h1 className="text-lg font-medium tracking-tight text-ink">BEbetter</h1>
                <p className="mt-0.5 text-xs text-muted">Введите PIN-код доступа</p>
              </div>
            </div>

            {/* PIN dot indicators */}
            <motion.div
              key={shakeCount}
              animate={shakeCount > 0 ? { x: [0, -10, 10, -7, 7, 0] } : { x: 0 }}
              transition={{ duration: 0.32 }}
              className="mb-10 flex items-center gap-4"
            >
              {Array.from({ length: pinLength }).map((_, idx) => {
                const filled = idx < digits.length;
                return (
                  <motion.div
                    key={idx}
                    animate={{
                      scale: filled ? 1.15 : 1,
                    }}
                    transition={springSnappy}
                    className={
                      filled
                        ? 'h-3 w-3 rounded-full bg-accent'
                        : 'h-3 w-3 rounded-full bg-subtle'
                    }
                  />
                );
              })}
            </motion.div>

            {/* Tactile Dieter Rams keypad */}
            <div className="grid w-full grid-cols-3 gap-3">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                <motion.button
                  key={num}
                  type="button"
                  whileTap={{ scale: 0.93 }}
                  transition={springSnappy}
                  onClick={() => handleDigit(num)}
                  className="flex h-16 items-center justify-center rounded-2xl bg-surface font-mono text-xl font-medium text-ink shadow-gallery transition-colors hover:bg-subtle active:bg-subtle"
                >
                  {num}
                </motion.button>
              ))}
              <div />
              <motion.button
                type="button"
                whileTap={{ scale: 0.93 }}
                transition={springSnappy}
                onClick={() => handleDigit('0')}
                className="flex h-16 items-center justify-center rounded-2xl bg-surface font-mono text-xl font-medium text-ink shadow-gallery transition-colors hover:bg-subtle active:bg-subtle"
              >
                0
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.93 }}
                transition={springSnappy}
                onClick={handleBackspace}
                aria-label="Стереть"
                className="flex h-16 items-center justify-center rounded-2xl bg-transparent text-secondary transition-colors hover:bg-subtle hover:text-ink"
              >
                <Delete className="h-5 w-5" strokeWidth={1.75} />
              </motion.button>
            </div>

            <AnimatePresence>
              {shakeCount > 0 && (
                <motion.p
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mt-6 font-mono text-xs text-accent"
                >
                  Неверный PIN-код
                </motion.p>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      )}
    </AuthContext.Provider>
  );
}
