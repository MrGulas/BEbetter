'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSheet } from '@/lib/motion';
import type { RecipeRow } from '@/lib/schema';
import {
  getDefaultRecipeCover,
  INGREDIENT_UNITS,
  parseStructuredIngredients,
  parseStructuredSteps,
  RECIPE_CATEGORIES,
  serializeStructuredIngredients,
  serializeStructuredSteps,
  STEP_TIMER_PRESETS,
  type StructuredIngredient,
  type StructuredStep,
} from '@/lib/recipe-utils';
import { cn } from '@/lib/utils';

interface RecipeEditorDrawerProps {
  open: boolean;
  initialRecipe: RecipeRow | null;
  onClose: () => void;
  onSave: (payload: Partial<RecipeRow> & { title: string }) => Promise<void>;
}

interface PhotoSuggestion {
  url: string;
  label: string;
  source: string;
}

export function RecipeEditorDrawer({
  open,
  initialRecipe,
  onClose,
  onSave,
}: RecipeEditorDrawerProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('Завтрак');
  const [prepMin, setPrepMin] = useState('25');
  const [servings, setServings] = useState('2');
  const [macros, setMacros] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [ingredients, setIngredients] = useState<StructuredIngredient[]>([]);
  const [steps, setSteps] = useState<StructuredStep[]>([]);

  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoResults, setPhotoResults] = useState<PhotoSuggestion[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialRecipe) {
      setTitle(initialRecipe.title || '');
      setCategory(initialRecipe.category || 'Обед');
      setPrepMin(initialRecipe.prep_min != null ? String(initialRecipe.prep_min) : '25');
      setServings(initialRecipe.servings != null ? String(initialRecipe.servings) : '2');
      setMacros(initialRecipe.macros || '');
      setCoverUrl(initialRecipe.cover_url || '');
      const parsedIng = parseStructuredIngredients(initialRecipe.ingredients);
      setIngredients(
        parsedIng.length > 0
          ? parsedIng
          : [{ id: crypto.randomUUID(), name: '', amount: '', unit: 'г' }]
      );
      const parsedSteps = parseStructuredSteps(initialRecipe.steps_json);
      setSteps(
        parsedSteps.length > 0
          ? parsedSteps
          : [{ id: crypto.randomUUID(), step: 1, text: '', timer_min: 0 }]
      );
    } else {
      setTitle('');
      setCategory('Завтрак');
      setPrepMin('20');
      setServings('2');
      setMacros('');
      setCoverUrl('');
      setIngredients([{ id: crypto.randomUUID(), name: '', amount: '', unit: 'г' }]);
      setSteps([{ id: crypto.randomUUID(), step: 1, text: '', timer_min: 0 }]);
    }
    setPhotoResults([]);
    setPhotoError(null);
  }, [initialRecipe, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const handleFindPhoto = async () => {
    const q = title.trim();
    if (!q) {
      setPhotoError('Сначала введите название блюда.');
      return;
    }
    haptic(10);
    setPhotoLoading(true);
    setPhotoError(null);
    try {
      const res = await fetch(`/api/recipe-photo?q=${encodeURIComponent(q)}`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        photos?: PhotoSuggestion[];
        error?: string;
      };
      if (!res.ok || !json.ok || !json.photos?.length) {
        setPhotoResults([]);
        setPhotoError(json.error || 'Фото не найдено.');
      } else {
        setPhotoResults(json.photos);
        if (!coverUrl.trim()) {
          setCoverUrl(json.photos[0].url);
        }
      }
    } catch {
      setPhotoError('Ошибка сети при поиске фото.');
    } finally {
      setPhotoLoading(false);
    }
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    haptic(10);
    setPhotoUploading(true);
    setPhotoError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/recipes/upload-photo', {
        method: 'POST',
        body: fd,
      });
      const json = (await res.json()) as { ok?: boolean; imageUrl?: string; error?: string };
      if (!res.ok || !json.ok || !json.imageUrl) {
        setPhotoError(json.error || 'Не удалось загрузить фото на Google Drive.');
      } else {
        setCoverUrl(json.imageUrl);
      }
    } catch {
      setPhotoError('Ошибка сети при загрузке фото.');
    } finally {
      setPhotoUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const addIngredientRow = () => {
    haptic(8);
    setIngredients((prev) => [
      ...prev,
      { id: crypto.randomUUID(), name: '', amount: '', unit: 'г' },
    ]);
  };

  const updateIngredient = (
    id: string,
    field: keyof Omit<StructuredIngredient, 'id'>,
    value: string
  ) => {
    setIngredients((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const removeIngredient = (id: string) => {
    haptic(8);
    setIngredients((prev) => {
      const next = prev.filter((item) => item.id !== id);
      return next.length > 0
        ? next
        : [{ id: crypto.randomUUID(), name: '', amount: '', unit: 'г' }];
    });
  };

  const addStepRow = () => {
    haptic(8);
    setSteps((prev) => [
      ...prev,
      { id: crypto.randomUUID(), step: prev.length + 1, text: '', timer_min: 0 },
    ]);
  };

  const updateStep = (id: string, patch: Partial<StructuredStep>) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    haptic(8);
    setSteps((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy.map((s, idx) => ({ ...s, step: idx + 1 }));
    });
  };

  const removeStep = (id: string) => {
    haptic(8);
    setSteps((prev) => {
      const next = prev.filter((s) => s.id !== id);
      return next.length > 0
        ? next.map((s, idx) => ({ ...s, step: idx + 1 }))
        : [{ id: crypto.randomUUID(), step: 1, text: '', timer_min: 0 }];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    haptic(12);
    setSaving(true);
    try {
      await onSave({
        ...(initialRecipe ? { id: initialRecipe.id } : {}),
        title: title.trim(),
        category: category.trim() || 'Обед',
        prep_min: Number(prepMin) > 0 ? Math.round(Number(prepMin)) : null,
        servings: Number(servings) > 0 ? Math.round(Number(servings)) : 2,
        macros: macros.trim() || null,
        cover_url: coverUrl.trim() || null,
        ingredients: serializeStructuredIngredients(ingredients),
        steps_json: serializeStructuredSteps(steps),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-end md:items-stretch">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/30 backdrop-blur-[2px] dark:bg-black/70"
          />

          <motion.aside
            initial={{ opacity: 0, x: 40, y: 40 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, x: 40, y: 40 }}
            transition={springSheet}
            className="relative z-10 flex h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface text-ink shadow-dock ring-1 ring-black/[0.06] dark:border-t dark:border-white/[0.10] dark:ring-0 md:h-dvh md:max-w-[600px] md:rounded-none md:rounded-l-[28px] md:border-l md:border-t-0"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-subtle px-5 py-4">
              <div className="flex items-center gap-2">
                <UtensilsCrossed className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold tracking-tight text-ink">
                  {initialRecipe ? 'Редактировать рецепт' : 'Новый рецепт'}
                </h2>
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

            {/* Form Body */}
            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
                {/* Title */}
                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    Название блюда
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Например: Банановые овсяные панкейки"
                    className="w-full rounded-2xl border border-hairline bg-canvas px-4 py-3 text-sm font-medium text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                </div>

                {/* Category Chips */}
                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                    Категория
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {RECIPE_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          haptic(8);
                          setCategory(cat);
                        }}
                        className={cn(
                          'rounded-pill px-3 py-1.5 text-xs font-medium transition-colors',
                          category === cat
                            ? 'bg-ink text-canvas'
                            : 'bg-subtle text-secondary hover:text-ink'
                        )}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Time, Servings, Macros */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                      Время (мин)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={prepMin}
                      onChange={(e) => setPrepMin(e.target.value)}
                      placeholder="25"
                      className="w-full rounded-2xl border border-hairline bg-canvas px-3 py-2.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                      Порции
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={servings}
                      onChange={(e) => setServings(e.target.value)}
                      placeholder="2"
                      className="w-full rounded-2xl border border-hairline bg-canvas px-3 py-2.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-6">
                    <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-muted">
                      КБЖУ
                    </label>
                    <input
                      type="text"
                      value={macros}
                      onChange={(e) => setMacros(e.target.value)}
                      placeholder="520 ккал • Б 18 / Ж 14 / У 76"
                      className="w-full rounded-2xl border border-hairline bg-canvas px-3.5 py-2.5 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                    />
                  </div>
                </div>

                {/* Cover Photo (Google Drive upload + TheMealDB search + Default Preview) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                      Обложка блюда
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={photoUploading}
                        onClick={() => photoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-pill bg-subtle px-3 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas disabled:opacity-50"
                      >
                        {photoUploading ? (
                          <Loader2 className="h-3 w-3 animate-spin text-accent" />
                        ) : (
                          <Upload className="h-3 w-3 text-accent" />
                        )}
                        <span>Загрузить фото</span>
                      </button>
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleUploadPhoto(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={photoLoading}
                        onClick={() => void handleFindPhoto()}
                        className="inline-flex items-center gap-1.5 rounded-pill bg-subtle px-3 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas disabled:opacity-50"
                      >
                        {photoLoading ? (
                          <Loader2 className="h-3 w-3 animate-spin text-accent" />
                        ) : (
                          <ImageIcon className="h-3 w-3 text-accent" />
                        )}
                        <span>Подобрать</span>
                      </button>
                    </div>
                  </div>

                  <div className="relative h-28 w-full overflow-hidden rounded-2xl border border-hairline bg-canvas">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={coverUrl.trim() || getDefaultRecipeCover(category)}
                      alt={title || category}
                      className="h-full w-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                    <span className="absolute bottom-2 left-2.5 rounded-lg bg-black/55 px-2 py-0.5 font-mono text-[10px] text-white backdrop-blur-sm">
                      {coverUrl.trim() ? 'Пользовательская обложка' : `Авто-превью: ${category}`}
                    </span>
                    {coverUrl.trim() && (
                      <button
                        type="button"
                        onClick={() => setCoverUrl('')}
                        className="absolute right-2 top-2 rounded-lg bg-black/60 px-2 py-0.5 text-[10px] text-white hover:bg-black/80"
                      >
                        Сбросить
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder="https://... или загрузите фото на Google Drive"
                    className="w-full rounded-2xl border border-hairline bg-canvas px-3.5 py-2 font-mono text-[11px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />

                  {photoError && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">{photoError}</p>
                  )}

                  {photoResults.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {photoResults.map((p) => {
                        const selected = coverUrl === p.url;
                        return (
                          <button
                            key={p.url}
                            type="button"
                            onClick={() => {
                              haptic(8);
                              setCoverUrl(p.url);
                            }}
                            title={p.label}
                            className={cn(
                              'relative aspect-square overflow-hidden rounded-xl border-2 transition-all',
                              selected ? 'border-accent' : 'border-transparent opacity-80 hover:opacity-100'
                            )}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={p.url} alt={p.label} className="h-full w-full object-cover" />
                            {selected && (
                              <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-accent-fg">
                                <Check className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Structured Ingredients Constructor */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                      Ингредиенты ({ingredients.filter((i) => i.name.trim()).length})
                    </label>
                    <button
                      type="button"
                      onClick={addIngredientRow}
                      className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-ink hover:text-canvas"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Добавить ингредиент</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {ingredients.map((ing) => (
                      <div key={ing.id} className="grid grid-cols-12 items-center gap-1.5">
                        <input
                          type="text"
                          value={ing.name}
                          onChange={(e) => updateIngredient(ing.id, 'name', e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addIngredientRow();
                            }
                          }}
                          placeholder="Продукт (напр. Овсяная мука)"
                          className="col-span-6 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                        />
                        <input
                          type="text"
                          value={ing.amount}
                          onChange={(e) => updateIngredient(ing.id, 'amount', e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addIngredientRow();
                            }
                          }}
                          placeholder="150"
                          className="col-span-2 rounded-xl border border-hairline bg-canvas px-2 py-2 text-center font-mono text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                        />
                        <select
                          value={ing.unit}
                          onChange={(e) => updateIngredient(ing.id, 'unit', e.target.value)}
                          className="col-span-3 rounded-xl border border-hairline bg-canvas px-2 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                        >
                          {INGREDIENT_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeIngredient(ing.id)}
                          aria-label="Удалить ингредиент"
                          className="col-span-1 flex h-8 items-center justify-center rounded-lg text-muted hover:text-accent"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Steps Constructor with Timer Presets */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                      Шаги приготовления ({steps.filter((s) => s.text.trim()).length})
                    </label>
                    <button
                      type="button"
                      onClick={addStepRow}
                      className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-ink hover:text-canvas"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Добавить шаг</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {steps.map((st, idx) => (
                      <div
                        key={st.id}
                        className="space-y-2.5 rounded-2xl border border-hairline bg-canvas p-3.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[11px] font-semibold text-accent">
                            Шаг {idx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveStep(idx, -1)}
                              className="flex h-6 w-6 items-center justify-center rounded-lg text-muted hover:bg-subtle hover:text-ink disabled:opacity-30"
                              title="Выше"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === steps.length - 1}
                              onClick={() => moveStep(idx, 1)}
                              className="flex h-6 w-6 items-center justify-center rounded-lg text-muted hover:bg-subtle hover:text-ink disabled:opacity-30"
                              title="Ниже"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeStep(st.id)}
                              className="flex h-6 w-6 items-center justify-center rounded-lg text-muted hover:text-accent"
                              title="Удалить шаг"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          value={st.text}
                          onChange={(e) => updateStep(st.id, { text: e.target.value })}
                          placeholder="Опишите действие (например: Выпекайте в духовке при 180°C)..."
                          className="w-full resize-y rounded-xl bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent/40"
                        />

                        {/* Timer Presets + Manual Input */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-muted" />
                          {STEP_TIMER_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                haptic(8);
                                updateStep(st.id, { timer_min: preset });
                              }}
                              className={cn(
                                'rounded-pill px-2.5 py-0.5 font-mono text-[10px] transition-colors',
                                st.timer_min === preset
                                  ? 'bg-accent text-accent-fg'
                                  : 'bg-subtle text-secondary hover:text-ink'
                              )}
                            >
                              {preset === 0 ? 'Без таймера' : `${preset} мин`}
                            </button>
                          ))}
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={st.timer_min || ''}
                            onChange={(e) =>
                              updateStep(st.id, {
                                timer_min: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            placeholder="мин"
                            className="w-16 rounded-pill bg-subtle px-2.5 py-0.5 text-center font-mono text-[10px] text-ink placeholder:text-muted focus:outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer CTA */}
              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-subtle px-5 py-3.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-pill bg-subtle px-4 py-2.5 text-xs font-medium text-secondary hover:text-ink"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-pill bg-accent px-5 py-2.5 text-xs font-semibold text-accent-fg shadow-gallery transition-opacity hover:opacity-95 disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{initialRecipe ? 'Сохранить изменения' : 'Создать рецепт'}</span>
                </button>
              </div>
            </form>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
