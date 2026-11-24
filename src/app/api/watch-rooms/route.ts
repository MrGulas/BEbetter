import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';

function generateRoomCode(): string {
  // Clean 4-digit code (1000..9999) easy to share & type on a second phone
  const num = 1000 + Math.floor(Math.random() * 9000);
  return String(num);
}

export async function POST(request: NextRequest) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 database unavailable.' }, { status: 503 });
  }

  let body: {
    source?: string;
    deck?: unknown[];
    p1Name?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const deck = Array.isArray(body.deck) ? body.deck.slice(0, 60) : [];
  if (deck.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'Колода для комнаты пуста.' },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const source = String(body.source || 'tmdb').slice(0, 32);
  const p1Name = String(body.p1Name || 'Игрок 1').trim().slice(0, 32) || 'Игрок 1';

  // Ensure unique 4-digit code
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
        `INSERT INTO watch_rooms (code, source, deck_json, votes_p1_json, votes_p2_json, p1_name, p2_name, created_at, updated_at)
         VALUES (?, ?, ?, '{}', '{}', ?, 'Игрок 2', ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           source = excluded.source,
           deck_json = excluded.deck_json,
           votes_p1_json = '{}',
           votes_p2_json = '{}',
           p1_name = excluded.p1_name,
           updated_at = excluded.updated_at`
      )
      .bind(code, source, JSON.stringify(deck), p1Name, now, now)
      .run();

    return NextResponse.json(
      {
        ok: true,
        code,
        room: {
          code,
          source,
          deck,
          votesP1: {},
          votesP2: {},
          p1Name,
          p2Name: 'Игрок 2',
          updatedAt: now,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[api/watch-rooms] POST failed:', err);
    return NextResponse.json(
      { ok: false, error: 'Не удалось создать комнату.', details: String(err) },
      { status: 500 }
    );
  }
}
