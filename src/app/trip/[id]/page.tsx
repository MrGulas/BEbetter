'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { createStore, get, set } from 'idb-keyval';
import { motion } from 'framer-motion';
import {
  Backpack,
  Compass,
  Copy,
  Image as ImageIcon,
  Mountain,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { TripOverviewPackingTab } from '@/components/trip/TripOverviewPackingTab';
import { TripExpensesTab } from '@/components/trip/TripExpensesTab';
import { TripRouteTab } from '@/components/trip/TripRouteTab';
import { TripPhotosTab } from '@/components/trip/TripPhotosTab';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { GearRow, TripExpenseRow, TripRow } from '@/lib/schema';
import {
  parseTransitList,
  parseTripMetadata,
  type TransitDeparture,
  type TripMetadataEnvelope,
  type TripPhoto,
  type TripWaypoint,
} from '@/lib/trip-utils';
import { cn } from '@/lib/utils';

type TripTabId = 'overview' | 'expenses' | 'route' | 'photos';

interface PublicTripPayload {
  trip: TripRow;
  expenses: TripExpenseRow[];
  ownerGear: GearRow[];
  ownerIban: string | null;
  defaultDriveFolderId: string | null;
}

const TRIP_TABS: Array<{
  id: TripTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Обзор и Сборы', icon: Backpack },
  { id: 'expenses', label: 'Расходы и Долги', icon: Wallet },
  { id: 'route', label: 'Маршрут и Трек', icon: Mountain },
  { id: 'photos', label: 'Фотогалерея', icon: ImageIcon },
];

let tripOfflineStore: ReturnType<typeof createStore> | null = null;
function getTripStore() {
  if (typeof window === 'undefined') return null;
  if (!tripOfflineStore) tripOfflineStore = createStore('bebetter-public-trips-v1', 'kv');
  return tripOfflineStore;
}

function PublicTripContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const tripId = params?.id;
  const token = searchParams?.get('token');

  const [tab, setTab] = useState<TripTabId>('overview');
  const [data, setData] = useState<PublicTripPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const persistCache = useCallback(
    async (payload: PublicTripPayload) => {
      const store = getTripStore();
      if (!store || !tripId) return;
      await set(`trip:${tripId}`, payload, store).catch(() => {});
    },
    [tripId]
  );

  const loadTrip = useCallback(async () => {
    if (!tripId || !token) {
      setError('Отсутствует токен доступа к поездке (?token=...).');
      setLoading(false);
      return;
    }

    // 1. Instant offline boot from IndexedDB cache
    const store = getTripStore();
    if (store) {
      const cached = await get<PublicTripPayload>(`trip:${tripId}`, store).catch(() => undefined);
      if (cached) {
        setData(cached);
        setLoading(false);
      }
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOfflineCache(true);
      setLoading(false);
      return;
    }

    // 2. Revalidate live from Cloudflare D1
    try {
      const res = await fetch(
        `/api/public/trip/${encodeURIComponent(tripId)}?token=${encodeURIComponent(token)}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as PublicTripPayload & { error?: string };
      if (!res.ok) {
        setError(json.error || 'Поездка не найдена или токен недействителен.');
      } else {
        setData(json);
        setError(null);
        setIsOfflineCache(false);
        await persistCache(json);
      }
    } catch {
      setIsOfflineCache(true);
    } finally {
      setLoading(false);
    }
  }, [persistCache, token, tripId]);

  useEffect(() => {
    void loadTrip();
  }, [loadTrip]);

  const meta = useMemo<TripMetadataEnvelope>(
    () => parseTripMetadata(data?.trip.waypoints_json),
    [data?.trip.waypoints_json]
  );

  const transit = useMemo<TransitDeparture[]>(
    () => parseTransitList(data?.trip.transit_json),
    [data?.trip.transit_json]
  );

  const patchTripField = useCallback(
    async (patch: Partial<TripRow>) => {
      if (!tripId || !token || !data) return;

      // 0ms optimistic local + IndexedDB update
      const optimistic: PublicTripPayload = {
        ...data,
        trip: { ...data.trip, ...patch },
      };
      setData(optimistic);
      await persistCache(optimistic);

      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      try {
        await fetch(
          `/api/public/trip/${encodeURIComponent(tripId)}?token=${encodeURIComponent(token)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          }
        );
      } catch {
        // Offline cache already updated
      }
    },
    [data, persistCache, token, tripId]
  );

  const handleSaveMeta = useCallback(
    async (nextMeta: TripMetadataEnvelope) => {
      await patchTripField({ waypoints_json: JSON.stringify(nextMeta) });
    },
    [patchTripField]
  );

  const handleSaveTransit = useCallback(
    async (nextTransit: TransitDeparture[]) => {
      await patchTripField({ transit_json: JSON.stringify(nextTransit) });
    },
    [patchTripField]
  );

  const handleSaveGpx = useCallback(
    async (gpxJson: string, extractedWaypoints?: TripWaypoint[]) => {
      const patch: Partial<TripRow> = { gpx_data: gpxJson };
      if (extractedWaypoints && extractedWaypoints.length > 0) {
        const nextMeta: TripMetadataEnvelope = {
          ...meta,
          waypoints: [...meta.waypoints, ...extractedWaypoints],
        };
        patch.waypoints_json = JSON.stringify(nextMeta);
      }
      await patchTripField(patch);
    },
    [meta, patchTripField]
  );

  const handleAddExpense = useCallback(
    async (payload: {
      title: string;
      paid_by: string;
      amount: number;
      currency: string;
      category: string;
      split_between: string;
      date: string;
    }) => {
      if (!tripId || !token || !data) return;

      const tempRow: TripExpenseRow = {
        id: crypto.randomUUID(),
        trip_id: tripId,
        ...payload,
      };
      const optimistic: PublicTripPayload = {
        ...data,
        expenses: [tempRow, ...data.expenses],
      };
      setData(optimistic);
      await persistCache(optimistic);

      try {
        const res = await fetch(
          `/api/public/trip/${encodeURIComponent(tripId)}?token=${encodeURIComponent(token)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(tempRow),
          }
        );
        if (res.ok) {
          await loadTrip();
        }
      } catch {
        // Keep optimistic local row
      }
    },
    [data, loadTrip, persistCache, token, tripId]
  );

  const handleDeleteExpense = useCallback(
    async (expenseId: string) => {
      if (!tripId || !token || !data) return;
      const optimistic: PublicTripPayload = {
        ...data,
        expenses: data.expenses.filter((e) => e.id !== expenseId),
      };
      setData(optimistic);
      await persistCache(optimistic);

      try {
        await fetch(
          `/api/public/trip/${encodeURIComponent(tripId)}?token=${encodeURIComponent(token)}&expenseId=${encodeURIComponent(expenseId)}`,
          { method: 'DELETE' }
        );
      } catch {
        // ignore offline
      }
    },
    [data, persistCache, token, tripId]
  );

  const handlePhotosUpdated = useCallback(
    (photos: TripPhoto[]) => {
      if (!data) return;
      const nextMeta: TripMetadataEnvelope = { ...meta, photos };
      const updated: PublicTripPayload = {
        ...data,
        trip: { ...data.trip, waypoints_json: JSON.stringify(nextMeta) },
      };
      setData(updated);
      void persistCache(updated);
    },
    [data, meta, persistCache]
  );

  const copyCurrentShareUrl = async () => {
    haptic(10);
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:py-12">
      {/* Top Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium tracking-tight text-secondary">
          <span className="h-2 w-2 rounded-full bg-accent" />
          <span>BEbetter · Путешествия</span>
        </div>

        <div className="flex items-center gap-2">
          {isOfflineCache && (
            <span className="inline-flex items-center gap-1 rounded-pill bg-accent/15 px-3 py-1 font-mono text-[10px] text-accent">
              <WifiOff className="h-3 w-3" />
              Офлайн-кэш
            </span>
          )}
          <button
            type="button"
            onClick={() => void copyCurrentShareUrl()}
            className="inline-flex items-center gap-1.5 rounded-pill bg-surface px-3 py-1.5 text-[11px] font-medium text-ink shadow-gallery transition-colors hover:bg-subtle"
          >
            <Copy className="h-3 w-3 text-accent" />
            <span>{copiedLink ? 'Ссылка скопирована' : 'Поделиться (без PIN)'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <Card className="py-16 text-center font-mono text-xs text-muted">
          Загрузка поездки...
        </Card>
      ) : error || !data ? (
        <Card className="py-14 text-center">
          <Compass className="mx-auto mb-3 h-7 w-7 text-muted" />
          <h1 className="text-lg font-medium text-ink">Доступ ограничен</h1>
          <p className="mt-1.5 text-sm text-secondary">{error}</p>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Trip Title Header */}
          <header className="space-y-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                {data.trip.dates || 'Shared Expedition'}
              </p>
              <h1 className="mt-1.5 text-3xl font-medium tracking-tight text-ink sm:text-4xl">
                {data.trip.title}
              </h1>
            </div>

            {/* 4 Primary Trip Tabs */}
            <nav className="grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1.5 shadow-gallery sm:grid-cols-4">
              {TRIP_TABS.map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setTab(t.id);
                    }}
                    className={cn(
                      'relative flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors',
                      active ? 'text-ink' : 'text-secondary hover:text-ink'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="trip-main-tab"
                        transition={springSnappy}
                        className="absolute inset-0 rounded-xl bg-subtle"
                      />
                    )}
                    <Icon className={cn('relative z-10 h-3.5 w-3.5', active && 'text-accent')} />
                    <span className="relative z-10">{t.label}</span>
                  </button>
                );
              })}
            </nav>
          </header>

          {/* Active Tab Body */}
          {tab === 'overview' && (
            <TripOverviewPackingTab
              meta={meta}
              ownerGear={data.ownerGear ?? []}
              onSaveMeta={handleSaveMeta}
            />
          )}

          {tab === 'expenses' && (
            <TripExpensesTab
              tripTitle={data.trip.title}
              expenses={data.expenses}
              meta={meta}
              ownerIban={data.ownerIban}
              onAddExpense={handleAddExpense}
              onDeleteExpense={handleDeleteExpense}
              onSaveMeta={handleSaveMeta}
            />
          )}

          {tab === 'route' && (
            <TripRouteTab
              tripId={data.trip.id}
              gpxRaw={data.trip.gpx_data}
              meta={meta}
              transit={transit}
              onSaveGpx={handleSaveGpx}
              onSaveMeta={handleSaveMeta}
              onSaveTransit={handleSaveTransit}
            />
          )}

          {tab === 'photos' && (
            <TripPhotosTab
              tripId={data.trip.id}
              token={token || ''}
              folderId={data.trip.drive_folder_id || data.defaultDriveFolderId || ''}
              meta={meta}
              onPhotosUpdated={handlePhotosUpdated}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default function PublicTripPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl px-5 py-14 font-mono text-xs text-muted">
          Загрузка поездки...
        </div>
      }
    >
      <PublicTripContent />
    </Suspense>
  );
}
