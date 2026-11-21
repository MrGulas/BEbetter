'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useTable } from '@/hooks/useTable';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn } from '@/lib/utils';

export function GoalsPanel() {
  const goalsTable = useTable('goals');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [quarter, setQuarter] = useState('Q4 2026');
  const [notes, setNotes] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const activeGoals = useMemo(() => {
    return [...goalsTable.rows].sort((a, b) => {
      if (a.status === 'completed' && b.status !== 'completed') return 1;
      if (a.status !== 'completed' && b.status === 'completed') return -1;
      return (Number(b.progress) || 0) - (Number(a.progress) || 0);
    });
  }, [goalsTable.rows]);

  const avgProgress = useMemo(() => {
    const active = activeGoals.filter((g) => g.status !== 'archived');
    if (active.length === 0) return 0;
    const total = active.reduce((acc, g) => acc + Math.min(100, Math.max(0, Number(g.progress) || 0)), 0);
    return Math.round(total / active.length);
  }, [activeGoals]);

  const updateProgress = (goalId: string, nextVal: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(nextVal)));
    const goal = goalsTable.rows.find((g) => g.id === goalId);
    if (!goal) return;
    haptic(10);
    void goalsTable.upsert({
      ...goal,
      progress: clamped,
      status: clamped >= 100 ? 'completed' : 'active',
    });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    haptic(10);
    await goalsTable.upsert({
      title: title.trim(),
      quarter: quarter.trim() || 'Q4 2026',
      status: 'active',
      progress: 0,
      notes: notes.trim() || null,
    });
    setTitle('');
    setNotes('');
    setAdding(false);
  };

  return (
    <Card delay={0.08}>
      <SectionLabel
        action={
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-secondary">avg {avgProgress}%</span>
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={springSnappy}
              type="button"
              onClick={() => {
                haptic(10);
                setAdding((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-pill bg-subtle px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
            >
              <Plus className="h-3 w-3" />
              <span>Цель</span>
            </motion.button>
          </div>
        }
      >
        Активные цели ({activeGoals.length})
      </SectionLabel>

      <AnimatePresence>
        {adding && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={springSnappy}
            onSubmit={handleAdd}
            className="mb-5 overflow-hidden"
          >
            <div className="space-y-2.5 rounded-2xl bg-subtle/70 p-3.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  autoFocus
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Название цели (напр. Запустить BEbetter v1)..."
                  className="rounded-xl bg-surface px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:outline-none sm:col-span-9"
                />
                <input
                  type="text"
                  value={quarter}
                  onChange={(e) => setQuarter(e.target.value)}
                  placeholder="Q4 2026"
                  className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-3"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Критерий успеха (опционально)..."
                  className="flex-1 rounded-xl bg-surface px-3.5 py-2 text-xs text-ink placeholder:text-muted focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-ink px-4 py-2 text-xs font-medium text-canvas"
                >
                  Создать
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {activeGoals.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted">
          Нет активных целей. Нажмите «+ Цель», чтобы задать фокус квартала.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {activeGoals.map((goal) => {
            const pct = Math.min(100, Math.max(0, Number(goal.progress) || 0));
            const isEditing = editingId === goal.id;
            const isDone = pct >= 100 || goal.status === 'completed';

            return (
              <motion.div
                layout
                key={goal.id}
                className={cn(
                  'group flex flex-col justify-between rounded-2xl bg-subtle/55 p-4 transition-colors hover:bg-subtle/80',
                  isDone && 'opacity-75'
                )}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                        {goal.quarter || 'ACTIVE'}
                      </span>
                      <h3 className="mt-0.5 text-sm font-medium leading-snug text-ink">
                        {goal.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setEditingId(isEditing ? null : goal.id);
                      }}
                      className="rounded-lg bg-surface px-2 py-1 font-mono text-xs font-medium text-ink shadow-gallery transition-colors hover:bg-ink hover:text-canvas"
                      title="Нажмите для редактирования прогресса"
                    >
                      {pct}%
                    </button>
                  </div>

                  {goal.notes && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-secondary">{goal.notes}</p>
                  )}
                </div>

                {/* Progress bar + inline editing */}
                <div className="mt-4 space-y-2.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                    <motion.div
                      initial={false}
                      animate={{ width: `${pct}%` }}
                      transition={springSnappy}
                      className={cn(
                        'h-full rounded-full',
                        isDone ? 'bg-emerald-500' : 'bg-accent'
                      )}
                    />
                  </div>

                  {/* Quick controls: always accessible slider when editing or hover steppers */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateProgress(goal.id, pct - 5)}
                        aria-label="-5%"
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery transition-colors hover:text-ink"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateProgress(goal.id, pct + 5)}
                        aria-label="+5%"
                        className="flex h-6 w-6 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery transition-colors hover:text-ink"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={pct}
                      aria-label={`Прогресс цели ${goal.title}`}
                      onChange={(e) => updateProgress(goal.id, Number(e.target.value))}
                      className="mx-1 h-1 flex-1 cursor-pointer accent-[var(--accent)]"
                    />

                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        void goalsTable.remove(goal.id);
                      }}
                      aria-label="Удалить цель"
                      className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
