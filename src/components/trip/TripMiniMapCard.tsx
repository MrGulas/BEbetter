'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import type L from 'leaflet';
import {
  ChevronDown,
  Crosshair,
  ExternalLink,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
} from 'lucide-react';
import type { ParsedGpxTrack } from '@/lib/gpx';
import type { TripWaypoint } from '@/lib/trip-utils';
import { haptic } from '@/lib/haptics';
import { cn } from '@/lib/utils';

interface TripMiniMapCardProps {
  track: ParsedGpxTrack;
  waypoints: TripWaypoint[];
  onTrackMode: boolean;
  hikerPointIndex?: number | null;
}

type TileLayerKind = 'topo' | 'osm';

const TILE_LAYERS: Record<
  TileLayerKind,
  { label: string; url: string; maxZoom: number; attribution: string }
> = {
  topo: {
    label: 'Рельеф',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    maxZoom: 17,
    attribution: '© OpenStreetMap, © OpenTopoMap',
  },
  osm: {
    label: 'OSM',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    attribution: '© OpenStreetMap',
  },
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Interactive topographic route map powered by Leaflet + OpenTopoMap / OpenStreetMap,
 * with zoom/pan controls, GPX route overlay, S/F/Peak/Waypoints markers,
 * and 1-tap open links to Mapy.cz (Turistická) and Google Maps.
 */
export function TripMiniMapCard({
  track,
  waypoints,
  onTrackMode,
  hikerPointIndex,
}: TripMiniMapCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const boundsRef = useRef<L.LatLngBounds | null>(null);

  const [layerKind, setLayerKind] = useState<TileLayerKind>('topo');
  const [expanded, setExpanded] = useState(false);
  const [sectionOpen, setSectionOpen] = useState(true);
  const [mapReady, setMapReady] = useState(false);

  const routeMeta = useMemo(() => {
    if (!track.points || track.points.length < 2) return null;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let peakPt = track.points[0];

    for (const p of track.points) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
      if (p.ele > peakPt.ele) peakPt = p;
    }

    const startPt = track.points[0];
    const endPt = track.points[track.points.length - 1];
    const centerLat = (minLat + maxLat) / 2;
    const centerLon = (minLon + maxLon) / 2;

    const mapyCzUrl = `https://mapy.cz/turisticka?x=${centerLon.toFixed(
      5
    )}&y=${centerLat.toFixed(5)}&z=13&source=coor&id=${startPt.lon.toFixed(
      5
    )}%2C${startPt.lat.toFixed(5)}`;

    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${startPt.lat.toFixed(
      5
    )},${startPt.lon.toFixed(5)}&destination=${endPt.lat.toFixed(5)},${endPt.lon.toFixed(
      5
    )}&travelmode=walking`;

    return {
      startPt,
      endPt,
      peakPt,
      centerLat,
      centerLon,
      mapyCzUrl,
      googleMapsUrl,
    };
  }, [track]);

  // 1. Initialize Leaflet map once on client
  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!containerRef.current || mapRef.current) return;
      const leaflet = (await import('leaflet')).default;
      if (cancelled || !containerRef.current) return;

      const map = leaflet.map(containerRef.current, {
        zoomControl: false,
        attributionControl: false,
        scrollWheelZoom: false,
        tapHold: false,
      });

      const cfg = TILE_LAYERS.topo;
      const tile = leaflet.tileLayer(cfg.url, {
        maxZoom: cfg.maxZoom,
        crossOrigin: true,
      });
      tile.addTo(map);

      const overlays = leaflet.layerGroup().addTo(map);

      mapRef.current = map;
      tileLayerRef.current = tile;
      overlayGroupRef.current = overlays;
      setMapReady(true);
    }

    void initMap();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        tileLayerRef.current = null;
        overlayGroupRef.current = null;
      }
    };
  }, []);

  // 2. Switch tile layer (OpenTopoMap vs OpenStreetMap)
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    let cancelled = false;

    async function swapTiles() {
      const leaflet = (await import('leaflet')).default;
      if (cancelled || !mapRef.current) return;

      if (tileLayerRef.current) {
        mapRef.current.removeLayer(tileLayerRef.current);
      }
      const cfg = TILE_LAYERS[layerKind];
      const nextTile = leaflet.tileLayer(cfg.url, {
        maxZoom: cfg.maxZoom,
        crossOrigin: true,
      });
      nextTile.addTo(mapRef.current);
      tileLayerRef.current = nextTile;
    }

    void swapTiles();
    return () => {
      cancelled = true;
    };
  }, [layerKind, mapReady]);

  // 3. Draw GPX polyline, Start/Finish/Peak/Waypoints & live hiker position
  useEffect(() => {
    if (!mapReady || !mapRef.current || !overlayGroupRef.current || !routeMeta) return;
    let cancelled = false;

    async function drawTrack() {
      const leaflet = (await import('leaflet')).default;
      if (cancelled || !mapRef.current || !overlayGroupRef.current || !routeMeta) return;

      const group = overlayGroupRef.current;
      group.clearLayers();

      const latLngs: [number, number][] = track.points.map((p) => [p.lat, p.lon]);

      // Outer white casing so route pops sharply against green forest & topo contours
      leaflet
        .polyline(latLngs, {
          color: '#FFFFFF',
          weight: 7,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        })
        .addTo(group);

      // Primary route line
      const mainLine = leaflet
        .polyline(latLngs, {
          color: hikerPointIndex != null ? '#9CA3AF' : '#E05A2B',
          weight: 4,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        })
        .addTo(group);

      // Completed portion when live GPS is active on track
      if (hikerPointIndex != null && hikerPointIndex >= 1 && hikerPointIndex < latLngs.length) {
        leaflet
          .polyline(latLngs.slice(0, hikerPointIndex + 1), {
            color: '#FF6B35',
            weight: 4.5,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
          })
          .addTo(group);
      }

      // Helper for crisp badge markers
      const makeBadgeIcon = (label: string, bg: string, fg: string, size = 24) =>
        leaflet.divIcon({
          className: '',
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
          html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:${fg};border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.32);display:flex;align-items:center;justify-content:center;font-family:ui-monospace,monospace;font-size:11px;font-weight:700;line-height:1;">${label}</div>`,
        });

      // Start marker
      leaflet
        .marker([routeMeta.startPt.lat, routeMeta.startPt.lon], {
          icon: makeBadgeIcon('S', '#10B981', '#FFFFFF', 24),
        })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Старт</strong><br/>Высота: ${Math.round(
            routeMeta.startPt.ele
          )} м</div>`
        )
        .addTo(group);

      // Finish marker (only offset label if loop)
      leaflet
        .marker([routeMeta.endPt.lat, routeMeta.endPt.lon], {
          icon: makeBadgeIcon('F', '#141413', '#FFFFFF', 24),
        })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Финиш</strong><br/>Дистанция: ${
            track.totalKm
          } км · ${Math.round(routeMeta.endPt.ele)} м</div>`
        )
        .addTo(group);

      // Peak marker
      leaflet
        .marker([routeMeta.peakPt.lat, routeMeta.peakPt.lon], {
          icon: makeBadgeIcon('▲', '#E05A2B', '#FFFFFF', 24),
        })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Высшая точка</strong><br/>${Math.round(
            routeMeta.peakPt.ele
          )} м (${routeMeta.peakPt.cumKm.toFixed(1)} км)</div>`
        )
        .addTo(group);

      // Waypoint markers
      for (const wp of waypoints) {
        let lat = wp.lat;
        let lon = wp.lon;
        if (lat == null || lon == null) {
          let best = track.points[0];
          let bestDiff = Infinity;
          for (const p of track.points) {
            const diff = Math.abs(p.cumKm - wp.km);
            if (diff < bestDiff) {
              bestDiff = diff;
              best = p;
            }
          }
          lat = best.lat;
          lon = best.lon;
        }
        leaflet
          .circleMarker([lat, lon], {
            radius: 5.5,
            fillColor: '#FFFFFF',
            color: '#141413',
            weight: 2,
            fillOpacity: 1,
          })
          .bindPopup(
            `<div style="font-size:12px;"><strong>${escapeHtml(wp.name)}</strong><br/>${
              wp.km
            } км${wp.ele != null ? ` · ${wp.ele} м` : ''}</div>`
          )
          .addTo(group);
      }

      // Live hiker pulsing marker
      if (hikerPointIndex != null && track.points[hikerPointIndex]) {
        const hp = track.points[hikerPointIndex];
        const hikerIcon = leaflet.divIcon({
          className: '',
          iconSize: [22, 22],
          iconAnchor: [11, 11],
          html: `<div style="width:22px;height:22px;border-radius:9999px;background:rgba(255,107,53,0.32);display:flex;align-items:center;justify-content:center;"><div style="width:12px;height:12px;border-radius:9999px;background:#FF6B35;border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(0,0,0,0.4);"></div></div>`,
        });
        leaflet.marker([hp.lat, hp.lon], { icon: hikerIcon, zIndexOffset: 500 }).addTo(group);
      }

      const bounds = mainLine.getBounds();
      boundsRef.current = bounds;
      mapRef.current.fitBounds(bounds, { padding: [26, 26], maxZoom: 15 });
    }

    void drawTrack();
    return () => {
      cancelled = true;
    };
  }, [hikerPointIndex, mapReady, routeMeta, track, waypoints]);

  // 4. Invalidate Leaflet size when expanded height or section visibility toggles
  useEffect(() => {
    if (!sectionOpen) return;
    const timer = setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: true });
      if (boundsRef.current) {
        mapRef.current?.fitBounds(boundsRef.current, { padding: [26, 26], maxZoom: 15 });
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [expanded, sectionOpen]);

  if (!routeMeta) return null;

  const handleZoomIn = () => {
    haptic(10);
    mapRef.current?.zoomIn();
  };

  const handleZoomOut = () => {
    haptic(10);
    mapRef.current?.zoomOut();
  };

  const handleFitTrack = () => {
    haptic(10);
    if (boundsRef.current) {
      mapRef.current?.fitBounds(boundsRef.current, { padding: [26, 26], maxZoom: 15 });
    }
  };

  return (
    <section
      className={cn(
        'rounded-card p-5 sm:p-6',
        onTrackMode ? 'bg-[#161615] ring-1 ring-white/15' : 'bg-surface shadow-gallery'
      )}
    >
      {/* Clear Section Header with Collapse Toggle */}
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            haptic(10);
            setSectionOpen((v) => !v);
          }}
          aria-expanded={sectionOpen}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <div
            className={cn(
              'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
              onTrackMode ? 'bg-white/10 text-[#FF6B35]' : 'bg-subtle text-accent'
            )}
          >
            <MapIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              className={cn(
                'text-lg font-semibold tracking-tight sm:text-xl',
                onTrackMode ? 'text-white' : 'text-ink'
              )}
            >
              Карта маршрута
            </h2>
            <p
              className={cn(
                'mt-0.5 font-mono text-xs',
                onTrackMode ? 'text-white/60' : 'text-secondary'
              )}
            >
              {track.totalKm} км · пик {Math.round(routeMeta.peakPt.ele)} м · {TILE_LAYERS[layerKind].label}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            haptic(10);
            setSectionOpen((v) => !v);
          }}
          aria-label={sectionOpen ? 'Свернуть карту' : 'Развернуть карту'}
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors',
            onTrackMode
              ? 'bg-white/10 text-white hover:bg-white/20'
              : 'bg-subtle text-secondary hover:text-ink'
          )}
        >
          <ChevronDown
            className={cn('h-5 w-5 transition-transform duration-200', sectionOpen && 'rotate-180')}
          />
        </button>
      </div>

      <div className={cn('mt-4 space-y-3.5', !sectionOpen && 'hidden')}>
        {/* Spacious Controls Bar: Layer Switcher + Mapy.cz + Google Maps (never cramped!) */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div
            className={cn(
              'grid grid-cols-2 rounded-xl p-1 sm:inline-flex',
              onTrackMode ? 'bg-white/10' : 'bg-subtle'
            )}
          >
            {(['topo', 'osm'] as TileLayerKind[]).map((kind) => {
              const active = layerKind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => {
                    haptic(10);
                    setLayerKind(kind);
                  }}
                  className={cn(
                    'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors',
                    active
                      ? onTrackMode
                        ? 'bg-white text-[#0A0A0A]'
                        : 'bg-surface text-ink shadow-gallery'
                      : onTrackMode
                        ? 'text-white/70 hover:text-white'
                        : 'text-secondary hover:text-ink'
                  )}
                >
                  {kind === 'topo' && <Layers className="h-3.5 w-3.5" />}
                  <span>{TILE_LAYERS[kind].label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
            <a
              href={routeMeta.mapyCzUrl}
              target="_blank"
              rel="noreferrer"
              onClick={() => haptic(10)}
              className={cn(
                'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-medium transition-colors sm:rounded-pill',
                onTrackMode
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-emerald-500/12 text-emerald-700 hover:bg-emerald-600 hover:text-white dark:text-emerald-400'
              )}
            >
              <span>Mapy.cz</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <a
              href={routeMeta.googleMapsUrl}
              target="_blank"
              rel="noreferrer"
              onClick={() => haptic(10)}
              className={cn(
                'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-medium transition-colors sm:rounded-pill',
                onTrackMode
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-subtle text-ink hover:bg-ink hover:text-canvas'
              )}
            >
              <span>Google Maps</span>
              <ExternalLink className="h-3.5 w-3.5 text-accent" />
            </a>
          </div>
        </div>

        {/* Interactive Leaflet Map Container */}
        <div className="relative isolate overflow-hidden rounded-2xl ring-1 ring-black/10 dark:ring-white/10">
          <div
            ref={containerRef}
            className={cn(
              'w-full transition-[height] duration-200',
              expanded ? 'h-[460px] sm:h-[520px]' : 'h-[300px] sm:h-[360px]'
            )}
          />

          {/* Floating Dieter Rams Zoom & Fit Controls */}
          <div className="pointer-events-auto absolute right-3 top-3 z-[450] flex flex-col gap-2">
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="Приблизить карту"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface/95 text-ink shadow-md backdrop-blur transition-colors hover:bg-ink hover:text-canvas"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="Отдалить карту"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface/95 text-ink shadow-md backdrop-blur transition-colors hover:bg-ink hover:text-canvas"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleFitTrack}
              aria-label="Показать весь трек"
              title="Показать весь трек"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface/95 text-ink shadow-md backdrop-blur transition-colors hover:bg-ink hover:text-canvas"
            >
              <Crosshair className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                setExpanded((v) => !v);
              }}
              aria-label={expanded ? 'Свернуть карту' : 'Развернуть карту'}
              title={expanded ? 'Свернуть карту' : 'Развернуть карту'}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface/95 text-ink shadow-md backdrop-blur transition-colors hover:bg-ink hover:text-canvas"
            >
              {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </div>

          {/* Subtle Attribution Pill */}
          <div className="pointer-events-none absolute bottom-2 left-2 z-[450] rounded-pill bg-surface/85 px-2.5 py-0.5 font-mono text-[10px] text-secondary backdrop-blur">
            {TILE_LAYERS[layerKind].attribution}
          </div>
        </div>

        {/* Compact Legend */}
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 font-mono text-xs',
            onTrackMode ? 'text-white/65' : 'text-muted'
          )}
        >
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />S — старт
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-ink" />F — финиш
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-accent" />▲ — пик ({Math.round(routeMeta.peakPt.ele)} м)
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
