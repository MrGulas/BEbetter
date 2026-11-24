import { NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import {
  ensureIntegrationsTable,
  getGoogleOAuthConfig,
  type GmailIntegrationRow,
} from '@/lib/gmail-auth';

export async function GET() {
  const configured = Boolean(getGoogleOAuthConfig());
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: true, connected: false, configured, email: null });
  }

  try {
    await ensureIntegrationsTable(db);
    const row = await db
      .prepare(`SELECT * FROM integrations WHERE provider = 'gmail' LIMIT 1`)
      .first<GmailIntegrationRow>();

    let email: string | null = null;
    if (row?.athlete_json) {
      try {
        email = (JSON.parse(row.athlete_json) as { email?: string }).email || null;
      } catch {
        // ignore
      }
    }

    return NextResponse.json({
      ok: true,
      connected: Boolean(row && (row.access_token || row.refresh_token)),
      configured,
      email,
      lastSyncedAt: row?.last_synced_at || null,
    });
  } catch {
    return NextResponse.json({ ok: true, connected: false, configured, email: null });
  }
}
