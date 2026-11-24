import { NextRequest, NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';

function toBase64(input: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(input, 'utf-8').toString('base64');
  }
  return btoa(input);
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const origin = request.nextUrl.origin;
  const code = (searchParams.get('code') || '').trim();
  const oauthError = searchParams.get('error');

  if (oauthError || !code) {
    return NextResponse.redirect(
      new URL(`/sport?polar_error=${encodeURIComponent(oauthError || 'no_code')}`, origin)
    );
  }

  const clientId = (getServerEnv('POLAR_CLIENT_ID') || '').trim();
  const clientSecret = (getServerEnv('POLAR_CLIENT_SECRET') || '').trim();
  const db = getD1Database();

  if (!clientId || !clientSecret || !db) {
    return NextResponse.redirect(new URL('/sport?polar_error=server_config', origin));
  }

  const redirectUri = origin.includes('bbtr.cz')
    ? 'https://bbtr.cz/api/polar/callback'
    : `${origin}/api/polar/callback`;

  try {
    const basicAuth = toBase64(`${clientId}:${clientSecret}`);
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });

    const tokenRes = await fetch('https://polarremote.com/v2/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json;charset=UTF-8',
      },
      body: body.toString(),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
      x_user_id?: number | string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      return NextResponse.redirect(
        new URL(
          `/sport?polar_error=${encodeURIComponent(tokenJson.error_description || tokenJson.error || 'token_exchange')}`,
          origin
        )
      );
    }

    const accessToken = tokenJson.access_token;
    const xUserId = tokenJson.x_user_id != null ? String(tokenJson.x_user_id) : null;
    const expiresAt = tokenJson.expires_in
      ? Math.floor(Date.now() / 1000) + Number(tokenJson.expires_in)
      : null;

    // One-time AccessLink user registration (ignore 409 Conflict if already registered)
    try {
      const regRes = await fetch('https://www.polaraccesslink.com/v3/users', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ 'member-id': 'bebetter_owner' }),
      });
      if (!regRes.ok && regRes.status !== 409) {
        console.warn('[api/polar/callback] Polar user registration returned HTTP', regRes.status);
      }
    } catch (regErr) {
      console.warn('[api/polar/callback] Polar user registration warning:', regErr);
    }

    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO oauth_tokens (provider, access_token, refresh_token, external_user_id, expires_at, updated_at)
         VALUES ('polar', ?, NULL, ?, ?, ?)
         ON CONFLICT(provider) DO UPDATE SET
           access_token = excluded.access_token,
           external_user_id = excluded.external_user_id,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`
      )
      .bind(accessToken, xUserId, expiresAt, nowIso)
      .run();

    return NextResponse.redirect(new URL('/sport?polar=connected', origin));
  } catch (err) {
    console.error('[api/polar/callback] Failed:', err);
    return NextResponse.redirect(new URL('/sport?polar_error=network', origin));
  }
}
