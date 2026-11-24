import { NextRequest, NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';

interface StravaTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  athlete?: Record<string, unknown>;
  message?: string;
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const code = request.nextUrl.searchParams.get('code');
  const errorParam = request.nextUrl.searchParams.get('error');

  if (errorParam || !code) {
    return NextResponse.redirect(
      new URL(`/sport?strava_error=${encodeURIComponent(errorParam || 'no_code')}`, origin)
    );
  }

  const clientId = (getServerEnv('STRAVA_CLIENT_ID') || '').trim();
  const clientSecret = (getServerEnv('STRAVA_CLIENT_SECRET') || '').trim();
  const db = getD1Database();

  if (!clientId || !clientSecret || !db) {
    return NextResponse.redirect(new URL('/sport?strava_error=missing_config', origin));
  }

  try {
    const tokenRes = await fetch('https://www.strava.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
      }),
    });

    const data = (await tokenRes.json()) as StravaTokenResponse;
    if (!tokenRes.ok || !data.access_token || !data.refresh_token) {
      return NextResponse.redirect(
        new URL(
          `/sport?strava_error=${encodeURIComponent(data.message || 'token_exchange_failed')}`,
          origin
        )
      );
    }

    const now = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO integrations (provider, access_token, refresh_token, expires_at, athlete_json, updated_at)
         VALUES ('strava', ?, ?, ?, ?, ?)
         ON CONFLICT(provider) DO UPDATE SET
           access_token = excluded.access_token,
           refresh_token = excluded.refresh_token,
           expires_at = excluded.expires_at,
           athlete_json = excluded.athlete_json,
           updated_at = excluded.updated_at`
      )
      .bind(
        data.access_token,
        data.refresh_token,
        Number(data.expires_at) || 0,
        data.athlete ? JSON.stringify(data.athlete) : null,
        now
      )
      .run();

    return NextResponse.redirect(new URL('/sport?strava=connected', origin));
  } catch {
    return NextResponse.redirect(new URL('/sport?strava_error=network_error', origin));
  }
}
