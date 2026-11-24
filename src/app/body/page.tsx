'use client';

import React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Activity, ArrowRight, Backpack, Mountain } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';

const MOVEMENT_PAGES = [
  {
    href: '/sport',
    title: 'Спорт',
    subtitle: 'Polar Health, восстановление и календарь тренировок',
    icon: Activity,
  },
  {
    href: '/gear',
    title: 'Снаряжение',
    subtitle: 'Каталог экипировки, вес в граммах и контроль износа',
    icon: Backpack,
  },
  {
    href: '/trips',
    title: 'Походы',
    subtitle: 'Маршруты GPX, погода, расходы и фотоальбомы поездок',
    icon: Mountain,
  },
] as const;

export default function BodyHubPage() {
  return (
    <div className="space-y-6">
      <header>
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Жизнь и Движение
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">Движение</h1>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {MOVEMENT_PAGES.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} onClick={() => haptic(10)}>
              <motion.div
                whileTap={{ scale: 0.97 }}
                transition={springSnappy}
                className="surface-card group flex h-full flex-col justify-between rounded-card p-6 transition-colors hover:bg-subtle/40"
              >
                <div>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-subtle text-accent">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-xl font-semibold tracking-tight text-ink">
                    {item.title}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-secondary">
                    {item.subtitle}
                  </p>
                </div>
                <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-accent">
                  <span>Открыть</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </motion.div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
