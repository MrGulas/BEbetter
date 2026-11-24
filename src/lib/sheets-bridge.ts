import { getServerEnv, runBackground } from './cloudflare';
import {
  isValidTableName,
  OWNER_USER_ID,
  sanitizeRecordForTable,
  TABLE_SCHEMAS,
  type TableName,
} from './schema';

export interface MirrorPayload {
  action: 'upsert' | 'delete';
  table: TableName;
  user_id: string;
  id: string;
  data?: Record<string, unknown>;
  timestamp: string;
}

/**
 * Mirrors a D1 mutation to Google Sheets asynchronously via waitUntil so the
 * HTTP response to the user returns immediately.
 */
export function scheduleGoogleSheetsMirror(params: {
  action: 'upsert' | 'delete';
  table: TableName;
  id: string;
  data?: Record<string, unknown>;
}): void {
  if (params.table === 'ui_settings') {
    return;
  }
  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');
  if (!webhookUrl) {
    return;
  }

  const payload: MirrorPayload = {
    action: params.action,
    table: params.table,
    user_id: OWNER_USER_ID,
    id: params.id,
    data: params.data,
    timestamp: new Date().toISOString(),
  };

  const task = fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    redirect: 'follow',
  }).then(async (res) => {
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn(`[sheets-mirror] ${params.action} ${params.table} returned ${res.status}: ${body.slice(0, 200)}`);
    }
  });

  runBackground(task);
}

/**
 * Renames a trip's dedicated Google Drive subfolder asynchronously when the trip title changes.
 * Never renames the shared root folder (NEXT_PUBLIC_DRIVE_FOLDER_ID).
 */
export function scheduleDriveFolderRename(folderId: string | null | undefined, newName: string): void {
  const cleanFolderId = String(folderId ?? '').trim();
  const cleanName = newName.trim();
  const rootFolderId = (getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') || '').trim();
  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');

  if (!webhookUrl || !cleanFolderId || !cleanName || cleanFolderId === rootFolderId) {
    return;
  }

  const task = fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      action: 'rename_drive_folder',
      folder_id: cleanFolderId,
      new_name: cleanName,
    }),
  }).catch((err) => {
    console.warn('[drive-folder-rename] Failed:', err);
  });

  runBackground(task);
}

/**
 * Normalizes different possible Google Apps Script pull response shapes into a
 * map of TableName -> row arrays.
 */
export function extractTablesFromPullResponse(
  raw: unknown
): Partial<Record<TableName, Record<string, unknown>[]>> {
  if (!raw || typeof raw !== 'object') return {};

  const obj = raw as Record<string, unknown>;
  const container =
    (obj.tables && typeof obj.tables === 'object' ? (obj.tables as Record<string, unknown>) : null) ||
    (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : null) ||
    obj;

  const result: Partial<Record<TableName, Record<string, unknown>[]>> = {};

  for (const [key, value] of Object.entries(container)) {
    if (!isValidTableName(key)) continue;
    if (!Array.isArray(value)) continue;
    const rows = value.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    result[key] = rows;
  }

  return result;
}

/**
 * Builds an idempotent SQLite/D1 UPSERT statement for a validated table row.
 */
export function buildUpsertStatement(
  db: D1Database,
  table: TableName,
  rawRecord: Record<string, unknown>
): { statement: D1PreparedStatement; record: Record<string, unknown>; pkValue: string } {
  const schema = TABLE_SCHEMAS[table];
  const record = sanitizeRecordForTable(table, rawRecord, { generatePkIfMissing: true });
  const pkCol = schema.primaryKey;
  const pkValue = String(record[pkCol] ?? '');

  const columns = Object.keys(record);
  if (columns.length === 0) {
    throw new Error(`No valid columns provided for table "${table}".`);
  }

  const placeholders = columns.map(() => '?').join(', ');
  const values = columns.map((col) => record[col] ?? null);
  const updateCols = columns.filter((col) => col !== pkCol && col !== 'user_id');

  const sql =
    updateCols.length > 0
      ? `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${pkCol}) DO UPDATE SET ${updateCols
          .map((col) => `${col} = excluded.${col}`)
          .join(', ')}`
      : `INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;

  const statement = db.prepare(sql).bind(...values);
  return { statement, record, pkValue };
}
