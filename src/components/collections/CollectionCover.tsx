'use client';

import React, { useState } from 'react';
import { getTypographicCoverClass, parseCsvTags } from '@/lib/collection-utils';
import { cn } from '@/lib/utils';

interface CollectionCoverProps {
  title: string;
  subtitle?: string | null;
  coverUrl?: string | null;
  categoryTags?: string | null;
  aspectClass?: string;
  className?: string;
  compact?: boolean;
}

export function CollectionCover({
  title,
  subtitle,
  coverUrl,
  categoryTags,
  aspectClass = 'aspect-[2/3]',
  className,
  compact = false,
}: CollectionCoverProps) {
  const [imgError, setImgError] = useState(false);
  const showImage = Boolean(coverUrl && coverUrl.trim() && !imgError);
  const palette = getTypographicCoverClass(title || 'BEbetter');
  const firstTag = parseCsvTags(categoryTags)[0];

  return (
    <div
      className={cn(
        'relative w-full overflow-hidden rounded-2xl bg-subtle',
        aspectClass,
        className
      )}
    >
      {showImage ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverUrl!.trim()}
            alt={title}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 to-transparent" />
        </>
      ) : (
        <div
          className={cn(
            'relative flex h-full w-full flex-col justify-between bg-gradient-to-br p-4',
            palette
          )}
        >
          {/* Minimal geometric accent */}
          <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-white/[0.06] blur-md" />
          <div className="pointer-events-none absolute -bottom-10 -left-8 h-24 w-24 rounded-full bg-accent/15 blur-xl" />

          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[9px] uppercase tracking-[0.18em] opacity-65">
              {firstTag || 'COLLECTION'}
            </span>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent/80" />
          </div>

          <div className="relative z-10 mt-auto space-y-1">
            <div
              className={cn(
                'font-semibold leading-[1.15] tracking-tight',
                compact ? 'line-clamp-3 text-base' : 'line-clamp-4 text-lg sm:text-xl'
              )}
            >
              {title}
            </div>
            {subtitle && (
              <div className="line-clamp-1 font-mono text-[10px] opacity-70">
                {subtitle}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
