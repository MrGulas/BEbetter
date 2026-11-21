'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as SunCalc from 'suncalc';
import { createStore, get, set } from 'idb-keyval';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Bus,
  Cloud,
  CloudRain,
  Compass,
  LocateFixed,
  MapPin,
  Mountain,
  Plus,
  RefreshCw,
  Sun,
  Sunset,
  Train,
  Trash2,
  Upload,
  Wind,
} from 'lucide-react';
import { Card, SectionLabel } from '@/components/ui/Card';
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
  type TransitDeparture,
  type TripMetadataEnvelope,
  type TripWaypoint,
} from '@/lib/trip-utils';
import { cn, formatMinutes } from '@/lib/utils';

interface TripRouteTabProps {
  tripId: string;
  gpxRaw: string | null | undefined;
  meta: TripMetadataEnvelope;
  transit: TransitDeparture[];
  onSaveGpx: (gpxJson: string, extractedWaypoints?: TripWaypoint[]) => Promise<void>;
  onSaveMeta: (next: TripMetadataEnvelope) => Promise<void>;
  onSaveTransit: (next: TransitDeparture[]) => Promise<void>;
}

interface CachedWeather {
  fetchedAt: string;
  lat: number;
  lon: number;
  current: {
    temp: number;
    apparent: number;
    wind: number;
    code: number;
  };
  daily: Array<{
    date: string;
    maxTemp: number;
    minTemp: number;
    precipProb: number;
    windMax: number;
  }>;
}

let weatherStore: ReturnType<typeof createStore> | null = null;
function getWeatherStore() {
  if (typeof window === 'undefined') return null;
  if (!weatherStore) weatherStore = createStore('bebetter-trip-weather-v1', 'kv');
  return weatherStore;
}

function describeWeatherCode(code: number): { label: string; isRain: boolean } {
  if (code === 0) return { label: 'Ясно', isRain: false };
  if (code <= 3) return { label: 'Переменная облачность', isRain: false };
  if (code === 45 || code === 48) return { label: 'Туман', isRain: false };
  if (code >= 51 && code <= 67) return { label: 'Дождь', isRain: true };
  if (code >= 71 && code <= 77) return { label: 'Снег', isRain: true };
  if (code >= 80 && code <= 82) return { label: 'Ливень', isRain: true };
  if (code >= 95) return { label: 'Гроза', isRain: true };
  return { label: 'Облачно', isRain: false };
}

