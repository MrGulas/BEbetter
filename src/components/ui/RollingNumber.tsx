'use client';

import React, { useEffect, useState } from 'react';
import { useMotionValueEvent, useSpring } from 'framer-motion';
import { cn } from '@/lib/utils';

interface RollingNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  locale?: string;
  className?: string;
}

/**
 * Smooth spring-animated Rolling Number in JetBrains Mono with tabular-nums
 * so digits never jump horizontally while animating.
 */
export function RollingNumber({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  locale = 'ru-RU',
  className,
}: RollingNumberProps) {
  const safeVal = Number.isFinite(value) ? value : 0;
  const spring = useSpring(safeVal, { stiffness: 180, damping: 24, mass: 0.7 });
  const [display, setDisplay] = useState(safeVal);

  useEffect(() => {
    spring.set(safeVal);
  }, [safeVal, spring]);

  useMotionValueEvent(spring, 'change', (latest) => {
    setDisplay(latest);
  });

  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(decimals === 0 ? Math.round(display) : Number(display.toFixed(decimals)));

  return (
    <span className={cn('font-mono tabular-nums', className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
