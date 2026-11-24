'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as SunCalc from 'suncalc';
import { createStore, get, set } from 'idb-keyval';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Droplets,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  Sun,
  Sunrise,
  Sunset,
  Wind,
  X,
} from 'lucide-react';
import { CollapsibleSection } from '@/components/ui/CollapsibleSection';
import { haptic } from '@/lib/haptics';
import { springSnappy } from '@/lib/motion';
import { formatDurationHM, type CustomWeatherLocation } from '@/lib/trip-utils';
import { cn, formatDateDMY, formatTime24 } from '@/lib/utils';

export interface HourlyWeatherPoint {
  time: string; // YYYY-MM-DDTHH:MM
  date: string; // YYYY-MM-DD
  hour: number; // 0-23
  temp: number;
  apparent: number;
  precipProb: number;
  precipMm: number;
  wind: number;
  code: number;
}

export interface DailyWeatherPoint {
  date: string; // YYYY-MM-DD
  maxTemp: number;
  minTemp: number;
  precipProb: number;
  precipSumMm: number;
  windMax: number;
  code: number;
}

interface CachedDetailedWeather {
  fetchedAt: string;
  lat: number;
  lon: number;
  locationName: string;
  current: {
    temp: number;
    apparent: number;
    wind: number;
    gusts: number;
    humidity: number;
    code: number;
  };
  daily: DailyWeatherPoint[];
  hourly: HourlyWeatherPoint[];
}

interface TripWeatherCardProps {
  tripId: string;
  tripTitle: string;
  trackName?: string;
  routeCoords: { lat: number; lon: number } | null;
  customLocation?: CustomWeatherLocation | null;
  onSaveCustomLocation?: (loc: CustomWeatherLocation | null) => Promise<void>;
  onTrackMode: boolean;
  activeEta: { date: Date; sourceLabel: string; durationMin: number } | null;
  onLocationResolved?: (locationName: string) => void;
}

interface GeoSearchResult {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
}

let weatherStore: ReturnType<typeof createStore> | null = null;
function getWeatherStore() {
  if (typeof window === 'undefined') return null;
  if (!weatherStore) weatherStore = createStore('bebetter-trip-weather-v3', 'kv');
  return weatherStore;
}

function describeWeatherCode(code: number): {
  label: string;
  kind: 'sun' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';
} {
  if (code === 0) return { label: 'Ясно', kind: 'sun' };
  if (code <= 3) return { label: 'Переменная облачность', kind: 'cloud' };
  if (code === 45 || code === 48) return { label: 'Туман', kind: 'fog' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82))
    return { label: 'Дождь', kind: 'rain' };
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86))
    return { label: 'Снег', kind: 'snow' };
  if (code >= 95) return { label: 'Гроза', kind: 'storm' };
  return { label: 'Облачно', kind: 'cloud' };
}

function WeatherIcon({
  code,
  className = 'h-5 w-5',
}: {
  code: number;
  className?: string;
}) {
  const { kind } = describeWeatherCode(code);
  switch (kind) {
    case 'sun':
      return <Sun className={cn(className, 'text-amber-500')} />;
    case 'fog':
      return <CloudFog className={cn(className, 'text-secondary')} />;
    case 'rain':
      return <CloudRain className={cn(className, 'text-sky-500')} />;
    case 'snow':
      return <CloudSnow className={cn(className, 'text-sky-400')} />;
    case 'storm':
      return <CloudLightning className={cn(className, 'text-accent')} />;
    default:
      return <Cloud className={cn(className, 'text-secondary')} />;
  }
}

