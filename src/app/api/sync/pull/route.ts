import { NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';
import { type TableName } from '@/lib/schema';
import { buildUpsertStatement, extractTablesFromPullResponse } from '@/lib/sheets-bridge';

async function executeSyncPull() {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json(
      {
        error: 'Cloudflare D1 binding "DB" is not available.',
        hint: 'Ensure D1 is bound as "DB" in wrangler.toml and initialized via schema.sql.',
      },
      { status: 503 }
    );
  }

  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');
  if (!webhookUrl) {
    return NextResponse.json(
      { error: 'GOOGLE_SHEETS_WEBHOOK_URL is not configured.' },
      { status: 500 }
    );
  }

  try {
    const pullUrl = new URL(webhookUrl);
    pullUrl.searchParams.set('action', 'pull');
    pullUrl.searchParams.set('user_id', 'owner');

    const response = await fetch(pullUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'follow',
      cache: 'no-store',
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      return NextResponse.json(
        {
          error: `Google Sheets webhook returned HTTP ${response.status}.`,
          details: text.slice(0, 300),
        },
        { status: 502 }
      );
    }

    const rawJson = await response.json();
    const extracted = extractTablesFromPullResponse(rawJson);

    const syncedTables: Partial<Record<TableName, number>> = {};
    let totalUpserted = 0;

    for (const [tableName, rows] of Object.entries(extracted) as Array<
      [TableName, Record<string, unknown>[]]
    >) {
      if (!rows || rows.length === 0) {
        syncedTables[tableName] = 0;
        continue;
      }

      const statements: D1PreparedStatement[] = [];
      for (const row of rows) {
        try {
          const { statement } = buildUpsertStatement(db, tableName, row);
          statements.push(statement);
        } catch (rowErr) {
          console.warn(`[api/sync/pull] Skipped invalid row in ${tableName}:`, rowErr);
        }
      }

      // Batch in chunks of 50 statements for D1 limits
      const chunkSize = 50;
      for (let i = 0; i < statements.length; i += chunkSize) {
        await db.batch(statements.slice(i, i + chunkSize));
      }

      syncedTables[tableName] = statements.length;
      totalUpserted += statements.length;
    }

    return NextResponse.json({
      ok: true,
      syncedTables,
      totalUpserted,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[api/sync/pull] Sync failed:', err);
    return NextResponse.json(
      { error: 'Failed to pull data from Google Sheets.', details: String(err) },
      { status: 500 }
    );
  }
}

export async function POST() {
  return executeSyncPull();
}

export async function GET() {
  return executeSyncPull();
}
