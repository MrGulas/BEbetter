import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';

interface WatchRoomRow {
  code: string;
  source: string | null;
  deck_json: string;
  votes_p1_json: string | null;
  votes_p2_json: string | null;
  p1_name: string | null;
  p2_name: string | null;
  created_at: string | null;
  updated_at: string | null;
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function serializeRoom(row: WatchRoomRow) {
  return {
    code: row.code,
    source: row.source || 'tmdb',
    deck: safeJson<unknown[]>(row.deck_json, []),
    votesP1: safeJson<Record<string, string>>(row.votes_p1_json, {}),
    votesP2: safeJson<Record<string, string>>(row.votes_p2_json, {}),
    p1Name: row.p1_name || 'Игрок 1',
    p2Name: row.p2_name || 'Игрок 2',
    updatedAt: row.updated_at || row.created_at || '',
  };
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const cleanCode = code.trim().toUpperCase().slice(0, 8);
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  const row = await db
    .prepare('SELECT * FROM watch_rooms WHERE code = ? LIMIT 1')
    .bind(cleanCode)
    .first<WatchRoomRow>();

  if (!row) {
    return NextResponse.json({ ok: false, error: 'Комната не найдена.' }, { status: 404 });
  }

  return NextResponse.json(
    { ok: true, room: serializeRoom(row) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const cleanCode = code.trim().toUpperCase().slice(0, 8);
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  let body: {
    player?: 'p1' | 'p2';
    itemId?: string;
    vote?: 'skip' | 'like' | 'super';
    votes?: Record<string, string>;
    playerName?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const player = body.player === 'p2' ? 'p2' : 'p1';
  const row = await db
    .prepare('SELECT * FROM watch_rooms WHERE code = ? LIMIT 1')
    .bind(cleanCode)
    .first<WatchRoomRow>();

  if (!row) {
    return NextResponse.json({ ok: false, error: 'Комната не найдена.' }, { status: 404 });
  }

  const colVotes = player === 'p1' ? 'votes_p1_json' : 'votes_p2_json';
  const colName = player === 'p1' ? 'p1_name' : 'p2_name';
  const currentVotes = safeJson<Record<string, string>>(
    player === 'p1' ? row.votes_p1_json : row.votes_p2_json,
    {}
  );

  if (body.votes && typeof body.votes === 'object') {
    Object.assign(currentVotes, body.votes);
  }
  if (body.itemId && body.vote) {
    currentVotes[String(body.itemId)] = body.vote;
  }

  const nextName = body.playerName?.trim()
    ? body.playerName.trim().slice(0, 32)
    : player === 'p1'
      ? row.p1_name || 'Игрок 1'
      : row.p2_name || 'Игрок 2';
  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE watch_rooms SET ${colVotes} = ?, ${colName} = ?, updated_at = ? WHERE code = ?`
    )
    .bind(JSON.stringify(currentVotes), nextName, now, cleanCode)
    .run();

  const updated = await db
    .prepare('SELECT * FROM watch_rooms WHERE code = ? LIMIT 1')
    .bind(cleanCode)
    .first<WatchRoomRow>();

  return NextResponse.json({
    ok: true,
    room: updated ? serializeRoom(updated) : serializeRoom(row),
  });
}
