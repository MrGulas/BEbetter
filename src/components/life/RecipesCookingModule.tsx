'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChefHat,
  ChevronDown,
  Clock,
  Copy,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Smartphone,
  Sun,
  Timer,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useSuccessFeedback } from '@/components/ui/ApplePayFeedback';
import { useSync } from '@/components/SyncProvider';
import { RecipeEditorDrawer } from './RecipeEditorDrawer';
import { useTable } from '@/hooks/useTable';
import { playChime } from '@/lib/audio';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import type { RecipeRow } from '@/lib/schema';
import {
  extractTimerMinutesFromText,
  findMentionedIngredients,
  formatScaledIngredientQty,
  getDefaultRecipeCover,
  getIngredientIcon,
  parseStructuredIngredients,
  parseStructuredSteps,
  RECIPE_CATEGORIES,
  type StructuredIngredient,
} from '@/lib/recipe-utils';
import {
  buildNativePhoneTimerUrl,
  launchNativePhoneTimer,
  requestTimerNotificationPermission,
  triggerTimerFinishedAlert,
} from '@/lib/timer-alerts';
import { cn, formatTimerSeconds } from '@/lib/utils';

interface StepTimerState {
  totalSec: number;
  remainingSec: number;
  running: boolean;
  endTimestamp: number | null;
}

/**
 * Renders step instruction text with highlighted inline badges for temperatures (e.g. 175 °C)
 * and durations (e.g. 22–30 мин, 15 минут).
 */
function HighlightedStepText({ text }: { text: string }) {
  const regex =
    /(\d+(?:[.,]\d+)?\s*°\s*[CСF]|\d+(?:\s*[-–—]\s*\d+)?\s*(?:мин(?:ут[уы]?)?|час(?:а|ов)?|сек(?:унд[уы]?)?)\b)/gi;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const isTemp = /°/.test(token);
    nodes.push(
      <span
        key={key++}
        className={cn(
          'mx-0.5 inline-flex items-center rounded-xl px-2 py-0.5 font-mono text-[0.82em] font-semibold align-baseline',
          isTemp
            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
            : 'bg-accent/15 text-accent'
        )}
      >
        {token}
      </span>
    );
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return <>{nodes}</>;
}

/**
 * Reusable clean vertical ingredient list-table with emoji icons, right-aligned tabular-nums weight,
 * and tap-to-check preparation state.
 */
