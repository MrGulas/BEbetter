import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import { ensureIntegrationsTable, getGoogleOAuthConfig } from '@/lib/gmail-auth';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = url.origin;
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');

  if (error || !code) {
    return NextResponse.redirect(`${origin}/business?gmail_error=${encodeURIComponent(error || 'cancelled')}`);
  }

  const cfg = getGoogleOAuthConfig();
  const db = getD1Database();
  if (!cfg || !db) {
    return NextResponse.redirect(`${origin}/business?gmail_error=missing_config`);
  }

  try {
    const redirectUri = `${origin}/api/gmail/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenRes.ok) {
      return NextResponse.redirect(`${origin}/business?gmail_error=token_exchange_failed`);
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!tokenJson.access_token) {
      return NextResponse.redirect(`${origin}/business?gmail_error=no_access_token`);
    }

    let email: string | null = null;
    try {
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as { email?: string };
        email = profile.email || null;
      }
    } catch {
      // Non-fatal
    }

    await ensureIntegrationsTable(db);
    const existing = await db
      .prepare(`SELECT refresh_token FROM integrations WHERE provider = 'gmail' LIMIT 1`)
      .first<{ refresh_token?: string | null }>();

    const refreshToken = tokenJson.refresh_token || existing?.refresh_token || null;
    const expiresAt = Math.floor(Date.now() / 1000) + (tokenJson.expires_in ?? 3500);
    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO integrations (provider, access_token, refresh_token, expires_at, athlete_json, updated_at)
         VALUES ('gmail', ?, ?, ?, ?, ?)
         ON CONFLICT(provider) DO UPDATE SET
           access_token = excluded.access_token,
           refresh_token = COALESCE(excluded.refresh_token, integrations.refresh_token),
           expires_at = excluded.expires_at,
           athlete_json = excluded.athlete_json,
           updated_at = excluded.updated_at`
      )
      .bind(tokenJson.access_token, refreshToken, expiresAt, JSON.stringify({ email }), nowIso)
      .run();

    return NextResponse.redirect(`${origin}/business?gmail=connected`);
  } catch {
    return NextResponse.redirect(`${origin}/business?gmail_error=unexpected`);
  }
}
