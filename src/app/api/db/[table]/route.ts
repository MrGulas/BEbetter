import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import {
  isValidTableName,
  OWNER_USER_ID,
  sanitizeRecordForTable,
  TABLE_SCHEMAS,
  type TableName,
} from '@/lib/schema';
import {
  buildUpsertStatement,
  scheduleDriveFolderRename,
  scheduleGoogleSheetsMirror,
} from '@/lib/sheets-bridge';

type RouteContext = {
  params: Promise<{ table: string }>;
};

function missingDbResponse() {
  return NextResponse.json(
    {
      error: 'Cloudflare D1 binding "DB" is not available in this environment.',
      hint: 'Run "npm run db:init:local" and ensure wrangler.toml has [[d1_databases]] binding = "DB".',
    },
    { status: 503 }
  );
}

async function resolveTable(context: RouteContext): Promise<TableName | null> {
  const { table } = await context.params;
  return isValidTableName(table) ? table : null;
}

/**
 * Verifies that a trip_id belongs to user_id = 'owner' before allowing mutations
 * on trip_expenses (which has no direct user_id column in schema.sql).
 */
async function assertTripOwnedByOwner(db: D1Database, tripId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT id FROM trips WHERE id = ? AND user_id = ? LIMIT 1`)
    .bind(tripId, OWNER_USER_ID)
    .first<{ id: string }>();
  return Boolean(row?.id);
}

export async function GET(request: NextRequest, context: RouteContext) {
  const table = await resolveTable(context);
  if (!table) {
    return NextResponse.json({ error: 'Unknown or disallowed table name.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) return missingDbResponse();

  const schema = TABLE_SCHEMAS[table];
  const allowedCols = new Set(schema.columns);
  const { searchParams } = new URL(request.url);

  const whereClauses: string[] = [];
  const bindValues: unknown[] = [];

  if (schema.hasUserId) {
    whereClauses.push('user_id = ?');
    bindValues.push(OWNER_USER_ID);
  } else if (table === 'trip_expenses') {
    whereClauses.push(`trip_id IN (SELECT id FROM trips WHERE user_id = ?)`);
    bindValues.push(OWNER_USER_ID);
  }

  for (const [key, value] of searchParams.entries()) {
    if (key === 'limit' || key === 'offset' || key === 'user_id') continue;
    if (!allowedCols.has(key)) continue;
    whereClauses.push(`${key} = ?`);
    bindValues.push(value);
  }

  const rawLimit = Number(searchParams.get('limit'));
  const limitSql =
    Number.isInteger(rawLimit) && rawLimit > 0 && rawLimit <= 1000 ? ` LIMIT ${rawLimit}` : '';

  const sql = `SELECT * FROM ${table} WHERE ${whereClauses.join(' AND ')} ORDER BY ${schema.defaultOrderBy}${limitSql}`;

  try {
    const result = await db.prepare(sql).bind(...bindValues).all();
    return NextResponse.json({
      table,
      data: result.results ?? [],
      count: result.results?.length ?? 0,
    });
  } catch (err) {
    console.error(`[api/db/${table}] GET failed:`, err);
    return NextResponse.json(
      { error: `Failed to query table "${table}".`, details: String(err) },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const table = await resolveTable(context);
  if (!table) {
    return NextResponse.json({ error: 'Unknown or disallowed table name.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) return missingDbResponse();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const rows: Record<string, unknown>[] = Array.isArray(body)
    ? body.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    : body && typeof body === 'object'
      ? [body as Record<string, unknown>]
      : [];

  if (rows.length === 0) {
    return NextResponse.json({ error: 'Request body must be a record or non-empty array of records.' }, { status: 400 });
  }

  try {
    const prepared: Array<{
      statement: D1PreparedStatement;
      record: Record<string, unknown>;
      pkValue: string;
    }> = [];

    const tripRenames: Array<{ folderId: string; newTitle: string }> = [];

    for (const rawRow of rows) {
      if (table === 'trip_expenses') {
        const tripId = String(rawRow.trip_id ?? '');
        if (!tripId || !(await assertTripOwnedByOwner(db, tripId))) {
          return NextResponse.json(
            { error: 'trip_expenses requires a valid trip_id owned by user_id = owner.' },
            { status: 403 }
          );
        }
      }
      if (table === 'trips' && rawRow.id && typeof rawRow.title === 'string' && rawRow.title.trim()) {
        const prevTrip = await db
          .prepare(`SELECT title, drive_folder_id FROM trips WHERE id = ? LIMIT 1`)
          .bind(String(rawRow.id))
          .first<{ title: string | null; drive_folder_id: string | null }>();
        const folderId =
          (typeof rawRow.drive_folder_id === 'string' && rawRow.drive_folder_id.trim()) ||
          prevTrip?.drive_folder_id ||
          '';
        if (prevTrip && prevTrip.title !== rawRow.title.trim() && folderId) {
          tripRenames.push({ folderId, newTitle: rawRow.title.trim() });
        }
      }
      prepared.push(buildUpsertStatement(db, table, rawRow));
    }

    if (prepared.length === 1) {
      await prepared[0].statement.run();
    } else {
      await db.batch(prepared.map((p) => p.statement));
    }

    for (const ren of tripRenames) {
      scheduleDriveFolderRename(ren.folderId, ren.newTitle);
    }

    // Non-blocking Google Sheets mirror via Cloudflare ctx.waitUntil
    for (const item of prepared) {
      scheduleGoogleSheetsMirror({
        action: 'upsert',
        table,
        id: item.pkValue,
        data: item.record,
      });
    }

    return NextResponse.json(
      {
        ok: true,
        table,
        data: prepared.length === 1 ? prepared[0].record : prepared.map((p) => p.record),
      },
      { status: 201 }
    );
  } catch (err) {
    console.error(`[api/db/${table}] POST failed:`, err);
    return NextResponse.json(
      { error: `Failed to upsert into "${table}".`, details: String(err) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const table = await resolveTable(context);
  if (!table) {
    return NextResponse.json({ error: 'Unknown or disallowed table name.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) return missingDbResponse();

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'PATCH body must be a JSON object.' }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const schema = TABLE_SCHEMAS[table];
  const pkCol = schema.primaryKey;
  const sanitized = sanitizeRecordForTable(table, body, { generatePkIfMissing: false });
  const pkValue = sanitized[pkCol];

  if (!pkValue) {
    return NextResponse.json({ error: `Missing primary key "${pkCol}" for PATCH.` }, { status: 400 });
  }

  const updateEntries = Object.entries(sanitized).filter(([col]) => col !== pkCol && col !== 'user_id');
  if (updateEntries.length === 0) {
    return NextResponse.json({ error: 'No updatable columns provided.' }, { status: 400 });
  }

  const setClause = updateEntries.map(([col]) => `${col} = ?`).join(', ');
  const setValues = updateEntries.map(([, val]) => val ?? null);

  try {
    if (schema.hasUserId) {
      await db
        .prepare(`UPDATE ${table} SET ${setClause} WHERE ${pkCol} = ? AND user_id = ?`)
        .bind(...setValues, pkValue, OWNER_USER_ID)
        .run();
    } else if (table === 'trip_expenses') {
      await db
        .prepare(
          `UPDATE trip_expenses SET ${setClause} WHERE id = ? AND trip_id IN (SELECT id FROM trips WHERE user_id = ?)`
        )
        .bind(...setValues, pkValue, OWNER_USER_ID)
        .run();
    }

    const updated = schema.hasUserId
      ? await db
          .prepare(`SELECT * FROM ${table} WHERE ${pkCol} = ? AND user_id = ? LIMIT 1`)
          .bind(pkValue, OWNER_USER_ID)
          .first<Record<string, unknown>>()
      : await db
          .prepare(
            `SELECT * FROM trip_expenses WHERE id = ? AND trip_id IN (SELECT id FROM trips WHERE user_id = ?) LIMIT 1`
          )
          .bind(pkValue, OWNER_USER_ID)
          .first<Record<string, unknown>>();

    if (!updated) {
      return NextResponse.json({ error: 'Record not found.' }, { status: 404 });
    }

    scheduleGoogleSheetsMirror({
      action: 'upsert',
      table,
      id: String(pkValue),
      data: updated,
    });

    return NextResponse.json({ ok: true, table, data: updated });
  } catch (err) {
    console.error(`[api/db/${table}] PATCH failed:`, err);
    return NextResponse.json(
      { error: `Failed to update "${table}".`, details: String(err) },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const table = await resolveTable(context);
  if (!table) {
    return NextResponse.json({ error: 'Unknown or disallowed table name.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) return missingDbResponse();

  const schema = TABLE_SCHEMAS[table];
  const pkCol = schema.primaryKey;
  const { searchParams } = new URL(request.url);
  let pkValue = searchParams.get(pkCol) ?? searchParams.get('id');

  if (!pkValue) {
    try {
      const body = (await request.json()) as Record<string, unknown>;
      pkValue = String(body[pkCol] ?? body.id ?? '');
    } catch {
      // No JSON body provided
    }
  }

  if (!pkValue) {
    return NextResponse.json({ error: `Missing primary key "${pkCol}" to delete.` }, { status: 400 });
  }

  try {
    if (schema.hasUserId) {
      await db
        .prepare(`DELETE FROM ${table} WHERE ${pkCol} = ? AND user_id = ?`)
        .bind(pkValue, OWNER_USER_ID)
        .run();
    } else if (table === 'trip_expenses') {
      await db
        .prepare(
          `DELETE FROM trip_expenses WHERE id = ? AND trip_id IN (SELECT id FROM trips WHERE user_id = ?)`
        )
        .bind(pkValue, OWNER_USER_ID)
        .run();
    }

    scheduleGoogleSheetsMirror({
      action: 'delete',
      table,
      id: pkValue,
    });

    return NextResponse.json({ ok: true, table, deleted: pkValue });
  } catch (err) {
    console.error(`[api/db/${table}] DELETE failed:`, err);
    return NextResponse.json(
      { error: `Failed to delete from "${table}".`, details: String(err) },
      { status: 500 }
    );
  }
}
