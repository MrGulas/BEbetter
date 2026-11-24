import { NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';

interface IntegrationRow {
  provider: string;
  access_token: string | null;
  refresh_token: string | null;
  athlete_json: string | null;
  last_synced_at: string | null;
  updated_at: string | null;
}

export async function GET() {
  const clientId = (getServerEnv('STRAVA_CLIENT_ID') || '').trim();
  const clientSecret = (getServerEnv('STRAVA_CLIENT_SECRET') || '').trim();
  const envRefreshToken = (getServerEnv('STRAVA_REFRESH_TOKEN') || '').trim();
  const configured = Boolean(clientId && clientSecret);
  const hasEnvRefresh = Boolean(configured && envRefreshToken);

  const db = getD1Database();
  if (!db) {
    return NextResponse.json(
      { ok: true, connected: hasEnvRefresh, configured },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const row = await db
      .prepare(
        'SELECT provider, access_token, refresh_token, athlete_json, last_synced_at, updated_at FROM integrations WHERE provider = ? LIMIT 1'
      )
      .bind('strava')
      .first<IntegrationRow>();

    const connected = Boolean(hasEnvRefresh || (row && (row.access_token || row.refresh_token)));

    let athlete: { firstname?: string; lastname?: string } | null = null;
    if (row?.athlete_json) {
      try {
        athlete = JSON.parse(row.athlete_json) as { firstname?: string; lastname?: string };
      } catch {
        athlete = null;
      }
    }

    return NextResponse.json(
      {
        ok: true,
        connected,
        configured,
        athlete,
        lastSyncedAt: row?.last_synced_at || row?.updated_at || null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: true, connected: hasEnvRefresh, configured },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