function formatHHMM(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function TripRouteTab({
  tripId,
  gpxRaw,
  meta,
  transit,
  onSaveGpx,
  onSaveMeta,
  onSaveTransit,
}: TripRouteTabProps) {
  const gpxInputRef = useRef<HTMLInputElement | null>(null);

  const track = useMemo<ParsedGpxTrack | null>(() => deserializeGpxData(gpxRaw), [gpxRaw]);

  // Two Screen States: Planning (default, no GPS) vs "Я на треке" (high-contrast outdoor)
  const [onTrackMode, setOnTrackMode] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [userPos, setUserPos] = useState<{ lat: number; lon: number; acc: number; ts: number } | null>(
    null
  );
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [selectedWp, setSelectedWp] = useState<TripWaypoint | null>(null);

  // Waypoint form
  const [wpName, setWpName] = useState('');
  const [wpKm, setWpKm] = useState('');
  const [wpEle, setWpEle] = useState('');

  // Transit form
  const [trLine, setTrLine] = useState('');
  const [trMode, setTrMode] = useState<'bus' | 'train'>('bus');
  const [trStation, setTrStation] = useState('');
  const [trTime, setTrTime] = useState('17:45');

  // Weather state (Open-Meteo + IndexedDB cache)
  const [weather, setWeather] = useState<CachedWeather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);

  // Representative coordinate for SunCalc & Open-Meteo (default: Krkonoše / Sněžka if no GPX yet)
  const routeCoords = useMemo(() => {
    if (userPos) return { lat: userPos.lat, lon: userPos.lon };
    if (track && track.points.length > 0) {
      const mid = track.points[Math.floor(track.points.length / 2)];
      return { lat: mid.lat, lon: mid.lon };
    }
    return { lat: 50.736, lon: 15.7398 };
  }, [track, userPos]);

  // Sunset & Dusk via suncalc
  const sunTimes = useMemo(() => {
    const times = SunCalc.getTimes(new Date(), routeCoords.lat, routeCoords.lon);
    return {
      sunset: times.sunset,
      dusk: times.dusk,
      sunsetLabel: formatHHMM(times.sunset),
      duskLabel: formatHHMM(times.dusk),
    };
  }, [routeCoords.lat, routeCoords.lon]);

  // Live Haversine + Naismith progress
  const liveProgress = useMemo<LiveTrackProgress | null>(() => {
    if (!track) return null;
    if (userPos) {
      return computeLiveTrackProgress(track, userPos.lat, userPos.lon, new Date());
    }
    // Planning mode baseline: full route Naismith ETA from now
    const startPt = track.points[0];
    return computeLiveTrackProgress(track, startPt.lat, startPt.lon, new Date());
  }, [track, userPos]);

  // Sunset margin relative to ETA
  const sunsetMarginMin = useMemo(() => {
    if (!liveProgress || !sunTimes.sunset || Number.isNaN(sunTimes.sunset.getTime())) return null;
    return Math.round((sunTimes.sunset.getTime() - liveProgress.etaDate.getTime()) / 60_000);
  }, [liveProgress, sunTimes.sunset]);

  // Load weather from IndexedDB first, then revalidate via Open-Meteo
  const refreshWeather = useCallback(
    async (forceNetwork = false) => {
      const store = getWeatherStore();
      const cacheKey = `weather:${tripId}`;
      let cached: CachedWeather | undefined;

      if (store) {
        cached = await get<CachedWeather>(cacheKey, store).catch(() => undefined);
        if (cached) setWeather(cached);
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const isFresh =
        cached && Date.now() - new Date(cached.fetchedAt).getTime() < 45 * 60_000;
      if (isFresh && !forceNetwork) return;

      setWeatherLoading(true);
      try {
        const url = new URL('https://api.open-meteo.com/v1/forecast');
        url.searchParams.set('latitude', String(routeCoords.lat.toFixed(4)));
        url.searchParams.set('longitude', String(routeCoords.lon.toFixed(4)));
        url.searchParams.set(
          'current',
          'temperature_2m,apparent_temperature,wind_speed_10m,weather_code'
        );
        url.searchParams.set(
          'daily',
          'temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max'
        );
        url.searchParams.set('timezone', 'auto');
        url.searchParams.set('forecast_days', '3');

        const res = await fetch(url.toString());
        if (!res.ok) return;
        const json = (await res.json()) as {
          current?: {
            temperature_2m?: number;
            apparent_temperature?: number;
            wind_speed_10m?: number;
            weather_code?: number;
          };
          daily?: {
            time?: string[];
            temperature_2m_max?: number[];
            temperature_2m_min?: number[];
            precipitation_probability_max?: number[];
            wind_speed_10m_max?: number[];
          };
        };

        const nextWeather: CachedWeather = {
          fetchedAt: new Date().toISOString(),
          lat: routeCoords.lat,
          lon: routeCoords.lon,
          current: {
            temp: Math.round(json.current?.temperature_2m ?? 0),
            apparent: Math.round(json.current?.apparent_temperature ?? 0),
            wind: Math.round(json.current?.wind_speed_10m ?? 0),
            code: Number(json.current?.weather_code ?? 0),
          },
          daily: (json.daily?.time ?? []).map((date, idx) => ({
            date,
            maxTemp: Math.round(json.daily?.temperature_2m_max?.[idx] ?? 0),
            minTemp: Math.round(json.daily?.temperature_2m_min?.[idx] ?? 0),
            precipProb: Math.round(json.daily?.precipitation_probability_max?.[idx] ?? 0),
            windMax: Math.round(json.daily?.wind_speed_10m_max?.[idx] ?? 0),
          })),
        };

        setWeather(nextWeather);
        if (store) {
          await set(cacheKey, nextWeather, store).catch(() => {});
        }
      } catch {
        // Keep cached offline weather
      } finally {
        setWeatherLoading(false);
      }
    },
    [routeCoords.lat, routeCoords.lon, tripId]
  );

  useEffect(() => {
    void refreshWeather(false);
  }, [refreshWeather]);

  // One-shot Geolocation request (battery friendly, no watchPosition!)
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
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 30000,
      }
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

      // Store compact ParsedGpxTrack without duplicate extractedWaypoints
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
    const nextItem: TransitDeparture = {
      id: crypto.randomUUID(),
      line: trLine.trim(),
      mode: trMode,
      station: trStation.trim() || 'Финиш',
      departureTime: trTime,
    };
    await onSaveTransit(
      [...transit, nextItem].sort((a, b) => a.departureTime.localeCompare(b.departureTime))
    );
    setTrLine('');
    setTrStation('');
  };

  // SVG Elevation Profile geometry
  const svgChart = useMemo(() => {
    if (!track || track.points.length < 2) return null;
    const W = 720;
    const H = 200;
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

    // Completed portion in live mode
    let donePath = '';
    let hikerPos: { x: number; y: number } | null = null;
    if (onTrackMode && userPos && liveProgress) {
      const idx = liveProgress.closestIndex;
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

    // Waypoint coordinates projected on profile
    const waypointMarkers = meta.waypoints.map((wp) => {
      const clampedKm = Math.min(maxKm, Math.max(0, wp.km));
      // Find closest track point elevation if waypoint doesn't specify ele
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
      return {
        wp,
        x: xOf(clampedKm),
        y: yOf(ele),
        ele: Math.round(ele),
      };
    });

    const yTicks = [minE, Math.round(minE + rangeE / 2), maxE];
    const xTicks = [0, +(maxKm / 2).toFixed(1), +maxKm.toFixed(1)];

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
      yTicks,
      xTicks,
      xOf,
      yOf,
    };
  }, [liveProgress, meta.waypoints, onTrackMode, track, userPos]);

  const weatherDesc = weather ? describeWeatherCode(weather.current.code) : null;

  return (
    <div
      className={cn(
        'space-y-6 rounded-3xl transition-colors duration-300',
        onTrackMode && 'bg-[#0A0A0A] p-4 text-white ring-1 ring-white/15 sm:p-6'
      )}
    >
      {/* Mode Banner & Primary "Я на треке" Toggle */}
      <div
        className={cn(
          'flex flex-col justify-between gap-4 rounded-card p-5 sm:flex-row sm:items-center',
          onTrackMode ? 'bg-[#161615] ring-1 ring-white/15' : 'bg-surface shadow-gallery'
        )}
      >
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
                'font-mono text-[11px] uppercase tracking-[0.14em]',
                onTrackMode ? 'text-[#FF6B35]' : 'text-muted'
              )}
            >
              {onTrackMode ? 'Уличный режим · High Contrast' : 'Спокойный режим планирования · GPS выкл.'}
            </span>
          </div>
          <h2
            className={cn(
              'mt-1 text-lg font-medium',
              onTrackMode ? 'text-white' : 'text-ink'
            )}
          >
            {track ? track.name : 'Загрузите .gpx файл маршрута'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              className="inline-flex items-center gap-1.5 rounded-pill bg-subtle px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-ink hover:text-canvas"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{track ? 'Обновить .gpx' : 'Загрузить .gpx'}</span>
            </button>
          )}

          {onTrackMode && (
            <motion.button
              whileTap={{ scale: 0.94 }}
              transition={springSnappy}
              type="button"
              disabled={gpsLoading}
              onClick={requestSingleGpsFix}
              className="inline-flex items-center gap-2 rounded-pill bg-white px-4 py-2.5 text-xs font-semibold text-[#0A0A0A]"
            >
              <LocateFixed className={cn('h-4 w-4', gpsLoading && 'animate-spin')} />
              <span>{gpsLoading ? 'Ищу GPS...' : 'Обновить позицию'}</span>
            </motion.button>
          )}

          <motion.button
            whileTap={{ scale: 0.94 }}
            transition={springSnappy}
            type="button"
            onClick={handleToggleOnTrack}
            className={cn(
              'inline-flex items-center gap-2 rounded-pill px-5 py-2.5 text-xs font-semibold transition-colors',
              onTrackMode
                ? 'bg-white/15 text-white hover:bg-white/25'
                : 'bg-accent text-accent-fg shadow-gallery'
            )}
          >
            <Compass className="h-4 w-4" />
            <span>{onTrackMode ? 'Выйти из трек-режима' : 'Я на треке'}</span>
          </motion.button>
        </div>
      </div>

      {gpxError && (
        <div className="rounded-2xl bg-accent/15 px-4 py-3 text-xs text-accent">{gpxError}</div>
      )}

      {gpsError && onTrackMode && (
        <div className="rounded-2xl bg-[#FF6B35]/20 px-4 py-3 font-mono text-xs text-[#FF8C61]">
          {gpsError}
        </div>
      )}

      {/* HIGH-CONTRAST OUTDOOR TELEMETRY (when "Я на треке" is active) */}
      {onTrackMode && track && liveProgress && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-[#161615] p-5 ring-1 ring-white/15">
            <div className="font-mono text-[11px] uppercase tracking-wider text-white/60">
              Пройдено
            </div>
            <div className="mt-2 font-mono text-4xl font-semibold text-white">
              {liveProgress.doneKm} <span className="text-lg text-white/60">км</span>
            </div>
            <div className="mt-1.5 font-mono text-sm text-emerald-400">
              +{liveProgress.doneGainM} м набора · {Math.round(liveProgress.progressPct)}%
            </div>
          </div>

          <div className="rounded-2xl bg-[#161615] p-5 ring-1 ring-[#FF6B35]/60">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#FF6B35]">
              Осталось до финиша
            </div>
            <div className="mt-2 font-mono text-4xl font-semibold text-white">
              {liveProgress.remainingKm} <span className="text-lg text-white/60">км</span>
            </div>
            <div className="mt-1.5 font-mono text-sm text-white/85">
              +{liveProgress.remainingGainM} м / −{liveProgress.remainingLossM} м
            </div>
          </div>

          <div className="rounded-2xl bg-[#161615] p-5 ring-1 ring-white/15">
            <div className="font-mono text-[11px] uppercase tracking-wider text-white/60">
              ETA (Нейсмит)
            </div>
            <div className="mt-2 font-mono text-4xl font-semibold text-[#FF6B35]">
              {formatHHMM(liveProgress.etaDate)}
            </div>
            <div className="mt-1.5 font-mono text-sm text-white/80">
              ≈ {formatMinutes(liveProgress.naismithMinutes)} в пути
              {userPos && liveProgress.offTrackMeters > 100
                ? ` · ${liveProgress.offTrackMeters}м от трека`
                : ''}
            </div>
          </div>
        </div>
      )}

      {/* GPX ELEVATION PROFILE (Clean SVG) */}
      <div
        className={cn(
          'rounded-card p-6',
          onTrackMode ? 'bg-[#161615] ring-1 ring-white/15' : 'bg-surface shadow-gallery'
        )}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mountain className={cn('h-4 w-4', onTrackMode ? 'text-[#FF6B35]' : 'text-accent')} />
            <h3
              className={cn(
                'text-[11px] font-medium uppercase tracking-[0.14em]',
                onTrackMode ? 'text-white/70' : 'text-muted'
              )}
            >
              Профиль высот (GPX)
            </h3>
          </div>

          {track && (
            <div
              className={cn(
                'flex flex-wrap items-center gap-3 font-mono text-xs',
                onTrackMode ? 'text-white' : 'text-ink'
              )}
            >
              <span>{track.totalKm} км</span>
              <span className="text-emerald-500">+{track.elevGainM} м</span>
              <span className={onTrackMode ? 'text-white/60' : 'text-muted'}>
                −{track.elevLossM} м
              </span>
              <span className={onTrackMode ? 'text-white/60' : 'text-secondary'}>
                max {track.maxEle} м
              </span>
            </div>
          )}
        </div>

        {!track || !svgChart ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-hairline py-12 text-center">
            <Mountain className="mb-3 h-7 w-7 text-muted" />
            <p className="text-sm font-medium text-ink">GPX-трек не загружен</p>
            <p className="mt-1 max-w-sm text-xs text-muted">
              Загрузите `.gpx` файл маршрута — профиль высот, Haversine-навигация и расчёт времени
              по Нейсмиту сохранятся в D1 и IndexedDB для офлайна.
            </p>
            <button
              type="button"
              onClick={() => gpxInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-2 rounded-pill bg-ink px-4 py-2 text-xs font-medium text-canvas"
            >
              <Upload className="h-3.5 w-3.5" />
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
              {/* Horizontal elevation grid lines */}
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
                      fill={onTrackMode ? 'rgba(255,255,255,0.55)' : 'var(--text-muted)'}
                    >
                      {ele}m
                    </text>
                  </g>
                );
              })}

              {/* X-axis km labels */}
              {svgChart.xTicks.map((km, idx) => (
                <text
                  key={idx}
                  x={svgChart.xOf(km)}
                  y={svgChart.H - 6}
                  textAnchor={idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}
                  className="font-mono text-[10px]"
                  fill={onTrackMode ? 'rgba(255,255,255,0.55)' : 'var(--text-muted)'}
                >
                  {km} km
                </text>
              ))}

              {/* Area fill */}
              <path
                d={svgChart.areaPath}
                fill={onTrackMode ? 'rgba(255, 107, 53, 0.14)' : 'rgba(224, 90, 43, 0.10)'}
              />

              {/* Full elevation stroke */}
              <path
                d={svgChart.linePath}
                fill="none"
                stroke={onTrackMode ? 'rgba(255,255,255,0.45)' : 'var(--text-primary)'}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Completed progress stroke in live mode */}
              {svgChart.donePath && (
                <path
                  d={svgChart.donePath}
                  fill="none"
                  stroke="#FF6B35"
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              )}

              {/* Waypoint markers */}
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

              {/* Current GPS position dot */}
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
                  'mt-3 flex items-center justify-between rounded-xl px-3.5 py-2 text-xs',
                  onTrackMode ? 'bg-white/10 text-white' : 'bg-subtle text-ink'
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <MapPin className="h-3.5 w-3.5 text-accent" />
                  {selectedWp.name}
                </span>
                <span className="font-mono text-[11px]">
                  {selectedWp.km} km {selectedWp.ele != null ? `· ${selectedWp.ele} m` : ''}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* SUNSET (SunCalc) + TRANSIT SCHEDULE + OPEN-METEO WEATHER */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Sunset & Transit ETA comparison */}
        <div
          className={cn(
            'space-y-4 rounded-card p-6 lg:col-span-7',
            onTrackMode ? 'bg-[#161615] ring-1 ring-white/15' : 'bg-surface shadow-gallery'
          )}
        >
          {/* Sunset strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-subtle/55 p-4 dark:bg-white/5">
            <div className="flex items-center gap-3">
              <Sunset className={cn('h-5 w-5', onTrackMode ? 'text-[#FF6B35]' : 'text-accent')} />
              <div>
                <div className={cn('text-xs font-medium', onTrackMode ? 'text-white' : 'text-ink')}>
                  Закат сегодня (SunCalc)
                </div>
                <div className={cn('font-mono text-[11px]', onTrackMode ? 'text-white/60' : 'text-muted')}>
                  Сумерки до {sunTimes.duskLabel}
                </div>
              </div>
            </div>

            <div className="text-right">
              <div className={cn('font-mono text-xl font-semibold', onTrackMode ? 'text-white' : 'text-ink')}>
                {sunTimes.sunsetLabel}
              </div>
              {sunsetMarginMin !== null && liveProgress && (
                <div
                  className={cn(
                    'flex items-center justify-end gap-1 font-mono text-[11px]',
                    sunsetMarginMin >= 20
                      ? 'text-emerald-500'
                      : 'text-[#FF6B35]'
                  )}
                >
                  {sunsetMarginMin < 20 && <AlertTriangle className="h-3 w-3" />}
                  {sunsetMarginMin >= 0
                    ? `+${sunsetMarginMin} мин до заката`
                    : `${Math.abs(sunsetMarginMin)} мин после заката (фонарь!)`}
                </div>
              )}
            </div>
          </div>

          {/* Return Transit Schedule */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span
                className={cn(
                  'text-[11px] font-medium uppercase tracking-[0.14em]',
                  onTrackMode ? 'text-white/60' : 'text-muted'
                )}
              >
                Обратный транспорт (ETA {liveProgress ? formatHHMM(liveProgress.etaDate) : '—'})
              </span>
            </div>

            {transit.length === 0 ? (
              <p className={cn('py-3 text-xs', onTrackMode ? 'text-white/50' : 'text-muted')}>
                Добавьте расписание обратных автобусов/поездов — мы посчитаем запас минут до отправления.
              </p>
            ) : (
              <div className="space-y-2">
                {transit.map((tr) => {
                  const margin = liveProgress
                    ? computeMinutesBeforeDeparture(liveProgress.etaDate, tr.departureTime)
                    : null;
                  const catchable = margin !== null && margin >= 10;

                  return (
                    <div
                      key={tr.id}
                      className={cn(
                        'group flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5',
                        onTrackMode ? 'bg-white/10' : 'bg-subtle/50'
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        {tr.mode === 'train' ? (
                          <Train className="h-4 w-4 text-accent" />
                        ) : (
                          <Bus className="h-4 w-4 text-accent" />
                        )}
                        <div>
                          <div className={cn('text-xs font-medium', onTrackMode ? 'text-white' : 'text-ink')}>
                            {tr.line} · {tr.station}
                          </div>
                          <div className={cn('font-mono text-[11px]', onTrackMode ? 'text-white/60' : 'text-muted')}>
                            Отправление {tr.departureTime}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {margin !== null && (
                          <span
                            className={cn(
                              'rounded-pill px-2.5 py-1 font-mono text-[11px] font-medium',
                              catchable
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : 'bg-[#FF6B35]/20 text-[#FF6B35]'
                            )}
                          >
                            {margin >= 0 ? `+${margin} мин` : `${margin} мин`}
                          </span>
                        )}
                        {!onTrackMode && (
                          <button
                            type="button"
                            onClick={() =>
                              void onSaveTransit(transit.filter((item) => item.id !== tr.id))
                            }
                            className="p-1 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {!onTrackMode && (
              <form
                onSubmit={handleAddTransit}
                className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-12"
              >
                <select
                  value={trMode}
                  onChange={(e) => setTrMode(e.target.value as 'bus' | 'train')}
                  className="rounded-xl bg-subtle px-2.5 py-2 text-xs text-ink focus:outline-none sm:col-span-2"
                >
                  <option value="bus">Автобус</option>
                  <option value="train">Поезд</option>
                </select>
                <input
                  type="text"
                  value={trLine}
                  onChange={(e) => setTrLine(e.target.value)}
                  placeholder="Рейс (напр. Bus 904)"
                  className="rounded-xl bg-subtle px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-4"
                />
                <input
                  type="text"
                  value={trStation}
                  onChange={(e) => setTrStation(e.target.value)}
                  placeholder="Остановка"
                  className="rounded-xl bg-subtle px-3 py-2 text-xs text-ink focus:outline-none sm:col-span-3"
                />
                <input
                  type="time"
                  value={trTime}
                  onChange={(e) => setTrTime(e.target.value)}
                  className="rounded-xl bg-subtle px-2.5 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
                />
                <button
                  type="submit"
                  className="col-span-2 flex items-center justify-center rounded-xl bg-ink py-2 text-canvas sm:col-span-1"
                  aria-label="Добавить рейс"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Open-Meteo Weather Widget (cached in IndexedDB for offline) */}
        <div
          className={cn(
            'rounded-card p-6 lg:col-span-5',
            onTrackMode ? 'bg-[#161615] ring-1 ring-white/15' : 'bg-surface shadow-gallery'
          )}
        >
          <div className="mb-4 flex items-center justify-between">
            <span
              className={cn(
                'text-[11px] font-medium uppercase tracking-[0.14em]',
                onTrackMode ? 'text-white/60' : 'text-muted'
              )}
            >
              Погода · Open-Meteo (офлайн кэш)
            </span>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                void refreshWeather(true);
              }}
              aria-label="Обновить погоду"
              className={cn(
                'p-1 transition-colors',
                onTrackMode ? 'text-white/60 hover:text-white' : 'text-muted hover:text-ink'
              )}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', weatherLoading && 'animate-spin')} />
            </button>
          </div>

          {!weather ? (
            <p className="py-6 text-center font-mono text-xs text-muted">
              Загрузка прогноза для {routeCoords.lat.toFixed(2)}, {routeCoords.lon.toFixed(2)}...
            </p>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div
                    className={cn(
                      'font-mono text-4xl font-semibold',
                      onTrackMode ? 'text-white' : 'text-ink'
                    )}
                  >
                    {weather.current.temp}°C
                  </div>
                  <div className={cn('mt-1 text-xs', onTrackMode ? 'text-white/70' : 'text-secondary')}>
                    {weatherDesc?.label} · ощущается {weather.current.apparent}°C
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1">
                  {weatherDesc?.isRain ? (
                    <CloudRain className="h-8 w-8 text-accent" />
                  ) : weather.current.code === 0 ? (
                    <Sun className="h-8 w-8 text-accent" />
                  ) : (
                    <Cloud className="h-8 w-8 text-accent" />
                  )}
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 font-mono text-xs',
                      onTrackMode ? 'text-white/70' : 'text-secondary'
                    )}
                  >
                    <Wind className="h-3.5 w-3.5" />
                    {weather.current.wind} км/ч
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                {weather.daily.map((day) => (
                  <div
                    key={day.date}
                    className={cn(
                      'flex items-center justify-between rounded-xl px-3 py-2 font-mono text-xs',
                      onTrackMode ? 'bg-white/10 text-white' : 'bg-subtle/50 text-ink'
                    )}
                  >
                    <span className={onTrackMode ? 'text-white/70' : 'text-secondary'}>
                      {day.date.slice(5)}
                    </span>
                    <span>
                      {day.minTemp}° / <strong>{day.maxTemp}°</strong>
                    </span>
                    <span className="text-accent">💧 {day.precipProb}%</span>
                    <span className={onTrackMode ? 'text-white/60' : 'text-muted'}>
                      {day.windMax} км/ч
                    </span>
                  </div>
                ))}
              </div>

              <div className={cn('font-mono text-[10px]', onTrackMode ? 'text-white/40' : 'text-muted')}>
                Кэш: {weather.fetchedAt.slice(0, 16).replace('T', ' ')} UTC
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Waypoints Editor (Planning Mode only) */}
      {!onTrackMode && (
        <Card>
          <SectionLabel>Ключевые точки маршрута ({meta.waypoints.length})</SectionLabel>
          <form
            onSubmit={handleAddWaypoint}
            className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-12"
          >
            <input
              type="text"
              value={wpName}
              onChange={(e) => setWpName(e.target.value)}
              placeholder="Точка (приют, вершина, родник...)"
              className="col-span-2 rounded-xl bg-subtle px-3.5 py-2 text-xs text-ink focus:outline-none sm:col-span-6"
            />
            <input
              type="number"
              step="0.1"
              value={wpKm}
              onChange={(e) => setWpKm(e.target.value)}
              placeholder="Км от старта"
              className="rounded-xl bg-subtle px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-3"
            />
            <input
              type="number"
              value={wpEle}
              onChange={(e) => setWpEle(e.target.value)}
              placeholder="Высота м"
              className="rounded-xl bg-subtle px-3 py-2 font-mono text-xs text-ink focus:outline-none sm:col-span-2"
            />
            <button
              type="submit"
              className="col-span-2 flex items-center justify-center rounded-xl bg-ink py-2 text-canvas sm:col-span-1"
              aria-label="Добавить точку"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          {meta.waypoints.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted">
              Точек пока нет — они также импортируются автоматически из &lt;wpt&gt; внутри .gpx.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {meta.waypoints.map((wp) => (
                <div
                  key={wp.id}
                  className="group flex items-center justify-between rounded-xl bg-subtle/50 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 text-accent" />
                    <span className="font-medium text-ink">{wp.name}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-secondary">
                    <span>{wp.km} km</span>
                    {wp.ele != null && <span>{wp.ele} m</span>}
                    <button
                      type="button"
                      onClick={() =>
                        void onSaveMeta({
                          ...meta,
                          waypoints: meta.waypoints.filter((x) => x.id !== wp.id),
                        })
                      }
                      className="p-0.5 text-muted opacity-0 transition-opacity hover:text-accent group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
