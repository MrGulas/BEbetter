'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Bus,
  Clock,
  Compass,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Minus,
  Mountain,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Train,
  Trash2,
  Upload,
} from 'lucide-react';
import { CollapsibleSection } from '@/components/ui/CollapsibleSection';
import { Time24Picker } from '@/components/ui/Time24Picker';
import { TripMiniMapCard } from '@/components/trip/TripMiniMapCard';
import { TripWeatherCard } from '@/components/trip/TripWeatherCard';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import {
  computeLiveTrackProgress,
  deserializeGpxData,
  findKmOnTrack,
  parseGpxXml,
  type LiveTrackProgress,
  type ParsedGpxTrack,
} from '@/lib/gpx';
import {
  computeMinutesBeforeDeparture,
  formatDurationHM,
  formatPaceMinKm,
  normalizeExternalUrl,
  resolveTransitTicketLink,
  type PaceMode,
  type TransitDeparture,
  type TripMetadataEnvelope,
  type TripPlace,
  type TripWaypoint,
} from '@/lib/trip-utils';
import { cn } from '@/lib/utils';

interface TripRouteTabProps {
  tripId: string;
  tripTitle: string;
  gpxRaw: string | null | undefined;
  meta: TripMetadataEnvelope;
  transit: TransitDeparture[];
  onSaveGpx: (gpxJson: string, extractedWaypoints?: TripWaypoint[]) => Promise<void>;
  onSaveMeta: (next: TripMetadataEnvelope) => Promise<void>;
  onSaveTransit: (next: TransitDeparture[]) => Promise<void>;
}

const OFF_TRACK_THRESHOLD_M = 2000; // > 2 km away = user is NOT on the track yet

