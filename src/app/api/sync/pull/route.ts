import { NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';
import {
  OWNER_USER_ID,
  sanitizeRecordForTable,
  TABLE_SCHEMAS,
  type TableName,
} from '@/lib/schema';
import { extractTablesFromPullResponse } from '@/lib/sheets-bridge';

function normalizeComparable(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return String(Math.round(value * 1000) / 1000);
  }
  const str = String(value).trim();
  if (!str) return '';
  if (/^-?\d+(?:\.\d+)?$/.test(str)) {
    const n = Number(str);
    if (Number.isFinite(n)) {
      return String(Math.round(n * 1000) / 1000);
    }
  }
  return str;
}

/**
 * Protects corrected finance row types in D1 from being overwritten by stale 'expense'
 * values in Google Sheets (e.g., Příjem -> income, Korekce rovnováhy -> transfer).
 */
function normalizeIncomingFinanceType(record: Record<string, unknown>): void {
  const cat = String(record.category ?? '').trim().toLowerCase();
  const note = String(record.note ?? '').trim().toLowerCase();
  if (
    cat.includes('korekce') ||
    cat.includes('перевод') ||
    note.includes('transferred balance') ||
    note.includes('→')
  ) {
    record.type = 'transfer';
  } else if (
    cat.includes('příjem') ||
    cat.includes('prijem') ||
    cat.includes('доход') ||
    cat.includes('зарплат')
  ) {
    record.type = 'income';
  }
}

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
    pullUrl.searchParams.set('user_id', OWNER_USER_ID);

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

    const syncedTables: Partial<
      Record<TableName, { inserted: number; updated: number; unchanged: number }>
    > = {};
    let totalInserted = 0;
    let totalUpdated = 0;
    let totalUnchanged = 0;

    for (const [tableName, rows] of Object.entries(extracted) as Array<
      [TableName, Record<string, unknown>[]]
    >) {
      if (!rows || rows.length === 0) {
        syncedTables[tableName] = { inserted: 0, updated: 0, unchanged: 0 };
        continue;
      }

      const schema = TABLE_SCHEMAS[tableName];
      const pkCol = schema.primaryKey;

      // Load current D1 rows for this table once to diff against Sheets
      const existingMap = new Map<string, Record<string, unknown>>();
      try {
        const existingRes = await db.prepare(`SELECT * FROM ${tableName}`).all<Record<string, unknown>>();
        for (const r of existingRes.results ?? []) {
          const pk = String(r[pkCol] ?? '').trim();
          if (pk) existingMap.set(pk, r);
        }
      } catch (err) {
        console.warn(`[api/sync/pull] Could not read existing rows for ${tableName}:`, err);
      }

      const statements: D1PreparedStatement[] = [];
      let inserted = 0;
      let updated = 0;
      let unchanged = 0;

      for (const rawRow of rows) {
        try {
          const record = sanitizeRecordForTable(tableName, rawRow, { generatePkIfMissing: true });
          if (tableName === 'finances') {
            normalizeIncomingFinanceType(record);
          }

          const pkValue = String(record[pkCol] ?? '').trim();
          if (!pkValue) continue;

          const existing = existingMap.get(pkValue);

          if (!existing) {
            // New row -> INSERT
            const cols = Object.keys(record);
            if (cols.length === 0) continue;
            const placeholders = cols.map(() => '?').join(', ');
            const values = cols.map((c) => record[c] ?? null);
            statements.push(
              db
                .prepare(`INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${placeholders})`)
                .bind(...values)
            );
            existingMap.set(pkValue, record);
            inserted += 1;
            continue;
          }

          // Existing row -> diff only mutable columns
          const changedCols: string[] = [];
          for (const col of Object.keys(record)) {
            if (col === pkCol || col === 'user_id') continue;
            // Preserve rich D1-only Strava JSON snapshot if Sheets doesn't carry it
            if (tableName === 'workouts' && col === 'strava_meta_json' && !record[col] && existing[col]) {
              continue;
            }
            const incomingNorm = normalizeComparable(record[col]);
            const existingNorm = normalizeComparable(existing[col]);
            if (incomingNorm !== existingNorm) {
              changedCols.push(col);
            }
          }

          if (changedCols.length === 0) {
            unchanged += 1;
            continue;
          }

          // Targeted UPDATE for changed columns only
          const setClause = changedCols.map((c) => `${c} = ?`).join(', ');
          const values = [...changedCols.map((c) => record[c] ?? null), pkValue];
          statements.push(
            db.prepare(`UPDATE ${tableName} SET ${setClause} WHERE ${pkCol} = ?`).bind(...values)
          );
          existingMap.set(pkValue, { ...existing, ...record });
          updated += 1;
        } catch (rowErr) {
          console.warn(`[api/sync/pull] Skipped invalid row in ${tableName}:`, rowErr);
        }
      }

      // Execute ONLY actual diffs in batches of 50
      const chunkSize = 50;
      for (let i = 0; i < statements.length; i += chunkSize) {
        await db.batch(statements.slice(i, i + chunkSize));
      }

      syncedTables[tableName] = { inserted, updated, unchanged };
      totalInserted += inserted;
      totalUpdated += updated;
      totalUnchanged += unchanged;
    }

    return NextResponse.json({
      ok: true,
      inserted: totalInserted,
      updated: totalUpdated,
      unchanged: totalUnchanged,
      totalUpserted: totalInserted + totalUpdated,
      syncedTables,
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
