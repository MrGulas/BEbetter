'use client';

import React from 'react';
import { GearCatalogSection } from '@/components/body/SportAndGear';

export default function GearPage() {
  return (
    <div className="space-y-6 sm:space-y-8">
      <header>
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Жизнь и Движение · Equipment &amp; Wear
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">Снаряжение</h1>
      </header>

      <GearCatalogSection />
    </div>
  );
}