function formatHHMM(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function dateFromHHMM(hhmm: string): Date {
  const now = new Date();
  const match = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return now;
  const dt = new Date(now);
  dt.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return dt;
}

export function TripRouteTab({
  tripId,
  tripTitle,
  gpxRaw,
  meta,
  transit,
  onSaveGpx,
  onSaveMeta,
  onSaveTransit,
}: TripRouteTabProps) {
  const gpxInputRef = useRef<HTMLInputElement | null>(null);
  const hikeStartStorageKey = `bebetter_hike_start_${tripId}`;

  const track = useMemo<ParsedGpxTrack | null>(() => deserializeGpxData(gpxRaw), [gpxRaw]);

  // Planning vs High-Contrast Outdoor ("Я на треке")
  const [onTrackMode, setOnTrackMode] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [userPos, setUserPos] = useState<{ lat: number; lon: number; acc: number; ts: number } | null>(
    null
  );
  const [hikeStartedAt, setHikeStartedAt] = useState<number | null>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [selectedWp, setSelectedWp] = useState<TripWaypoint | null>(null);

  // Planned start time for transparent ETA calculation
  const plannedStartTime = meta.plannedStartTime || '09:00';

  // Waypoint form
  const [wpName, setWpName] = useState('');
  const [wpKm, setWpKm] = useState('');
  const [wpEle, setWpEle] = useState('');

  // Transit form & compact mobile list controls
  const [trLine, setTrLine] = useState('');
  const [trMode, setTrMode] = useState<'bus' | 'train'>('bus');
  const [trStation, setTrStation] = useState('');
  const [trTime, setTrTime] = useState('17:45');
  const [trPrice, setTrPrice] = useState('');
  const [trTicketUrl, setTrTicketUrl] = useState('');
  const [showAddTransitForm, setShowAddTransitForm] = useState(false);
  const [showAddWaypointForm, setShowAddWaypointForm] = useState(false);

  // Interesting places search, location selector & category filter
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeLoading, setPlaceLoading] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [placeFilter, setPlaceFilter] = useState<'all' | 'food' | 'grocery' | 'sights'>('all');
  const [customPlaceCity, setCustomPlaceCity] = useState<string>('');
  const [customPlaceCityDraft, setCustomPlaceCityDraft] = useState<string>('');

  // Resolved location name from TripWeatherCard (for nearby place lookup)
  const [resolvedLocationName, setResolvedLocationName] = useState<string>('');

  // Restore active hike start timestamp from localStorage
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(hikeStartStorageKey));
      if (Number.isFinite(saved) && saved > 0) setHikeStartedAt(saved);
    } catch {
      // ignore
    }
  }, [hikeStartStorageKey]);

  const startLiveHike = () => {
    haptic([10, 25, 10]);
    const ts = Date.now();
    setHikeStartedAt(ts);
    try {
      localStorage.setItem(hikeStartStorageKey, String(ts));
    } catch {
      // ignore
    }
  };

  const resetLiveHike = () => {
    haptic(10);
    setHikeStartedAt(null);
    try {
      localStorage.removeItem(hikeStartStorageKey);
    } catch {
      // ignore
    }
  };

  // Coordinates used for Weather & SunCalc ALWAYS belong to the ROUTE (never user's distant home!)
  const routeCoords = useMemo(() => {
    if (track && track.points.length > 0) {
      const mid = track.points[Math.floor(track.points.length / 2)];
      return { lat: mid.lat, lon: mid.lon };
    }
    return null;
  }, [track]);

  // Pace mode & target pace (persisted in trip metadata)
  const paceMode: PaceMode = meta.paceMode ?? 'hike';
  const paceMinPerKm = meta.paceMinPerKm ?? (paceMode === 'run' ? 6.5 : 12);

  // Full route ETA based on selected mode (Hike / Trail Run pace / Manual custom finish time)
  const plannedBaseline = useMemo(() => {
    if (!track) return null;
    const startDt = dateFromHHMM(plannedStartTime);

    if (paceMode === 'custom' && meta.customFinishTime) {
      const finishDt = dateFromHHMM(meta.customFinishTime);
      let diffMin = Math.round((finishDt.getTime() - startDt.getTime()) / 60_000);
      if (diffMin <= 0) {
        finishDt.setDate(finishDt.getDate() + 1);
        diffMin += 24 * 60;
      }
      const impliedPace = track.totalKm > 0 ? diffMin / track.totalKm : 12;
      return {
        totalMin: diffMin,
        startTimeLabel: plannedStartTime,
        etaDate: finishDt,
        impliedPace,
        summaryLabel: `финиш задан вручную (${formatDurationHM(diffMin)} · ~${formatPaceMinKm(
          impliedPace
        )})`,
      };
    }

    const elevPenaltyMin =
      paceMode === 'run' ? track.elevGainM / 20 : track.elevGainM / 10;
    const totalMin = Math.max(5, Math.round(track.totalKm * paceMinPerKm + elevPenaltyMin));
    const etaDate = new Date(startDt.getTime() + totalMin * 60_000);
    const impliedPace = track.totalKm > 0 ? totalMin / track.totalKm : paceMinPerKm;

    return {
      totalMin,
      startTimeLabel: plannedStartTime,
      etaDate,
      impliedPace,
      summaryLabel:
        paceMode === 'run'
          ? `старт ${plannedStartTime} · бег ${formatPaceMinKm(paceMinPerKm)} (+набор)`
          : `старт ${plannedStartTime} · хайк ${formatPaceMinKm(paceMinPerKm)} (+набор)`,
    };
  }, [meta.customFinishTime, paceMinPerKm, paceMode, plannedStartTime, track]);

  // Raw GPS progress vs track + honest off-track check (> 2 km away)
  const gpsEvaluation = useMemo<{
    isFarFromTrack: boolean;
    distanceToTrackKm: number;
    progress: LiveTrackProgress | null;
    elapsedHikeMin: number | null;
    actualSpeedKmh: number | null;
  }>(() => {
    if (!track || !userPos) {
      return {
        isFarFromTrack: false,
        distanceToTrackKm: 0,
        progress: null,
        elapsedHikeMin: null,
        actualSpeedKmh: null,
      };
    }

    const raw = computeLiveTrackProgress(track, userPos.lat, userPos.lon, new Date());
    const isFarFromTrack = raw.offTrackMeters > OFF_TRACK_THRESHOLD_M;
    const distanceToTrackKm = +(raw.offTrackMeters / 1000).toFixed(1);

    if (isFarFromTrack) {
      return {
        isFarFromTrack: true,
        distanceToTrackKm,
        progress: null,
        elapsedHikeMin: null,
        actualSpeedKmh: null,
      };
    }

    const elapsedHikeMin = hikeStartedAt
      ? Math.max(1, Math.round((Date.now() - hikeStartedAt) / 60_000))
      : null;

    const actualSpeedKmh =
      elapsedHikeMin && elapsedHikeMin >= 5 && raw.doneKm >= 0.3
        ? +((raw.doneKm / elapsedHikeMin) * 60).toFixed(1)
        : null;

    return {
      isFarFromTrack: false,
      distanceToTrackKm,
      progress: raw,
      elapsedHikeMin,
      actualSpeedKmh,
    };
  }, [hikeStartedAt, track, userPos]);

  // Active ETA used for Sunset & Return Transit comparisons (explicitly explained in UI!)
  const activeEta = useMemo<{
    date: Date;
    sourceLabel: string;
    durationMin: number;
  } | null>(() => {
    if (onTrackMode && gpsEvaluation.progress) {
      return {
        date: gpsEvaluation.progress.etaDate,
        sourceLabel: `от текущей точки GPS (Нейсмит: ещё ${formatDurationHM(
          gpsEvaluation.progress.naismithMinutes
        )})`,
        durationMin: gpsEvaluation.progress.naismithMinutes,
      };
    }
    if (plannedBaseline) {
      return {
        date: plannedBaseline.etaDate,
        sourceLabel: plannedBaseline.summaryLabel,
        durationMin: plannedBaseline.totalMin,
      };
    }
    return null;
  }, [gpsEvaluation.progress, onTrackMode, plannedBaseline]);

  // One-shot Geolocation request (battery friendly)
  const requestSingleGpsFix = useCallback(() => {
    haptic(10);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsError('Геолокация не поддерживается на этом устройстве.');
      return;
    }

    setGpsLoading(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserPos({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          acc: Math.round(pos.coords.accuracy),
          ts: Date.now(),
        });
        setGpsLoading(false);
        haptic([10, 20, 10]);
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Доступ к геолокации запрещён в браузере.'
            : 'Не удалось получить GPS-координаты. Проверьте сигнал.'
        );
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  }, []);

  const handleToggleOnTrack = () => {
    haptic([10, 25, 10]);
    const next = !onTrackMode;
    setOnTrackMode(next);
    if (next) {
      requestSingleGpsFix();
    }
  };

  const handleGpxFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    haptic(10);
    setGpxError(null);

    try {
      const xmlText = await file.text();
      const parsed = parseGpxXml(xmlText, file.name.replace(/\.gpx$/i, ''));

      const extractedWps: TripWaypoint[] = (parsed.extractedWaypoints ?? []).map((w) => ({
        id: crypto.randomUUID(),
        name: w.name,
        lat: w.lat,
        lon: w.lon,
        ele: w.ele,
        km: findKmOnTrack(parsed, w.lat, w.lon),
      }));

      const { extractedWaypoints: _omit, ...compactTrack } = parsed;
      void _omit;

      await onSaveGpx(
        JSON.stringify(compactTrack),
        extractedWps.length > 0 ? extractedWps : undefined
      );
    } catch (err) {
      setGpxError(err instanceof Error ? err.message : 'Ошибка парсинга GPX файла.');
    } finally {
      if (gpxInputRef.current) gpxInputRef.current.value = '';
    }
  };

  const handleAddWaypoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wpName.trim()) return;
    haptic(10);
    const nextWp: TripWaypoint = {
      id: crypto.randomUUID(),
      name: wpName.trim(),
      km: Math.max(0, Number(wpKm) || 0),
      ele: wpEle ? Math.round(Number(wpEle)) : undefined,
    };
    await onSaveMeta({
      ...meta,
      waypoints: [...meta.waypoints, nextWp].sort((a, b) => a.km - b.km),
    });
    setWpName('');
    setWpKm('');
    setWpEle('');
  };

  const handleAddTransit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trLine.trim() || !trTime) return;
    haptic(10);
    const rawPrice = trPrice.trim();
    const formattedPrice = rawPrice
      ? /^\d+([.,]\d+)?$/.test(rawPrice)
        ? `${rawPrice.replace(',', '.')} CZK`
        : rawPrice
      : undefined;
    const normalizedUrl = normalizeExternalUrl(trTicketUrl) ?? undefined;
    const nextItem: TransitDeparture = {
      id: crypto.randomUUID(),
      line: trLine.trim(),
      mode: trMode,
      station: trStation.trim() || 'Финиш',
      departureTime: trTime,
      price: formattedPrice,
      ticketUrl: normalizedUrl,
    };
    await onSaveTransit(
      [...transit, nextItem].sort((a, b) => a.departureTime.localeCompare(b.departureTime))
    );
    setTrLine('');
    setTrStation('');
    setTrPrice('');
    setTrTicketUrl('');
  };

  // Helper to infer category group for older saved places without categoryGroup
  const getPlaceGroup = (place: TripPlace): 'food' | 'grocery' | 'sights' | 'other' => {
    if (place.categoryGroup) return place.categoryGroup;
    const c = `${place.category} ${place.name}`.toLowerCase();
    if (/магаз|супермаркет|продукт|lidl|albert|billa|penny|kaufland|tesco|coop/.test(c)) {
      return 'grocery';
    }
    if (/рестор|кафе|бистро|еда|кофе|пивн|бар|кухн|столов|hospoda/.test(c)) {
      return 'food';
    }
    if (/музей|смотр|достоприм|замок|башн|парк|галере|природ/.test(c)) {
      return 'sights';
    }
    return 'other';
  };

  const filteredPlaces = useMemo(() => {
    if (placeFilter === 'all') return meta.places;
    return meta.places.filter((p) => getPlaceGroup(p) === placeFilter);
  }, [meta.places, placeFilter]);

  // Lookup interesting places near exact GPX coordinates via /api/trip-place-lookup
  const lookupPlaces = async (options: {
    query?: string;
    suggestNearby?: boolean;
    categoryType?: 'all' | 'food' | 'budget_food' | 'grocery' | 'sights';
  }) => {
    haptic(10);
    setPlaceLoading(true);
    setPlaceError(null);

    try {
      const usingCustomCity = Boolean(customPlaceCity.trim());
      const anchorCoords = usingCustomCity
        ? null
        : meta.customWeatherLocation
          ? { lat: meta.customWeatherLocation.lat, lon: meta.customWeatherLocation.lon }
          : track && track.points.length > 0
            ? { lat: track.points[0].lat, lon: track.points[0].lon }
            : routeCoords;

      const nearLocation = usingCustomCity
        ? customPlaceCity.trim()
        : meta.customWeatherLocation?.name || resolvedLocationName || track?.name || tripTitle;

      const res = await fetch('/api/trip-place-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: options.query || '',
          nearLocation,
          lat: anchorCoords?.lat ?? null,
          lon: anchorCoords?.lon ?? null,
          categoryType: options.categoryType ?? 'all',
          suggestNearby: Boolean(options.suggestNearby),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        places?: TripPlace[];
        error?: string;
      };

      if (!res.ok || !json.ok || !Array.isArray(json.places) || json.places.length === 0) {
        setPlaceError(json.error || 'Не удалось найти информацию о месте.');
        return;
      }

      // Merge new places: add unseen ones and enrich existing ones (hours, distance, exact coordinates & direct map pins)
      const incomingByName = new Map(json.places.map((p) => [p.name.toLowerCase(), p]));
      const existingNames = new Set(meta.places.map((p) => p.name.toLowerCase()));
      const enrichedExisting = meta.places.map((old) => {
        const fresh = incomingByName.get(old.name.toLowerCase());
        if (!fresh) return old;
        const shouldUpgradeCoords = (old.lat == null || old.lon == null) && fresh.lat != null && fresh.lon != null;
        return {
          ...old,
          openingHours: old.openingHours || fresh.openingHours || null,
          distanceLabel: old.distanceLabel || fresh.distanceLabel || null,
          categoryGroup: old.categoryGroup || fresh.categoryGroup,
          lat: shouldUpgradeCoords ? fresh.lat : (old.lat ?? fresh.lat ?? null),
          lon: shouldUpgradeCoords ? fresh.lon : (old.lon ?? fresh.lon ?? null),
          mapsUrl: shouldUpgradeCoords ? fresh.mapsUrl : (old.mapsUrl || fresh.mapsUrl),
          mapyCzUrl: shouldUpgradeCoords ? fresh.mapyCzUrl : (old.mapyCzUrl || fresh.mapyCzUrl || null),
        };
      });
      const uniqueNew = json.places.filter((p) => !existingNames.has(p.name.toLowerCase()));
      const nextPlaces = [...uniqueNew, ...enrichedExisting];

      await onSaveMeta({
        ...meta,
        places: nextPlaces,
      });
      if (options.categoryType === 'food' || options.categoryType === 'budget_food') {
        setPlaceFilter('food');
      } else if (options.categoryType === 'grocery') {
        setPlaceFilter('grocery');
      } else if (options.categoryType === 'sights') {
        setPlaceFilter('sights');
      }
      setPlaceQuery('');
    } catch {
      setPlaceError('Ошибка сети при поиске места.');
    } finally {
      setPlaceLoading(false);
    }
  };

  // SVG Elevation Profile geometry
  const svgChart = useMemo(() => {
    if (!track || track.points.length < 2) return null;
    const W = 720;
    const H = 205;
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const minE = Math.floor((track.minEle - 20) / 50) * 50;
    const maxE = Math.ceil((track.maxEle + 30) / 50) * 50;
    const rangeE = Math.max(50, maxE - minE);
    const maxKm = Math.max(0.1, track.totalKm);

    const xOf = (km: number) => padL + (km / maxKm) * innerW;
    const yOf = (ele: number) => padT + innerH - ((ele - minE) / rangeE) * innerH;

    const linePts = track.points.map((p) => `${xOf(p.cumKm).toFixed(1)},${yOf(p.ele).toFixed(1)}`);
    const linePath = `M ${linePts.join(' L ')}`;
    const areaPath = `${linePath} L ${xOf(maxKm).toFixed(1)},${(padT + innerH).toFixed(1)} L ${padL},${(padT + innerH).toFixed(1)} Z`;

    // Completed portion ONLY when actually on the track (<= 2 km away!)
    let donePath = '';
    let hikerPos: { x: number; y: number } | null = null;
    if (onTrackMode && gpsEvaluation.progress) {
      const idx = gpsEvaluation.progress.closestIndex;
      const doneSlice = track.points.slice(0, idx + 1);
      if (doneSlice.length >= 2) {
        donePath = `M ${doneSlice
          .map((p) => `${xOf(p.cumKm).toFixed(1)},${yOf(p.ele).toFixed(1)}`)
          .join(' L ')}`;
      }
      const pt = track.points[idx];
      if (pt) {
        hikerPos = { x: xOf(pt.cumKm), y: yOf(pt.ele) };
      }
    }

    const waypointMarkers = meta.waypoints.map((wp) => {
      const clampedKm = Math.min(maxKm, Math.max(0, wp.km));
      let ele = wp.ele;
      if (ele == null) {
        let best = track.points[0];
        let bestDiff = Infinity;
        for (const p of track.points) {
          const diff = Math.abs(p.cumKm - clampedKm);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = p;
          }
        }
        ele = best.ele;
      }
      return { wp, x: xOf(clampedKm), y: yOf(ele), ele: Math.round(ele) };
    });

    return {
      W,
      H,
      padL,
      padT,
      innerH,
      linePath,
      areaPath,
      donePath,
      hikerPos,
      waypointMarkers,
      yTicks: [minE, Math.round(minE + rangeE / 2), maxE],
      xTicks: [0, +(maxKm / 2).toFixed(1), +maxKm.toFixed(1)],
      xOf,
      yOf,
    };
  }, [gpsEvaluation.progress, meta.waypoints, onTrackMode, track]);

  return (
    <div
      className={cn(
        'space-y-6 rounded-3xl transition-colors duration-300',
        onTrackMode && 'bg-[#0A0A0A] p-4 text-white ring-1 ring-white/15 sm:p-6'
      )}
    >
      {/* 1. MODE BANNER + START TIME + "Я НА ТРЕКЕ" */}
      <div
        className={cn(
          'space-y-5 rounded-card p-5 sm:p-6',
          onTrackMode ? 'bg-[#161615] ring-1 ring-white/15' : 'bg-surface shadow-gallery'
        )}
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'h-2.5 w-2.5 rounded-full',
                  onTrackMode ? 'animate-pulse bg-[#FF6B35]' : 'bg-muted/50'
                )}
              />
              <span
                className={cn(
                  'font-mono text-xs uppercase tracking-[0.12em]',
                  onTrackMode ? 'text-[#FF6B35]' : 'text-muted'
                )}
              >
                {onTrackMode ? 'Уличный режим · High Contrast' : 'Режим планирования · GPS выкл.'}
              </span>
            </div>
            <h2
              className={cn(
                'mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl',
                onTrackMode ? 'text-white' : 'text-ink'
              )}
            >
              {track ? track.name : 'Загрузите .gpx файл маршрута'}
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
            <input
              ref={gpxInputRef}
              type="file"
              accept=".gpx,application/gpx+xml,text/xml"
              onChange={handleGpxFileUpload}
              className="hidden"
            />

            {!onTrackMode && (
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  gpxInputRef.current?.click();
                }}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-subtle px-4 text-sm font-medium text-ink transition-colors hover:bg-ink hover:text-canvas sm:w-auto sm:rounded-pill"
              >
                <Upload className="h-4 w-4 shrink-0" />
                <span>{track ? 'Обновить .gpx' : 'Загрузить .gpx'}</span>
              </button>
            )}

            {onTrackMode && (
              <motion.button
                whileTap={{ scale: 0.96 }}
                transition={springSnappy}
                type="button"
                disabled={gpsLoading}
                onClick={requestSingleGpsFix}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold text-[#0A0A0A] sm:w-auto sm:rounded-pill"
              >
                <LocateFixed className={cn('h-4 w-4 shrink-0', gpsLoading && 'animate-spin')} />
                <span>{gpsLoading ? 'Ищу GPS...' : 'Позиция'}</span>
              </motion.button>
            )}

            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              type="button"
              onClick={handleToggleOnTrack}
              className={cn(
                'inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold transition-colors sm:w-auto sm:rounded-pill',
                onTrackMode
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-accent text-accent-fg shadow-gallery'
              )}
            >
              <Compass className="h-4 w-4 shrink-0" />
              <span>{onTrackMode ? 'Планирование' : 'Я на треке'}</span>
            </motion.button>
          </div>
        </div>

        {/* Planning Start Time, Pace Mode (Hike / Trail Run / Manual Finish) & Clear ETA */}
        {track && !onTrackMode && plannedBaseline && (
          <div className="space-y-4 rounded-2xl bg-subtle/60 p-4 sm:p-5">
            {/* Row 1: Start & Finish cleanly separated left/right */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-accent" />
                <span className="text-sm font-medium text-ink">Старт</span>
                <Time24Picker
                  value={plannedStartTime}
                  minuteStep={5}
                  ariaLabel="Время старта (24ч)"
                  onChange={(val) => {
                    void onSaveMeta({ ...meta, plannedStartTime: val });
                  }}
                  className="h-10 rounded-xl"
                />
              </div>

              <div className="flex items-center gap-2 text-sm text-secondary">
                <span>Финиш</span>
                {paceMode === 'custom' ? (
                  <Time24Picker
                    value={meta.customFinishTime || formatHHMM(plannedBaseline.etaDate)}
                    minuteStep={5}
                    ariaLabel="Расчётное время финиша (24ч)"
                    onChange={(val) => {
                      void onSaveMeta({ ...meta, paceMode: 'custom', customFinishTime: val });
                    }}
                    className="h-10 rounded-xl"
                  />
                ) : (
                  <strong className="font-mono text-lg font-semibold text-ink">
                    {formatHHMM(plannedBaseline.etaDate)}
                  </strong>
                )}
                <span className="rounded-pill bg-surface px-2.5 py-1 font-mono text-xs text-secondary shadow-gallery">
                  {formatDurationHM(plannedBaseline.totalMin)}
                </span>
              </div>
            </div>

            {/* Row 2: Full-width Mode Segmented Control on mobile */}
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface p-1 shadow-gallery sm:inline-flex">
              {(
                [
                  { id: 'hike', label: 'Хайк' },
                  { id: 'run', label: 'Бег' },
                  { id: 'custom', label: 'Вручную' },
                ] as Array<{ id: PaceMode; label: string }>
              ).map((m) => {
                const active = paceMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      haptic(10);
                      if (m.id === 'hike') {
                        const nextPace =
                          meta.paceMode === 'hike' && meta.paceMinPerKm
                            ? meta.paceMinPerKm
                            : 12;
                        void onSaveMeta({
                          ...meta,
                          paceMode: 'hike',
                          paceMinPerKm: Math.max(8, Math.min(20, nextPace)),
                        });
                      } else if (m.id === 'run') {
                        const nextPace =
                          meta.paceMode === 'run' && meta.paceMinPerKm
                            ? meta.paceMinPerKm
                            : 6.5;
                        void onSaveMeta({
                          ...meta,
                          paceMode: 'run',
                          paceMinPerKm: Math.max(3.5, Math.min(10, nextPace)),
                        });
                      } else {
                        void onSaveMeta({
                          ...meta,
                          paceMode: 'custom',
                          customFinishTime:
                            meta.customFinishTime || formatHHMM(plannedBaseline.etaDate),
                        });
                      }
                    }}
                    className={cn(
                      'h-9 rounded-lg px-4 text-xs font-medium transition-colors',
                      active ? 'bg-ink text-canvas' : 'text-secondary hover:text-ink'
                    )}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {/* Bottom Row: Pace Control (Hike / Run) or Implied Pace (Custom) */}
            {paceMode === 'custom' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline/60 pt-2.5 text-xs text-secondary">
                <span>
                  Время финиша задано вручную — оно же используется для заката и обратного
                  транспорта.
                </span>
                <span className="font-mono text-ink">
                  Средний темп: ~{formatPaceMinKm(plannedBaseline.impliedPace)}
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-hairline/60 pt-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-secondary">
                    {paceMode === 'run' ? 'Темп бега:' : 'Темп хайка:'}
                  </span>

                  {/* Stepper - / + (0.5 min/km) */}
                  <div className="inline-flex items-center gap-1 rounded-xl bg-surface px-1.5 py-1 shadow-gallery">
                    <button
                      type="button"
                      aria-label="Ускорить темп"
                      onClick={() => {
                        haptic(10);
                        const minPace = paceMode === 'run' ? 3.5 : 8;
                        const next = Math.max(minPace, +(paceMinPerKm - 0.5).toFixed(1));
                        void onSaveMeta({ ...meta, paceMode, paceMinPerKm: next });
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-ink"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[74px] text-center font-mono text-xs font-semibold text-ink">
                      {formatPaceMinKm(paceMinPerKm)}
                    </span>
                    <button
                      type="button"
                      aria-label="Замедлить темп"
                      onClick={() => {
                        haptic(10);
                        const maxPace = paceMode === 'run' ? 10 : 20;
                        const next = Math.min(maxPace, +(paceMinPerKm + 0.5).toFixed(1));
                        void onSaveMeta({ ...meta, paceMode, paceMinPerKm: next });
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-ink"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Quick Pace Presets */}
                  <div className="flex flex-wrap items-center gap-1">
                    {(paceMode === 'run' ? [5, 6, 7, 8] : [10, 12, 14, 16]).map((preset) => {
                      const isSelected = Math.abs(paceMinPerKm - preset) < 0.05;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            haptic(10);
                            void onSaveMeta({ ...meta, paceMode, paceMinPerKm: preset });
                          }}
                          className={cn(
                            'rounded-pill px-2.5 py-1 font-mono text-[11px] transition-colors',
                            isSelected
                              ? 'bg-accent text-accent-fg font-medium'
                              : 'bg-surface/80 text-secondary hover:text-ink'
                          )}
                        >
                          {preset}:00
                        </button>
                      );
                    })}
                  </div>
                </div>

                <span className="font-mono text-[11px] text-muted">
                  + поправка на набор {track.elevGainM} м (
                  {paceMode === 'run'
                    ? `+${Math.round(track.elevGainM / 20)}м`
                    : `+${Math.round(track.elevGainM / 10)}м`}
                  )
                </span>
              </div>
            )}
          </div>
        )}

        {/* Live Hike Timer Controls inside "Я на треке" */}
        {track && onTrackMode && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3">
            <div className="text-xs text-white/80">
              {hikeStartedAt ? (
                <span>
                  Старт похода:{' '}
                  <strong className="font-mono text-white">
                    {formatHHMM(new Date(hikeStartedAt))}
                  </strong>
                  {gpsEvaluation.elapsedHikeMin != null && (
                    <> · в пути {formatDurationHM(gpsEvaluation.elapsedHikeMin)}</>
                  )}
                  {gpsEvaluation.actualSpeedKmh != null && (
                    <> · скорость {gpsEvaluation.actualSpeedKmh} км/ч</>
                  )}
                </span>
              ) : (
                <span>Засеките время старта на начале трека, чтобы видеть реальную скорость</span>
              )}
            </div>

            {hikeStartedAt ? (
              <button
                type="button"
                onClick={resetLiveHike}
                className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-white/15 px-3.5 text-xs font-medium text-white hover:bg-white/25"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Сбросить старт</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startLiveHike}
                className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-[#FF6B35] px-4 text-xs font-semibold text-white"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Начать трек</span>
              </button>
            )}
          </div>
        )}
      </div>

      {gpxError && (
        <div className="rounded-2xl bg-accent/15 px-4 py-3 text-sm text-accent">{gpxError}</div>
      )}

      {gpsError && onTrackMode && (
        <div className="rounded-2xl bg-[#FF6B35]/20 px-4 py-3 text-sm text-[#FF8C61]">
          {gpsError}
        </div>
      )}

      {/* HONEST OFF-TRACK NOTICE (if user is > 2 km away, e.g. in another city!) */}
      {onTrackMode && track && gpsEvaluation.isFarFromTrack && (
        <div className="rounded-2xl bg-[#FF6B35]/20 p-5 ring-1 ring-[#FF6B35]/50">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FF6B35]" />
            <div>
              <div className="text-base font-semibold text-white">
                Вы сейчас в {gpsEvaluation.distanceToTrackKm} км от маршрута
              </div>
              <p className="mt-1 text-sm text-white/80">
                Поскольку вы не на треке, прогресс не засчитан (0 км пройдено). Впереди весь
                маршрут: <strong className="font-mono text-white">{track.totalKm} км</strong>, набор{' '}
                <strong className="font-mono text-white">+{track.elevGainM} м</strong> (примерно{' '}
                <strong className="font-mono text-white">
                  {plannedBaseline ? formatDurationHM(plannedBaseline.totalMin) : '—'}
                </strong>{' '}
                по Нейсмиту).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* APPLE WATCH ULTRA STYLE LIVE TELEMETRY (ONLY when user is on/near the track <= 2 km) */}
      {onTrackMode && track && gpsEvaluation.progress && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border-t border-white/[0.12] bg-[#141416] p-4 sm:p-5">
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-emerald-400">
              Пройдено
            </div>
            <div className="mt-1.5 font-mono text-4xl font-semibold tracking-tight tabular-nums text-white sm:text-5xl">
              {gpsEvaluation.progress.doneKm}
              <span className="ml-1 text-base font-normal text-white/50">км</span>
            </div>
            <div className="mt-2 font-mono text-xs tabular-nums text-white/75">
              +{gpsEvaluation.progress.doneGainM} м · {Math.round(gpsEvaluation.progress.progressPct)}%
              {gpsEvaluation.actualSpeedKmh ? ` · ${gpsEvaluation.actualSpeedKmh} км/ч` : ''}
            </div>
          </div>

          <div className="rounded-2xl border-t border-[#FF6B35]/60 bg-[#141416] p-4 sm:p-5">
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#FF6B35]">
              Осталось
            </div>
            <div className="mt-1.5 font-mono text-4xl font-semibold tracking-tight tabular-nums text-white sm:text-5xl">
              {gpsEvaluation.progress.remainingKm}
              <span className="ml-1 text-base font-normal text-white/50">км</span>
            </div>
            <div className="mt-2 font-mono text-xs tabular-nums text-white/80">
              +{gpsEvaluation.progress.remainingGainM} / −{gpsEvaluation.progress.remainingLossM} м
            </div>
          </div>

          <div className="col-span-2 rounded-2xl border-t border-white/[0.12] bg-[#141416] p-4 sm:col-span-1 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-amber-400">
                Финиш ETA
              </span>
              <span className="font-mono text-xs tabular-nums text-white/60">
                ещё {formatDurationHM(gpsEvaluation.progress.naismithMinutes)}
              </span>
            </div>
            <div className="mt-1.5 font-mono text-4xl font-semibold tracking-tight tabular-nums text-[#FF6B35] sm:text-5xl">
              {formatHHMM(gpsEvaluation.progress.etaDate)}
            </div>
            {gpsEvaluation.progress.offTrackMeters > 100 && (
              <div className="mt-1.5 font-mono text-xs text-amber-400">
                {gpsEvaluation.progress.offTrackMeters} м от линии трека
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1.5. MINI-MAP RIGHT AFTER TRACK TITLE & START TIME (Mapy.cz + Google Maps) */}
      {track && (
        <TripMiniMapCard
          track={track}
          waypoints={meta.waypoints}
          onTrackMode={onTrackMode}
          hikerPointIndex={
            onTrackMode && gpsEvaluation.progress ? gpsEvaluation.progress.closestIndex : null
          }
        />
      )}

      {/* 2. GPX ELEVATION PROFILE */}
      <CollapsibleSection
        title="Профиль высот"
        subtitle={
          track ? (
            <span className="font-mono">
              {track.totalKm} км · +{track.elevGainM} м / −{track.elevLossM} м · max {track.maxEle} м
            </span>
          ) : (
            'Загрузите .gpx файл маршрута'
          )
        }
        icon={<Mountain className="h-4 w-4" />}
        onTrackMode={onTrackMode}
        defaultOpen
      >

        {!track || !svgChart ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-hairline py-12 text-center">
            <Mountain className="mb-3 h-8 w-8 text-muted" />
            <p className="text-sm font-medium text-ink">GPX-трек не загружен</p>
            <p className="mt-1 max-w-sm text-xs text-secondary">
              Загрузите `.gpx` файл — появятся профиль высот, точная погода для места маршрута,
              закат и расчёт времени прохождения.
            </p>
            <button
              type="button"
              onClick={() => gpxInputRef.current?.click()}
              className="mt-4 inline-flex h-11 items-center gap-2 rounded-pill bg-ink px-5 text-sm font-medium text-canvas"
            >
              <Upload className="h-4 w-4" />
              <span>Выбрать .gpx файл</span>
            </button>
          </div>
        ) : (
          <div>
            <svg
              viewBox={`0 0 ${svgChart.W} ${svgChart.H}`}
              className="h-auto w-full overflow-visible"
              role="img"
              aria-label="График профиля высот маршрута"
            >
              {svgChart.yTicks.map((ele) => {
                const y = svgChart.yOf(ele);
                return (
                  <g key={ele}>
                    <line
                      x1={svgChart.padL}
                      x2={svgChart.W - 16}
                      y1={y}
                      y2={y}
                      stroke={onTrackMode ? 'rgba(255,255,255,0.12)' : 'var(--hairline)'}
                      strokeDasharray="3 3"
                    />
                    <text
                      x={svgChart.padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="font-mono text-[10px]"
                      fill={onTrackMode ? 'rgba(255,255,255,0.6)' : 'var(--text-muted)'}
                    >
                      {ele}m
                    </text>
                  </g>
                );
              })}

              {svgChart.xTicks.map((km, idx) => (
                <text
                  key={idx}
                  x={svgChart.xOf(km)}
                  y={svgChart.H - 6}
                  textAnchor={idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}
                  className="font-mono text-[10px]"
                  fill={onTrackMode ? 'rgba(255,255,255,0.6)' : 'var(--text-muted)'}
                >
                  {km} km
                </text>
              ))}

              <path
                d={svgChart.areaPath}
                fill={onTrackMode ? 'rgba(255, 107, 53, 0.14)' : 'rgba(224, 90, 43, 0.10)'}
              />

              <path
                d={svgChart.linePath}
                fill="none"
                stroke={onTrackMode ? 'rgba(255,255,255,0.45)' : 'var(--text-primary)'}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {svgChart.donePath && (
                <path
                  d={svgChart.donePath}
                  fill="none"
                  stroke="#FF6B35"
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              )}

              {svgChart.waypointMarkers.map(({ wp, x, y, ele }) => (
                <g
                  key={wp.id}
                  onClick={() => {
                    haptic(10);
                    setSelectedWp(wp);
                  }}
                  className="cursor-pointer"
                >
                  <line
                    x1={x}
                    x2={x}
                    y1={y}
                    y2={svgChart.padT + svgChart.innerH}
                    stroke={onTrackMode ? 'rgba(255,255,255,0.25)' : 'rgba(20,20,19,0.2)'}
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={x}
                    cy={y}
                    r={4.5}
                    fill={onTrackMode ? '#FFFFFF' : 'var(--accent)'}
                    stroke={onTrackMode ? '#0A0A0A' : '#FFFFFF'}
                    strokeWidth={1.5}
                  />
                  <text
                    x={x}
                    y={Math.max(12, y - 9)}
                    textAnchor="middle"
                    className="font-sans text-[10px] font-medium"
                    fill={onTrackMode ? '#FFFFFF' : 'var(--text-primary)'}
                  >
                    {wp.name.slice(0, 14)}
                  </text>
                  <title>{`${wp.name} · ${wp.km} km · ${ele} m`}</title>
                </g>
              ))}

              {svgChart.hikerPos && (
                <g>
                  <circle
                    cx={svgChart.hikerPos.x}
                    cy={svgChart.hikerPos.y}
                    r={9}
                    fill="rgba(255, 107, 53, 0.35)"
                  />
                  <circle
                    cx={svgChart.hikerPos.x}
                    cy={svgChart.hikerPos.y}
                    r={5}
                    fill="#FF6B35"
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  />
                </g>
              )}
            </svg>

            {selectedWp && (
              <div
                className={cn(
                  'mt-3 flex items-center justify-between rounded-xl px-4 py-2.5 text-sm',
                  onTrackMode ? 'bg-white/10 text-white' : 'bg-subtle text-ink'
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <MapPin className="h-4 w-4 text-accent" />
                  {selectedWp.name}
                </span>
                <span className="font-mono text-xs">
                  {selectedWp.km} km {selectedWp.ele != null ? `· ${selectedWp.ele} m` : ''}
                </span>
              </div>
            )}
          </div>
        )}
      </CollapsibleSection>

      {/* 3. DETAILED WEATHER (7-DAY + HOURLY) & SUNSET CARD */}
      <TripWeatherCard
        tripId={tripId}
        tripTitle={tripTitle}
        trackName={track?.name}
        routeCoords={routeCoords}
        customLocation={meta.customWeatherLocation ?? null}
        onSaveCustomLocation={async (loc) => {
          await onSaveMeta({ ...meta, customWeatherLocation: loc });
        }}
        onTrackMode={onTrackMode}
        activeEta={activeEta}
        onLocationResolved={setResolvedLocationName}
      />

      {/* 4. COLLAPSIBLE CARD: RETURN TRANSIT SCHEDULE */}
      <CollapsibleSection
        title="Обратный транспорт"
        subtitle={
          activeEta ? (
            <span>
              Финиш <strong className="font-mono">{formatHHMM(activeEta.date)}</strong> ·{' '}
              {transit.length > 0 ? `рейсов: ${transit.length}` : 'добавьте автобусы или поезда'}
            </span>
          ) : transit.length > 0 ? (
            `Рейсов в списке: ${transit.length}`
          ) : (
            'Автобусы и поезда обратно с ценой и ссылкой на билеты'
          )
        }
        icon={<Bus className="h-4 w-4" />}
        onTrackMode={onTrackMode}
        defaultOpen
      >
        {transit.length === 0 ? (
          <p className={cn('py-2 text-sm', onTrackMode ? 'text-white/55' : 'text-muted')}>
            Добавьте обратные автобусы или поезда — покажем перевозчика, остановку, стоимость, запас
            времени и ссылку на покупку билетов.
          </p>
        ) : (
          <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 no-scrollbar sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0">
            {transit.map((tr) => {
              const margin = activeEta
                ? computeMinutesBeforeDeparture(activeEta.date, tr.departureTime)
                : null;
              const comfortable = margin !== null && margin >= 20;
              const tight = margin !== null && margin >= 0 && margin < 20;
              const ticket = resolveTransitTicketLink(tr);

              return (
                <motion.div
                  whileTap={{ scale: 0.98 }}
                  transition={springSnappy}
                  key={tr.id}
                  className={cn(
                    'flex min-w-[272px] shrink-0 snap-start flex-col justify-between gap-3.5 rounded-2xl p-4 sm:min-w-0',
                    onTrackMode ? 'border-t border-white/[0.1] bg-white/[0.06]' : 'bg-subtle/55'
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={cn(
                        'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                        onTrackMode
                          ? 'bg-white/10 text-[#FF6B35]'
                          : 'bg-surface text-accent shadow-gallery'
                      )}
                    >
                      {tr.mode === 'train' ? (
                        <Train className="h-4 w-4" />
                      ) : (
                        <Bus className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'font-mono text-xl font-bold leading-none tabular-nums',
                            onTrackMode ? 'text-white' : 'text-ink'
                          )}
                        >
                          {tr.departureTime}
                        </span>
                        <span
                          className={cn(
                            'truncate text-sm font-semibold leading-tight',
                            onTrackMode ? 'text-white' : 'text-ink'
                          )}
                        >
                          {tr.line}
                        </span>
                      </div>

                      <div
                        className={cn(
                          'flex items-center gap-1 text-xs',
                          onTrackMode ? 'text-white/75' : 'text-secondary'
                        )}
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-accent" />
                        <span className="truncate">{tr.station || 'Остановка не указана'}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {tr.price && (
                          <span
                            className={cn(
                              'rounded-pill px-2.5 py-0.5 font-mono text-xs font-medium tabular-nums',
                              onTrackMode
                                ? 'bg-white/15 text-white'
                                : 'bg-surface text-ink shadow-gallery'
                            )}
                          >
                            {tr.price}
                          </span>
                        )}
                        {margin !== null && (
                          <span
                            className={cn(
                              'rounded-pill px-2.5 py-0.5 font-mono text-xs font-medium tabular-nums',
                              comfortable
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : tight
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  : 'bg-[#FF6B35]/20 text-[#FF6B35]'
                            )}
                          >
                            {margin >= 0
                              ? tight
                                ? `впритык ${formatDurationHM(margin)}`
                                : `запас ${formatDurationHM(margin)}`
                              : `−${formatDurationHM(margin)}`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <a
                      href={ticket.url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => haptic(10)}
                      className={cn(
                        'inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-medium transition-colors',
                        onTrackMode
                          ? 'bg-white text-[#0A0A0A] hover:bg-white/90'
                          : ticket.isDirect
                            ? 'bg-ink text-canvas hover:opacity-90'
                            : 'bg-surface text-ink shadow-gallery hover:bg-ink hover:text-canvas'
                      )}
                    >
                      <span>{ticket.label}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>

                    {!onTrackMode && (
                      <button
                        type="button"
                        onClick={() =>
                          void onSaveTransit(transit.filter((item) => item.id !== tr.id))
                        }
                        aria-label="Удалить рейс"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface hover:text-accent"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}

        {!onTrackMode && (
          <div className="mt-4">
            {!showAddTransitForm ? (
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setShowAddTransitForm(true);
                }}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-hairline text-sm font-medium text-secondary transition-colors hover:border-ink hover:text-ink"
              >
                <Plus className="h-4 w-4 text-accent" />
                <span>Добавить обратный рейс</span>
              </button>
            ) : (
              <form
                onSubmit={async (e) => {
                  await handleAddTransit(e);
                  setShowAddTransitForm(false);
                }}
                className="space-y-3 rounded-2xl bg-subtle/50 p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-muted">
                    Новый рейс
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddTransitForm(false)}
                    className="text-xs text-secondary hover:text-ink"
                  >
                    Скрыть
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <select
                    value={trMode}
                    onChange={(e) => setTrMode(e.target.value as 'bus' | 'train')}
                    className="h-11 rounded-xl bg-surface px-3.5 text-base text-ink shadow-gallery focus:outline-none sm:col-span-3 sm:text-sm"
                  >
                    <option value="bus">Автобус</option>
                    <option value="train">Поезд</option>
                  </select>

                  <input
                    type="text"
                    value={trLine}
                    onChange={(e) => setTrLine(e.target.value)}
                    placeholder="Перевозчик (FlixBus, RegioJet, ČD...)"
                    className="h-11 rounded-xl bg-surface px-3.5 text-base text-ink placeholder:text-muted shadow-gallery focus:outline-none sm:col-span-6 sm:text-sm"
                  />

                  <Time24Picker
                    value={trTime}
                    minuteStep={1}
                    ariaLabel="Время отправления (24ч)"
                    onChange={setTrTime}
                    className="h-11 w-full justify-center rounded-xl sm:col-span-3"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <input
                    type="text"
                    value={trStation}
                    onChange={(e) => setTrStation(e.target.value)}
                    placeholder="Остановка отправления"
                    className="h-11 rounded-xl bg-surface px-3.5 text-base text-ink placeholder:text-muted shadow-gallery focus:outline-none sm:col-span-4 sm:text-sm"
                  />

                  <input
                    type="text"
                    value={trPrice}
                    onChange={(e) => setTrPrice(e.target.value)}
                    placeholder="Стоимость (напр. 149 CZK)"
                    className="h-11 rounded-xl bg-surface px-3.5 font-mono text-base text-ink placeholder:font-sans placeholder:text-muted shadow-gallery focus:outline-none sm:col-span-3 sm:text-sm"
                  />

                  <input
                    type="text"
                    inputMode="url"
                    value={trTicketUrl}
                    onChange={(e) => setTrTicketUrl(e.target.value)}
                    placeholder="Ссылка на билеты (опционально)"
                    className="h-11 rounded-xl bg-surface px-3.5 text-base text-ink placeholder:text-muted shadow-gallery focus:outline-none sm:col-span-3 sm:text-sm"
                  />

                  <button
                    type="submit"
                    disabled={!trLine.trim()}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-ink px-4 text-sm font-medium text-canvas transition-opacity disabled:opacity-40 sm:col-span-2"
                    aria-label="Добавить рейс"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Добавить</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </CollapsibleSection>

      {/* 5. COLLAPSIBLE CARD: INTERESTING PLACES NEARBY */}
      {!onTrackMode && (
        <CollapsibleSection
          title="Интересные места рядом"
          subtitle={
            meta.places.length > 0
              ? `Сохранено мест: ${meta.places.length} · в радиусе до 7 км от трека`
              : 'Рестораны, продуктовые, музеи и достопримечательности рядом с треком'
          }
          icon={<Sparkles className="h-4 w-4" />}
          defaultOpen={meta.places.length > 0}
        >
          {/* Step 1: Choose Search Location (Suggested near track OR type your own city e.g. Либерец) */}
          <div className="mb-4 space-y-2.5 rounded-2xl bg-subtle/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink">
                <MapPin className="h-3.5 w-3.5 text-accent" />
                <span>
                  Где искать:{' '}
                  <strong className="font-semibold">
                    {customPlaceCity.trim() ||
                      meta.customWeatherLocation?.name ||
                      resolvedLocationName ||
                      track?.name ||
                      tripTitle}
                  </strong>
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setCustomPlaceCity('');
                  setCustomPlaceCityDraft('');
                }}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-pill px-3.5 text-xs font-medium transition-colors',
                  !customPlaceCity.trim()
                    ? 'bg-ink text-canvas shadow-gallery'
                    : 'bg-surface text-secondary shadow-gallery hover:text-ink'
                )}
              >
                <span>
                  {meta.customWeatherLocation?.name || resolvedLocationName || 'Рядом с треком'}
                </span>
              </button>

              {customPlaceCity.trim() && (
                <span className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-accent px-3.5 text-xs font-medium text-accent-fg shadow-gallery">
                  <span>{customPlaceCity}</span>
                  <button
                    type="button"
                    onClick={() => {
                      haptic(10);
                      setCustomPlaceCity('');
                    }}
                    aria-label="Сбросить город"
                    className="opacity-80 hover:opacity-100"
                  >
                    ×
                  </button>
                </span>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = customPlaceCityDraft.trim();
                  if (!clean) return;
                  haptic(10);
                  setCustomPlaceCity(clean);
                  setCustomPlaceCityDraft('');
                }}
                className="flex min-w-[200px] flex-1 items-center gap-1.5"
              >
                <input
                  type="text"
                  value={customPlaceCityDraft}
                  onChange={(e) => setCustomPlaceCityDraft(e.target.value)}
                  placeholder="Свой город (напр. Либерец)..."
                  className="h-9 min-w-0 flex-1 rounded-pill bg-surface px-3.5 text-base text-ink placeholder:text-muted shadow-gallery focus:outline-none focus:ring-2 focus:ring-accent/40 sm:text-xs"
                />
                <button
                  type="submit"
                  disabled={!customPlaceCityDraft.trim()}
                  className="h-9 shrink-0 rounded-pill bg-surface px-3 text-xs font-medium text-ink shadow-gallery transition-colors hover:bg-ink hover:text-canvas disabled:opacity-40"
                >
                  ОК
                </button>
              </form>
            </div>
          </div>

          {/* Quick Category Discovery Pills */}
          <div className="mb-3.5 space-y-2">
            <div className="text-xs font-medium text-secondary">
              Подобрать в «
              {customPlaceCity.trim() ||
                meta.customWeatherLocation?.name ||
                resolvedLocationName ||
                'районе трека'}
              »:
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'food', label: 'Ресторан / еда' },
                  { id: 'budget_food', label: 'Недорого поесть' },
                  { id: 'grocery', label: 'Продуктовый рядом' },
                  { id: 'sights', label: 'Музеи и виды' },
                ] as const
              ).map((cat) => (
                <motion.button
                  key={cat.id}
                  whileTap={{ scale: 0.95 }}
                  transition={springSnappy}
                  type="button"
                  disabled={placeLoading}
                  onClick={() =>
                    void lookupPlaces({ suggestNearby: true, categoryType: cat.id })
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-subtle px-3.5 text-xs font-medium text-ink transition-colors hover:bg-ink hover:text-canvas disabled:opacity-50"
                >
                  {placeLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-accent" />
                  )}
                  <span>{cat.label}</span>
                </motion.button>
              ))}
            </div>
          </div>

          {/* Search & Add Specific Place Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!placeQuery.trim()) return;
              void lookupPlaces({ query: placeQuery.trim() });
            }}
            className="mb-4 flex flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder="Найти конкретное место (ресторан, Albert, музей)..."
                className="h-11 w-full rounded-2xl bg-subtle pl-10 pr-4 text-base text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 sm:text-sm"
              />
            </div>
            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={springSnappy}
              type="submit"
              disabled={placeLoading || !placeQuery.trim()}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-ink px-5 text-sm font-medium text-canvas disabled:opacity-50"
            >
              {placeLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>Добавить</span>
            </motion.button>
          </form>

          {/* Saved Places Category Filter Bar */}
          {meta.places.length > 0 && (
            <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {(
                [
                  { id: 'all', label: 'Все', count: meta.places.length },
                  {
                    id: 'food',
                    label: 'Еда и кафе',
                    count: meta.places.filter((p) => getPlaceGroup(p) === 'food').length,
                  },
                  {
                    id: 'grocery',
                    label: 'Продуктовые',
                    count: meta.places.filter((p) => getPlaceGroup(p) === 'grocery').length,
                  },
                  {
                    id: 'sights',
                    label: 'Музеи и виды',
                    count: meta.places.filter((p) => getPlaceGroup(p) === 'sights').length,
                  },
                ] as const
              )
                .filter((f) => f.id === 'all' || f.count > 0)
                .map((f) => {
                  const active = placeFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        haptic(10);
                        setPlaceFilter(f.id);
                      }}
                      className={cn(
                        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-pill px-3.5 text-xs font-medium transition-colors',
                        active
                          ? 'bg-ink text-canvas shadow-gallery'
                          : 'bg-subtle text-secondary hover:text-ink'
                      )}
                    >
                      <span>{f.label}</span>
                      <span className="font-mono text-[11px] opacity-75">{f.count}</span>
                    </button>
                  );
                })}
            </div>
          )}

          {placeError && (
            <div className="mb-4 rounded-2xl bg-accent/10 px-4 py-2.5 text-xs text-accent">
              {placeError}
            </div>
          )}

          {filteredPlaces.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted">
              {meta.places.length === 0
                ? 'Нажмите на одну из категорий выше (например, «Недорого поесть» или «Продуктовый рядом») — подберём места прямо возле трека.'
                : 'В этой категории пока нет сохранённых мест — нажмите кнопку подбора выше.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredPlaces.map((place) => (
                <div
                  key={place.id}
                  className="flex flex-col justify-between rounded-2xl bg-subtle/55 p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-pill bg-surface px-2.5 py-0.5 text-[11px] font-medium text-secondary shadow-gallery">
                            {place.category}
                          </span>
                          {place.rating != null && (
                            <span className="inline-flex items-center gap-1 rounded-pill bg-surface px-2.5 py-0.5 font-mono text-xs font-medium text-ink shadow-gallery">
                              <Star className="h-3 w-3 fill-accent text-accent" />
                              {place.rating.toFixed(1)}
                            </span>
                          )}
                          {place.priceEstimate && (
                            <span className="rounded-pill bg-surface px-2.5 py-0.5 font-mono text-[11px] text-secondary shadow-gallery">
                              {place.priceEstimate}
                            </span>
                          )}
                          {place.distanceLabel && (
                            <span className="rounded-pill bg-surface px-2.5 py-0.5 font-mono text-[11px] text-muted shadow-gallery">
                              {place.distanceLabel}
                            </span>
                          )}
                        </div>
                        <h4 className="mt-2 text-base font-semibold text-ink">{place.name}</h4>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          haptic(10);
                          void onSaveMeta({
                            ...meta,
                            places: meta.places.filter((p) => p.id !== place.id),
                          });
                        }}
                        aria-label="Удалить место"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-accent"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Opening Hours Badge */}
                    {place.openingHours && (
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-surface/90 px-2.5 py-1 font-mono text-[11px] text-ink shadow-gallery">
                        <Clock className="h-3 w-3 shrink-0 text-emerald-500" />
                        <span>{place.openingHours}</span>
                      </div>
                    )}

                    {place.description && (
                      <p className="mt-2 text-sm leading-relaxed text-secondary">
                        {place.description}
                      </p>
                    )}

                    {place.highlightReview && (
                      <p className="mt-2.5 rounded-xl bg-surface/80 px-3 py-2 text-xs italic text-ink">
                        «{place.highlightReview}»
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2">
                    <span className="min-w-0 flex-1 truncate text-xs text-muted">
                      {place.address || ''}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {place.mapyCzUrl && (
                        <a
                          href={place.mapyCzUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-9 items-center gap-1 rounded-pill bg-emerald-500/12 px-3 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-600 hover:text-white dark:text-emerald-400"
                        >
                          <span>Mapy.cz</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <a
                        href={place.mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-surface px-3.5 text-xs font-medium text-ink shadow-gallery transition-colors hover:bg-ink hover:text-canvas"
                      >
                        <span>Google Maps</span>
                        <ExternalLink className="h-3.5 w-3.5 text-accent" />
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CollapsibleSection>
      )}

      {/* 6. COLLAPSIBLE CARD: KEY ROUTE WAYPOINTS */}
      {!onTrackMode && (
        <CollapsibleSection
          title="Ключевые точки маршрута"
          subtitle={
            meta.waypoints.length > 0
              ? `Точек на треке: ${meta.waypoints.length}`
              : 'Приюты, вершины, родники (подтягиваются и из GPX)'
          }
          icon={<MapPin className="h-4 w-4" />}
          defaultOpen={meta.waypoints.length > 0}
        >
          {meta.waypoints.length === 0 ? (
            <p className="py-2 text-sm text-muted">
              Точек пока нет — они также подтягиваются автоматически из &lt;wpt&gt; в .gpx.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {meta.waypoints.map((wp) => (
                <div
                  key={wp.id}
                  className="flex items-center justify-between rounded-2xl bg-subtle/50 px-4 py-3.5 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <MapPin className="h-4 w-4 shrink-0 text-accent" />
                    <span className="truncate font-medium text-ink">{wp.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-xs text-secondary">
                    <span>{wp.km} км</span>
                    {wp.ele != null && <span>{wp.ele} м</span>}
                    <button
                      type="button"
                      onClick={() =>
                        void onSaveMeta({
                          ...meta,
                          waypoints: meta.waypoints.filter((x) => x.id !== wp.id),
                        })
                      }
                      aria-label="Удалить точку"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-accent"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4">
            {!showAddWaypointForm ? (
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setShowAddWaypointForm(true);
                }}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-hairline text-sm font-medium text-secondary transition-colors hover:border-ink hover:text-ink"
              >
                <Plus className="h-4 w-4 text-accent" />
                <span>Добавить ключевую точку</span>
              </button>
            ) : (
              <form
                onSubmit={async (e) => {
                  await handleAddWaypoint(e);
                  setShowAddWaypointForm(false);
                }}
                className="space-y-2.5 rounded-2xl bg-subtle/50 p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-muted">
                    Новая точка
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddWaypointForm(false)}
                    className="text-xs text-secondary hover:text-ink"
                  >
                    Скрыть
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-12">
                  <input
                    type="text"
                    value={wpName}
                    onChange={(e) => setWpName(e.target.value)}
                    placeholder="Точка (приют, вершина, родник...)"
                    className="col-span-2 h-11 rounded-xl bg-surface px-4 text-base text-ink shadow-gallery focus:outline-none sm:col-span-6 sm:text-sm"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={wpKm}
                    onChange={(e) => setWpKm(e.target.value)}
                    placeholder="Км от старта"
                    className="h-11 rounded-xl bg-surface px-3.5 font-mono text-base text-ink shadow-gallery focus:outline-none sm:col-span-2 sm:text-sm"
                  />
                  <input
                    type="number"
                    value={wpEle}
                    onChange={(e) => setWpEle(e.target.value)}
                    placeholder="Высота м"
                    className="h-11 rounded-xl bg-surface px-3.5 font-mono text-base text-ink shadow-gallery focus:outline-none sm:col-span-2 sm:text-sm"
                  />
                  <button
                    type="submit"
                    className="col-span-2 flex h-11 items-center justify-center gap-1.5 rounded-xl bg-ink text-sm font-medium text-canvas sm:col-span-2"
                    aria-label="Добавить точку"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Добавить</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </CollapsibleSection>
      )}

      {/* Apple Watch Ultra–style Fixed Thumb-Zone GPS Action Bar in Outdoor Mode */}
      {onTrackMode && track && (
        <div
          className="fixed inset-x-4 z-40 mx-auto max-w-md sm:hidden"
          style={{ bottom: 'calc(0.9rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={springSnappy}
            type="button"
            disabled={gpsLoading}
            onClick={requestSingleGpsFix}
            className="flex h-14 w-full items-center justify-center gap-2.5 rounded-full bg-[#FF6B35] px-6 text-base font-semibold text-white shadow-dock ring-1 ring-white/20 disabled:opacity-70"
          >
            <LocateFixed className={cn('h-5 w-5', gpsLoading && 'animate-spin')} />
            <span>{gpsLoading ? 'Определяю GPS...' : 'Обновить GPS-позицию'}</span>
          </motion.button>
        </div>
      )}
    </div>
  );
}
