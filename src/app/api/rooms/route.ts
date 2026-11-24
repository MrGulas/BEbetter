import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';

export interface RoomParticipant {
  id: string;
  name: string;
  is_host: boolean;
  finished: boolean;
}

function generateRoomCode(): string {
  const num = 1000 + Math.floor(Math.random() * 9000);
  return String(num);
}

export async function POST(request: NextRequest) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  let body: {
    source?: string;
    deck?: unknown[];
    deckSize?: number;
    hostName?: string;
    hostId?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const deck = Array.isArray(body.deck) ? body.deck.slice(0, 60) : [];
  if (deck.length === 0) {
    return NextResponse.json({ ok: false, error: 'Колода для комнаты пуста.' }, { status: 400 });
  }

  const now = new Date().toISOString();
  const source = String(body.source || 'tmdb').slice(0, 32);
  const deckSize = Math.max(1, Math.min(60, Number(body.deckSize) || deck.length));
  const hostId = String(body.hostId || crypto.randomUUID()).slice(0, 48);
  const hostName = String(body.hostName || 'Хост').trim().slice(0, 32) || 'Хост';

  const participants: RoomParticipant[] = [
    { id: hostId, name: hostName, is_host: true, finished: false },
  ];

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await db
      .prepare('SELECT code FROM watch_rooms WHERE code = ? LIMIT 1')
      .bind(code)
      .first<{ code: string }>();
    if (!existing) break;
    code = generateRoomCode();
  }

  try {
    await db
      .prepare(
        `INSERT INTO watch_rooms (code, source, status, deck_size, deck_json, participants_json, votes_json, votes_p1_json, votes_p2_json, p1_name, p2_name, created_at, updated_at)
         VALUES (?, ?, 'lobby', ?, ?, ?, '{}', '{}', '{}', ?, 'Игрок 2', ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           source = excluded.source,
           status = 'lobby',
           deck_size = excluded.deck_size,
           deck_json = excluded.deck_json,
           participants_json = excluded.participants_json,
           votes_json = '{}',
           updated_at = excluded.updated_at`
      )
      .bind(
        code,
        source,
        deckSize,
        JSON.stringify(deck),
        JSON.stringify(participants),
        hostName,
        now,
        now
      )
      .run();

    return NextResponse.json(
      {
        ok: true,
        code,
        participantId: hostId,
        room: {
          code,
          source,
          status: 'lobby' as const,
          deckSize,
          deck,
          participants,
          votesByParticipant: {},
          updatedAt: now,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[api/rooms] POST failed:', err);
    return NextResponse.json(
      { ok: false, error: 'Не удалось создать комнату.', details: String(err) },
      { status: 500 }
    );
  }
}
