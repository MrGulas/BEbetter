'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChefHat,
  Clock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useTable } from '@/hooks/useTable';
import { playChime } from '@/lib/audio';
import { haptic } from '@/lib/haptics';
import { springSheet, springSnappy } from '@/lib/motion';
import type { RecipeRow } from '@/lib/schema';
import { cn, formatTimerSeconds } from '@/lib/utils';

export interface RecipeStep {
  text: string;
  timerSec?: number;
}

function parseIngredients(raw?: string | null): string[] {
  if (!raw || !raw.trim()) return [];
  const lines = raw
    .split(/\r?\n|;/)
    .map((s) => s.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (lines.length === 1 && lines[0].includes(',')) {
    return lines[0]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return lines;
}

function parseSteps(raw?: string | null): RecipeStep[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item): RecipeStep | null => {
        if (typeof item === 'string') {
          return item.trim() ? { text: item.trim() } : null;
        }
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const text = String(obj.text ?? obj.instruction ?? obj.step ?? '').trim();
          if (!text) return null;
          const rawSec =
            obj.timer_sec ??
            obj.timerSec ??
            obj.duration_sec ??
            obj.seconds ??
            (obj.minutes != null ? Number(obj.minutes) * 60 : undefined) ??
            (obj.timer_min != null ? Number(obj.timer_min) * 60 : undefined);
          const sec = rawSec != null && Number.isFinite(Number(rawSec)) ? Math.round(Number(rawSec)) : 0;
          return { text, timerSec: sec > 0 ? sec : undefined };
        }
        return null;
      })
      .filter((s): s is RecipeStep => s !== null);
  } catch {
    return raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((text) => ({ text }));
  }
}

/**
 * Fullscreen Cooking Mode with Screen Wake Lock API, big typography,
 * built-in step timer, and a single large bottom CTA ("Шаг завершён →").
 */
