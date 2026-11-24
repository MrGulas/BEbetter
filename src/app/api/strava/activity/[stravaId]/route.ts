import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import { getFreshStravaAccessToken } from '@/lib/strava-auth';
import { parseStravaMeta, type StravaLap, type StravaMeta, type StravaSplitMetric } from '@/lib/strava-meta';
import type { WorkoutRow } from '@/lib/schema';

interface RawStravaDetailedActivity {
  id: number;
  name?: string;
  type?: string;
  sport_type?: string;
  description?: string | null;
  distance?: number;
  moving_time?: number;
  elapsed_time?: number;
  total_elevation_gain?: number;
  elev_high?: number;
  elev_low?: number;
  average_speed?: number;
  max_speed?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  kilojoules?: number;
  calories?: number;
  suffer_score?: number;
  gear_id?: string | null;
  gear?: { id?: string; name?: string } | null;
  start_date_local?: string;
  map?: { summary_polyline?: string | null; polyline?: string | null } | null;
  splits_metric?: StravaSplitMetric[];
  laps?: StravaLap[];
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ stravaId: string }> }
) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  const { stravaId: rawId } = await context.params;
  const stravaId = String(rawId || '').replace(/[^0-9]/g, '');
  if (!stravaId) {
    return NextResponse.json({ ok: false, error: 'Invalid stravaId.' }, { status: 400 });
  }

  const workout = await db
    .prepare(
      `SELECT id, strava_activity_id, strava_meta_json FROM workouts
       WHERE strava_activity_id = ? OR id = ? LIMIT 1`
    )
    .bind(stravaId, `strava_${stravaId}`)
    .first<Pick<WorkoutRow, 'id' | 'strava_activity_id' | 'strava_meta_json'>>();

  const existingMeta = parseStravaMeta(workout?.strava_meta_json);
  if (existingMeta?.detailed_loaded) {
    return NextResponse.json({ ok: true, cached: true, meta: existingMeta });
  }

  const tokenRes = await getFreshStravaAccessToken(db);
  if (!tokenRes.ok) {
    if (existingMeta) {
      return NextResponse.json({ ok: true, cached: true, meta: existingMeta });
    }
    return NextResponse.json({ ok: false, error: tokenRes.error }, { status: tokenRes.status });
  }

  try {
    const res = await fetch(`https://www.strava.com/api/v3/activities/${stravaId}`, {
      headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
    });
    if (!res.ok) {
      if (existingMeta) {
        return NextResponse.json({ ok: true, cached: true, meta: existingMeta });
      }
      const txt = await res.text().catch(() => '');
      return NextResponse.json(
        { ok: false, error: `Strava API HTTP ${res.status}: ${txt.slice(0, 140)}` },
        { status: res.status }
      );
    }

    const d = (await res.json()) as RawStravaDetailedActivity;
    const calories =
      d.calories != null && d.calories > 0
        ? Math.round(d.calories)
        : d.kilojoules != null && d.kilojoules > 0
          ? Math.round(d.kilojoules * 1.05)
          : existingMeta?.calories ?? null;

    const mergedMeta: StravaMeta = {
      ...(existingMeta || { strava_id: d.id }),
      strava_id: d.id,
      name: d.name || existingMeta?.name || null,
      sport_type: d.sport_type || d.type || existingMeta?.sport_type || null,
      polyline: d.map?.polyline || d.map?.summary_polyline || existingMeta?.polyline || null,
      distance_m: d.distance ?? existingMeta?.distance_m ?? null,
      moving_time_sec: d.moving_time ?? existingMeta?.moving_time_sec ?? null,
      elapsed_time_sec: d.elapsed_time ?? existingMeta?.elapsed_time_sec ?? null,
      elevation_gain: d.total_elevation_gain ?? existingMeta?.elevation_gain ?? null,
      elev_high: d.elev_high ?? existingMeta?.elev_high ?? null,
      elev_low: d.elev_low ?? existingMeta?.elev_low ?? null,
      average_speed: d.average_speed ?? existingMeta?.average_speed ?? null,
      max_speed: d.max_speed ?? existingMeta?.max_speed ?? null,
      average_heartrate: d.average_heartrate ?? existingMeta?.average_heartrate ?? null,
      max_heartrate: d.max_heartrate ?? existingMeta?.max_heartrate ?? null,
      average_cadence: d.average_cadence ?? existingMeta?.average_cadence ?? null,
      kilojoules: d.kilojoules ?? existingMeta?.kilojoules ?? null,
      calories,
      suffer_score: d.suffer_score ?? existingMeta?.suffer_score ?? null,
      gear_id: d.gear_id || d.gear?.id || existingMeta?.gear_id || null,
      gear_name: d.gear?.name || existingMeta?.gear_name || null,
      start_date_local: d.start_date_local || existingMeta?.start_date_local || null,
      description: d.description?.trim() || existingMeta?.description || null,
      splits_metric: Array.isArray(d.splits_metric)
        ? d.splits_metric.map((s) => ({
            split: s.split,
            distance: s.distance,
            elapsed_time: s.elapsed_time,
            moving_time: s.moving_time,
            elevation_difference: s.elevation_difference ?? null,
            average_speed: s.average_speed ?? null,
            average_heartrate: s.average_heartrate ?? null,
          }))
        : [],
      laps: Array.isArray(d.laps)
        ? d.laps.map((l) => ({
            lap_index: l.lap_index,
            name: l.name,
            distance: l.distance,
            moving_time: l.moving_time,
            average_speed: l.average_speed ?? null,
            average_heartrate: l.average_heartrate ?? null,
            total_elevation_gain: l.total_elevation_gain ?? null,
          }))
        : [],
      detailed_loaded: true,
    };

    if (workout?.id) {
      await db
        .prepare(`UPDATE workouts SET strava_meta_json = ? WHERE id = ?`)
        .bind(JSON.stringify(mergedMeta), workout.id)
        .run();
    }

    return NextResponse.json({ ok: true, cached: false, meta: mergedMeta });
  } catch (err) {
    if (existingMeta) {
      return NextResponse.json({ ok: true, cached: true, meta: existingMeta });
    }
    return NextResponse.json({ ok: false, error: String(err) }, { status: 502 });
  }
}
