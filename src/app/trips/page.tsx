'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Copy, ExternalLink, Trash2 } from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
import { useTable } from '@/hooks/useTable';
import { useSync } from '@/components/SyncProvider';
import { haptic } from '@/lib/haptics';
import { slugifyTripTitle } from '@/lib/trip-utils';
import { formatDateDMY, todayISO } from '@/lib/utils';

export default function TripsPage() {
  const { notify } = useSync();
  const trips = useTable('trips');
  const [tripTitle, setTripTitle] = useState('');
  const [tripDates, setTripDates] = useState('');

  const copyShareUrl = async (tripTitleText: string) => {
    haptic(10);
    const slug = slugifyTripTitle(tripTitleText);
    const url = `${window.location.origin}/trip/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(`Ссылка скопирована: /trip/${slug}`, 'success');
    } catch {
      notify(url, 'neutral');
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <header>
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Жизнь и Движение · Expeditions &amp; GPX
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">Походы</h1>
      </header>

      <Card>
        <SectionLabel
          action={
            <span className="font-mono text-[11px] text-muted">
              {trips.rows.length} поездок
            </span>
          }
        >
          Походы и путешествия
        </SectionLabel>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!tripTitle.trim()) return;
            haptic(10);
            const shareToken = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
            await trips.upsert({
              title: tripTitle.trim(),
              dates: tripDates.trim() || todayISO(),
              share_token: shareToken,
              waypoints_json: JSON.stringify({
                waypoints: [],
                places: [],
                packingList: [],
                participants: ['Vanya'],
                photos: [],
                deletedPhotoIds: [],
                memberIbans: {},
              }),
              transit_json: '[]',
            });
            setTripTitle('');
            setTripDates('');
            notify('Поход создан — можно делиться короткой ссылкой!', 'success');
          }}
          className="mb-6 grid grid-cols-1 gap-2.5 sm:grid-cols-12"
        >
          <input
            type="text"
            value={tripTitle}
            onChange={(e) => setTripTitle(e.target.value)}
            placeholder="Название похода (напр. Trail Run Jested)"
            className="h-11 rounded-2xl bg-subtle px-4 text-base text-ink focus:outline-none sm:col-span-6 sm:text-sm"
          />
          <input
            type="text"
            value={tripDates}
            onChange={(e) => setTripDates(e.target.value)}
            placeholder="Даты (напр. 22-11-2026)"
            className="h-11 rounded-2xl bg-subtle px-3.5 font-mono text-base text-ink focus:outline-none sm:col-span-3 sm:text-sm"
          />
          <button
            type="submit"
            className="h-11 rounded-2xl bg-ink px-4 text-sm font-medium text-canvas sm:col-span-3"
          >
            Создать поход
          </button>
        </form>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
          {trips.rows.length === 0 ? (
            <div className="col-span-full py-8 text-center text-sm text-muted">
              Походов пока нет. Создайте первый поход выше, чтобы получить короткую ссылку для друзей.
            </div>
          ) : (
            trips.rows.map((trip) => {
              const slug = slugifyTripTitle(trip.title);
              return (
                <div
                  key={trip.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl bg-subtle/50 p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="text-base font-medium text-ink">{trip.title}</div>
                    <div className="mt-0.5 font-mono text-xs text-muted">
                      {trip.dates ? formatDateDMY(trip.dates) : 'Даты не указаны'} · /trip/{slug}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyShareUrl(trip.title)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-pill bg-surface px-3.5 text-xs font-medium text-ink shadow-gallery transition-colors hover:bg-subtle"
                    >
                      <Copy className="h-3.5 w-3.5 text-accent" />
                      <span>Ссылка друзьям</span>
                    </button>
                    <Link
                      href={`/trip/${slug}`}
                      onClick={() => haptic(10)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-pill bg-ink px-4 text-xs font-medium text-canvas shadow-gallery transition-opacity hover:opacity-90"
                    >
                      <span>Открыть</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => void trips.remove(trip.id)}
                      aria-label="Удалить поход"
                      className="flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-accent"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