function CookingModeOverlay({
  recipe,
  onClose,
}: {
  recipe: RecipeRow;
  onClose: () => void;
}) {
  const steps = useMemo(() => {
    const parsed = parseSteps(recipe.steps_json);
    return parsed.length > 0
      ? parsed
      : [{ text: recipe.ingredients || 'Подготовьте ингредиенты и приступайте к готовке.' }];
  }, [recipe.ingredients, recipe.steps_json]);

  const ingredients = useMemo(() => parseIngredients(recipe.ingredients), [recipe.ingredients]);

  const [stepIdx, setStepIdx] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [showIngredients, setShowIngredients] = useState(false);

  // Built-in step timer state
  const currentStep = steps[stepIdx];
  const stepDurationSec = currentStep?.timerSec ?? 0;
  const [remaining, setRemaining] = useState(stepDurationSec);
  const [timerRunning, setTimerRunning] = useState(false);

  // Reset step timer whenever step changes
  useEffect(() => {
    setRemaining(currentStep?.timerSec ?? 0);
    setTimerRunning(false);
  }, [currentStep?.timerSec, stepIdx]);

  // Countdown tick + Web Audio chime
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playChime('cooking');
          haptic([30, 60, 30]);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  // Screen Wake Lock API (keeps phone screen awake while cooking)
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
      if (sentinel) {
        sentinel.release().catch(() => {});
      }
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isLast = stepIdx >= steps.length - 1;
  const progressPct = Math.round(((stepIdx + 1) / steps.length) * 100);

  const handleNext = () => {
    haptic(10);
    if (isLast) {
      haptic([15, 30, 15]);
      onClose();
      return;
    }
    setStepIdx((i) => Math.min(steps.length - 1, i + 1));
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex flex-col justify-between bg-canvas text-ink"
    >
      {/* Top Progress Hairline */}
      <div className="h-1 w-full bg-subtle">
        <motion.div
          animate={{ width: `${progressPct}%` }}
          transition={springSnappy}
          className="h-full bg-accent"
        />
      </div>

      {/* Header */}
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-6 pt-6">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
            <span>
              Шаг {stepIdx + 1} / {steps.length}
            </span>
            {wakeLockActive && (
              <span className="inline-flex items-center gap-1 rounded-pill bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                <Sun className="h-2.5 w-2.5" />
                Экран активен
              </span>
            )}
          </div>
          <h2 className="mt-1 text-base font-medium text-ink">{recipe.title}</h2>
        </div>

        <div className="flex items-center gap-2">
          {ingredients.length > 0 && (
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setShowIngredients((v) => !v);
              }}
              className="rounded-pill bg-surface px-3.5 py-2 text-xs font-medium text-ink shadow-gallery"
            >
              {showIngredients ? 'Скрыть состав' : `Ингредиенты (${ingredients.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              haptic(10);
              onClose();
            }}
            aria-label="Выйти из кулинарного режима"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Collapsible Ingredients Quick Drawer */}
      <AnimatePresence>
        {showIngredients && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mx-auto w-full max-w-3xl overflow-hidden px-6 pt-3"
          >
            <div className="flex flex-wrap gap-1.5 rounded-2xl bg-surface p-4 shadow-gallery">
              {ingredients.map((ing, i) => (
                <span
                  key={i}
                  className="rounded-pill bg-subtle px-3 py-1 text-xs text-ink"
                >
                  {ing}
                </span>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Step Centerpiece */}
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 py-8 text-center">
        <AnimatePresence mode="wait">
          <motion.div
            key={stepIdx}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -18 }}
            transition={springSheet}
            className="w-full space-y-8"
          >
            <p className="text-2xl font-medium leading-snug tracking-tight text-ink sm:text-4xl">
              {currentStep.text}
            </p>

            {/* Step Timer (when defined in steps_json) */}
            {stepDurationSec > 0 && (
              <div className="mx-auto max-w-xs rounded-3xl bg-surface p-6 shadow-gallery">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  Таймер шага
                </div>
                <div
                  className={cn(
                    'mt-2 font-mono text-5xl font-medium tracking-tight',
                    remaining === 0 ? 'text-accent' : 'text-ink'
                  )}
                >
                  {formatTimerSeconds(remaining)}
                </div>

                <div className="mt-4 flex items-center justify-center gap-2.5">
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    transition={springSnappy}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      if (remaining === 0) {
                        setRemaining(stepDurationSec);
                        setTimerRunning(true);
                      } else {
                        setTimerRunning((r) => !r);
                      }
                    }}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-pill px-5 py-2.5 text-xs font-medium',
                      timerRunning ? 'bg-subtle text-ink' : 'bg-accent text-accent-fg'
                    )}
                  >
                    {timerRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    <span>{timerRunning ? 'Пауза' : 'Старт'}</span>
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setTimerRunning(false);
                      setRemaining(stepDurationSec);
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
                    aria-label="Сброс таймера"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bottom Controls: Back + One Large Primary CTA ("Шаг завершён →") */}
      <div className="mx-auto w-full max-w-3xl px-6 pb-8">
        <div className="flex items-center gap-3">
          {stepIdx > 0 && (
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setStepIdx((i) => Math.max(0, i - 1));
              }}
              aria-label="Предыдущий шаг"
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-surface text-secondary shadow-gallery hover:text-ink"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}

          <motion.button
            whileTap={{ scale: 0.98 }}
            transition={springSnappy}
            type="button"
            onClick={handleNext}
            className="flex h-16 flex-1 items-center justify-center gap-3 rounded-2xl bg-accent text-base font-medium text-accent-fg shadow-dock transition-opacity hover:opacity-95"
          >
            <span>{isLast ? 'Готово · Завершить' : 'Шаг завершён'}</span>
            {isLast ? <Check className="h-5 w-5" /> : <ArrowRight className="h-5 w-5" />}
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}

export function RecipesCookingModule() {
  const recipes = useTable('recipes');

  const [adding, setAdding] = useState(false);
  const [cookingRecipe, setCookingRecipe] = useState<RecipeRow | null>(null);
  const [checkedIngredients, setCheckedIngredients] = useState<Record<string, boolean>>({});

  // New recipe form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Ужин');
  const [prepMin, setPrepMin] = useState('25');
  const [macros, setMacros] = useState('');
  const [ingredientsText, setIngredientsText] = useState('');
  const [draftSteps, setDraftSteps] = useState<Array<{ text: string; timerMin: string }>>([
    { text: '', timerMin: '' },
  ]);

  const toggleIngredient = (recipeId: string, idx: number) => {
    haptic(10);
    const key = `${recipeId}:${idx}`;
    setCheckedIngredients((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    haptic(10);

    const cleanedSteps = draftSteps
      .map((s) => {
        const text = s.text.trim();
        if (!text) return null;
        const mins = Number(s.timerMin);
        return {
          text,
          ...(Number.isFinite(mins) && mins > 0 ? { timer_sec: Math.round(mins * 60) } : {}),
        };
      })
      .filter(Boolean);

    await recipes.upsert({
      title: title.trim(),
      category: category.trim() || 'Основное',
      prep_min: Number(prepMin) || 20,
      macros: macros.trim() || null,
      ingredients: ingredientsText.trim() || null,
      steps_json: cleanedSteps.length > 0 ? JSON.stringify(cleanedSteps) : null,
    });

    setTitle('');
    setMacros('');
    setIngredientsText('');
    setDraftSteps([{ text: '', timerMin: '' }]);
    setAdding(false);
  };

  return (
    <>
      <Card>
        <SectionLabel
          action={
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setAdding((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-pill bg-ink px-3 py-1 text-[11px] font-medium text-canvas"
            >
              <Plus className="h-3 w-3" />
              <span>Рецепт</span>
            </button>
          }
        >
          Рецепты и Кулинарный режим ({recipes.rows.length})
        </SectionLabel>

        <AnimatePresence>
          {adding && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={springSnappy}
              onSubmit={handleSaveRecipe}
              className="mb-6 overflow-hidden"
            >
              <div className="space-y-3 rounded-2xl bg-subtle/60 p-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-12">
                  <input
                    autoFocus
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Название рецепта..."
                    className="col-span-2 rounded-xl bg-surface px-3.5 py-2 text-xs text-ink focus:outline-none sm:col-span-5"
                  />
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Категория"
                    className="rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-2"
                  />
                  <input
                    type="number"
                    value={prepMin}
                    onChange={(e) => setPrepMin(e.target.value)}
                    placeholder="Мин"
                    className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={macros}
                    onChange={(e) => setMacros(e.target.value)}
                    placeholder="КБЖУ (520kcal P38)"
                    className="col-span-2 rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-3"
                  />
                </div>

                <textarea
                  rows={3}
                  value={ingredientsText}
                  onChange={(e) => setIngredientsText(e.target.value)}
                  placeholder="Ингредиенты (по одному на строку)..."
                  className="w-full resize-none rounded-xl bg-surface px-3.5 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none"
                />

                {/* Steps Builder */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                      Шаги приготовления (steps_json)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftSteps((prev) => [...prev, { text: '', timerMin: '' }])
                      }
                      className="rounded-pill bg-surface px-2.5 py-1 text-[11px] font-medium text-ink shadow-gallery"
                    >
                      + Шаг
                    </button>
                  </div>

                  {draftSteps.map((step, idx) => (
                    <div key={idx} className="flex gap-2">
                      <span className="flex h-9 w-7 shrink-0 items-center justify-center font-mono text-xs text-muted">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        value={step.text}
                        onChange={(e) =>
                          setDraftSteps((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, text: e.target.value } : s))
                          )
                        }
                        placeholder="Описание шага..."
                        className="flex-1 rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none"
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={step.timerMin}
                        onChange={(e) =>
                          setDraftSteps((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, timerMin: e.target.value } : s
                            )
                          )
                        }
                        placeholder="Таймер (мин)"
                        className="w-28 rounded-xl bg-surface px-2.5 py-2 font-mono text-xs text-ink focus:outline-none"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="rounded-pill bg-ink px-5 py-2 text-xs font-medium text-canvas"
                  >
                    Сохранить рецепт
                  </button>
                </div>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {recipes.rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            Рецептов пока нет. Добавьте первый, чтобы запустить полноэкранный Cooking Mode!
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {recipes.rows.map((rec) => {
              const ingredients = parseIngredients(rec.ingredients);
              const steps = parseSteps(rec.steps_json);
              return (
                <div
                  key={rec.id}
                  className="group flex flex-col justify-between rounded-2xl bg-subtle/50 p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-medium text-ink">{rec.title}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted">
                          <span>{rec.category || 'Рецепт'}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-accent" />
                            {rec.prep_min ?? 0} мин
                          </span>
                          {rec.macros && (
                            <>
                              <span>·</span>
                              <span className="text-secondary">{rec.macros}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          haptic(10);
                          void recipes.remove(rec.id);
                        }}
                        className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Interactive Ingredient Checklist */}
                    {ingredients.length > 0 && (
                      <ul className="mt-4 space-y-1.5">
                        {ingredients.map((ing, idx) => {
                          const checked = Boolean(checkedIngredients[`${rec.id}:${idx}`]);
                          return (
                            <li key={idx}>
                              <button
                                type="button"
                                onClick={() => toggleIngredient(rec.id, idx)}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1 text-left text-xs transition-colors hover:bg-surface/60"
                              >
                                <span
                                  className={cn(
                                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                                    checked
                                      ? 'border-ink bg-ink text-canvas'
                                      : 'border-muted/60'
                                  )}
                                >
                                  {checked && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
                                </span>
                                <span
                                  className={cn(
                                    checked ? 'text-muted line-through' : 'text-ink'
                                  )}
                                >
                                  {ing}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Start Cooking CTA */}
                  <div className="mt-5 flex items-center justify-between gap-2 pt-3">
                    <span className="font-mono text-[11px] text-muted">
                      {steps.length} {steps.length === 1 ? 'шаг' : 'шагов'}
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.94 }}
                      transition={springSnappy}
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setCookingRecipe(rec);
                      }}
                      className="inline-flex items-center gap-2 rounded-pill bg-accent px-4 py-2 text-xs font-medium text-accent-fg shadow-gallery"
                    >
                      <ChefHat className="h-3.5 w-3.5" />
                      <span>Начать готовить</span>
                    </motion.button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Fullscreen Cooking Mode */}
      <AnimatePresence>
        {cookingRecipe && (
          <CookingModeOverlay
            recipe={cookingRecipe}
            onClose={() => setCookingRecipe(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
