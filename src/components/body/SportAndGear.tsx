'use client';

import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  HeartPulse,
  List,
  Moon,
  Plus,
  Trash2,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { DateDMYPicker } from '@/components/ui/DateDMYPicker';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { GearRow, WorkoutRow } from '@/lib/schema';
import { cn, formatDateDMY, formatGrams, todayISO } from '@/lib/utils';

type WorkoutView = 'calendar' | 'list';

function getMonthGrid(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  const startDow = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1; // Mon=0
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const cells: Array<{ iso: string | null; day: number | null }> = [];
  for (let i = 0; i < startDow; i++) cells.push({ iso: null, day: null });
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ iso, day: d });
  }
  return cells;
}

export function SportSection() {
  const { notify } = useSync();
  const workouts = useTable('workouts');
  const polar = useTable('polar_health');

  const [view, setView] = useState<WorkoutView>('calendar');
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Morning Polar form
  const [editingPolar, setEditingPolar] = useState(false);
  const [sleepScore, setSleepScore] = useState('');
  const [hrv, setHrv] = useState('');
  const [rhr, setRhr] = useState('');
  const [recharge, setRecharge] = useState('Good');
  const [actualWo, setActualWo] = useState('');

  // New workout form
  const [woDate, setWoDate] = useState(todayISO());
  const [woType, setWoType] = useState('Trail Run');
  const [woDetails, setWoDetails] = useState('');
  const [woRpe, setWoRpe] = useState<number>(7);
  const [woNotes, setWoNotes] = useState('');

  const latestPolar = polar.rows[0];

  const workoutsByDate = useMemo(() => {
    const map = new Map<string, WorkoutRow[]>();
    for (const w of workouts.rows) {
      const list = map.get(w.date) ?? [];
      list.push(w);
      map.set(w.date, list);
    }
    return map;
  }, [workouts.rows]);

  const monthCells = useMemo(
    () => getMonthGrid(calMonth.year, calMonth.month),
    [calMonth.month, calMonth.year]
  );

  const monthLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(
        new Date(calMonth.year, calMonth.month, 1)
      );
    } catch {
      return `${calMonth.year}-${calMonth.month + 1}`;
    }
  }, [calMonth.month, calMonth.year]);

  const visibleWorkouts = useMemo(() => {
    if (!selectedDate) return workouts.rows;
    return workouts.rows.filter((w) => w.date === selectedDate);
  }, [selectedDate, workouts.rows]);

  const shiftMonth = (delta: number) => {
    haptic(10);
    setCalMonth((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  const handleSavePolar = async (e: React.FormEvent) => {
    e.preventDefault();
    haptic(10);
    await polar.upsert({
      date: todayISO(),
      sleep_score: sleepScore ? Number(sleepScore) : null,
      hrv: hrv ? Number(hrv) : null,
      resting_hr: rhr ? Number(rhr) : null,
      recharge_status: recharge.trim() || 'Good',
      actual_workout: actualWo.trim() || null,
    });
    setEditingPolar(false);
    notify('Утреннее восстановление Polar сохранено', 'success');
  };

  const handleAddWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!woType.trim()) return;
    haptic(10);
    await workouts.upsert({
      date: woDate || todayISO(),
      type: woType.trim(),
      plan_details: woDetails.trim() || null,
      status: 'completed',
      rpe_score: woRpe,
      feeling_notes: woNotes.trim() || null,
    });
    setWoDetails('');
    setWoNotes('');
    notify('Тренировка записана', 'success');
  };

  const updateWorkoutRpe = (wo: WorkoutRow, score: number) => {
    haptic(10);
    void workouts.upsert({ ...wo, rpe_score: score, status: 'completed' });
  };

  const toggleWorkoutStatus = (wo: WorkoutRow) => {
    haptic(10);
    const next = wo.status === 'completed' ? 'planned' : 'completed';
    void workouts.upsert({ ...wo, status: next });
  };

  return (
    <div className="space-y-6">
      {/* Morning Recovery Card (polar_health) */}
      <Card>
        <SectionLabel
          action={
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setEditingPolar((v) => !v);
              }}
              className="rounded-pill bg-subtle px-3 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
            >
              {editingPolar ? 'Скрыть' : '+ Записать утро'}
            </button>
          }
        >
          Утреннее восстановление · Polar Health
        </SectionLabel>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-subtle/55 p-4">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted">
              <Moon className="h-3.5 w-3.5 text-accent" />
              <span>Sleep Score</span>
            </div>
            <div className="mt-2 font-mono text-3xl font-medium text-ink">
              {latestPolar?.sleep_score ?? '—'}
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface">
              <div
                style={{ width: `${Math.min(100, Number(latestPolar?.sleep_score) || 0)}%` }}
                className="h-full rounded-full bg-accent"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-subtle/55 p-4">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted">
              <Activity className="h-3.5 w-3.5 text-accent" />
              <span>HRV</span>
            </div>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="font-mono text-3xl font-medium text-ink">
                {latestPolar?.hrv ?? '—'}
              </span>
              <span className="font-mono text-xs text-muted">ms</span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-secondary">
              {latestPolar?.date ? formatDateDMY(latestPolar.date) : 'Нет замеров'}
            </div>
          </div>

          <div className="rounded-2xl bg-subtle/55 p-4">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted">
              <HeartPulse className="h-3.5 w-3.5 text-accent" />
              <span>Resting HR</span>
            </div>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="font-mono text-3xl font-medium text-ink">
                {latestPolar?.resting_hr ?? '—'}
              </span>
              <span className="font-mono text-xs text-muted">bpm</span>
            </div>
          </div>

          <div className="rounded-2xl bg-subtle/55 p-4">
            <div className="text-[11px] uppercase tracking-wider text-muted">Recharge</div>
            <div className="mt-2 text-lg font-medium text-ink">
              {latestPolar?.recharge_status || '—'}
            </div>
            {latestPolar?.actual_workout && (
              <div className="mt-1 truncate text-xs text-secondary">
                {latestPolar.actual_workout}
              </div>
            )}
          </div>
        </div>

        {editingPolar && (
          <form
            onSubmit={handleSavePolar}
            className="mt-4 grid grid-cols-2 gap-2.5 rounded-2xl bg-subtle/60 p-4 sm:grid-cols-12"
          >
            <input
              type="number"
              min={0}
              max={100}
              value={sleepScore}
              onChange={(e) => setSleepScore(e.target.value)}
              placeholder="Sleep (0-100)"
              className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
            />
            <input
              type="number"
              value={hrv}
              onChange={(e) => setHrv(e.target.value)}
              placeholder="HRV ms"
              className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
            />
            <input
              type="number"
              value={rhr}
              onChange={(e) => setRhr(e.target.value)}
              placeholder="RHR bpm"
              className="rounded-xl bg-surface px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
            />
            <select
              value={recharge}
              onChange={(e) => setRecharge(e.target.value)}
              className="rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-2"
            >
              <option value="Very Good">Very Good</option>
              <option value="Good">Good</option>
              <option value="OK">OK</option>
              <option value="Compromised">Compromised</option>
              <option value="Poor">Poor</option>
            </select>
            <input
              type="text"
              value={actualWo}
              onChange={(e) => setActualWo(e.target.value)}
              placeholder="Комментарий / сессия"
              className="col-span-2 rounded-xl bg-surface px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-2"
            />
            <button
              type="submit"
              className="col-span-2 rounded-xl bg-ink py-2 text-xs font-medium text-canvas sm:col-span-2"
            >
              Сохранить
            </button>
          </form>
        )}

        {/* Recent 7-day Polar history strip */}
        {polar.rows.length > 1 && (
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {polar.rows.slice(0, 7).map((row) => (
              <div
                key={row.date}
                className="shrink-0 rounded-xl bg-subtle/40 px-3 py-2 font-mono text-[11px]"
              >
                <div className="text-muted">{formatDateDMY(row.date)}</div>
                <div className="mt-0.5 text-ink">
                  S:{row.sleep_score ?? '—'} · HRV:{row.hrv ?? '—'}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Workouts Calendar / List + Feeling 1-10 */}
      <Card>
        <SectionLabel
          action={
            <div className="inline-grid grid-cols-2 gap-0.5 rounded-xl bg-subtle p-0.5">
              {(
                [
                  { id: 'calendar', label: 'Календарь', icon: Calendar },
                  { id: 'list', label: 'Список', icon: List },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                const active = view === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setView(v.id);
                    }}
                    className={cn(
                      'relative flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                      active ? 'text-ink' : 'text-secondary hover:text-ink'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="workout-view-mode"
                        transition={springSnappy}
                        className="absolute inset-0 rounded-lg bg-surface shadow-gallery"
                      />
                    )}
                    <Icon className="relative z-10 h-3 w-3" />
                    <span className="relative z-10">{v.label}</span>
                  </button>
                );
              })}
            </div>
          }
        >
          Тренировки ({workouts.rows.length})
        </SectionLabel>

        {/* Calendar Grid */}
        {view === 'calendar' && (
          <div className="mb-6 rounded-2xl bg-subtle/45 p-4">
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery hover:text-ink"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium capitalize text-ink">{monthLabel}</span>
                {selectedDate && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(null)}
                    className="rounded-pill bg-surface px-2 py-0.5 font-mono text-[10px] text-accent shadow-gallery"
                  >
                    Сброс ({formatDateDMY(selectedDate)})
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-surface text-secondary shadow-gallery hover:text-ink"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-1.5 grid grid-cols-7 text-center font-mono text-[10px] text-muted">
              {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {monthCells.map((cell, idx) => {
                if (!cell.iso) return <div key={`e-${idx}`} className="h-9" />;
                const dayWos = workoutsByDate.get(cell.iso) ?? [];
                const hasCompleted = dayWos.some((w) => w.status === 'completed');
                const hasPlanned = dayWos.some((w) => w.status !== 'completed');
                const isSelected = selectedDate === cell.iso;
                const isToday = cell.iso === todayISO();

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setSelectedDate(isSelected ? null : cell.iso);
                      setWoDate(cell.iso!);
                    }}
                    className={cn(
                      'flex h-9 flex-col items-center justify-center rounded-xl font-mono text-xs transition-colors',
                      isSelected
                        ? 'bg-ink text-canvas'
                        : isToday
                          ? 'bg-surface font-semibold text-accent shadow-gallery'
                          : 'text-ink hover:bg-surface/70'
                    )}
                  >
                    <span>{cell.day}</span>
                    {(hasCompleted || hasPlanned) && (
                      <span className="mt-0.5 flex gap-0.5">
                        {hasCompleted && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                        {hasPlanned && <span className="h-1.5 w-1.5 rounded-full bg-muted" />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Add Workout Form */}
        <form onSubmit={handleAddWorkout} className="mb-6 space-y-2.5 rounded-2xl bg-subtle/50 p-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <DateDMYPicker
              value={woDate}
              onChange={setWoDate}
              ariaLabel="Дата тренировки"
              className="rounded-xl bg-surface px-3 py-2 text-xs ring-0 sm:col-span-3"
            />
            <input
              type="text"
              value={woType}
              onChange={(e) => setWoType(e.target.value)}
              placeholder="Тип (Bouldering, Run, Strength...)"
              className="rounded-xl bg-surface px-3.5 py-2 text-xs text-ink focus:outline-none sm:col-span-4"
            />
            <input
              type="text"
              value={woDetails}
              onChange={(e) => setWoDetails(e.target.value)}
              placeholder="Детали / дистанция / сеты..."
              className="rounded-xl bg-surface px-3.5 py-2 text-xs text-ink focus:outline-none sm:col-span-5"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1.5 text-[11px] text-muted">Самочувствие (1–10):</span>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setWoRpe(n);
                  }}
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] transition-colors',
                    woRpe === n
                      ? 'bg-accent text-accent-fg'
                      : 'bg-surface text-secondary hover:text-ink'
                  )}
                >
                  {n}
                </button>
              ))}
            </div>

            <div className="flex flex-1 items-center justify-end gap-2">
              <input
                type="text"
                value={woNotes}
                onChange={(e) => setWoNotes(e.target.value)}
                placeholder="Ощущения после..."
                className="w-40 rounded-xl bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none sm:w-52"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-pill bg-ink px-4 py-2 text-xs font-medium text-canvas"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Записать</span>
              </button>
            </div>
          </div>
        </form>

        {/* Workout List */}
        {visibleWorkouts.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            {selectedDate ? `На ${selectedDate} тренировок нет.` : 'Тренировок пока нет.'}
          </p>
        ) : (
          <div className="space-y-3">
            {visibleWorkouts.map((wo) => {
              const completed = wo.status === 'completed';
              return (
                <div key={wo.id} className="group rounded-2xl bg-subtle/45 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleWorkoutStatus(wo)}
                        className={cn(
                          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                          completed
                            ? 'border-ink bg-ink text-canvas'
                            : 'border-muted/60 hover:border-ink'
                        )}
                      >
                        {completed && <Check className="h-3 w-3" strokeWidth={2.5} />}
                      </button>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-ink">{wo.type}</span>
                          <span className="font-mono text-[11px] text-muted">{formatDateDMY(wo.date)}</span>
                        </div>
                        {wo.plan_details && (
                          <p className="mt-0.5 text-xs text-secondary">{wo.plan_details}</p>
                        )}
                        {wo.feeling_notes && (
                          <p className="mt-1 text-xs italic text-muted">«{wo.feeling_notes}»</p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        void workouts.remove(wo.id);
                      }}
                      className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Inline 1-10 post-session feeling / RPE rating bar */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 pl-8">
                    <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-muted">
                      Оценка 1–10:
                    </span>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => {
                      const active = Number(wo.rpe_score) === score;
                      return (
                        <button
                          key={score}
                          type="button"
                          onClick={() => updateWorkoutRpe(wo, score)}
                          className={cn(
                            'flex h-6 w-6 items-center justify-center rounded-full font-mono text-[10px] transition-colors',
                            active
                              ? 'bg-accent font-semibold text-accent-fg'
                              : 'bg-surface text-secondary hover:text-ink'
                          )}
                        >
                          {score}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

export function GearCatalogSection() {
  const gear = useTable('gear');

  const [name, setName] = useState('');
  const [category, setCategory] = useState('Footwear');
  const [weight, setWeight] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [maxKm, setMaxKm] = useState('600');
  const [currentKm, setCurrentKm] = useState('0');

  const stats = useMemo(() => {
    const active = gear.rows.filter((g) => g.status !== 'retired');
    const totalGrams = active.reduce((acc, g) => acc + (Number(g.weight_grams) || 0), 0);
    const highWear = active.filter((g) => {
      const max = Number(g.max_lifespan_km) || 0;
      const cur = Number(g.current_km) || 0;
      return max > 0 && cur / max >= 0.8;
    }).length;
    return { totalGrams, count: active.length, highWear };
  }, [gear.rows]);

  const addKm = (item: GearRow, delta: number) => {
    haptic(10);
    const next = Math.max(0, +((Number(item.current_km) || 0) + delta).toFixed(1));
    void gear.upsert({ ...item, current_km: next });
  };

  return (
    <Card>
      <SectionLabel
        action={
          <div className="flex items-center gap-3 font-mono text-xs">
            <span className="text-ink">{formatGrams(stats.totalGrams)}</span>
            {stats.highWear > 0 && (
              <span className="rounded-pill bg-accent/15 px-2 py-0.5 text-[10px] text-accent">
                Износ &gt;80%: {stats.highWear}
              </span>
            )}
          </div>
        }
      >
        Каталог экипировки ({gear.rows.length})
      </SectionLabel>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          haptic(10);
          await gear.upsert({
            name: name.trim(),
            category: category.trim() || 'Gear',
            weight_grams: Math.max(0, Math.round(Number(weight) || 0)),
            purchase_date: purchaseDate || null,
            max_lifespan_km: maxKm ? Math.max(0, Math.round(Number(maxKm))) : null,
            current_km: Math.max(0, Number(currentKm) || 0),
            status: 'active',
          });
          setName('');
          setWeight('');
          setCurrentKm('0');
        }}
        className="mb-6 grid grid-cols-2 gap-2.5 sm:grid-cols-12"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Название (напр. Salomon Ultra Glide)"
          className="col-span-2 rounded-2xl bg-subtle px-4 py-2.5 text-xs text-ink focus:outline-none sm:col-span-4"
        />
        <input
          type="text"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Категория"
          className="rounded-2xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none sm:col-span-2"
        />
        <input
          type="number"
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
          placeholder="Вес (г)"
          className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
        />
        <DateDMYPicker
          value={purchaseDate}
          onChange={setPurchaseDate}
          ariaLabel="Дата покупки"
          className="rounded-2xl bg-subtle px-2.5 py-2.5 text-xs ring-0 sm:col-span-2"
        />
        <input
          type="number"
          value={maxKm}
          onChange={(e) => setMaxKm(e.target.value)}
          placeholder="Ресурс км"
          className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-1"
        />
        <button
          type="submit"
          className="col-span-2 flex items-center justify-center rounded-2xl bg-ink py-2.5 text-canvas sm:col-span-1"
          aria-label="Добавить экипировку"
        >
          <Plus className="h-4 w-4" />
        </button>
      </form>

      {gear.rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">
          Экипировка пока не добавлена. Она также автоматически доступна в сборах походов!
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {gear.rows.map((item) => {
            const cur = Number(item.current_km) || 0;
            const max = Number(item.max_lifespan_km) || 0;
            const wearPct = max > 0 ? Math.min(100, Math.round((cur / max) * 100)) : 0;
            const highWear = wearPct >= 80;

            return (
              <div key={item.id} className="group rounded-2xl bg-subtle/50 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium text-ink">{item.name}</h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted">
                      <span>{item.category || 'Gear'}</span>
                      {item.purchase_date && (
                        <>
                          <span>·</span>
                          <span>куплено {formatDateDMY(item.purchase_date)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-pill bg-surface px-2.5 py-1 font-mono text-xs font-medium text-ink shadow-gallery">
                      {Number(item.weight_grams) || 0} g
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        haptic(10);
                        void gear.remove(item.id);
                      }}
                      className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {max > 0 && (
                  <div className="mt-4 space-y-2">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-secondary">
                        {cur} / {max} km
                      </span>
                      <span className={highWear ? 'font-semibold text-accent' : 'text-muted'}>
                        {wearPct}% износа
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface">
                      <motion.div
                        initial={false}
                        animate={{ width: `${wearPct}%` }}
                        transition={springSnappy}
                        className={cn(
                          'h-full rounded-full',
                          highWear ? 'bg-accent' : 'bg-ink'
                        )}
                      />
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => addKm(item, 5)}
                        className="rounded-pill bg-surface px-2.5 py-0.5 font-mono text-[10px] text-secondary shadow-gallery hover:text-ink"
                      >
                        +5 km
                      </button>
                      <button
                        type="button"
                        onClick={() => addKm(item, 10)}
                        className="rounded-pill bg-surface px-2.5 py-0.5 font-mono text-[10px] text-secondary shadow-gallery hover:text-ink"
                      >
                        +10 km
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
