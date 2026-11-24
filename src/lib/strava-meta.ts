export interface StravaSplitMetric {
  split: number;
  distance: number; // meters
  elapsed_time: number; // sec
  moving_time: number; // sec
  elevation_difference?: number | null; // meters
  average_speed?: number | null; // m/s
  average_heartrate?: number | null;
}

export interface StravaLap {
  lap_index: number;
  name?: string;
  distance: number;
  moving_time: number;
  average_speed?: number | null;
  average_heartrate?: number | null;
  total_elevation_gain?: number | null;
}

export interface StravaMeta {
  strava_id: number;
  name?: string | null;
  sport_type?: string | null;
  polyline?: string | null;
  distance_m?: number | null;
  moving_time_sec?: number | null;
  elapsed_time_sec?: number | null;
  elevation_gain?: number | null;
  elev_high?: number | null;
  elev_low?: number | null;
  average_speed?: number | null;
  max_speed?: number | null;
  average_heartrate?: number | null;
  max_heartrate?: number | null;
  average_cadence?: number | null;
  kilojoules?: number | null;
  calories?: number | null;
  suffer_score?: number | null;
  gear_id?: string | null;
  gear_name?: string | null;
  start_date_local?: string | null;
  description?: string | null;
  splits_metric?: StravaSplitMetric[];
  laps?: StravaLap[];
  detailed_loaded?: boolean;
}

export function parseStravaMeta(raw?: string | null): StravaMeta | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as StravaMeta;
    if (parsed && typeof parsed === 'object') return parsed;
    return null;
  } catch {
    return null;
  }
}

/**
 * Decodes a Google Encoded Polyline string into [lat, lng] coordinate pairs.
 */
export function decodePolyline(encoded: string): Array<[number, number]> {
  if (!encoded) return [];
  const points: Array<[number, number]> = [];
  let index = 0;
  const len = encoded.length;
  let lat = 0;
  let lng = 0;

  while (index < len) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < len);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < len);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

export function formatDurationHMS(sec?: number | null): string {
  if (!sec || sec <= 0) return '—';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}ч ${String(m).padStart(2, '0')}м ${String(s).padStart(2, '0')}с`;
  }
  return `${m}м ${String(s).padStart(2, '0')}с`;
}

export function isCyclingType(sportType?: string | null): boolean {
  const s = (sportType || '').toLowerCase();
  return /ride|bike|cycl|вел/.test(s);
}

export function isRunningType(sportType?: string | null): boolean {
  const s = (sportType || '').toLowerCase();
  return /run|trail|бег|трейл/.test(s);
}

export function formatSpeedOrPace(speedMs?: number | null, sportType?: string | null): string {
  if (!speedMs || speedMs <= 0) return '—';
  if (isCyclingType(sportType)) {
    return `${(speedMs * 3.6).toFixed(1)} км/ч`;
  }
  const secPerKm = 1000 / speedMs;
  if (!Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '—';
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${String(secs).padStart(2, '0')} /км`;
}
