import { NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';

interface OAuthTokenRow {
  provider: string;
  access_token: string | null;
  external_user_id: string | null;
  last_synced_at: string | null;
  updated_at: string | null;
}

export async function GET() {
  const configured = Boolean(
    (getServerEnv('POLAR_CLIENT_ID') || '').trim() &&
      (getServerEnv('POLAR_CLIENT_SECRET') || '').trim()
  );

  const db = getD1Database();
  if (!db) {
    return NextResponse.json(
      { ok: true, connected: false, configured },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const row = await db
      .prepare(
        `SELECT provider, access_token, external_user_id, last_synced_at, updated_at
         FROM oauth_tokens WHERE provider = 'polar' LIMIT 1`
      )
      .first<OAuthTokenRow>();

    const connected = Boolean(row?.access_token);
    return NextResponse.json(
      {
        ok: true,
        connected,
        configured,
        polarUserId: row?.external_user_id || null,
        lastSyncedAt: row?.last_synced_at || row?.updated_at || null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: true, connected: false, configured },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
