import { getServerEnv } from '@/lib/cloudflare';

interface IntegrationRow {
  provider: string;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: number | null;
}

export async function getFreshStravaAccessToken(
  db: D1Database
): Promise<{ ok: true; accessToken: string } | { ok: false; status: number; error: string }> {
  const clientId = (getServerEnv('STRAVA_CLIENT_ID') || '').trim();
  const clientSecret = (getServerEnv('STRAVA_CLIENT_SECRET') || '').trim();
  const envRefreshToken = (getServerEnv('STRAVA_REFRESH_TOKEN') || '').trim();

  if (!clientId || !clientSecret) {
    return {
      ok: false,
      status: 503,
      error: 'STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET не настроены в Cloudflare Worker.',
    };
  }

  let integration: IntegrationRow | null = null;
  try {
    integration = await db
      .prepare('SELECT provider, access_token, refresh_token, expires_at FROM integrations WHERE provider = ? LIMIT 1')
      .bind('strava')
      .first<IntegrationRow>();
  } catch {
    integration = null;
  }

  const refreshToken = (integration?.refresh_token || envRefreshToken || '').trim();
  const nowSec = Math.floor(Date.now() / 1000);
  let accessToken = (integration?.access_token || '').trim();

  if (accessToken && integration?.expires_at && integration.expires_at >= nowSec + 300) {
    return { ok: true, accessToken };
  }

  if (!refreshToken) {
    return {
      ok: false,
      status: 400,
      error: 'Strava не подключена. Нажмите «Подключить Strava» или задайте STRAVA_REFRESH_TOKEN.',
    };
  }

  try {
    const refreshRes = await fetch('https://www.strava.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const refreshed = (await refreshRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_at?: number;
      message?: string;
    };
    if (!refreshRes.ok || !refreshed.access_token) {
      return {
        ok: false,
        status: 401,
        error: refreshed.message || 'Не удалось обновить access_token Strava.',
      };
    }

    accessToken = refreshed.access_token;
    const nextRefresh = refreshed.refresh_token || refreshToken;
    const nextExpires = Number(refreshed.expires_at) || nowSec + 21600;
    const nowIso = new Date().toISOString();

    try {
      await db
        .prepare(
          `INSERT INTO integrations (provider, access_token, refresh_token, expires_at, updated_at)
           VALUES ('strava', ?, ?, ?, ?)
           ON CONFLICT(provider) DO UPDATE SET
             access_token = excluded.access_token,
             refresh_token = excluded.refresh_token,
             expires_at = excluded.expires_at,
             updated_at = excluded.updated_at`
        )
        .bind(accessToken, nextRefresh, nextExpires, nowIso)
        .run();
    } catch {
      // Non-fatal
    }

    return { ok: true, accessToken };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `Ошибка обновления токена Strava: ${String(err)}`,
    };
  }
}
