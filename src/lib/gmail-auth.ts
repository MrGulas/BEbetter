import { getServerEnv } from './cloudflare';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

export interface GmailIntegrationRow {
  provider: string;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: number | null;
  athlete_json: string | null;
  last_synced_at: string | null;
}

export async function ensureIntegrationsTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS integrations (
        provider TEXT PRIMARY KEY,
        access_token TEXT,
        refresh_token TEXT,
        expires_at INTEGER,
        athlete_json TEXT,
        last_synced_at TEXT,
        updated_at TEXT
      )`
    )
    .run();
}

export function getGoogleOAuthConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = (getServerEnv('GOOGLE_CLIENT_ID') || '').trim();
  const clientSecret = (getServerEnv('GOOGLE_CLIENT_SECRET') || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export async function getFreshGmailToken(
  db: D1Database
): Promise<
  | { ok: true; accessToken: string; ownerEmail: string | null }
  | { ok: false; error: string; status: number }
> {
  await ensureIntegrationsTable(db);
  const row = await db
    .prepare(`SELECT * FROM integrations WHERE provider = 'gmail' LIMIT 1`)
    .first<GmailIntegrationRow>();

  if (!row || (!row.access_token && !row.refresh_token)) {
    return {
      ok: false,
      error: 'Gmail не подключён. Нажмите «Подключить Gmail» в разделе Бизнес.',
      status: 400,
    };
  }

  let ownerEmail: string | null = null;
  if (row.athlete_json) {
    try {
      const parsed = JSON.parse(row.athlete_json) as { email?: string };
      ownerEmail = parsed.email || null;
    } catch {
      // ignore
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (row.access_token && row.expires_at && row.expires_at > nowSec + 90) {
    return { ok: true, accessToken: row.access_token, ownerEmail };
  }

  const cfg = getGoogleOAuthConfig();
  if (!cfg || !row.refresh_token) {
    if (row.access_token) {
      return { ok: true, accessToken: row.access_token, ownerEmail };
    }
    return {
      ok: false,
      error: 'Срок токена Gmail истёк — переподключите Gmail.',
      status: 401,
    };
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: row.refresh_token,
      grant_type: 'refresh_token',
    }).toString(),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return {
      ok: false,
      error: `Не удалось обновить токен Gmail (HTTP ${res.status}): ${txt.slice(0, 120)}`,
      status: 401,
    };
  }

  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    return { ok: false, error: 'Google не вернул access_token.', status: 401 };
  }

  const expiresAt = nowSec + (data.expires_in ?? 3500);
  await db
    .prepare(`UPDATE integrations SET access_token = ?, expires_at = ?, updated_at = ? WHERE provider = 'gmail'`)
    .bind(data.access_token, expiresAt, new Date().toISOString())
    .run();

  return { ok: true, accessToken: data.access_token, ownerEmail };
}

/**
 * Encodes an RFC 2822 UTF-8 email into Gmail API base64url raw format.
 */
export function buildGmailRawMessage(params: {
  to: string;
  subject: string;
  body: string;
  from?: string | null;
}): string {
  const utf8ToBase64 = (str: string) => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  };

  const encodedSubject = `=?UTF-8?B?${utf8ToBase64(params.subject)}?=`;
  const headers = [
    params.from ? `From: ${params.from}` : null,
    `To: ${params.to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
  ]
    .filter(Boolean)
    .join('\r\n');

  const rawMime = `${headers}\r\n\r\n${utf8ToBase64(params.body)}`;
  return utf8ToBase64(rawMime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
