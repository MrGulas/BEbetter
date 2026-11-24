'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { createStore, get, set } from 'idb-keyval';
import { motion } from 'framer-motion';
import {
  Check,
  Compass,
  Copy,
  Image as ImageIcon,
  Mountain,
  Pencil,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { TripExpensesTab } from '@/components/trip/TripExpensesTab';
import { TripRouteTab } from '@/components/trip/TripRouteTab';
import { TripPhotosTab } from '@/components/trip/TripPhotosTab';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import type { TripExpenseRow, TripRow } from '@/lib/schema';
import {
  parseTransitList,
  parseTripMetadata,
  slugifyTripTitle,
  type TransitDeparture,
  type TripMetadataEnvelope,
  type TripPhoto,
  type TripWaypoint,
} from '@/lib/trip-utils';
import { cn, formatDateDMY } from '@/lib/utils';

type TripTabId = 'route' | 'expenses' | 'photos';

interface PublicTripPayload {
  trip: TripRow;
  expenses: TripExpenseRow[];
  ownerIban: string | null;
  defaultDriveFolderId: string | null;
}

const TRIP_TABS: Array<{
  id: TripTabId;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'route', label: 'Маршрут и Трек', mobileLabel: 'Маршрут', icon: Mountain },
  { id: 'expenses', label: 'Расходы и Долги', mobileLabel: 'Расходы', icon: Wallet },
  { id: 'photos', label: 'Фотогалерея', mobileLabel: 'Фото', icon: ImageIcon },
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

  // Default to Маршрут и Трек first!
  const [tab, setTab] = useState<TripTabId>('route');
  const [data, setData] = useState<PublicTripPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const persistCache = useCallback(
    async (payload: PublicTripPayload) => {
      const store = getTripStore();
      if (!store || !tripId) return;
      await set(`trip:${tripId}`, payload, store).catch(() => {});
    },
    [tripId]
  );

  const loadTrip = useCallback(async () => {
    if (!tripId) {
      setError('Не указан адрес поездки.');
      setLoading(false);
      return;
    }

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

    try {
      const qs = new URLSearchParams();
      if (token) qs.set('token', token);
      qs.set('_ts', String(Date.now()));
      const res = await fetch(
        `/api/public/trip/${encodeURIComponent(tripId)}?${qs.toString()}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as PublicTripPayload & { error?: string };
      if (!res.ok) {
        setError(json.error || 'Поездка не найдена.');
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

  const resolvedTripId = data?.trip.id || tripId;
  const resolvedToken = data?.trip.share_token || token || '';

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
      if (!resolvedTripId || !resolvedToken || !data) return;

      const optimistic: PublicTripPayload = {
        ...data,
        trip: { ...data.trip, ...patch },
      };
      setData(optimistic);
      await persistCache(optimistic);

      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      try {
        await fetch(
          `/api/public/trip/${encodeURIComponent(resolvedTripId)}?token=${encodeURIComponent(resolvedToken)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          }
        );
      } catch {
        // Offline cache already saved
      }
    },
    [data, persistCache, resolvedToken, resolvedTripId]
  );

  const handleSaveMeta = useCallback(
    async (nextMeta: TripMetadataEnvelope) => {
      await patchTripField({ waypoints_json: JSON.stringify(nextMeta) });
    },
    [patchTripField]
  );

  const handleAddParticipant = useCallback(
    async (name: string) => {
      const clean = name.trim();
      if (!clean || meta.participants.includes(clean)) return;
      await handleSaveMeta({
        ...meta,
        participants: [...meta.participants, clean],
      });
    },
    [handleSaveMeta, meta]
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
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!resolvedTripId || !resolvedToken) {
        return { ok: false, error: 'Поездка ещё не загружена.' };
      }

      const tempRow: TripExpenseRow = {
        id: crypto.randomUUID(),
        trip_id: resolvedTripId,
        ...payload,
      };

      // Functional state update so consecutive expenses NEVER overwrite each other
      setData((prev) => {
        if (!prev) return prev;
        const next: PublicTripPayload = {
          ...prev,
          expenses: [tempRow, ...prev.expenses.filter((e) => e.id !== tempRow.id)],
        };
        void persistCache(next);
        return next;
      });

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { ok: true };
      }

      try {
        const res = await fetch(
          `/api/public/trip/${encodeURIComponent(resolvedTripId)}?token=${encodeURIComponent(resolvedToken)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(tempRow),
          }
        );
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: TripExpenseRow;
          error?: string;
        };
        if (!res.ok) {
          // Roll back optimistic row on server error
          setData((prev) => {
            if (!prev) return prev;
            const next = {
              ...prev,
              expenses: prev.expenses.filter((e) => e.id !== tempRow.id),
            };
            void persistCache(next);
            return next;
          });
          return { ok: false, error: json.error || `Ошибка сервера (HTTP ${res.status})` };
        }

        if (json.data) {
          const saved = json.data;
          setData((prev) => {
            if (!prev) return prev;
            const next: PublicTripPayload = {
              ...prev,
              expenses: [saved, ...prev.expenses.filter((e) => e.id !== tempRow.id && e.id !== saved.id)],
            };
            void persistCache(next);
            return next;
          });
        }

        return { ok: true };
      } catch {
        return { ok: false, error: 'Нет сети — трата сохранена локально.' };
      }
    },
    [persistCache, resolvedToken, resolvedTripId]
  );

  const handleDeleteExpense = useCallback(
    async (expenseId: string) => {
      if (!resolvedTripId || !resolvedToken) return;
      setData((prev) => {
        if (!prev) return prev;
        const next: PublicTripPayload = {
          ...prev,
          expenses: prev.expenses.filter((e) => e.id !== expenseId),
        };
        void persistCache(next);
        return next;
      });

      try {
        await fetch(
          `/api/public/trip/${encodeURIComponent(resolvedTripId)}?token=${encodeURIComponent(resolvedToken)}&expenseId=${encodeURIComponent(expenseId)}`,
          { method: 'DELETE' }
        );
      } catch {
        // ignore offline
      }
    },
    [persistCache, resolvedToken, resolvedTripId]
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

  const handleDeletePhoto = useCallback(
    async (fileId: string) => {
      if (!resolvedTripId || !resolvedToken || !data) return;

      // 0ms optimistic removal + hide in deletedPhotoIds
      const nextMeta: TripMetadataEnvelope = {
        ...meta,
        photos: meta.photos.filter((p) => p.id !== fileId),
        deletedPhotoIds: Array.from(new Set([...(meta.deletedPhotoIds ?? []), fileId])),
      };
      const optimistic: PublicTripPayload = {
        ...data,
        trip: { ...data.trip, waypoints_json: JSON.stringify(nextMeta) },
      };
      setData(optimistic);
      await persistCache(optimistic);

      try {
        await fetch(
          `/api/drive/photos?fileId=${encodeURIComponent(fileId)}&tripId=${encodeURIComponent(
            resolvedTripId
          )}&token=${encodeURIComponent(resolvedToken)}`,
          { method: 'DELETE' }
        );
      } catch {
        // Offline state already updated
      }
    },
    [data, meta, persistCache, resolvedToken, resolvedTripId]
  );

  const copyCurrentShareUrl = async () => {
    haptic(10);
    const shortUrl = data?.trip.title
      ? `${window.location.origin}/trip/${slugifyTripTitle(data.trip.title)}`
      : window.location.href;

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && window.innerWidth < 768) {
        await navigator.share({
          title: data?.trip.title || 'BEbetter Поездка',
          url: shortUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shortUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      try {
        await navigator.clipboard.writeText(shortUrl);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div
      className="mx-auto max-w-4xl px-4 sm:px-6 sm:pt-10"
      style={{
        paddingTop: 'calc(1.5rem + env(safe-area-inset-top, 0px))',
        paddingBottom: 'calc(5rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {/* Compact Brand & Share Bar */}
      <div className="mb-5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-tight text-ink">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-mark.png"
            alt="BEbetter"
            className="h-6 w-6 rounded-md object-contain"
          />
          <span>BEbetter</span>
          <span className="font-normal text-muted">· Поездка</span>
        </div>

        <div className="flex items-center gap-2">
          {isOfflineCache && (
            <span className="inline-flex items-center gap-1 rounded-pill bg-accent/15 px-3 py-1.5 font-mono text-xs text-accent">
              <WifiOff className="h-3.5 w-3.5" />
              <span>Офлайн</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => void copyCurrentShareUrl()}
            className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-surface px-3.5 text-xs font-medium text-ink shadow-gallery transition-colors hover:bg-subtle"
          >
            <Copy className="h-3.5 w-3.5 text-accent" />
            <span>{copiedLink ? 'Скопировано' : 'Поделиться'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <Card className="py-16 text-center font-mono text-sm text-muted">
          Загрузка поездки...
        </Card>
      ) : error || !data ? (
        <Card className="py-14 text-center">
          <Compass className="mx-auto mb-3 h-8 w-8 text-muted" />
          <h1 className="text-lg font-medium text-ink">Доступ ограничен</h1>
          <p className="mt-1.5 text-sm text-secondary">{error}</p>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Trip Title + Clean 3-Tab Segmented Control */}
          <header className="space-y-4">
            <div>
              {data.trip.dates && (
                <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  {formatDateDMY(data.trip.dates)}
                </p>
              )}
              {editingTitle ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const clean = titleDraft.trim();
                    if (!clean || clean === data.trip.title) {
                      setEditingTitle(false);
                      return;
                    }
                    haptic(10);
                    setEditingTitle(false);
                    await patchTripField({ title: clean });
                  }}
                  className="mt-1.5 flex items-center gap-2"
                >
                  <input
                    autoFocus
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    className="min-w-0 flex-1 rounded-2xl bg-surface px-4 py-2 text-xl font-semibold tracking-tight text-ink shadow-gallery focus:outline-none focus:ring-2 focus:ring-accent sm:text-2xl"
                  />
                  <button
                    type="submit"
                    aria-label="Сохранить название"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-canvas"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTitle(false)}
                    aria-label="Отменить"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-subtle text-secondary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <div className="mt-1 flex items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-4xl">
                    {data.trip.title}
                  </h1>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setTitleDraft(data.trip.title);
                      setEditingTitle(true);
                    }}
                    aria-label="Переименовать путешествие"
                    title="Переименовать путешествие (переименует и папку в Google Drive)"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-subtle hover:text-ink"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <nav className="grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1.5 shadow-gallery">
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
                      'relative flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-2.5 py-2.5 text-sm font-medium transition-colors',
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
                    <Icon className={cn('relative z-10 h-4 w-4 shrink-0', active && 'text-accent')} />
                    <span className="relative z-10 sm:hidden">{t.mobileLabel}</span>
                    <span className="relative z-10 hidden sm:inline">{t.label}</span>
                  </button>
                );
              })}
            </nav>
          </header>

          {/* Active Tab Content */}
          {tab === 'route' && (
            <TripRouteTab
              tripId={data.trip.id}
              tripTitle={data.trip.title}
              gpxRaw={data.trip.gpx_data}
              meta={meta}
              transit={transit}
              onSaveGpx={handleSaveGpx}
              onSaveMeta={handleSaveMeta}
              onSaveTransit={handleSaveTransit}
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

          {tab === 'photos' && (
            <TripPhotosTab
              tripId={data.trip.id}
              token={resolvedToken}
              folderId={data.trip.drive_folder_id || data.defaultDriveFolderId || ''}
              meta={meta}
              onPhotosUpdated={handlePhotosUpdated}
              onDeletePhoto={handleDeletePhoto}
              onAddParticipant={handleAddParticipant}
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
        <div className="mx-auto max-w-4xl px-5 py-14 font-mono text-sm text-muted">
          Загрузка поездки...
        </div>
      }
    >
      <PublicTripContent />
    </Suspense>
  );
}
