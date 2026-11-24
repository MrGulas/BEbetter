'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Backpack, Check, PackagePlus, Plus, Trash2, UserPlus, Users, X } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { RollingNumber } from '@/components/ui/RollingNumber';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { GearRow } from '@/lib/schema';
import type { PackingItem, TripMetadataEnvelope } from '@/lib/trip-utils';
import { cn, formatGrams } from '@/lib/utils';

interface TripOverviewPackingTabProps {
  meta: TripMetadataEnvelope;
  ownerGear: GearRow[];
  onSaveMeta: (next: TripMetadataEnvelope) => Promise<void>;
}

export function TripOverviewPackingTab({
  meta,
  ownerGear,
  onSaveMeta,
}: TripOverviewPackingTabProps) {
  const [scopeFilter, setScopeFilter] = useState<'all' | 'personal' | 'shared'>('all');
  const [gearDrawerOpen, setGearDrawerOpen] = useState(false);
  const [gearTargetScope, setGearTargetScope] = useState<'personal' | 'shared'>('personal');
  const [gearSearch, setGearSearch] = useState('');

  // Custom item form
  const [itemName, setItemName] = useState('');
  const [itemWeight, setItemWeight] = useState('');
  const [itemScope, setItemScope] = useState<'personal' | 'shared'>('personal');
  const [itemAssignee, setItemAssignee] = useState(meta.participants[0] || 'Vanya');

  // New participant form
  const [newPerson, setNewPerson] = useState('');

  const participants = meta.participants.length > 0 ? meta.participants : ['Vanya'];

  const weights = useMemo(() => {
    let personalGrams = 0;
    let sharedGrams = 0;
    let packedCount = 0;
    const byCarrier: Record<string, number> = {};

    for (const item of meta.packingList) {
      const w = Math.max(0, Number(item.weightGrams) || 0);
      if (item.packed) packedCount += 1;
      if (item.scope === 'shared') {
        sharedGrams += w;
        const carrier = item.assignedTo?.trim() || 'Не назначен';
        byCarrier[carrier] = (byCarrier[carrier] || 0) + w;
      } else {
        personalGrams += w;
      }
    }

    return {
      personalGrams,
      sharedGrams,
      totalGrams: personalGrams + sharedGrams,
      packedCount,
      totalCount: meta.packingList.length,
      packedPct:
        meta.packingList.length > 0
          ? Math.round((packedCount / meta.packingList.length) * 100)
          : 0,
      byCarrier,
    };
  }, [meta.packingList]);

  const filteredItems = useMemo(() => {
    return meta.packingList.filter((item) => {
      if (scopeFilter === 'all') return true;
      return item.scope === scopeFilter;
    });
  }, [meta.packingList, scopeFilter]);

  const filteredGear = useMemo(() => {
    const q = gearSearch.trim().toLowerCase();
    if (!q) return ownerGear;
    return ownerGear.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.category || '').toLowerCase().includes(q)
    );
  }, [gearSearch, ownerGear]);

  const addedGearIds = useMemo(
    () => new Set(meta.packingList.map((p) => p.gearId).filter(Boolean)),
    [meta.packingList]
  );

  const handleAddParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPerson.trim();
    if (!name || participants.includes(name)) return;
    haptic(10);
    await onSaveMeta({
      ...meta,
      participants: [...participants, name],
    });
    setNewPerson('');
  };

  const handleRemoveParticipant = async (name: string) => {
    if (participants.length <= 1) return;
    haptic(10);
    await onSaveMeta({
      ...meta,
      participants: participants.filter((p) => p !== name),
    });
  };

  const handleAddCustomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) return;
    haptic(10);
    const nextItem: PackingItem = {
      id: crypto.randomUUID(),
      name: itemName.trim(),
      scope: itemScope,
      weightGrams: Math.max(0, Math.round(Number(itemWeight) || 0)),
      packed: false,
      assignedTo: itemScope === 'shared' ? itemAssignee || participants[0] : null,
    };
    await onSaveMeta({
      ...meta,
      packingList: [nextItem, ...meta.packingList],
    });
    setItemName('');
    setItemWeight('');
  };

  const handleAddFromGear = async (gear: GearRow) => {
    haptic(10);
    const nextItem: PackingItem = {
      id: crypto.randomUUID(),
      name: gear.name,
      scope: gearTargetScope,
      weightGrams: Math.max(0, Math.round(Number(gear.weight_grams) || 0)),
      packed: false,
      gearId: gear.id,
      category: gear.category,
      assignedTo: gearTargetScope === 'shared' ? participants[0] : null,
    };
    await onSaveMeta({
      ...meta,
      packingList: [nextItem, ...meta.packingList],
    });
  };

  const togglePacked = async (id: string) => {
    haptic(10);
    await onSaveMeta({
      ...meta,
      packingList: meta.packingList.map((i) =>
        i.id === id ? { ...i, packed: !i.packed } : i
      ),
    });
  };

  const updateAssignee = async (id: string, assignedTo: string) => {
    haptic(10);
    await onSaveMeta({
      ...meta,
      packingList: meta.packingList.map((i) =>
        i.id === id ? { ...i, assignedTo } : i
      ),
    });
  };

  const toggleScope = async (id: string) => {
    haptic(10);
    await onSaveMeta({
      ...meta,
      packingList: meta.packingList.map((i) => {
        if (i.id !== id) return i;
        const nextScope = i.scope === 'personal' ? 'shared' : 'personal';
        return {
          ...i,
          scope: nextScope,
          assignedTo: nextScope === 'shared' ? i.assignedTo || participants[0] : null,
        };
      }),
    });
  };

  const removeItem = async (id: string) => {
    haptic(10);
    await onSaveMeta({
      ...meta,
      packingList: meta.packingList.filter((i) => i.id !== id),
    });
  };

  return (
    <div className="space-y-6">
      {/* Weight & Readiness Instrumentation */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Общий вес</div>
          <div className="mt-2 font-mono text-2xl font-medium text-ink">
            {weights.totalGrams >= 1000 ? (
              <RollingNumber value={weights.totalGrams / 1000} decimals={2} suffix=" кг" />
            ) : (
              <RollingNumber value={weights.totalGrams} suffix=" г" />
            )}
          </div>
          <div className="mt-1 font-mono text-[11px] text-secondary">
            <RollingNumber value={weights.totalGrams} suffix=" g" />
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Личное</div>
          <div className="mt-2 font-mono text-2xl font-medium text-ink">
            {formatGrams(weights.personalGrams)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-secondary">
            {meta.packingList.filter((i) => i.scope === 'personal').length} позиций
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Общее</div>
          <div className="mt-2 font-mono text-2xl font-medium text-ink">
            {formatGrams(weights.sharedGrams)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-secondary">
            {meta.packingList.filter((i) => i.scope === 'shared').length} позиций
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.12em] text-muted">Собрано</div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-medium text-ink">{weights.packedPct}%</span>
            <span className="font-mono text-xs text-muted">
              ({weights.packedCount}/{weights.totalCount})
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle">
            <motion.div
              animate={{ width: `${weights.packedPct}%` }}
              transition={springSnappy}
              className="h-full rounded-full bg-accent"
            />
          </div>
        </Card>
      </div>

      {/* Participants Strip */}
      <Card>
        <SectionLabel
          action={
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted">
              <Users className="h-3.5 w-3.5" />
              {participants.length} чел.
            </span>
          }
        >
          Участники поездки (для сплита расходов и общих вещей)
        </SectionLabel>

        <div className="flex flex-wrap items-center gap-2">
          {participants.map((person) => (
            <span
              key={person}
              className="inline-flex items-center gap-2 rounded-pill bg-subtle px-3 py-1.5 text-xs font-medium text-ink"
            >
              <span>{person}</span>
              {weights.byCarrier[person] ? (
                <span className="font-mono text-[10px] text-accent">
                  +{formatGrams(weights.byCarrier[person])}
                </span>
              ) : null}
              {participants.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleRemoveParticipant(person)}
                  className="text-muted hover:text-accent"
                  aria-label={`Удалить ${person}`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}

          <form onSubmit={handleAddParticipant} className="inline-flex items-center gap-1.5">
            <input
              type="text"
              value={newPerson}
              onChange={(e) => setNewPerson(e.target.value)}
              placeholder="Имя друга..."
              className="w-32 rounded-pill bg-subtle px-3 py-1.5 text-xs text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
            />
            <button
              type="submit"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-canvas"
              aria-label="Добавить участника"
            >
              <UserPlus className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </Card>

      {/* Packing List */}
      <Card>
        <SectionLabel
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-grid grid-cols-3 gap-0.5 rounded-xl bg-subtle p-0.5">
                {(
                  [
                    { id: 'all', label: 'Всё' },
                    { id: 'personal', label: 'Личное' },
                    { id: 'shared', label: 'Общее' },
                  ] as const
                ).map((s) => {
                  const active = scopeFilter === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setScopeFilter(s.id);
                      }}
                      className={cn(
                        'relative rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                        active ? 'text-ink' : 'text-secondary hover:text-ink'
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="packing-scope-pill"
                          transition={springSnappy}
                          className="absolute inset-0 rounded-lg bg-surface shadow-gallery"
                        />
                      )}
                      <span className="relative z-10">{s.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setGearDrawerOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-pill bg-ink px-3 py-1.5 text-[11px] font-medium text-canvas"
              >
                <PackagePlus className="h-3.5 w-3.5 text-accent" />
                <span>Из gear ({ownerGear.length})</span>
              </button>
            </div>
          }
        >
          Сборы (Packing List)
        </SectionLabel>

        {/* Gear Picker Drawer */}
        <AnimatePresence>
          {gearDrawerOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={springSnappy}
              className="mb-5 overflow-hidden"
            >
              <div className="space-y-3 rounded-2xl bg-subtle/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Backpack className="h-4 w-4 text-accent" />
                    <span className="text-xs font-medium text-ink">
                      Выбрать из таблицы снаряжения (gear)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={gearTargetScope}
                      onChange={(e) =>
                        setGearTargetScope(e.target.value as 'personal' | 'shared')
                      }
                      className="rounded-xl bg-surface px-2.5 py-1 text-xs text-ink focus:outline-none"
                    >
                      <option value="personal">В «Личное»</option>
                      <option value="shared">В «Общее»</option>
                    </select>
                    <input
                      type="text"
                      value={gearSearch}
                      onChange={(e) => setGearSearch(e.target.value)}
                      placeholder="Поиск..."
                      className="w-36 rounded-xl bg-surface px-3 py-1 text-xs text-ink focus:outline-none"
                    />
                  </div>
                </div>

                {filteredGear.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted">
                    Снаряжение не найдено. Добавьте вещи в разделе «Тело → Снаряжение».
                  </p>
                ) : (
                  <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                    {filteredGear.map((g) => {
                      const alreadyAdded = addedGearIds.has(g.id);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => void handleAddFromGear(g)}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors',
                            alreadyAdded
                              ? 'bg-surface/60 text-muted'
                              : 'bg-surface text-ink shadow-gallery hover:bg-ink hover:text-canvas'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{g.name}</div>
                            <div className="text-[10px] opacity-65">{g.category || 'Gear'}</div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px]">
                            {formatGrams(Number(g.weight_grams) || 0)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Add Custom Packing Item */}
        <form
          onSubmit={handleAddCustomItem}
          className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-12"
        >
          <input
            type="text"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="Добавить вещь вручную..."
            className="col-span-2 rounded-2xl bg-subtle px-4 py-2.5 text-xs text-ink placeholder:text-muted focus:outline-none sm:col-span-5"
          />
          <input
            type="number"
            value={itemWeight}
            onChange={(e) => setItemWeight(e.target.value)}
            placeholder="Вес (г)"
            className="rounded-2xl bg-subtle px-3 py-2.5 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
          />
          <select
            value={itemScope}
            onChange={(e) => setItemScope(e.target.value as 'personal' | 'shared')}
            className="rounded-2xl bg-subtle px-3 py-2.5 text-xs text-ink focus:outline-none sm:col-span-2"
          >
            <option value="personal">Личное</option>
            <option value="shared">Общее</option>
          </select>
          {itemScope === 'shared' ? (
            <select
              value={itemAssignee}
              onChange={(e) => setItemAssignee(e.target.value)}
              className="rounded-2xl bg-subtle px-2.5 py-2.5 text-xs text-ink focus:outline-none sm:col-span-2"
            >
              {participants.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          ) : (
            <div className="hidden sm:col-span-2 sm:block" />
          )}
          <motion.button
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            type="submit"
            className="col-span-2 flex items-center justify-center rounded-2xl bg-ink py-2.5 text-canvas sm:col-span-1"
            aria-label="Добавить вещь"
          >
            <Plus className="h-4 w-4" />
          </motion.button>
        </form>

        {/* Packing Checklist */}
        {filteredItems.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            Список вещей пуст. Выберите вещи из таблицы gear или добавьте вручную.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {filteredItems.map((item) => (
              <li
                key={item.id}
                className="group flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2.5 transition-colors hover:bg-subtle/60"
              >
                <button
                  type="button"
                  onClick={() => void togglePacked(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                      item.packed
                        ? 'border-ink bg-ink text-canvas'
                        : 'border-muted/50 group-hover:border-ink'
                    )}
                  >
                    {item.packed && <Check className="h-3 w-3" strokeWidth={2.5} />}
                  </span>
                  <span
                    className={cn(
                      'truncate text-sm',
                      item.packed ? 'text-muted line-through' : 'text-ink'
                    )}
                  >
                    {item.name}
                  </span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleScope(item.id)}
                    className={cn(
                      'rounded-pill px-2.5 py-0.5 text-[10px] font-medium transition-colors',
                      item.scope === 'shared'
                        ? 'bg-accent/15 text-accent'
                        : 'bg-subtle text-secondary'
                    )}
                  >
                    {item.scope === 'shared' ? 'Общее' : 'Личное'}
                  </button>

                  {item.scope === 'shared' && (
                    <select
                      value={item.assignedTo || participants[0]}
                      onChange={(e) => void updateAssignee(item.id, e.target.value)}
                      className="rounded-pill bg-surface px-2.5 py-0.5 text-[11px] text-ink shadow-gallery focus:outline-none"
                    >
                      {participants.map((p) => (
                        <option key={p} value={p}>
                          Везёт: {p}
                        </option>
                      ))}
                    </select>
                  )}

                  <span className="min-w-[54px] text-right font-mono text-xs text-secondary">
                    {formatGrams(item.weightGrams)}
                  </span>

                  <button
                    type="button"
                    onClick={() => void removeItem(item.id)}
                    aria-label="Удалить вещь"
                    className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
