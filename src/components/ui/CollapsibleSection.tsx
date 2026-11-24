'use client';

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { cn } from '@/lib/utils';

interface CollapsibleSectionProps {
  title: string;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  headerRight?: React.ReactNode;
  defaultOpen?: boolean;
  onTrackMode?: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Clean, mobile-first collapsible section card with a large, clear section title,
 * optional summary/badge visible even when collapsed, and generous touch targets.
 */
export function CollapsibleSection({
  title,
  subtitle,
  icon,
  badge,
  headerRight,
  defaultOpen = true,
  onTrackMode = false,
  children,
  className,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      className={cn(
        'rounded-card p-5 sm:p-6',
        onTrackMode
          ? 'border-t border-white/[0.1] bg-[#141416]'
          : 'surface-card',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            haptic(10);
            setOpen((v) => !v);
          }}
          aria-expanded={open}
          className="group flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          {icon && (
            <div
              className={cn(
                'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                onTrackMode ? 'bg-white/10 text-[#FF6B35]' : 'bg-subtle text-accent'
              )}
            >
              {icon}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className={cn(
                  'text-lg font-semibold tracking-tight sm:text-xl',
                  onTrackMode ? 'text-white' : 'text-ink'
                )}
              >
                {title}
              </h2>
              {badge}
            </div>
            {subtitle && (
              <div
                className={cn(
                  'mt-1 text-xs leading-relaxed sm:text-sm',
                  onTrackMode ? 'text-white/65' : 'text-secondary'
                )}
              >
                {subtitle}
              </div>
            )}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          {headerRight}
          <button
            type="button"
            onClick={() => {
              haptic(10);
              setOpen((v) => !v);
            }}
            aria-label={open ? `Свернуть раздел ${title}` : `Развернуть раздел ${title}`}
            className={cn(
              'flex h-10 w-10 items-center justify-center rounded-full transition-colors',
              onTrackMode
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-subtle text-secondary hover:text-ink'
            )}
          >
            <ChevronDown
              className={cn('h-5 w-5 transition-transform duration-200', open && 'rotate-180')}
            />
          </button>
        </div>
      </div>

      {open && <div className="mt-5">{children}</div>}
    </section>
  );
}
