import { NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import { OWNER_USER_ID, type PolarHealthRow } from '@/lib/schema';
import { buildUpsertStatement, scheduleGoogleSheetsMirror } from '@/lib/sheets-bridge';

interface OAuthTokenRow {
  provider: string;
  access_token: string;
  external_user_id: string | null;
}

interface PolarSleepNight {
  date?: string;
  sleep_score?: number | null;
  light_sleep?: number | null; // seconds
  deep_sleep?: number | null; // seconds
  rem_sleep?: number | null; // seconds
  total_interruption_duration?: number | null;
}

interface PolarRechargeNight {
  date?: string;
  heart_rate_avg?: number | null;
  heart_rate_variability_avg?: number | null;
  nightly_recharge_status?: number | null;
}

interface PolarUserProfile {
  'polar-user-id'?: number;
  weight?: number | null;
  height?: number | null;
  'vo2-max'?: number | null;
  'resting-heart-rate'?: number | null;
  'maximum-heart-rate'?: number | null;
  'extra-info'?: Array<{ index?: number; name?: string; value?: string }>;
}

interface PolarExercise {
  running_index?: number | null;
  start_time?: string;
}

const RECHARGE_LABELS_RU: Record<number, string> = {
  1: 'Очень низко',
  2: 'Низко',
  3: 'Снижено',
  4: 'Норма',
  5: 'Хорошо',
  6: 'Отлично',
};

function todayPragueISO(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Prague',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  return new Date().toISOString().slice(0, 10);
}

export async function POST() {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 database unavailable.' }, { status: 503 });
  }

  let tokenRow: OAuthTokenRow | null = null;
  try {
    tokenRow = await db
      .prepare(
        `SELECT provider, access_token, external_user_id FROM oauth_tokens WHERE provider = 'polar' LIMIT 1`
      )
      .first<OAuthTokenRow>();
  } catch {
    tokenRow = null;
  }

  if (!tokenRow?.access_token) {
    return NextResponse.json(
      { ok: false, error: 'Polar ещё не подключён. Нажмите «Подключить Polar».' },
      { status: 400 }
    );
  }

  const headers = {
    Authorization: `Bearer ${tokenRow.access_token}`,
    Accept: 'application/json',
  };

  try {
    const profilePromise = tokenRow.external_user_id
      ? fetch(
          `https://www.polaraccesslink.com/v3/users/${encodeURIComponent(tokenRow.external_user_id)}`,
          { headers }
        ).catch(() => null)
      : Promise.resolve(null);

    const exercisesPromise = fetch('https://www.polaraccesslink.com/v3/exercises', {
      headers,
    }).catch(() => null);

    const [sleepRes, rechargeRes, profileRes, exercisesRes] = await Promise.all([
      fetch('https://www.polaraccesslink.com/v3/users/sleep', { headers }),
      fetch('https://www.polaraccesslink.com/v3/users/nightly-recharge', { headers }),
      profilePromise,
      exercisesPromise,
    ]);

    if (sleepRes.status === 401 || rechargeRes.status === 401) {
      return NextResponse.json(
        { ok: false, error: 'Токен Polar истёк — переподключите Polar через кнопку «Подключить Polar».' },
        { status: 401 }
      );
    }

    const sleepData =
      sleepRes.ok && sleepRes.status !== 204
        ? ((await sleepRes.json()) as { nights?: PolarSleepNight[] })
        : { nights: [] };
    const rechargeData =
      rechargeRes.ok && rechargeRes.status !== 204
        ? ((await rechargeRes.json()) as { recharges?: PolarRechargeNight[] })
        : { recharges: [] };

    let profileVo2Max: number | null = null;
    let profileWeightKg: number | null = null;
    let profileRestingHr: number | null = null;

    if (profileRes && profileRes.ok && profileRes.status !== 204) {
      try {
        const prof = (await profileRes.json()) as PolarUserProfile;
        if (typeof prof['vo2-max'] === 'number' && prof['vo2-max'] > 0) {
          profileVo2Max = Math.round(prof['vo2-max']);
        }
        if (typeof prof.weight === 'number' && prof.weight > 0) {
          profileWeightKg = Math.round(prof.weight * 10) / 10;
        }
        if (typeof prof['resting-heart-rate'] === 'number' && prof['resting-heart-rate'] > 0) {
          profileRestingHr = Math.round(prof['resting-heart-rate']);
        }
        for (const extra of prof['extra-info'] ?? []) {
          const nm = String(extra.name || '').toLowerCase();
          const num = Number(extra.value);
          if (!Number.isFinite(num) || num <= 0) continue;
          if (!profileVo2Max && /vo2/.test(nm)) profileVo2Max = Math.round(num);
          if (!profileWeightKg && /weight/.test(nm)) profileWeightKg = Math.round(num * 10) / 10;
          if (!profileRestingHr && /resting/.test(nm)) profileRestingHr = Math.round(num);
        }
      } catch {
        // Non-fatal
      }
    }

    // Fallback: check /v3/exercises for latest running_index (Polar Running Index ~ VO2 Max)
    if (!profileVo2Max && exercisesRes && exercisesRes.ok && exercisesRes.status !== 204) {
      try {
        const exList = (await exercisesRes.json()) as PolarExercise[];
        if (Array.isArray(exList)) {
          const withRi = exList
            .filter((e) => typeof e.running_index === 'number' && e.running_index > 0)
            .sort((a, b) => String(b.start_time || '').localeCompare(String(a.start_time || '')));
          if (withRi[0]?.running_index) {
            profileVo2Max = Math.round(withRi[0].running_index);
          }
        }
      } catch {
        // Non-fatal
      }
    }

    const byDate = new Map<
      string,
      {
        sleep_score?: number | null;
        sleep_hours?: number | null;
        hrv?: number | null;
        resting_hr?: number | null;
        recharge_status?: string | null;
      }
    >();

    for (const n of sleepData.nights ?? []) {
      const date = String(n.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const cur = byDate.get(date) ?? {};
      if (typeof n.sleep_score === 'number' && n.sleep_score > 0) {
        cur.sleep_score = Math.round(n.sleep_score);
      }
      const totalSec =
        (Number(n.light_sleep) || 0) +
        (Number(n.deep_sleep) || 0) +
        (Number(n.rem_sleep) || 0);
      if (totalSec > 600) {
        cur.sleep_hours = Math.round((totalSec / 3600) * 100) / 100;
      }
      byDate.set(date, cur);
    }

    for (const r of rechargeData.recharges ?? []) {
      const date = String(r.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const cur = byDate.get(date) ?? {};
      if (typeof r.heart_rate_variability_avg === 'number' && r.heart_rate_variability_avg > 0) {
        cur.hrv = Math.round(r.heart_rate_variability_avg);
      }
      if (typeof r.heart_rate_avg === 'number' && r.heart_rate_avg > 0) {
        cur.resting_hr = Math.round(r.heart_rate_avg);
      }
      if (
        typeof r.nightly_recharge_status === 'number' &&
        RECHARGE_LABELS_RU[r.nightly_recharge_status]
      ) {
        cur.recharge_status = RECHARGE_LABELS_RU[r.nightly_recharge_status];
      }
      byDate.set(date, cur);
    }

    const sortedDates = Array.from(byDate.keys()).sort();
    const latestSyncDate = sortedDates[sortedDates.length - 1] || todayPragueISO();
    if ((profileVo2Max || profileWeightKg) && !byDate.has(latestSyncDate)) {
      byDate.set(latestSyncDate, {});
    }

    const existingRes = await db
      .prepare(`SELECT * FROM polar_health WHERE user_id = ?`)
      .bind(OWNER_USER_ID)
      .all<PolarHealthRow>();
    const existingMap = new Map((existingRes.results ?? []).map((row) => [row.date, row]));

    let syncedDays = 0;
    for (const [date, metrics] of byDate.entries()) {
      const prev = existingMap.get(date);
      const isLatest = date === latestSyncDate;
      const merged: Record<string, unknown> = {
        ...(prev || {}),
        date,
        sleep_score: metrics.sleep_score ?? prev?.sleep_score ?? null,
        sleep_hours: metrics.sleep_hours ?? prev?.sleep_hours ?? null,
        hrv: metrics.hrv ?? prev?.hrv ?? null,
        resting_hr:
          metrics.resting_hr ?? prev?.resting_hr ?? (isLatest ? profileRestingHr : null),
        recharge_status: metrics.recharge_status ?? prev?.recharge_status ?? null,
        weight_kg: prev?.weight_kg ?? (isLatest ? profileWeightKg : null),
        running_index: prev?.running_index ?? (isLatest ? profileVo2Max : null),
      };

      const { statement, record: sanitized, pkValue } = buildUpsertStatement(
        db,
        'polar_health',
        merged
      );
      await statement.run();
      scheduleGoogleSheetsMirror({
        action: 'upsert',
        table: 'polar_health',
        id: pkValue,
        data: sanitized,
      });
      syncedDays += 1;
    }

    const lastSyncedAt = new Date().toISOString();
    await db
      .prepare(`UPDATE oauth_tokens SET last_synced_at = ?, updated_at = ? WHERE provider = 'polar'`)
      .bind(lastSyncedAt, lastSyncedAt)
      .run();

    return NextResponse.json({
      ok: true,
      syncedDays,
      vo2Max: profileVo2Max,
      weightKg: profileWeightKg,
      lastSyncedAt,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: `Ошибка сети Polar AccessLink: ${String(err)}` },
      { status: 502 }
    );
  }
}
