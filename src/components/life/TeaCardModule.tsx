'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Flame,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Trash2,
  Volume2,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useTable } from '@/hooks/useTable';
import { playChime } from '@/lib/audio';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { TeaRow } from '@/lib/schema';
import { cn, formatTimerSeconds } from '@/lib/utils';

const EFFECT_TAGS = ['Все', 'Фокус', 'Расслабление', 'Энергия', 'Вечер'] as const;

function parseSteepSeconds(raw?: string | null): number[] {
  if (!raw) return [20, 30, 45, 65];
  const parsed = raw
    .split(/[,;\s]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return parsed.length > 0 ? parsed : [20, 30, 45, 65];
}

function TeaCard({
  tea,
  onDelete,
}: {
  tea: TeaRow;
  onDelete: (id: string) => void;
}) {
  const steeps = useMemo(() => parseSteepSeconds(tea.steep_sec_list), [tea.steep_sec_list]);
  const [steepIdx, setSteepIdx] = useState(0);
  const [remaining, setRemaining] = useState(steeps[0] ?? 20);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);

  const targetSec = steeps[steepIdx] ?? steeps[0] ?? 20;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false);
          setFinished(true);
          playChime('tea');
          haptic([20, 50, 20]);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  const selectSteep = (idx: number, autoStart = true) => {
    haptic(10);
    setSteepIdx(idx);
    setRemaining(steeps[idx] ?? 20);
    setFinished(false);
    setRunning(autoStart);
  };

  const progressPct =
    targetSec > 0 ? Math.min(100, Math.round(((targetSec - remaining) / targetSec) * 100)) : 0;

  return (
    <motion.div
      layout
      className={cn(
        'group flex flex-col justify-between rounded-2xl bg-subtle/50 p-5 transition-all',
        running && 'ring-1 ring-accent'
      )}
    >
      {/* Header */}
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-medium text-ink">{tea.name}</h3>
              {tea.effect_tag && (
                <span className="rounded-pill bg-accent/15 px-2.5 py-0.5 text-[10px] font-medium text-accent">
                  {tea.effect_tag}
                </span>
              )}
            </div>
            {tea.type && <p className="mt-0.5 text-xs text-muted">{tea.type}</p>}
          </div>

          <button
            type="button"
            onClick={() => {
              haptic(10);
              onDelete(tea.id);
            }}
            aria-label="Удалить чай"
            className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Brewing parameters */}
        <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-xs text-ink">
          <span className="inline-flex items-center gap-1 rounded-pill bg-surface px-2.5 py-1 shadow-gallery">
            <Flame className="h-3 w-3 text-accent" />
            {tea.temp_c ?? 90}°C
          </span>
          <span className="inline-flex items-center gap-1 rounded-pill bg-surface px-2.5 py-1 shadow-gallery">
            <Scale className="h-3 w-3 text-accent" />
            {tea.grams_per_100ml ?? 5} г / 100 мл
          </span>
        </div>

        {tea.notes && <p className="mt-2.5 text-xs text-secondary">{tea.notes}</p>}
      </div>

      {/* Built-in Interactive Steep Timer */}
      <div className="mt-5 rounded-2xl bg-surface p-4 shadow-gallery">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Пролив #{steepIdx + 1} из {steeps.length}
            </div>
            <div
              className={cn(
                'mt-0.5 font-mono text-3xl font-medium tracking-tight',
                finished ? 'text-accent' : 'text-ink'
              )}
            >
              {formatTimerSeconds(remaining)}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="button"
              onClick={() => {
                haptic(10);
                if (remaining === 0) {
                  setRemaining(targetSec);
                  setFinished(false);
                  setRunning(true);
                } else {
                  setRunning((r) => !r);
                }
              }}
              className={cn(
                'flex h-10 w-10 items-center justify-center rounded-full transition-colors',
                running ? 'bg-subtle text-ink' : 'bg-accent text-accent-fg'
              )}
              aria-label={running ? 'Пауза' : 'Старт'}
            >
              {running ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
            </motion.button>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setRunning(false);
                setFinished(false);
                setRemaining(targetSec);
              }}
              aria-label="Сброс"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Progress hairline */}
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-subtle">
          <motion.div
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.35 }}
            className="h-full rounded-full bg-accent"
          />
        </div>

        {/* Steep pills */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {steeps.map((sec, idx) => {
            const active = idx === steepIdx;
            return (
              <button
                key={`${tea.id}-steep-${idx}`}
                type="button"
                onClick={() => selectSteep(idx, true)}
                className={cn(
                  'rounded-pill px-2.5 py-1 font-mono text-[11px] transition-colors',
                  active
                    ? 'bg-ink text-canvas'
                    : 'bg-subtle text-secondary hover:text-ink'
                )}
              >
                #{idx + 1} · {sec}s
              </button>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
}

export function TeaCardModule() {
  const teaTable = useTable('tea');
  const [effectFilter, setEffectFilter] = useState<string>('Все');
  const [adding, setAdding] = useState(false);

  // Add tea form
  const [name, setName] = useState('');
  const [type, setType] = useState('Улун');
  const [temp, setTemp] = useState('92');
  const [grams, setGrams] = useState('6');
  const [steeps, setSteeps] = useState('20, 30, 45, 65, 90');
  const [effectTag, setEffectTag] = useState('Фокус');
  const [notes, setNotes] = useState('');

  const filteredTeas = useMemo(() => {
    if (effectFilter === 'Все') return teaTable.rows;
    return teaTable.rows.filter(
      (t) => (t.effect_tag || '').trim().toLowerCase() === effectFilter.toLowerCase()
    );
  }, [effectFilter, teaTable.rows]);

  const handleAddTea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    haptic(10);
    await teaTable.upsert({
      name: name.trim(),
      type: type.trim() || 'Tea',
      temp_c: Number(temp) || 90,
      grams_per_100ml: Number(grams) || 5,
      steep_sec_list: steeps.trim() || '20, 30, 45, 65',
      effect_tag: effectTag,
      notes: notes.trim() || null,
    });
    setName('');
    setNotes('');
    setAdding(false);
  };

  return (
    <Card>
      <SectionLabel
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                haptic(10);
                playChime('tea');
              }}
              title="Тест звукового сигнала Web Audio API"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-subtle text-secondary hover:text-ink"
            >
              <Volume2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setAdding((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-pill bg-ink px-3 py-1 text-[11px] font-medium text-canvas"
            >
              <Plus className="h-3 w-3" />
              <span>Добавить чай</span>
            </button>
          </div>
        }
      >
        Чайная карта ({filteredTeas.length})
      </SectionLabel>

      {/* Effect Filter Strip */}
      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        {EFFECT_TAGS.map((tag) => {
          const active = effectFilter === tag;
          return (
            <button
              key={tag}
              type="button"
              onClick={() => {
                haptic(10);
                setEffectFilter(tag);
              }}
              className={cn(
                'relative rounded-pill px-3.5 py-1.5 text-xs font-medium transition-colors',
                active ? 'text-canvas' : 'bg-subtle text-secondary hover:text-ink'
              )}
            >
              {active && (
                <motion.span
                  layoutId="tea-effect-filter"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-pill bg-ink"
                />
              )}
              <span className="relative z-10">{tag}</span>
            </button>
          );
        })}
      </div>

      {/* Add Tea Form */}
      <AnimatePresence>
        {adding && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={springSnappy}
            onSubmit={handleAddTea}
            className="mb-6 overflow-hidden"
          >
            <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-subtle/60 p-4 sm:grid-cols-12">
              <input
                autoFocus
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Название чая (напр. Габа Алишань)..."
                className="col-span-2 rounded-xl bg-surface px-3.5 py-2 text-xs text-ink focus:outline-none sm:col-span-5"
              />
              <input
                type="text"
                value={type}
                onChange={(e) => setType(e.target.value)}
                placeholder="Тип"
                className="rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-3"
              />
              <select
                value={effectTag}
                onChange={(e) => setEffectTag(e.target.value)}
                className="rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-4"
              >
                <option value="Фокус">Фокус</option>
                <option value="Расслабление">Расслабление</option>
                <option value="Энергия">Энергия</option>
                <option value="Вечер">Вечер</option>
              </select>
              <input
                type="number"
                value={temp}
                onChange={(e) => setTemp(e.target.value)}
                placeholder="°C"
                className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
              />
              <input
                type="number"
                step="0.5"
                value={grams}
                onChange={(e) => setGrams(e.target.value)}
                placeholder="г/100мл"
                className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
              />
              <input
                type="text"
                value={steeps}
                onChange={(e) => setSteeps(e.target.value)}
                placeholder="Проливы сек (20, 30, 45)"
                className="col-span-2 rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-4"
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ноты вкуса..."
                className="col-span-2 rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-3"
              />
              <button
                type="submit"
                className="col-span-2 rounded-xl bg-ink py-2 text-xs font-medium text-canvas sm:col-span-1"
              >
                ОК
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {filteredTeas.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">
          Нет чаёв по выбранному эффекту. Добавьте первый сорт выше!
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredTeas.map((tea) => (
            <TeaCard key={tea.id} tea={tea} onDelete={(id) => void teaTable.remove(id)} />
          ))}
        </div>
      )}
    </Card>
  );
}
