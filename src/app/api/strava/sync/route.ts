import { NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import { OWNER_USER_ID, type GearRow, type WorkoutRow } from '@/lib/schema';
import { buildUpsertStatement, scheduleGoogleSheetsMirror } from '@/lib/sheets-bridge';
import { getFreshStravaAccessToken } from '@/lib/strava-auth';
import type { StravaMeta } from '@/lib/strava-meta';

interface StravaActivity {
  id: number;
  name?: string;
  type?: string;
  sport_type?: string;
  start_date_local?: string;
  start_date?: string;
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
  map?: { summary_polyline?: string | null } | null;
}

interface StravaGearDetail {
  id: string;
  name?: string;
  brand_name?: string;
  model_name?: string;
  distance?: number;
  retired?: boolean;
  primary?: boolean;
}

function translateStravaType(raw?: string | null): string {
  const s = (raw || '').trim();
  switch (s) {
    case 'Run':
    case 'TrailRun':
    case 'VirtualRun':
      return 'Бег';
    case 'Ride':
    case 'VirtualRide':
    case 'GravelRide':
    case 'MountainBikeRide':
    case 'EBikeRide':
      return 'Велоспорт';
    case 'Hike':
    case 'Walk':
      return 'Поход / Хайкинг';
    case 'RockClimbing':
      return 'Скалолазание';
    case 'WeightTraining':
    case 'Workout':
    case 'Crossfit':
      return 'Силовая';
    case 'Swim':
      return 'Плавание';
    case 'Yoga':
      return 'Йога';
    default:
      return s || 'Тренировка';
  }
}

function normalizeSportFamily(raw?: string | null): string {
  const s = (raw || '').toLowerCase().replace(/[^a-zа-яё]/g, '');
  if (/trail|трейл|run|бег/.test(s)) return 'run';
  if (/ride|bike|cycl|вел/.test(s)) return 'ride';
  if (/hike|walk|поход|пеш|хайк/.test(s)) return 'hike';
  if (/climb|скал|боулдер/.test(s)) return 'climb';
  if (/weight|strength|сил/.test(s)) return 'strength';
  return s || 'workout';
}

function formatPaceOrSpeed(sportType: string, distanceM: number, movingTimeSec: number): string | null {
  if (!distanceM || distanceM <= 0 || !movingTimeSec || movingTimeSec <= 0) return null;
  const distKm = distanceM / 1000;
  const family = normalizeSportFamily(sportType);

  if (family === 'ride') {
    const kmh = distKm / (movingTimeSec / 3600);
    return `${kmh.toFixed(1)} км/ч`;
  }

  const secPerKm = movingTimeSec / distKm;
  if (!Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return null;
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${String(secs).padStart(2, '0')} /км`;
}

function formatPlanDetailsLine(act: StravaActivity): string {
  const name = (act.name || translateStravaType(act.sport_type || act.type)).trim();
  const distKm = ((Number(act.distance) || 0) / 1000).toFixed(2);
  const movingMin = Math.max(
    1,
    Math.round((Number(act.moving_time) || Number(act.elapsed_time) || 0) / 60)
  );
  const parts: string[] = [name];
  if (Number(act.distance) > 0) parts.push(`${distKm} км`);
  parts.push(`${movingMin} мин`);
  if (Number(act.total_elevation_gain) > 0) {
    parts.push(`+${Math.round(Number(act.total_elevation_gain))} м`);
  }
  if (act.average_heartrate != null && Number(act.average_heartrate) > 0) {
    parts.push(`❤️ ${Math.round(Number(act.average_heartrate))} уд/мин`);
  }
  return parts.join(' • ');
}

function buildStravaMetaFromSummary(act: StravaActivity): StravaMeta {
  const calories =
    act.calories != null && act.calories > 0
      ? Math.round(act.calories)
      : act.kilojoules != null && act.kilojoules > 0
        ? Math.round(act.kilojoules * 1.05)
        : null;

  return {
    strava_id: act.id,
    name: act.name || null,
    sport_type: act.sport_type || act.type || null,
    polyline: act.map?.summary_polyline || null,
    distance_m: act.distance ?? null,
    moving_time_sec: act.moving_time ?? null,
    elapsed_time_sec: act.elapsed_time ?? null,
    elevation_gain: act.total_elevation_gain ?? null,
    elev_high: act.elev_high ?? null,
    elev_low: act.elev_low ?? null,
    average_speed: act.average_speed ?? null,
    max_speed: act.max_speed ?? null,
    average_heartrate: act.average_heartrate ?? null,
    max_heartrate: act.max_heartrate ?? null,
    average_cadence: act.average_cadence ?? null,
    kilojoules: act.kilojoules ?? null,
    calories,
    suffer_score: act.suffer_score ?? null,
    gear_id: act.gear_id || null,
    start_date_local: act.start_date_local || act.start_date || null,
  };
}

export async function POST() {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 database unavailable.' }, { status: 503 });
  }

  const tokenRes = await getFreshStravaAccessToken(db);
  if (!tokenRes.ok) {
    return NextResponse.json({ ok: false, error: tokenRes.error }, { status: tokenRes.status });
  }
  const accessToken = tokenRes.accessToken;

  // Fetch latest 30 activities
  let activities: StravaActivity[] = [];
  try {
    const actRes = await fetch(
      'https://www.strava.com/api/v3/athlete/activities?per_page=30&page=1',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!actRes.ok) {
      const txt = await actRes.text().catch(() => '');
      return NextResponse.json(
        { ok: false, error: `Strava API HTTP ${actRes.status}: ${txt.slice(0, 140)}` },
        { status: actRes.status }
      );
    }
    activities = (await actRes.json()) as StravaActivity[];
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: `Ошибка сети Strava API: ${String(err)}` },
      { status: 502 }
    );
  }

  const existingWorkoutsRes = await db
    .prepare('SELECT * FROM workouts WHERE user_id = ?')
    .bind(OWNER_USER_ID)
    .all<WorkoutRow>();
  const existingWorkouts = existingWorkoutsRes.results ?? [];

  const existingById = new Map(existingWorkouts.map((w) => [w.id, w]));
  const existingByStravaId = new Map(
    existingWorkouts
      .filter((w) => w.strava_activity_id)
      .map((w) => [String(w.strava_activity_id), w])
  );

  let imported = 0;
  let merged = 0;
  let skipped = 0;
  let enriched = 0;
  const gearIdsToSync = new Set<string>();

  for (const act of activities) {
    if (act.gear_id) {
      gearIdsToSync.add(String(act.gear_id).trim());
    }

    const stravaId = String(act.id);
    const canonicalId = `strava_${stravaId}`;
    const metaObj = buildStravaMetaFromSummary(act);
    const metaJson = JSON.stringify(metaObj);

    const existingRow = existingById.get(canonicalId) || existingByStravaId.get(stravaId);
    if (existingRow) {
      // Backfill strava_meta_json on previously synced workouts that lack it
      if (!existingRow.strava_meta_json) {
        await db
          .prepare(`UPDATE workouts SET strava_meta_json = ? WHERE id = ?`)
          .bind(metaJson, existingRow.id)
          .run();
        enriched++;
      } else {
        skipped++;
      }
      continue;
    }

    const rawSportType = act.sport_type || act.type || 'Run';
    const ruType = translateStravaType(rawSportType);
    const date = (act.start_date_local || act.start_date || new Date().toISOString()).slice(0, 10);
    const distanceM = Number(act.distance) || 0;
    const distanceKm = Math.round((distanceM / 1000) * 100) / 100;
    const movingSec = Number(act.moving_time) || Number(act.elapsed_time) || 0;
    const durationMin = movingSec > 0 ? Math.max(1, Math.round(movingSec / 60)) : null;
    const elevationM =
      act.total_elevation_gain != null ? Math.round(Number(act.total_elevation_gain)) : null;
    const avgHr =
      act.average_heartrate != null ? Math.round(Number(act.average_heartrate)) : null;
    const paceLabel = formatPaceOrSpeed(rawSportType, distanceM, movingSec);
    const planDetails = formatPlanDetailsLine(act);
    const family = normalizeSportFamily(rawSportType);

    const matchingPlan = existingWorkouts.find(
      (w) =>
        w.date === date &&
        w.status === 'planned' &&
        !w.strava_activity_id &&
        normalizeSportFamily(w.type) === family
    );

    const record: Record<string, unknown> = matchingPlan
      ? {
          ...matchingPlan,
          type: ruType,
          plan_details: planDetails,
          status: 'done',
          strava_activity_id: stravaId,
          distance_km: distanceKm > 0 ? distanceKm : null,
          duration_min: durationMin,
          elevation_m: elevationM,
          avg_hr: avgHr,
          pace_label: paceLabel,
          strava_meta_json: metaJson,
          feeling_notes: matchingPlan.feeling_notes || null,
        }
      : {
          id: canonicalId,
          date,
          type: ruType,
          plan_details: planDetails,
          status: 'done',
          strava_activity_id: stravaId,
          distance_km: distanceKm > 0 ? distanceKm : null,
          duration_min: durationMin,
          elevation_m: elevationM,
          avg_hr: avgHr,
          pace_label: paceLabel,
          strava_meta_json: metaJson,
        };

    const { statement, record: sanitized, pkValue } = buildUpsertStatement(db, 'workouts', record);
    await statement.run();
    // Mirror clean workout fields to Google Sheets (without bloating Sheets with raw polyline JSON)
    const sheetData = { ...sanitized };
    delete sheetData.strava_meta_json;
    scheduleGoogleSheetsMirror({
      action: 'upsert',
      table: 'workouts',
      id: pkValue,
      data: sheetData,
    });

    if (matchingPlan) {
      matchingPlan.strava_activity_id = stravaId;
      matchingPlan.status = 'done';
      merged++;
    } else {
      imported++;
    }
  }

  // Sync Strava gear mileage (GET /api/v3/gear/{gear_id})
  const syncedGear: Array<{ name: string; currentKm: number }> = [];
  if (gearIdsToSync.size > 0) {
    const existingGearRes = await db
      .prepare('SELECT * FROM gear WHERE user_id = ?')
      .bind(OWNER_USER_ID)
      .all<GearRow>();
    const existingGear = existingGearRes.results ?? [];

    for (const gearId of gearIdsToSync) {
      try {
        const gRes = await fetch(
          `https://www.strava.com/api/v3/gear/${encodeURIComponent(gearId)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!gRes.ok) continue;
        const g = (await gRes.json()) as StravaGearDetail;
        const gearName = (
          g.name ||
          [g.brand_name, g.model_name].filter(Boolean).join(' ') ||
          `Strava Gear ${gearId}`
        ).trim();
        const currentKm = Math.round((Number(g.distance) || 0) / 1000);
        const canonicalGearId = `strava_gear_${gearId}`;
        const isBike = gearId.toLowerCase().startsWith('b');

        const existing = existingGear.find(
          (item) =>
            item.id === canonicalGearId ||
            item.name.trim().toLowerCase() === gearName.toLowerCase()
        );

        const gearPayload: Record<string, unknown> = existing
          ? {
              ...existing,
              current_km: currentKm,
              status: g.retired ? 'retired' : existing.status || 'active',
            }
          : {
              id: canonicalGearId,
              name: gearName,
              category: isBike ? 'Велосипед' : 'Обувь',
              weight_grams: null,
              purchase_date: null,
              max_lifespan_km: isBike ? 10000 : 700,
              current_km: currentKm,
              status: g.retired ? 'retired' : 'active',
            };

        const { statement, record: sanitizedGear, pkValue } = buildUpsertStatement(
          db,
          'gear',
          gearPayload
        );
        await statement.run();
        scheduleGoogleSheetsMirror({
          action: 'upsert',
          table: 'gear',
          id: pkValue,
          data: sanitizedGear,
        });
        syncedGear.push({ name: gearName, currentKm });
      } catch {
        // Ignore single gear failure
      }
    }
  }

  // Fetch athlete profile to pull athlete.weight (if today's weight is not manually set)
  let athleteWeightKg: number | null = null;
  try {
    const athRes = await fetch('https://www.strava.com/api/v3/athlete', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (athRes.ok) {
      const ath = (await athRes.json()) as { weight?: number | null };
      if (ath.weight != null && Number.isFinite(Number(ath.weight)) && Number(ath.weight) > 20) {
        athleteWeightKg = Math.round(Number(ath.weight) * 10) / 10;
        const todayIso = new Date().toISOString().slice(0, 10);
        const existingToday = await db
          .prepare(`SELECT * FROM polar_health WHERE user_id = ? AND date = ? LIMIT 1`)
          .bind(OWNER_USER_ID, todayIso)
          .first<Record<string, unknown>>();
        const existingWeight =
          existingToday?.weight_kg != null ? Number(existingToday.weight_kg) : null;
        if (!existingWeight || existingWeight <= 0) {
          const payload: Record<string, unknown> = {
            ...(existingToday ?? {}),
            date: todayIso,
            weight_kg: athleteWeightKg,
          };
          const { statement } = buildUpsertStatement(db, 'polar_health', payload);
          await statement.run();
        }
      }
    }
  } catch {
    // Non-fatal
  }

  const lastSyncedAt = new Date().toISOString();
  try {
    await db
      .prepare(`UPDATE integrations SET last_synced_at = ?, updated_at = ? WHERE provider = 'strava'`)
      .bind(lastSyncedAt, lastSyncedAt)
      .run();
  } catch {
    // Non-fatal
  }

  return NextResponse.json({
    ok: true,
    imported,
    merged,
    enriched,
    skipped,
    syncedGear,
    athleteWeightKg,
    lastSyncedAt,
  });
}
