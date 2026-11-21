'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Copy, ExternalLink, Trash2 } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { GearCatalogSection, SportSection } from '@/components/body/SportAndGear';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { cn, todayISO } from '@/lib/utils';

type BodySegment = 'sport' | 'gear' | 'trips';

const SEGMENTS: Array<{ id: BodySegment; label: string }> = [
  { id: 'sport', label: 'Спорт & Polar' },
  { id: 'gear', label: 'Снаряжение' },
  { id: 'trips', label: 'Путешествия' },
];

export default function BodyPage() {
  const { notify } = useSync();
  const [segment, setSegment] = useState<BodySegment>('sport');

  const trips = useTable('trips');
  const [tripTitle, setTripTitle] = useState('');
  const [tripDates, setTripDates] = useState('');

  const copyShareUrl = async (tripId: string, token?: string | null) => {
    haptic(10);
    if (!token) {
      notify('У поездки нет share_token', 'error');
      return;
    }
    const url = `${window.location.origin}/trip/${tripId}?token=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify('Публичная ссылка скопирована (доступ без PIN)', 'success');
    } catch {
      notify(url, 'neutral');
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Жизнь и Движение · Sport, Gear &amp; Expeditions
          </p>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-ink">
            Спорт и Походы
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
                  'relative rounded-xl px-3.5 py-2 text-xs font-medium transition-colors',
                  active ? 'text-ink' : 'text-secondary hover:text-ink'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="body-segment"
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

      {segment === 'sport' && <SportSection />}

      {segment === 'gear' && <GearCatalogSection />}

      {segment === 'trips' && (
        <Card>
          <SectionLabel>Походы и публичный доступ для друзей</SectionLabel>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!tripTitle.trim()) return;
              haptic(10);
              const token = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
              await trips.upsert({
                title: tripTitle.trim(),
                dates: tripDates.trim() || todayISO(),
                share_token: token,
                drive_folder_id: process.env.NEXT_PUBLIC_DRIVE_FOLDER_ID || null,
              });
              setTripTitle('');
              setTripDates('');
              notify('Поход создан с публичным токеном', 'success');
            }}
            className="mb-6 flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              type="text"
              value={tripTitle}
              onChange={(e) => setTripTitle(e.target.value)}
              placeholder="Название похода (напр. Krkonoše Traverse)..."
              className="flex-1 rounded-2xl bg-subtle px-4 py-2.5 text-sm text-ink focus:outline-none"
            />
            <input
              type="text"
              value={tripDates}
              onChange={(e) => setTripDates(e.target.value)}
              placeholder="Даты (напр. 12–15 Oct)"
              className="rounded-2xl bg-subtle px-4 py-2.5 font-mono text-xs text-ink focus:outline-none sm:w-44"
            />
            <button
              type="submit"
              className="rounded-2xl bg-ink px-5 py-2.5 text-xs font-medium text-canvas"
            >
              Создать поход
            </button>
          </form>

          <div className="space-y-3">
            {trips.rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">
                Походов пока нет. Создайте поход, чтобы получить ссылку `/trip/[id]?token=...` для друзей без PIN.
              </p>
            ) : (
              trips.rows.map((trip) => (
                <div
                  key={trip.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl bg-subtle/50 p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <h3 className="text-sm font-medium text-ink">{trip.title}</h3>
                    <p className="mt-0.5 font-mono text-xs text-muted">
                      {trip.dates || 'Даты не указаны'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyShareUrl(trip.id, trip.share_token)}
                      className="inline-flex items-center gap-1.5 rounded-pill bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-gallery transition-colors hover:bg-subtle"
                    >
                      <Copy className="h-3.5 w-3.5 text-accent" />
                      <span>Ссылка друзьям</span>
                    </button>
                    {trip.share_token && (
                      <Link
                        href={`/trip/${trip.id}?token=${encodeURIComponent(trip.share_token)}`}
                        onClick={() => haptic(10)}
                        className="inline-flex items-center gap-1.5 rounded-pill bg-ink px-3.5 py-1.5 text-xs font-medium text-canvas shadow-gallery transition-opacity hover:opacity-90"
                        title="Открыть поездку"
                      >
                        <span>Открыть</span>
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => void trips.remove(trip.id)}
                      className="p-1.5 text-muted hover:text-accent"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
