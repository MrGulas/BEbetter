'use client';

import React from 'react';
import { RecipesCookingModule } from '@/components/life/RecipesCookingModule';

export default function RecipesPage() {
  return (
    <div className="space-y-6 sm:space-y-8">
      <header>
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Жизнь и Движение · Kitchen &amp; Cooking Mode
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">Рецепты</h1>
      </header>

      <RecipesCookingModule />
    </div>
  );
}
