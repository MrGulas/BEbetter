import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { PublicKinoMatch } from '@/components/kinomatch/PublicKinoMatch';

export const metadata: Metadata = {
  title: 'Киномейтч — Подбор фильма в соло или с другом',
  description:
    'Публичный свайпер фильмов и сериалов без регистрации: подбери кино для себя или найди общий мэтч в комнате на двоих.',
};

export default function PublicKinoMatchPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[#09090B] font-mono text-xs text-white/50">
          Загрузка Киномейтча…
        </div>
      }
    >
      <PublicKinoMatch />
    </Suspense>
  );
}
