'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import type L from 'leaflet';
import { Layers } from 'lucide-react';
import { decodePolyline } from '@/lib/strava-meta';
import { haptic } from '@/lib/haptics';
import { cn } from '@/lib/utils';

type MapTileMode = 'dark' | 'topo' | 'osm';

const TILE_CONFIGS: Record<
  MapTileMode,
  { label: string; url: string; maxZoom: number; subdomains?: string }
> = {
  dark: {
    label: 'Тёмная',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    maxZoom: 19,
    subdomains: 'abcd',
  },
  topo: {
    label: 'Топо',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    maxZoom: 17,
    subdomains: 'abc',
  },
  osm: {
    label: 'Схема',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    subdomains: 'abc',
  },
};

interface WorkoutRouteMapProps {
  polyline: string;
  className?: string;
}

export function WorkoutRouteMap({ polyline, className = 'h-60 w-full' }: WorkoutRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const leafletRef = useRef<typeof L | null>(null);

  const [tileMode, setTileMode] = useState<MapTileMode>('dark');
  const coords = useMemo(() => decodePolyline(polyline), [polyline]);

  useEffect(() => {
    if (!containerRef.current || coords.length < 2) return;
    let cancelled = false;

    void import('leaflet').then((leafletModule) => {
      if (cancelled || !containerRef.current) return;
      const Leaflet = leafletModule.default ?? leafletModule;
      leafletRef.current = Leaflet;

      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }

      const map = Leaflet.map(containerRef.current, {
        zoomControl: false,
        attributionControl: false,
        scrollWheelZoom: false,
      });
      Leaflet.control.zoom({ position: 'bottomright' }).addTo(map);
      mapRef.current = map;

      const cfg = TILE_CONFIGS[tileMode];
      tileLayerRef.current = Leaflet.tileLayer(cfg.url, {
        maxZoom: cfg.maxZoom,
        ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
      }).addTo(map);

      // Soft outer glow + crisp #F97316 orange route line
      Leaflet.polyline(coords, {
        color: '#F97316',
        weight: 7,
        opacity: 0.28,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(map);

      const routeLine = Leaflet.polyline(coords, {
        color: '#F97316',
        weight: 3.5,
        opacity: 0.98,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(map);

      const startPt = coords[0];
      const endPt = coords[coords.length - 1];

      Leaflet.circleMarker(startPt, {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#10B981',
        fillOpacity: 1,
      })
        .bindTooltip('Старт', { direction: 'top' })
        .addTo(map);

      Leaflet.circleMarker(endPt, {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#F97316',
        fillOpacity: 1,
      })
        .bindTooltip('Финиш', { direction: 'top' })
        .addTo(map);

      const bounds = routeLine.getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [24, 24] });
      }
    });

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        tileLayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coords]);

  // Swap tile layer smoothly without recreating the map or resetting zoom
  useEffect(() => {
    const map = mapRef.current;
    const Leaflet = leafletRef.current;
    if (!map || !Leaflet) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = TILE_CONFIGS[tileMode];
    tileLayerRef.current = Leaflet.tileLayer(cfg.url, {
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [tileMode]);

  if (coords.length < 2) return null;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B0B0D]">
      <div ref={containerRef} className={className} />

      {/* Layer Switcher: Dark Matter / OpenTopoMap / OSM */}
      <div className="absolute right-2.5 top-2.5 z-[400] inline-flex items-center gap-0.5 rounded-xl border border-white/15 bg-black/75 p-0.5 font-mono text-[10px] backdrop-blur-md">
        <Layers className="mx-1.5 h-3 w-3 text-white/55" />
        {(['dark', 'topo', 'osm'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => {
              haptic(6);
              setTileMode(mode);
            }}
            className={cn(
              'rounded-lg px-2 py-1 font-medium transition-colors',
              tileMode === mode
                ? 'bg-orange-500 text-white'
                : 'text-white/70 hover:text-white'
            )}
          >
            {TILE_CONFIGS[mode].label}
          </button>
        ))}
      </div>

      {/* Start / Finish Legend */}
      <div className="pointer-events-none absolute bottom-2 left-2.5 z-[400] flex items-center gap-2 rounded-lg bg-black/65 px-2 py-1 font-mono text-[10px] text-white/80 backdrop-blur-md">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Старт
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-orange-500" />
          Финиш
        </span>
      </div>
    </div>
  );
}
