import { NextRequest, NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';
import { OWNER_USER_ID, type GearRow, type TripExpenseRow, type TripRow } from '@/lib/schema';
import {
  buildUpsertStatement,
  scheduleDriveFolderRename,
  scheduleGoogleSheetsMirror,
} from '@/lib/sheets-bridge';
import { slugifyTripTitle } from '@/lib/trip-utils';

type RouteContext = {
  params: Promise<{ id: string }>;
};

async function resolvePublicTrip(
  db: D1Database,
  idOrSlug: string,
  token?: string | null
): Promise<TripRow | null> {
  const cleanId = decodeURIComponent(idOrSlug).trim();
  const cleanToken = (token || '').trim();

  // 1. Exact ID + share_token match (classic share links)
  if (cleanToken) {
    const byIdAndToken = await db
      .prepare(
        `SELECT id, user_id, title, dates, share_token, drive_folder_id, gpx_data, transit_json, waypoints_json
         FROM trips
         WHERE id = ? AND share_token = ?
         LIMIT 1`
      )
      .bind(cleanId, cleanToken)
      .first<TripRow>();
    if (byIdAndToken) return byIdAndToken;
  }

  // 2. Short human-readable slug match (e.g. /trip/trail-run-jested) or direct share_token
  const allTrips = await db
    .prepare(
      `SELECT id, user_id, title, dates, share_token, drive_folder_id, gpx_data, transit_json, waypoints_json
       FROM trips`
    )
    .all<TripRow>();

  const targetSlug = slugifyTripTitle(cleanId);
  for (const row of allTrips.results ?? []) {
    if (row.share_token && row.share_token === cleanId) return row;
    if (slugifyTripTitle(row.title) === targetSlug) {
      if (!cleanToken || !row.share_token || row.share_token === cleanToken) {
        return row;
      }
    }
  }

  return null;
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const token = new URL(request.url).searchParams.get('token');

  if (!id) {
    return NextResponse.json({ error: 'Trip ID or slug is required.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 database binding "DB" unavailable.' }, { status: 503 });
  }

  try {
    const trip = await resolvePublicTrip(db, id, token);
    if (!trip) {
      return NextResponse.json({ error: 'Поездка не найдена.' }, { status: 404 });
    }

    const [expensesRes, gearRes] = await Promise.all([
      db
        .prepare(`SELECT * FROM trip_expenses WHERE trip_id = ? ORDER BY date DESC, id DESC`)
        .bind(trip.id)
        .all<TripExpenseRow>(),
      db
        .prepare(
          `SELECT id, name, category, weight_grams, status
           FROM gear
           WHERE user_id = ? AND (status IS NULL OR status != 'retired')
           ORDER BY category ASC, name ASC`
        )
        .bind(OWNER_USER_ID)
        .all<GearRow>(),
    ]);

    return NextResponse.json(
      {
        trip,
        expenses: expensesRes.results ?? [],
        ownerGear: gearRes.results ?? [],
        ownerIban: getServerEnv('NEXT_PUBLIC_USER_IBAN') ?? null,
        defaultDriveFolderId: getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') ?? null,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (err) {
    console.error('[api/public/trip] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load shared trip.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const token = new URL(request.url).searchParams.get('token');

  if (!id || !token) {
    return NextResponse.json({ error: 'Trip ID and share token are required.' }, { status: 401 });
  }

  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 database binding "DB" unavailable.' }, { status: 503 });
  }

  try {
    const trip = await resolvePublicTrip(db, id, token);
    if (!trip) {
      return NextResponse.json({ error: 'Invalid trip token.' }, { status: 403 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const payload = {
      ...body,
      trip_id: trip.id,
      date: body.date || new Date().toISOString().slice(0, 10),
      currency: body.currency || 'CZK',
    };

    const { statement, record, pkValue } = buildUpsertStatement(db, 'trip_expenses', payload);
    await statement.run();

    scheduleGoogleSheetsMirror({
      action: 'upsert',
      table: 'trip_expenses',
      id: pkValue,
      data: record,
    });

    return NextResponse.json({ ok: true, data: record }, { status: 201 });
  } catch (err) {
    console.error('[api/public/trip] POST failed:', err);
    return NextResponse.json({ error: 'Failed to add trip expense.' }, { status: 500 });
  }
}

const ALLOWED_TRIP_PATCH_FIELDS = [
  'title',
  'dates',
  'drive_folder_id',
  'gpx_data',
  'transit_json',
  'waypoints_json',
] as const;

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const token = new URL(request.url).searchParams.get('token');

  if (!id || !token) {
    return NextResponse.json({ error: 'Trip ID and share token are required.' }, { status: 401 });
  }

  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 database binding "DB" unavailable.' }, { status: 503 });
  }

  try {
    const trip = await resolvePublicTrip(db, id, token);
    if (!trip) {
      return NextResponse.json({ error: 'Invalid trip token.' }, { status: 403 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const updates: Array<[string, unknown]> = [];

    for (const col of ALLOWED_TRIP_PATCH_FIELDS) {
      if (col in body && body[col] !== undefined) {
        updates.push([col, body[col] === '' ? null : body[col]]);
      }
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: 'No updatable trip fields provided.' }, { status: 400 });
    }

    const setClause = updates.map(([col]) => `${col} = ?`).join(', ');
    const values = updates.map(([, val]) => val);

    await db
      .prepare(`UPDATE trips SET ${setClause} WHERE id = ?`)
      .bind(...values, trip.id)
      .run();

    const updated = await resolvePublicTrip(db, trip.id, trip.share_token);
    if (updated) {
      if (updated.title && updated.title !== trip.title && updated.drive_folder_id) {
        scheduleDriveFolderRename(updated.drive_folder_id, updated.title);
      }
      scheduleGoogleSheetsMirror({
        action: 'upsert',
        table: 'trips',
        id: updated.id,
        data: updated as unknown as Record<string, unknown>,
      });
    }

    return NextResponse.json({ ok: true, trip: updated });
  } catch (err) {
    console.error('[api/public/trip] PATCH failed:', err);
    return NextResponse.json({ error: 'Failed to update trip.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');
  const expenseId = searchParams.get('expenseId');

  if (!id || !token || !expenseId) {
    return NextResponse.json({ error: 'Missing id, token, or expenseId.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 database binding "DB" unavailable.' }, { status: 503 });
  }

  try {
    const trip = await resolvePublicTrip(db, id, token);
    if (!trip) {
      return NextResponse.json({ error: 'Invalid trip token.' }, { status: 403 });
    }

    await db
      .prepare(`DELETE FROM trip_expenses WHERE id = ? AND trip_id = ?`)
      .bind(expenseId, trip.id)
      .run();

    scheduleGoogleSheetsMirror({
      action: 'delete',
      table: 'trip_expenses',
      id: expenseId,
    });

    return NextResponse.json({ ok: true, deleted: expenseId });
  } catch (err) {
    console.error('[api/public/trip] DELETE failed:', err);
    return NextResponse.json({ error: 'Failed to delete expense.' }, { status: 500 });
  }
}
