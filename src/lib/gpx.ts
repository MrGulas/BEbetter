export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number;
  cumKm: number;
}

export interface ParsedGpxTrack {
  name: string;
  points: TrackPoint[];
  totalKm: number;
  elevGainM: number;
  elevLossM: number;
  minEle: number;
  maxEle: number;
  extractedWaypoints?: Array<{
    name: string;
    lat: number;
    lon: number;
    ele?: number;
  }>;
}

const EARTH_RADIUS_KM = 6371.0088;

/**
 * Great-circle distance in kilometers using the Haversine formula.
 */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Parses a GPX XML string in the browser, computes cumulative distance and elevation
 * stats, and downsamples smoothly to <= 320 points for fast SVG & D1/IndexedDB storage.
 */
export function parseGpxXml(xmlText: string, fallbackName = 'Маршрут'): ParsedGpxTrack {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const nameEl = doc.querySelector('trk > name, rte > name, metadata > name');
  const name = nameEl?.textContent?.trim() || fallbackName;

  let rawNodes = Array.from(doc.querySelectorAll('trkpt'));
  if (rawNodes.length === 0) {
    rawNodes = Array.from(doc.querySelectorAll('rtept'));
  }

  if (rawNodes.length < 2) {
    throw new Error('GPX файл не содержит точек маршрута (<trkpt> или <rtept>).');
  }

  const fullPoints: TrackPoint[] = [];
  let cumKm = 0;
  let elevGainM = 0;
  let elevLossM = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;

  // Elevation smoothing noise threshold (meters) to avoid GPS jitter inflation
  const ELE_THRESHOLD = 2.0;
  let lastAcceptedEle: number | null = null;

  for (let i = 0; i < rawNodes.length; i++) {
    const node = rawNodes[i];
    const lat = Number(node.getAttribute('lat'));
    const lon = Number(node.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const eleText = node.querySelector('ele')?.textContent;
    const ele = eleText != null && Number.isFinite(Number(eleText)) ? Number(eleText) : 0;

    if (fullPoints.length > 0) {
      const prev = fullPoints[fullPoints.length - 1];
      cumKm += haversineKm(prev.lat, prev.lon, lat, lon);
    }

    if (lastAcceptedEle === null) {
      lastAcceptedEle = ele;
    } else {
      const diff = ele - lastAcceptedEle;
      if (Math.abs(diff) >= ELE_THRESHOLD) {
        if (diff > 0) elevGainM += diff;
        else elevLossM += Math.abs(diff);
        lastAcceptedEle = ele;
      }
    }

    if (ele < minEle) minEle = ele;
    if (ele > maxEle) maxEle = ele;

    fullPoints.push({
      lat: +lat.toFixed(6),
      lon: +lon.toFixed(6),
      ele: +ele.toFixed(1),
      cumKm: +cumKm.toFixed(3),
    });
  }

  if (fullPoints.length < 2) {
    throw new Error('Недостаточно корректных координат в GPX файле.');
  }

  // Downsample to <= 320 points while keeping first, last, minEle, and maxEle
  const maxPoints = 320;
  let points = fullPoints;
  if (fullPoints.length > maxPoints) {
    const step = (fullPoints.length - 1) / (maxPoints - 1);
    const sampled: TrackPoint[] = [];
    for (let i = 0; i < maxPoints; i++) {
      const idx = Math.min(fullPoints.length - 1, Math.round(i * step));
      sampled.push(fullPoints[idx]);
    }
    points = sampled;
  }

  // Extract <wpt> waypoints if present
  const wptNodes = Array.from(doc.querySelectorAll('wpt'));
  const extractedWaypoints = wptNodes
    .map((w) => {
      const lat = Number(w.getAttribute('lat'));
      const lon = Number(w.getAttribute('lon'));
      const wName = w.querySelector('name')?.textContent?.trim();
      const eleText = w.querySelector('ele')?.textContent;
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !wName) return null;
      return {
        name: wName,
        lat: +lat.toFixed(6),
        lon: +lon.toFixed(6),
        ele: eleText != null && Number.isFinite(Number(eleText)) ? Math.round(Number(eleText)) : undefined,
      };
    })
    .filter((w): w is NonNullable<typeof w> => w !== null);

  return {
    name,
    points,
    totalKm: +cumKm.toFixed(2),
    elevGainM: Math.round(elevGainM),
    elevLossM: Math.round(elevLossM),
    minEle: Number.isFinite(minEle) ? Math.round(minEle) : 0,
    maxEle: Number.isFinite(maxEle) ? Math.round(maxEle) : 0,
    extractedWaypoints,
  };
}