function formatHHMM(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '—';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function formatDayPillLabel(isoDate: string, idx: number): { top: string; sub: string } {
  const shortDM = `${isoDate.slice(8, 10)}.${isoDate.slice(5, 7)}`;
  if (idx === 0) return { top: 'Сегодня', sub: shortDM };
  if (idx === 1) return { top: 'Завтра', sub: shortDM };
  try {
    const [y, m, d] = isoDate.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    const wd = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(dt);
    return {
      top: wd.charAt(0).toUpperCase() + wd.slice(1),
      sub: shortDM,
    };
  } catch {
    return { top: shortDM, sub: '' };
  }
}

export function TripWeatherCard({
  tripId,
  tripTitle,
  trackName,
  routeCoords,
  customLocation,
  onSaveCustomLocation,
  onTrackMode,
  activeEta,
  onLocationResolved,
}: TripWeatherCardProps) {
  const [weather, setWeather] = useState<CachedDetailedWeather | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [showAll24h, setShowAll24h] = useState(false);

  // Manual location picker state
  const [locPickerOpen, setLocPickerOpen] = useState(false);
  const [locQuery, setLocQuery] = useState('');
  const [locSearching, setLocSearching] = useState(false);
  const [locResults, setLocResults] = useState<GeoSearchResult[]>([]);
  const [locError, setLocError] = useState<string | null>(null);

  const activeCoords = useMemo(() => {
    if (customLocation) {
      return { lat: customLocation.lat, lon: customLocation.lon };
    }
    return routeCoords;
  }, [customLocation, routeCoords]);

  const handleSearchLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = locQuery.trim();
    if (q.length < 2) return;
    haptic(10);
    setLocSearching(true);
    setLocError(null);
    try {
      const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
      url.searchParams.set('name', q);
      url.searchParams.set('count', '5');
      url.searchParams.set('language', 'ru');
      url.searchParams.set('format', 'json');
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error('Не удалось выполнить поиск города.');
      const json = (await res.json()) as { results?: GeoSearchResult[] };
      const list = Array.isArray(json.results) ? json.results : [];
      setLocResults(list);
      if (list.length === 0) {
        setLocError('Ничего не найдено. Попробуйте латиницей (напр. Liberec или Praha).');
      }
    } catch {
      setLocError('Ошибка сети при поиске места.');
    } finally {
      setLocSearching(false);
    }
  };

  const handleSelectCustomLocation = async (item: GeoSearchResult) => {
    if (!onSaveCustomLocation) return;
    haptic([10, 20, 10]);
    const label = [item.name, item.admin1 && item.admin1 !== item.name ? item.admin1 : '', item.country]
      .filter(Boolean)
      .slice(0, 2)
      .join(', ');
    await onSaveCustomLocation({
      name: label || item.name,
      lat: item.latitude,
      lon: item.longitude,
    });
    setLocPickerOpen(false);
    setLocQuery('');
    setLocResults([]);
    setLocError(null);
  };

  const refreshWeather = useCallback(
    async (forceNetwork = false) => {
      if (!activeCoords) return;

      const store = getWeatherStore();
      const cacheKey = `weather-v3:${tripId}:${activeCoords.lat.toFixed(2)},${activeCoords.lon.toFixed(2)}`;
      let cached: CachedDetailedWeather | undefined;

      if (store) {
        cached = await get<CachedDetailedWeather>(cacheKey, store).catch(() => undefined);
        if (cached) {
          const resolvedName = customLocation?.name || cached.locationName;
          setWeather({ ...cached, locationName: resolvedName });
          onLocationResolved?.(resolvedName);
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const isFresh =
        cached && Date.now() - new Date(cached.fetchedAt).getTime() < 45 * 60_000;
      if (isFresh && !forceNetwork) return;

      setLoading(true);
      try {
        const weatherUrl = new URL('https://api.open-meteo.com/v1/forecast');
        weatherUrl.searchParams.set('latitude', String(activeCoords.lat.toFixed(4)));
        weatherUrl.searchParams.set('longitude', String(activeCoords.lon.toFixed(4)));
        weatherUrl.searchParams.set(
          'current',
          'temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,relative_humidity_2m,weather_code'
        );
        weatherUrl.searchParams.set(
          'hourly',
          'temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,weather_code'
        );
        weatherUrl.searchParams.set(
          'daily',
          'temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,weather_code'
        );
        weatherUrl.searchParams.set('timezone', 'auto');
        weatherUrl.searchParams.set('forecast_days', '7');

        const geoPromise = customLocation
          ? Promise.resolve(null)
          : fetch(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${activeCoords.lat.toFixed(
                4
              )}&lon=${activeCoords.lon.toFixed(4)}&zoom=11&accept-language=ru`,
              { headers: { Accept: 'application/json' } }
            ).catch(() => null);

        const [weatherRes, geoRes] = await Promise.all([fetch(weatherUrl.toString()), geoPromise]);

        if (!weatherRes.ok) return;

        let locationName = customLocation?.name || cached?.locationName || trackName || tripTitle;
        if (!customLocation && geoRes && geoRes.ok) {
          const geoJson = (await geoRes.json().catch(() => null)) as {
            address?: {
              city?: string;
              town?: string;
              village?: string;
              municipality?: string;
              county?: string;
              state?: string;
            };
            name?: string;
          } | null;
          const addr = geoJson?.address;
          const place =
            addr?.city ||
            addr?.town ||
            addr?.village ||
            addr?.municipality ||
            addr?.county ||
            geoJson?.name;
          if (place) {
            locationName =
              addr?.state && addr.state !== place ? `${place}, ${addr.state}` : place;
          }
        }

        const json = (await weatherRes.json()) as {
          current?: {
            temperature_2m?: number;
            apparent_temperature?: number;
            wind_speed_10m?: number;
            wind_gusts_10m?: number;
            relative_humidity_2m?: number;
            weather_code?: number;
          };
          daily?: {
            time?: string[];
            temperature_2m_max?: number[];
            temperature_2m_min?: number[];
            precipitation_probability_max?: number[];
            precipitation_sum?: number[];
            wind_speed_10m_max?: number[];
            weather_code?: number[];
          };
          hourly?: {
            time?: string[];
            temperature_2m?: number[];
            apparent_temperature?: number[];
            precipitation_probability?: number[];
            precipitation?: number[];
            wind_speed_10m?: number[];
            weather_code?: number[];
          };
        };

        const daily: DailyWeatherPoint[] = (json.daily?.time ?? []).map((date, idx) => ({
          date,
          maxTemp: Math.round(json.daily?.temperature_2m_max?.[idx] ?? 0),
          minTemp: Math.round(json.daily?.temperature_2m_min?.[idx] ?? 0),
          precipProb: Math.round(json.daily?.precipitation_probability_max?.[idx] ?? 0),
          precipSumMm: +(Number(json.daily?.precipitation_sum?.[idx] ?? 0)).toFixed(1),
          windMax: Math.round(json.daily?.wind_speed_10m_max?.[idx] ?? 0),
          code: Number(json.daily?.weather_code?.[idx] ?? 0),
        }));

        const hourly: HourlyWeatherPoint[] = (json.hourly?.time ?? []).map((t, idx) => {
          const [datePart, timePart] = t.split('T');
          const hour = Number((timePart || '00:00').slice(0, 2));
          return {
            time: t,
            date: datePart || '',
            hour: Number.isFinite(hour) ? hour : 0,
            temp: Math.round(json.hourly?.temperature_2m?.[idx] ?? 0),
            apparent: Math.round(json.hourly?.apparent_temperature?.[idx] ?? 0),
            precipProb: Math.round(json.hourly?.precipitation_probability?.[idx] ?? 0),
            precipMm: +(Number(json.hourly?.precipitation?.[idx] ?? 0)).toFixed(1),
            wind: Math.round(json.hourly?.wind_speed_10m?.[idx] ?? 0),
            code: Number(json.hourly?.weather_code?.[idx] ?? 0),
          };
        });

        const nextWeather: CachedDetailedWeather = {
          fetchedAt: new Date().toISOString(),
          lat: activeCoords.lat,
          lon: activeCoords.lon,
          locationName,
          current: {
            temp: Math.round(json.current?.temperature_2m ?? 0),
            apparent: Math.round(json.current?.apparent_temperature ?? 0),
            wind: Math.round(json.current?.wind_speed_10m ?? 0),
            gusts: Math.round(json.current?.wind_gusts_10m ?? 0),
            humidity: Math.round(json.current?.relative_humidity_2m ?? 0),
            code: Number(json.current?.weather_code ?? 0),
          },
          daily,
          hourly,
        };

        setWeather(nextWeather);
        onLocationResolved?.(locationName);
        if (store) {
          await set(cacheKey, nextWeather, store).catch(() => {});
        }
      } catch {
        // Keep cached offline weather
      } finally {
        setLoading(false);
      }
    },
    [activeCoords, customLocation, onLocationResolved, trackName, tripId, tripTitle]
  );

  useEffect(() => {
    void refreshWeather(false);
  }, [refreshWeather]);

  const selectedDay = weather?.daily[selectedDayIdx] ?? null;
  const isTodaySelected = selectedDayIdx === 0;
  const nowHour = new Date().getHours();

  // SunCalc sunrise/sunset for the SELECTED day at the active coordinates
  const selectedDaySun = useMemo(() => {
    if (!activeCoords || !selectedDay) return null;
    const [y, m, d] = selectedDay.date.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
    const times = SunCalc.getTimes(dt, activeCoords.lat, activeCoords.lon);
    return {
      sunrise: times.sunrise,
      sunset: times.sunset,
      dusk: times.dusk,
      sunriseLabel: formatHHMM(times.sunrise),
      sunsetLabel: formatHHMM(times.sunset),
      duskLabel: formatHHMM(times.dusk),
    };
  }, [activeCoords, selectedDay]);

  // Sunset margin vs ETA (hours & minutes!)
  const sunsetMarginMin = useMemo(() => {
    if (!activeEta || !selectedDaySun?.sunset || Number.isNaN(selectedDaySun.sunset.getTime())) {
      return null;
    }
    // Align ETA time-of-day to selectedDaySun.sunset's date so margin works for any planned day!
    const etaAligned = new Date(selectedDaySun.sunset);
    etaAligned.setHours(activeEta.date.getHours(), activeEta.date.getMinutes(), 0, 0);
    return Math.round((selectedDaySun.sunset.getTime() - etaAligned.getTime()) / 60_000);
  }, [activeEta, selectedDaySun]);

  // Hourly slice for the selected day
  const selectedDayHourly = useMemo(() => {
    if (!weather || !selectedDay) return [];
    const dayHours = weather.hourly.filter((h) => h.date === selectedDay.date);
    if (showAll24h) return dayHours;
    if (isTodaySelected) {
      const fromNow = dayHours.filter((h) => h.hour >= Math.max(0, nowHour - 1));
      return fromNow.length >= 4 ? fromNow : dayHours;
    }
    // For future days, default to daytime hiking window 06:00–22:00
    const daytime = dayHours.filter((h) => h.hour >= 6 && h.hour <= 22);
    return daytime.length > 0 ? daytime : dayHours;
  }, [isTodaySelected, nowHour, selectedDay, showAll24h, weather]);

  const weatherSubtitle = activeCoords
    ? `${weather?.locationName || customLocation?.name || trackName || 'По координатам трека'}${
        weather ? ` · ${weather.current.temp}°C` : ''
      }${selectedDaySun ? ` · закат ${selectedDaySun.sunsetLabel}` : ''}`
    : 'Загрузите GPX-трек или укажите город вручную';

  return (
    <CollapsibleSection
      title="Погода и Закат"
      subtitle={weatherSubtitle}
      icon={<Sun className="h-4 w-4" />}
      badge={
        customLocation ? (
          <span
            className={cn(
              'rounded-pill px-2 py-0.5 font-mono text-[10px] font-medium',
              onTrackMode ? 'bg-[#FF6B35]/20 text-[#FF6B35]' : 'bg-accent/12 text-accent'
            )}
          >
            вручную
          </span>
        ) : undefined
      }
      onTrackMode={onTrackMode}
      defaultOpen
    >
      {/* Action Row: Change Location + Refresh (generous touch targets, never cramped) */}
      {(!onTrackMode && onSaveCustomLocation) || activeCoords ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          {!onTrackMode && onSaveCustomLocation ? (
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setLocPickerOpen((v) => !v);
                setLocError(null);
              }}
              className={cn(
                'inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-medium transition-colors sm:rounded-pill',
                locPickerOpen
                  ? 'bg-ink text-canvas'
                  : 'bg-subtle text-ink hover:bg-ink hover:text-canvas'
              )}
            >
              {locPickerOpen ? (
                <X className="h-3.5 w-3.5" />
              ) : (
                <MapPin className="h-3.5 w-3.5 text-accent" />
              )}
              <span>{locPickerOpen ? 'Закрыть выбор' : 'Изменить место'}</span>
            </button>
          ) : (
            <span />
          )}

          {activeCoords && (
            <button
              type="button"
              onClick={() => {
                haptic(10);
                void refreshWeather(true);
              }}
              aria-label="Обновить погоду"
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium sm:rounded-pill',
                onTrackMode ? 'bg-white/10 text-white' : 'bg-subtle text-secondary hover:text-ink'
              )}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              <span>Обновить</span>
            </button>
          )}
        </div>
      ) : null}

      {/* Inline Manual Location Picker */}
      {locPickerOpen && !onTrackMode && onSaveCustomLocation && (
        <div className="mb-5 space-y-3 rounded-2xl bg-subtle/60 p-4">
          <form onSubmit={handleSearchLocation} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={locQuery}
                onChange={(e) => setLocQuery(e.target.value)}
                placeholder="Город, гора или деревня (напр. Liberec, Ještěd, Praha)..."
                className="h-10 w-full rounded-xl bg-surface pl-10 pr-3.5 text-base text-ink placeholder:text-muted shadow-gallery focus:outline-none focus:ring-2 focus:ring-accent/40 sm:text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={locSearching || locQuery.trim().length < 2}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-ink px-4 text-xs font-medium text-canvas disabled:opacity-50 sm:flex-none"
              >
                {locSearching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                <span>Найти</span>
              </button>
              {customLocation && routeCoords && (
                <button
                  type="button"
                  onClick={() => {
                    haptic(10);
                    void onSaveCustomLocation(null);
                    setLocPickerOpen(false);
                    setLocResults([]);
                  }}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-surface px-3 text-xs font-medium text-secondary shadow-gallery hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>По GPX</span>
                </button>
              )}
            </div>
          </form>

          {locError && <p className="text-xs text-accent">{locError}</p>}

          {locResults.length > 0 && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {locResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleSelectCustomLocation(item)}
                  className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-2.5 text-left shadow-gallery transition-colors hover:bg-ink hover:text-canvas"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{item.name}</div>
                    <div className="truncate text-[11px] opacity-70">
                      {[item.admin1, item.country].filter(Boolean).join(', ')}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] opacity-60">
                    {item.latitude.toFixed(2)}°, {item.longitude.toFixed(2)}°
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!activeCoords ? (
        <p className="py-4 text-sm text-muted">
          После загрузки `.gpx` файла или выбора города вручную появятся подробный почасовой
          прогноз, выбор дня на неделю и время заката.
        </p>
      ) : !weather ? (
        <p className="py-6 text-center font-mono text-xs text-muted">
          Загружаю подробный прогноз Open-Meteo...
        </p>
      ) : (
        <div className="space-y-4">
          {/* 1. 7-DAY SELECTOR STRIP — fills 100% width evenly on desktop, balanced flex on mobile */}
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:mx-0 md:grid md:grid-cols-7 md:overflow-visible md:px-0 md:pb-0">
            {weather.daily.map((day, idx) => {
              const active = idx === selectedDayIdx;
              const { top, sub } = formatDayPillLabel(day.date, idx);
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setSelectedDayIdx(idx);
                  }}
                  className={cn(
                    'relative flex min-w-[78px] flex-1 shrink-0 flex-col items-center justify-between gap-1.5 rounded-2xl px-2 py-2.5 text-center transition-colors md:min-w-0',
                    active
                      ? onTrackMode
                        ? 'text-[#0A0A0A]'
                        : 'text-canvas'
                      : onTrackMode
                        ? 'bg-white/10 text-white hover:bg-white/15'
                        : 'bg-subtle/60 text-ink hover:bg-subtle'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="weather-day-pill"
                      transition={springSnappy}
                      className={cn(
                        'absolute inset-0 rounded-2xl',
                        onTrackMode ? 'bg-white' : 'bg-ink shadow-gallery'
                      )}
                    />
                  )}
                  <span className="relative z-10 text-xs font-medium">{top}</span>
                  <span
                    className={cn(
                      'relative z-10 font-mono text-[10px]',
                      active ? 'opacity-70' : 'text-muted'
                    )}
                  >
                    {sub}
                  </span>
                  <span className="relative z-10">
                    <WeatherIcon code={day.code} className="h-5 w-5" />
                  </span>
                  <span className="relative z-10 font-mono text-xs font-medium">
                    {day.minTemp}° / {day.maxTemp}°
                  </span>
                  <span
                    className={cn(
                      'relative z-10 font-mono text-[10px]',
                      day.precipProb > 0
                        ? active
                          ? 'text-accent'
                          : 'text-sky-500'
                        : 'opacity-40'
                    )}
                  >
                    💧 {day.precipProb}%
                  </span>
                </button>
              );
            })}
          </div>

          {/* 2. SELECTED DAY SUMMARY + SUNRISE / SUNSET — equal height, full width */}
          {selectedDay && (
            <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-2">
              {/* Main Day / Current Telemetry */}
              <div
                className={cn(
                  'flex items-center justify-between rounded-2xl p-4',
                  onTrackMode ? 'bg-white/10' : 'bg-subtle/50'
                )}
              >
                <div>
                  <div
                    className={cn(
                      'font-mono text-[11px] uppercase tracking-wider',
                      onTrackMode ? 'text-white/60' : 'text-muted'
                    )}
                  >
                    {isTodaySelected ? 'Сейчас на маршруте' : `Прогноз · ${formatDateDMY(selectedDay.date)}`}
                  </div>
                  <div
                    className={cn(
                      'mt-1 font-mono text-4xl font-semibold',
                      onTrackMode ? 'text-white' : 'text-ink'
                    )}
                  >
                    {isTodaySelected
                      ? `${weather.current.temp}°C`
                      : `${selectedDay.minTemp}°..${selectedDay.maxTemp}°`}
                  </div>
                  <div
                    className={cn(
                      'mt-1 text-xs',
                      onTrackMode ? 'text-white/75' : 'text-secondary'
                    )}
                  >
                    {describeWeatherCode(isTodaySelected ? weather.current.code : selectedDay.code).label}
                    {isTodaySelected ? ` · ощущается ${weather.current.apparent}°C` : ''}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5 text-right">
                  <WeatherIcon
                    code={isTodaySelected ? weather.current.code : selectedDay.code}
                    className="h-9 w-9"
                  />
                  <div
                    className={cn(
                      'flex items-center gap-1 font-mono text-xs',
                      onTrackMode ? 'text-white/80' : 'text-secondary'
                    )}
                  >
                    <Wind className="h-3.5 w-3.5" />
                    <span>
                      {isTodaySelected
                        ? `${weather.current.wind} км/ч`
                        : `до ${selectedDay.windMax} км/ч`}
                    </span>
                  </div>
                  <div
                    className={cn(
                      'flex items-center gap-1 font-mono text-xs',
                      onTrackMode ? 'text-white/70' : 'text-muted'
                    )}
                  >
                    <Droplets className="h-3.5 w-3.5 text-sky-500" />
                    <span>
                      {isTodaySelected
                        ? `влажн. ${weather.current.humidity}%`
                        : `${selectedDay.precipProb}% (${selectedDay.precipSumMm} мм)`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Sunrise / Sunset for Selected Day */}
              {selectedDaySun && (
                <div
                  className={cn(
                    'flex flex-col justify-between gap-3 rounded-2xl p-4',
                    onTrackMode ? 'bg-white/10' : 'bg-subtle/50'
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Sunrise className="h-4 w-4 text-amber-500" />
                      <div>
                        <div className={cn('text-[11px]', onTrackMode ? 'text-white/60' : 'text-muted')}>
                          Восход
                        </div>
                        <div className={cn('font-mono text-base font-semibold', onTrackMode ? 'text-white' : 'text-ink')}>
                          {selectedDaySun.sunriseLabel}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-right">
                      <div>
                        <div className={cn('text-[11px]', onTrackMode ? 'text-white/60' : 'text-muted')}>
                          Закат (сумерки {selectedDaySun.duskLabel})
                        </div>
                        <div className={cn('font-mono text-base font-semibold', onTrackMode ? 'text-white' : 'text-ink')}>
                          {selectedDaySun.sunsetLabel}
                        </div>
                      </div>
                      <Sunset className="h-4 w-4 text-accent" />
                    </div>
                  </div>

                  {sunsetMarginMin !== null && activeEta ? (
                    <div
                      className={cn(
                        'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 font-mono text-xs font-medium',
                        sunsetMarginMin >= 20
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-[#FF6B35]/20 text-[#FF6B35]'
                      )}
                    >
                      {sunsetMarginMin < 20 && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
                      <span>
                        {sunsetMarginMin >= 0
                          ? `Финиш за ${formatDurationHM(sunsetMarginMin)} до заката`
                          : `Финиш на ${formatDurationHM(sunsetMarginMin)} позже заката (фонарь!)`}
                      </span>
                    </div>
                  ) : (
                    <div
                      className={cn(
                        'rounded-xl px-3 py-2 text-center font-mono text-[11px]',
                        onTrackMode ? 'bg-white/5 text-white/60' : 'bg-surface/70 text-muted'
                      )}
                    >
                      Световой день · {selectedDaySun.sunriseLabel} — {selectedDaySun.sunsetLabel}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. HOURLY FORECAST STRIP — flex-1 fills width cleanly with zero empty tail */}
          <div>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span
                className={cn(
                  'text-xs font-medium',
                  onTrackMode ? 'text-white/80' : 'text-ink'
                )}
              >
                Почасовой прогноз
              </span>
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setShowAll24h((v) => !v);
                }}
                className={cn(
                  'rounded-pill px-3 py-1 font-mono text-[11px] font-medium transition-colors',
                  onTrackMode
                    ? 'bg-white/10 text-white/80 hover:bg-white/20'
                    : 'bg-subtle text-secondary hover:text-ink'
                )}
              >
                {showAll24h ? 'Показаны все 24ч' : 'Показать все 24ч'}
              </button>
            </div>

            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
              {selectedDayHourly.map((h) => {
                const isNow = isTodaySelected && h.hour === nowHour;
                return (
                  <div
                    key={h.time}
                    className={cn(
                      'flex min-w-[76px] flex-1 shrink-0 flex-col items-center gap-1.5 rounded-2xl px-2.5 py-3 text-center',
                      isNow
                        ? onTrackMode
                          ? 'bg-[#FF6B35]/25 ring-1 ring-[#FF6B35]'
                          : 'bg-accent/12 ring-1 ring-accent/50'
                        : onTrackMode
                          ? 'bg-white/10'
                          : 'bg-subtle/50'
                    )}
                  >
                    <span
                      className={cn(
                        'font-mono text-xs font-medium',
                        isNow
                          ? 'text-accent'
                          : onTrackMode
                            ? 'text-white/75'
                            : 'text-secondary'
                      )}
                    >
                      {isNow ? 'Сейчас' : `${String(h.hour).padStart(2, '0')}:00`}
                    </span>

                    <WeatherIcon code={h.code} className="h-5 w-5" />

                    <span
                      className={cn(
                        'font-mono text-base font-semibold',
                        onTrackMode ? 'text-white' : 'text-ink'
                      )}
                    >
                      {h.temp}°
                    </span>

                    <span
                      className={cn(
                        'font-mono text-[10px]',
                        onTrackMode ? 'text-white/55' : 'text-muted'
                      )}
                    >
                      ощ. {h.apparent}°
                    </span>

                    <span
                      className={cn(
                        'font-mono text-[10px]',
                        h.precipProb >= 30
                          ? 'font-medium text-sky-500'
                          : onTrackMode
                            ? 'text-white/55'
                            : 'text-muted'
                      )}
                    >
                      💧 {h.precipProb}%
                    </span>

                    <span
                      className={cn(
                        'font-mono text-[10px]',
                        onTrackMode ? 'text-white/60' : 'text-secondary'
                      )}
                    >
                      {h.wind} км/ч
                    </span>
                  </div>
                );
              })}
            </div>

            <div
              className={cn(
                'mt-1 flex items-center justify-between font-mono text-[10px]',
                onTrackMode ? 'text-white/40' : 'text-muted'
              )}
            >
              <span>Open-Meteo · кэш в IndexedDB (доступно офлайн)</span>
              <span>обновлено {formatTime24(weather.fetchedAt)}</span>
            </div>
          </div>
        </div>
      )}
    </CollapsibleSection>
  );
}