function VerticalIngredientsList({
  ingredients,
  multiplier,
  checkedMap,
  onToggle,
  compact = false,
}: {
  ingredients: StructuredIngredient[];
  multiplier: number;
  checkedMap: Record<string, boolean>;
  onToggle: (ingId: string) => void;
  compact?: boolean;
}) {
  return (
    <ul className="divide-y divide-subtle/80">
      {ingredients.map((ing) => {
        const checked = Boolean(checkedMap[ing.id]);
        const qty = formatScaledIngredientQty(ing, multiplier);
        const icon = getIngredientIcon(ing.name);

        return (
          <li key={ing.id}>
            <button
              type="button"
              onClick={() => onToggle(ing.id)}
              className={cn(
                'flex w-full items-start justify-between gap-2 text-left transition-opacity hover:opacity-90',
                compact ? 'py-2' : 'py-2.5',
                checked && 'opacity-50'
              )}
            >
              <span className="flex min-w-0 flex-1 items-start gap-2.5">
                <span
                  className={cn(
                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] transition-colors',
                    checked
                      ? 'border-accent bg-accent text-accent-fg'
                      : 'border-muted bg-transparent text-transparent'
                  )}
                >
                  ✓
                </span>
                <span className="mt-0.5 shrink-0 text-base leading-none" aria-hidden="true">
                  {icon}
                </span>
                <span
                  className={cn(
                    'whitespace-normal break-words text-sm font-medium leading-snug',
                    checked ? 'text-muted line-through' : 'text-ink'
                  )}
                >
                  {ing.name}
                </span>
              </span>

              {qty && (
                <span className="ml-2 mt-0.5 shrink-0 text-right font-mono text-xs text-secondary tabular-nums">
                  {qty}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Fullscreen Cooking Mode with strict opaque theme overlay, body scroll lock,
 * Screen Wake Lock API, clickable N-segment progress bar, left-aligned step card
 * with parameter highlighting & contextual ingredients, and persistent multi-step timers (+1 мин).
 */
function CookingModeOverlay({
  recipe,
  servingMultiplier,
  initialChecked,
  onToggleIngredient,
  onClose,
}: {
  recipe: RecipeRow;
  servingMultiplier: number;
  initialChecked: Record<string, boolean>;
  onToggleIngredient: (ingId: string) => void;
  onClose: () => void;
}) {
  const { triggerSuccess } = useSuccessFeedback();
  const { notify } = useSync();

  const steps = useMemo(() => {
    const parsed = parseStructuredSteps(recipe.steps_json);
    return parsed.length > 0
      ? parsed
      : [
          {
            id: 'fallback-1',
            step: 1,
            text: 'Подготовьте все ингредиенты и приступайте к приготовлению.',
            timer_min: 0,
          },
        ];
  }, [recipe.steps_json]);

  const ingredients = useMemo(
    () => parseStructuredIngredients(recipe.ingredients),
    [recipe.ingredients]
  );

  const [stepIdx, setStepIdx] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [showIngredients, setShowIngredients] = useState(true);

  // Lock background page scroll while Cooking Mode is active
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Persistent timers map across ALL steps (supports explicit timer_min OR minutes detected in step text)
  const [timers, setTimers] = useState<Record<number, StepTimerState>>(() => {
    const init: Record<number, StepTimerState> = {};
    steps.forEach((s, idx) => {
      const mins = s.timer_min > 0 ? s.timer_min : extractTimerMinutesFromText(s.text);
      if (mins > 0) {
        init[idx] = {
          totalSec: mins * 60,
          remainingSec: mins * 60,
          running: false,
          endTimestamp: null,
        };
      }
    });
    return init;
  });

  // Drift-proof real-time countdown (endTimestamp - Date.now()) + instant wakeup on visibilitychange
  useEffect(() => {
    const hasRunning = Object.values(timers).some((t) => t.running);
    if (!hasRunning) return;

    const syncRunningTimers = () => {
      const now = Date.now();
      setTimers((prev) => {
        let changed = false;
        const next: Record<number, StepTimerState> = { ...prev };
        for (const [k, t] of Object.entries(prev)) {
          if (!t.running || !t.endTimestamp) continue;
          const idx = Number(k);
          const rem = Math.max(0, Math.ceil((t.endTimestamp - now) / 1000));
          if (rem <= 0) {
            next[idx] = { ...t, remainingSec: 0, running: false, endTimestamp: null };
            changed = true;
            triggerTimerFinishedAlert(
              `Рецепт: ${recipe.title}`,
              `Таймер шага ${idx + 1} завершён!`
            );
            notify(`⏱ Таймер шага ${idx + 1} завершён!`, 'success');
          } else if (rem !== t.remainingSec) {
            next[idx] = { ...t, remainingSec: rem };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };

    syncRunningTimers();
    const id = setInterval(syncRunningTimers, 250);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        syncRunningTimers();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [notify, recipe.title, timers]);

  // Screen Wake Lock API ("Экран не гаснет")
  useEffect(() => {
    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;

    const acquireWakeLock = async () => {
      if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
        if (!disposed) setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          if (!disposed) setWakeLockActive(false);
        });
      } catch {
        if (!disposed) setWakeLockActive(false);
      }
    };

    void acquireWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      sentinel?.release().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currentStep = steps[stepIdx];
  const currentTimer = timers[stepIdx];
  const isLast = stepIdx >= steps.length - 1;

  const mentionedIngredients = useMemo(
    () => findMentionedIngredients(currentStep?.text || '', ingredients),
    [currentStep?.text, ingredients]
  );

  const checkedCount = useMemo(
    () => ingredients.filter((i) => Boolean(initialChecked[i.id])).length,
    [ingredients, initialChecked]
  );

  const backgroundRunningTimers = Object.entries(timers)
    .filter(([k, t]) => Number(k) !== stepIdx && t.running)
    .map(([k, t]) => ({ idx: Number(k), ...t }));

  const toggleCurrentTimer = () => {
    if (!currentTimer) return;
    haptic(10);
    requestTimerNotificationPermission();
    const now = Date.now();
    setTimers((prev) => {
      const cur = prev[stepIdx];
      if (!cur) return prev;
      if (cur.remainingSec === 0) {
        return {
          ...prev,
          [stepIdx]: {
            ...cur,
            remainingSec: cur.totalSec,
            running: true,
            endTimestamp: now + cur.totalSec * 1000,
          },
        };
      }
      if (cur.running) {
        const rem = cur.endTimestamp
          ? Math.max(0, Math.ceil((cur.endTimestamp - now) / 1000))
          : cur.remainingSec;
        return {
          ...prev,
          [stepIdx]: { ...cur, remainingSec: rem, running: false, endTimestamp: null },
        };
      }
      return {
        ...prev,
        [stepIdx]: {
          ...cur,
          running: true,
          endTimestamp: now + cur.remainingSec * 1000,
        },
      };
    });
  };

  const addOneMinuteToTimer = () => {
    if (!currentTimer) return;
    haptic(8);
    setTimers((prev) => {
      const cur = prev[stepIdx];
      if (!cur) return prev;
      return {
        ...prev,
        [stepIdx]: {
          ...cur,
          totalSec: cur.totalSec + 60,
          remainingSec: cur.remainingSec + 60,
          endTimestamp: cur.running && cur.endTimestamp ? cur.endTimestamp + 60_000 : cur.endTimestamp,
        },
      };
    });
  };

  const resetCurrentTimer = () => {
    if (!currentTimer) return;
    haptic(10);
    setTimers((prev) => {
      const cur = prev[stepIdx];
      if (!cur) return prev;
      return {
        ...prev,
        [stepIdx]: {
          ...cur,
          remainingSec: cur.totalSec,
          running: false,
          endTimestamp: null,
        },
      };
    });
  };

  const handleNext = () => {
    if (isLast) {
      triggerSuccess('Блюдо готово!');
      onClose();
      return;
    }
    haptic(10);
    setStepIdx((i) => Math.min(steps.length - 1, i + 1));
  };

  // Circular progress ring math
  const ringRadius = 56;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringFraction =
    currentTimer && currentTimer.totalSec > 0
      ? currentTimer.remainingSec / currentTimer.totalSec
      : 0;
  const ringOffset = ringCircumference * (1 - ringFraction);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 m-0 z-[99999] flex h-dvh w-screen flex-col overflow-y-auto bg-[#F5F5F7] text-ink dark:bg-[#0A0A0B]"
      style={{
        paddingTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
        paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {/* Top Bar + Clickable Segmented Progress Bar */}
      <div className="mx-auto w-full max-w-2xl shrink-0 space-y-3 px-5 pt-2">
        {/* Clickable N-Segment Progress Bar */}
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Шаги рецепта">
          {steps.map((s, i) => {
            const isActive = i === stepIdx;
            const isPast = i < stepIdx;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Шаг ${i + 1}`}
                onClick={() => {
                  haptic(8);
                  setStepIdx(i);
                }}
                className="group relative flex-1 py-1.5"
              >
                <span
                  className={cn(
                    'block h-1.5 w-full rounded-full transition-colors',
                    isActive
                      ? 'bg-accent'
                      : isPast
                        ? 'bg-ink/60'
                        : 'bg-subtle group-hover:bg-muted/40'
                  )}
                />
              </button>
            );
          })}
        </div>

        {/* Title, Wake Lock & Close */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-accent">
                Шаг {stepIdx + 1} из {steps.length}
              </span>
              {wakeLockActive && (
                <span className="inline-flex items-center gap-1 rounded-pill bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  <Sun className="h-2.5 w-2.5" />
                  Экран не гаснет
                </span>
              )}
            </div>
            <h2 className="mt-0.5 truncate text-base font-semibold text-ink">{recipe.title}</h2>
          </div>

          <button
            type="button"
            onClick={() => {
              haptic(10);
              onClose();
            }}
            aria-label="Выйти из режима готовки"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Compact Collapsible Ingredients Panel ("Ингредиенты (отмечено X из Y)") */}
        {ingredients.length > 0 && (
          <div className="overflow-hidden rounded-2xl bg-surface shadow-gallery">
            <button
              type="button"
              onClick={() => {
                haptic(8);
                setShowIngredients((v) => !v);
              }}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-ink"
            >
              <span>
                Ингредиенты{' '}
                <span className="font-mono text-[11px] text-secondary">
                  (отмечено {checkedCount} из {ingredients.length})
                </span>
              </span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 text-muted transition-transform',
                  showIngredients && 'rotate-180'
                )}
              />
            </button>

            <AnimatePresence initial={false}>
              {showIngredients && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="max-h-56 overflow-y-auto border-t border-subtle px-4 pb-2"
                >
                  <VerticalIngredientsList
                    ingredients={ingredients}
                    multiplier={servingMultiplier}
                    checkedMap={initialChecked}
                    onToggle={onToggleIngredient}
                    compact
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Background running timers bar */}
        {backgroundRunningTimers.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {backgroundRunningTimers.map((bt) => (
              <button
                key={bt.idx}
                type="button"
                onClick={() => setStepIdx(bt.idx)}
                className="inline-flex items-center gap-1.5 rounded-pill bg-accent/15 px-3 py-1 font-mono text-xs font-medium text-accent"
              >
                <Timer className="h-3.5 w-3.5 animate-pulse" />
                <span>
                  Шаг {bt.idx + 1}: {formatTimerSeconds(bt.remainingSec)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Step Card (Clean Left-Aligned 22-24px Typography + Contextual Ingredients + Timer) */}
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 py-5">
        <AnimatePresence mode="wait">
          <motion.div
            key={stepIdx}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={springSheet}
            className="space-y-5"
          >
            {/* Step Instruction Card */}
            <div className="space-y-5 rounded-[28px] bg-surface p-6 shadow-gallery sm:p-8">
              <p className="text-left text-[22px] font-medium leading-[1.5] tracking-tight text-ink sm:text-[24px]">
                <HighlightedStepText text={currentStep.text} />
              </p>

              {/* Contextual Ingredients Mentioned in This Step */}
              {mentionedIngredients.length > 0 && (
                <div className="space-y-2 border-t border-subtle pt-4">
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    Понадобится на этом шаге
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {mentionedIngredients.map((ing) => {
                      const qty = formatScaledIngredientQty(ing, servingMultiplier);
                      return (
                        <span
                          key={ing.id}
                          className="inline-flex items-center gap-1.5 rounded-2xl bg-canvas px-3 py-1.5 text-xs font-medium text-ink"
                        >
                          <span>{getIngredientIcon(ing.name)}</span>
                          <span>{ing.name}</span>
                          {qty && (
                            <span className="font-mono text-[11px] text-secondary tabular-nums">
                              — {qty}
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Interactive Step Timer Block */}
            {currentTimer && (
              <div className="flex flex-col items-center justify-between gap-5 rounded-[28px] bg-surface p-5 shadow-gallery sm:flex-row sm:px-7">
                <div className="flex items-center gap-4">
                  <div className="relative flex h-32 w-32 shrink-0 items-center justify-center">
                    <svg className="h-full w-full -rotate-90" viewBox="0 0 128 128">
                      <circle
                        cx="64"
                        cy="64"
                        r={ringRadius}
                        fill="none"
                        stroke="var(--bg-subtle)"
                        strokeWidth="6"
                      />
                      <circle
                        cx="64"
                        cy="64"
                        r={ringRadius}
                        fill="none"
                        stroke="var(--accent)"
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        className="transition-all duration-700"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-mono text-[9px] uppercase tracking-wider text-muted">
                        Таймер
                      </span>
                      <span
                        className={cn(
                          'font-mono text-2xl font-semibold tracking-tight tabular-nums',
                          currentTimer.remainingSec === 0 ? 'text-accent' : 'text-ink'
                        )}
                      >
                        {formatTimerSeconds(currentTimer.remainingSec)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    transition={springSnappy}
                    type="button"
                    onClick={toggleCurrentTimer}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-pill px-5 py-2.5 text-xs font-semibold',
                      currentTimer.running ? 'bg-subtle text-ink' : 'bg-accent text-accent-fg'
                    )}
                  >
                    {currentTimer.running ? (
                      <>
                        <Pause className="h-4 w-4" />
                        <span>Пауза</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" />
                        <span>▶ Старт</span>
                      </>
                    )}
                  </motion.button>

                  <button
                    type="button"
                    onClick={addOneMinuteToTimer}
                    className="rounded-pill bg-subtle px-3.5 py-2.5 font-mono text-xs font-medium text-ink transition-colors hover:opacity-85"
                  >
                    +1 мин
                  </button>

                  <button
                    type="button"
                    onClick={resetCurrentTimer}
                    className="inline-flex items-center gap-1.5 rounded-pill bg-subtle px-3.5 py-2.5 text-xs font-medium text-secondary hover:text-ink"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Сброс</span>
                  </button>

                  <button
                    type="button"
                    title={
                      buildNativePhoneTimerUrl(
                        currentTimer.remainingSec || currentTimer.totalSec,
                        `${recipe.title} · Шаг ${stepIdx + 1}`
                      ).hint
                    }
                    onClick={() => {
                      haptic(10);
                      const sec = currentTimer.remainingSec || currentTimer.totalSec;
                      const res = launchNativePhoneTimer(
                        sec,
                        `${recipe.title} · Шаг ${stepIdx + 1}`
                      );
                      if (res.platform === 'ios') {
                        notify(res.hint, 'neutral');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-pill bg-subtle px-3.5 py-2.5 text-xs font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
                  >
                    <Smartphone className="h-3.5 w-3.5 text-accent" />
                    <span>На телефоне</span>
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bottom Navigation Controls */}
      <div className="mx-auto flex w-full max-w-2xl shrink-0 items-center gap-3 px-5 pt-2">
        <button
          type="button"
          disabled={stepIdx === 0}
          onClick={() => {
            haptic(10);
            setStepIdx((i) => Math.max(0, i - 1));
          }}
          className="inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-surface px-5 text-sm font-medium text-ink shadow-gallery transition-opacity disabled:opacity-35"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Назад</span>
        </button>

        <motion.button
          whileTap={{ scale: 0.98 }}
          transition={springSnappy}
          type="button"
          onClick={handleNext}
          className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent px-6 text-sm font-semibold text-accent-fg shadow-dock"
        >
          {isLast ? (
            <>
              <Check className="h-5 w-5" />
              <span>Готово! Завершить</span>
            </>
          ) : (
            <>
              <span>Готово → Дальше</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </motion.button>
      </div>
    </motion.div>,
    document.body
  );
}

export function RecipesCookingModule() {
  const recipesTable = useTable('recipes');
  const { notify } = useSync();

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<RecipeRow | null>(null);

  const [multipliers, setMultipliers] = useState<Record<string, number>>({});
  const [checkedByRecipe, setCheckedByRecipe] = useState<Record<string, Record<string, boolean>>>({});
  const [expandedIngredients, setExpandedIngredients] = useState<Record<string, boolean>>({});

  const [cookingRecipe, setCookingRecipe] = useState<RecipeRow | null>(null);

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipesTable.rows.filter((r) => {
      if (selectedCategory !== 'ALL' && (r.category || '') !== selectedCategory) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.category || '').toLowerCase().includes(q) ||
        (r.ingredients || '').toLowerCase().includes(q)
      );
    });
  }, [recipesTable.rows, search, selectedCategory]);

  const handleSaveRecipe = async (payload: Partial<RecipeRow> & { title: string }) => {
    await recipesTable.upsert(payload);
    notify(payload.id ? 'Рецепт обновлён' : 'Рецепт добавлен', 'success');
  };

  const handleDuplicate = async (recipe: RecipeRow) => {
    haptic(10);
    await recipesTable.upsert({
      title: `${recipe.title} (копия)`,
      category: recipe.category ?? null,
      prep_min: recipe.prep_min ?? null,
      servings: recipe.servings ?? 2,
      macros: recipe.macros ?? null,
      cover_url: recipe.cover_url ?? null,
      ingredients: recipe.ingredients ?? null,
      steps_json: recipe.steps_json ?? null,
    });
    notify('Рецепт дублирован', 'success');
  };

  const toggleIngredientCheck = (recipeId: string, ingId: string) => {
    haptic(6);
    setCheckedByRecipe((prev) => ({
      ...prev,
      [recipeId]: {
        ...(prev[recipeId] || {}),
        [ingId]: !prev[recipeId]?.[ingId],
      },
    }));
  };

  return (
    <div className="space-y-6">
      {/* Compact 1-Row Search + Primary CTA + Single Scrollable Category Chips */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск рецептов и продуктов…"
              className="min-h-[44px] w-full rounded-2xl bg-surface py-2.5 pl-10 pr-9 text-sm text-ink shadow-gallery placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/35"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center text-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            onClick={() => {
              haptic(10);
              setEditingRecipe(null);
              setEditorOpen(true);
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-pill bg-accent px-4 text-sm font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
          >
            <Plus className="h-4 w-4" />
            <span>Рецепт</span>
          </motion.button>
        </div>

        <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {['ALL', ...RECIPE_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                haptic(8);
                setSelectedCategory(cat);
              }}
              className={cn(
                'min-h-[40px] shrink-0 rounded-pill px-4 text-sm font-medium transition-colors',
                selectedCategory === cat
                  ? 'bg-ink text-canvas shadow-gallery'
                  : 'bg-surface text-secondary shadow-gallery hover:text-ink'
              )}
            >
              {cat === 'ALL' ? 'Все' : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Recipes Grid */}
      {filteredRecipes.length === 0 ? (
        <div className="rounded-[28px] bg-surface px-6 py-16 text-center shadow-gallery">
          <ChefHat className="mx-auto h-9 w-9 text-muted/40" />
          <p className="mt-3 text-sm text-secondary">Рецептов пока нет.</p>
          <button
            type="button"
            onClick={() => {
              setEditingRecipe(null);
              setEditorOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-1.5 rounded-pill bg-ink px-4 py-2 text-xs font-medium text-canvas"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Добавить первый рецепт</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
          {filteredRecipes.map((recipe) => {
            const mult = multipliers[recipe.id] ?? 1;
            const baseServings = Number(recipe.servings) > 0 ? Number(recipe.servings) : 2;
            const displayedServings = Math.round(baseServings * mult * 10) / 10;
            const ings = parseStructuredIngredients(recipe.ingredients);
            const steps = parseStructuredSteps(recipe.steps_json);
            const timedStepsCount = steps.filter(
              (s) => s.timer_min > 0 || extractTimerMinutesFromText(s.text) > 0
            ).length;

            const coverSrc = recipe.cover_url?.trim() || getDefaultRecipeCover(recipe.category);
            const isIngExpanded = Boolean(expandedIngredients[recipe.id]);

            return (
              <article
                key={recipe.id}
                className="flex flex-col overflow-hidden rounded-[28px] bg-surface shadow-gallery"
              >
                {/* Horizontal Cover Image (custom or category default) */}
                <div className="relative h-[152px] w-full overflow-hidden bg-subtle">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={coverSrc}
                    alt={recipe.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                  {recipe.category && (
                    <span className="absolute left-3.5 top-3 rounded-pill bg-black/55 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-white backdrop-blur-md">
                      {recipe.category}
                    </span>
                  )}
                  <div className="absolute right-3 top-3 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        haptic(8);
                        setEditingRecipe(recipe);
                        setEditorOpen(true);
                      }}
                      title="Редактировать"
                      className="flex h-7 w-7 items-center justify-center rounded-xl bg-black/50 text-white/90 backdrop-blur-md transition-colors hover:bg-black/75 hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDuplicate(recipe)}
                      title="Дублировать"
                      className="flex h-7 w-7 items-center justify-center rounded-xl bg-black/50 text-white/90 backdrop-blur-md transition-colors hover:bg-black/75 hover:text-white"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        void recipesTable.remove(recipe.id);
                      }}
                      title="Удалить"
                      className="flex h-7 w-7 items-center justify-center rounded-xl bg-black/50 text-white/80 backdrop-blur-md transition-colors hover:bg-rose-500/80 hover:text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <h3 className="absolute inset-x-4 bottom-3 line-clamp-2 text-lg font-semibold leading-snug tracking-tight text-white drop-shadow-sm">
                    {recipe.title}
                  </h3>
                </div>

                <div className="flex flex-1 flex-col justify-between space-y-4 p-4 sm:p-5">
                  <div className="space-y-3">
                    {/* Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-secondary">
                      {recipe.prep_min != null && recipe.prep_min > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-0.5 text-ink">
                          <Clock className="h-3 w-3 text-accent" />
                          {recipe.prep_min} мин
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-0.5">
                        <Users className="h-3 w-3" />
                        {displayedServings} порц.
                      </span>
                      {timedStepsCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-0.5">
                          <Timer className="h-3 w-3 text-accent" />
                          {timedStepsCount} тайм.
                        </span>
                      )}
                      {recipe.macros && (
                        <span className="rounded-pill bg-subtle px-2.5 py-0.5">
                          {recipe.macros}
                        </span>
                      )}
                    </div>

                    {/* Collapsible Ingredients Accordion (Collapsed by default) */}
                    {ings.length > 0 && (
                      <div className="overflow-hidden rounded-2xl bg-canvas">
                        <button
                          type="button"
                          onClick={() => {
                            haptic(6);
                            setExpandedIngredients((prev) => ({
                              ...prev,
                              [recipe.id]: !prev[recipe.id],
                            }));
                          }}
                          className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-subtle/40"
                        >
                          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-secondary">
                            Ингредиенты ({ings.length})
                          </span>
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 text-muted transition-transform duration-200',
                              isIngExpanded && 'rotate-180 text-accent'
                            )}
                          />
                        </button>

                        <AnimatePresence initial={false}>
                          {isIngExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              className="overflow-hidden border-t border-subtle/80"
                            >
                              <div className="space-y-2 px-4 pb-3 pt-2.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] text-muted">Порции:</span>
                                  <div className="inline-flex rounded-xl bg-subtle p-0.5 font-mono text-[10px]">
                                    {([0.5, 1, 2] as const).map((m) => (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => {
                                          haptic(6);
                                          setMultipliers((prev) => ({ ...prev, [recipe.id]: m }));
                                        }}
                                        className={cn(
                                          'rounded-lg px-2 py-0.5 font-medium transition-colors',
                                          mult === m
                                            ? 'bg-surface text-ink shadow-gallery'
                                            : 'text-secondary hover:text-ink'
                                        )}
                                      >
                                        ×{m}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <VerticalIngredientsList
                                  ingredients={ings}
                                  multiplier={mult}
                                  checkedMap={checkedByRecipe[recipe.id] || {}}
                                  onToggle={(ingId) => toggleIngredientCheck(recipe.id, ingId)}
                                  compact
                                />
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>

                  {/* Start Cooking CTA */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="font-mono text-[11px] text-muted">
                      {steps.length}{' '}
                      {steps.length === 1 ? 'шаг' : steps.length < 5 ? 'шага' : 'шагов'}
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      transition={springSnappy}
                      type="button"
                      onClick={() => {
                        haptic(12);
                        setCookingRecipe(recipe);
                      }}
                      className="inline-flex items-center gap-2 rounded-pill bg-accent px-5 py-2.5 text-xs font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95"
                    >
                      <ChefHat className="h-4 w-4" />
                      <span>Начать готовить</span>
                    </motion.button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recipe Create / Edit Drawer */}
      <RecipeEditorDrawer
        open={editorOpen}
        initialRecipe={editingRecipe}
        onClose={() => setEditorOpen(false)}
        onSave={handleSaveRecipe}
      />

      {/* Fullscreen Cooking Mode */}
      <AnimatePresence>
        {cookingRecipe && (
          <CookingModeOverlay
            recipe={cookingRecipe}
            servingMultiplier={multipliers[cookingRecipe.id] ?? 1}
            initialChecked={checkedByRecipe[cookingRecipe.id] || {}}
            onToggleIngredient={(ingId) => toggleIngredientCheck(cookingRecipe.id, ingId)}
            onClose={() => setCookingRecipe(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
