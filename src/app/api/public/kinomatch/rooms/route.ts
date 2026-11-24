import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import type { KinoDeckConfig } from '@/lib/kinomatch-catalog';
import {
  buildPublicKinomatchDeck,
  generateRoomCode,
  purgeExpiredKinomatchRooms,
  sanitizeDeckConfig,
} from '@/lib/kinomatch-server';

export async function POST(request: NextRequest) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'Database unavailable.' }, { status: 503 });
  }

  await purgeExpiredKinomatchRooms(db);

  let body: {
    participantId?: string;
    config?: Partial<KinoDeckConfig>;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const config = sanitizeDeckConfig(body.config);

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 6; attempt++) {
    const exists = await db
      .prepare('SELECT code FROM kinomatch_rooms WHERE code = ?')
      .bind(code)
      .first();
    if (!exists) break;
    code = generateRoomCode();
  }

  const { items, source } = await buildPublicKinomatchDeck(config, code, 1, false);
  if (items.length === 0) {
    return NextResponse.json(
      { error: 'По выбранным фильтрам ничего не найдено. Ослабьте фильтры и попробуйте снова.' },
      { status: 400 }
    );
  }

  const now = Date.now();
  const participants = body.participantId ? [String(body.participantId).slice(0, 64)] : [];

  await db
    .prepare(
      `INSERT INTO kinomatch_rooms (code, config_json, deck_json, likes_json, matches_json, participants_json, created_at, updated_at)
       VALUES (?, ?, ?, '{}', '[]', ?, ?, ?)`
    )
    .bind(
      code,
      JSON.stringify(config),
      JSON.stringify(items),
      JSON.stringify(participants),
      now,
      now
    )
    .run();

  return NextResponse.json({
    ok: true,
    code,
    source,
    room: {
      code,
      config,
      deck: items,
      likes: {},
      matches: [],
      participants,
      updatedAt: now,
    },
  });
}
