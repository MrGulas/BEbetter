import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import type { RoomParticipant } from '../route';

interface WatchRoomDbRow {
  code: string;
  source: string | null;
  status: string | null;
  deck_size: number | null;
  deck_json: string;
  participants_json: string | null;
  votes_json: string | null;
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

function serializeRoom(row: WatchRoomDbRow) {
  const deck = safeJson<unknown[]>(row.deck_json, []);
  const participants = safeJson<RoomParticipant[]>(row.participants_json, []);
  const votesByParticipant = safeJson<Record<string, Record<string, string>>>(
    row.votes_json,
    {}
  );
  const status: 'lobby' | 'playing' | 'finished' =
    row.status === 'playing' || row.status === 'finished' ? row.status : 'lobby';

  return {
    code: row.code,
    source: row.source || 'tmdb',
    status,
    deckSize: Number(row.deck_size) || deck.length,
    deck,
    participants,
    votesByParticipant,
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
    .first<WatchRoomDbRow>();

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
    action?: 'join' | 'vote' | 'finish';
    participantId?: string;
    name?: string;
    itemId?: string;
    vote?: 'skip' | 'like' | 'super';
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const row = await db
    .prepare('SELECT * FROM watch_rooms WHERE code = ? LIMIT 1')
    .bind(cleanCode)
    .first<WatchRoomDbRow>();

  if (!row) {
    return NextResponse.json({ ok: false, error: 'Комната не найдена.' }, { status: 404 });
  }

  const participants = safeJson<RoomParticipant[]>(row.participants_json, []);
  const votesByParticipant = safeJson<Record<string, Record<string, string>>>(
    row.votes_json,
    {}
  );
  let status = row.status || 'lobby';
  const now = new Date().toISOString();

  const pid = String(body.participantId || '').trim().slice(0, 48);

  if (body.action === 'join') {
    const cleanName = String(body.name || 'Участник').trim().slice(0, 32) || 'Участник';
    const assignedId = pid || crypto.randomUUID();
    const existing = participants.find((p) => p.id === assignedId);
    if (existing) {
      existing.name = cleanName;
    } else {
      participants.push({
        id: assignedId,
        name: cleanName,
        is_host: participants.length === 0,
        finished: false,
      });
    }

    await db
      .prepare('UPDATE watch_rooms SET participants_json = ?, updated_at = ? WHERE code = ?')
      .bind(JSON.stringify(participants), now, cleanCode)
      .run();

    const updated = await db
      .prepare('SELECT * FROM watch_rooms WHERE code = ? LIMIT 1')
      .bind(cleanCode)
      .first<WatchRoomDbRow>();

    return NextResponse.json({
      ok: true,
      participantId: assignedId,
      room: updated ? serializeRoom(updated) : serializeRoom(row),
    });
  }

  if (body.action === 'vote' && pid && body.itemId && body.vote) {
    if (!votesByParticipant[pid]) {
      votesByParticipant[pid] = {};
    }
    votesByParticipant[pid][String(body.itemId)] = body.vote;

    await db
      .prepare('UPDATE watch_rooms SET votes_json = ?, updated_at = ? WHERE code = ?')
      .bind(JSON.stringify(votesByParticipant), now, cleanCode)
      .run();

    const updated = await db
      .prepare('SELECT * FROM watch_rooms WHERE code = ? LIMIT 1')
      .bind(cleanCode)
      .first<WatchRoomDbRow>();

    return NextResponse.json({
      ok: true,
      room: updated ? serializeRoom(updated) : serializeRoom(row),
    });
  }

  if (body.action === 'finish' && pid) {
    for (const p of participants) {
      if (p.id === pid) p.finished = true;
    }
    if (participants.length > 0 && participants.every((p) => p.finished)) {
      status = 'finished';
    }

    await db
      .prepare(
        'UPDATE watch_rooms SET participants_json = ?, status = ?, updated_at = ? WHERE code = ?'
      )
      .bind(JSON.stringify(participants), status, now, cleanCode)
      .run();

    const updated = await db
      .prepare('SELECT * FROM watch_rooms WHERE code = ? LIMIT 1')
      .bind(cleanCode)
      .first<WatchRoomDbRow>();

    return NextResponse.json({
      ok: true,
      room: updated ? serializeRoom(updated) : serializeRoom(row),
    });
  }

  return NextResponse.json({ ok: true, room: serializeRoom(row) });
}