/**
 * Safely parses stored gpx_data (either serialized ParsedGpxTrack JSON or raw GPX XML).
 */
export function deserializeGpxData(raw?: string | null): ParsedGpxTrack | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as ParsedGpxTrack;
      if (Array.isArray(obj.points) && obj.points.length >= 2) {
        return obj;
      }
    } catch {
      return null;
    }
  }
  if (trimmed.startsWith('<') && typeof DOMParser !== 'undefined') {
    try {
      return parseGpxXml(trimmed);
    } catch {
      return null;
    }
  }
  return null;
}

export interface LiveTrackProgress {
  closestIndex: number;
  offTrackMeters: number;
  doneKm: number;
  doneGainM: number;
  remainingKm: number;
  remainingGainM: number;
  remainingLossM: number;
  naismithMinutes: number;
  etaDate: Date;
  progressPct: number;
}

/**
 * Finds the nearest track point using Haversine and calculates completed/remaining
 * distance, elevation gain/loss, and Naismith's Rule ETA.
 *
 * Naismith's Rule: 5 km/h horizontal (12 min/km) + 10 min per 100 m ascent.
 */
export function computeLiveTrackProgress(
  track: ParsedGpxTrack,
  userLat: number,
  userLon: number,
  now = new Date()
): LiveTrackProgress {
  let closestIndex = 0;
  let minDistKm = Infinity;

  for (let i = 0; i < track.points.length; i++) {
    const pt = track.points[i];
    const d = haversineKm(userLat, userLon, pt.lat, pt.lon);
    if (d < minDistKm) {
      minDistKm = d;
      closestIndex = i;
    }
  }

  let doneGainM = 0;
  let remainingGainM = 0;
  let remainingLossM = 0;

  for (let i = 1; i < track.points.length; i++) {
    const diff = track.points[i].ele - track.points[i - 1].ele;
    if (i <= closestIndex) {
      if (diff > 0) doneGainM += diff;
    } else {
      if (diff > 0) remainingGainM += diff;
      else remainingLossM += Math.abs(diff);
    }
  }

  const doneKm = track.points[closestIndex]?.cumKm ?? 0;
  const remainingKm = Math.max(0, track.totalKm - doneKm);

  // Naismith's rule: 12 min per km + 1 min per 10 m of ascent
  const naismithMinutes = Math.round(remainingKm * 12 + remainingGainM / 10);
  const etaDate = new Date(now.getTime() + naismithMinutes * 60_000);
  const progressPct =
    track.totalKm > 0 ? Math.min(100, Math.max(0, (doneKm / track.totalKm) * 100)) : 0;

  return {
    closestIndex,
    offTrackMeters: Math.round(minDistKm * 1000),
    doneKm: +doneKm.toFixed(2),
    doneGainM: Math.round(doneGainM),
    remainingKm: +remainingKm.toFixed(2),
    remainingGainM: Math.round(remainingGainM),
    remainingLossM: Math.round(remainingLossM),
    naismithMinutes,
    etaDate,
    progressPct,
  };
}

/**
 * Projects a GPS coordinate onto its closest cumulative km along a track.
 */
export function findKmOnTrack(track: ParsedGpxTrack, lat: number, lon: number): number {
  let bestKm = 0;
  let bestDist = Infinity;
  for (const pt of track.points) {
    const d = haversineKm(lat, lon, pt.lat, pt.lon);
    if (d < bestDist) {
      bestDist = d;
      bestKm = pt.cumKm;
    }
  }
  return +bestKm.toFixed(2);
}
