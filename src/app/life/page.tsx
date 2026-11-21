'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { FinancesModule } from '@/components/life/FinancesModule';
import { TeaCardModule } from '@/components/life/TeaCardModule';
import { RecipesCookingModule } from '@/components/life/RecipesCookingModule';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn } from '@/lib/utils';

type LifeSegment = 'tea' | 'recipes' | 'finances';

const SEGMENTS: Array<{ id: LifeSegment; label: string }> = [
  { id: 'tea', label: 'Чайная карта' },
  { id: 'recipes', label: 'Рецепты' },
  { id: 'finances', label: 'Финансы' },
];

export default function LifePage() {
  const [segment, setSegment] = useState<LifeSegment>('tea');

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Жизнь и Движение · Tea, Kitchen &amp; Finances
          </p>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-ink">
            Жизнь и Ритуалы
          </h1>
        </div>

        <div className="inline-grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1 shadow-gallery">
          {SEGMENTS.map((s) => {
            const active = segment === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  haptic(10);
                  setSegment(s.id);
                }}
                className={cn(
                  'relative rounded-xl px-4 py-2 text-xs font-medium transition-colors',
                  active ? 'text-ink' : 'text-secondary hover:text-ink'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="life-segment"
                    transition={springSnappy}
                    className="absolute inset-0 rounded-xl bg-subtle"
                  />
                )}
                <span className="relative z-10">{s.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {segment === 'tea' && <TeaCardModule />}
      {segment === 'recipes' && <RecipesCookingModule />}
      {segment === 'finances' && <FinancesModule />}
    </div>
  );
}
