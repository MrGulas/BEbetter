import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';
import { DEFAULT_KINO_CONFIG, type KinoDeckConfig, type KinoItem } from '@/lib/kinomatch-catalog';
import { purgeExpiredKinomatchRooms } from '@/lib/kinomatch-server';

interface RoomRow {
  code: string;
  config_json: string;
  deck_json: string;
  likes_json: string;
  matches_json: string;
  participants_json: string;
  created_at: number;
  updated_at: number;
}

function parseRoom(row: RoomRow) {
  let config: KinoDeckConfig = { ...DEFAULT_KINO_CONFIG };
  let deck: KinoItem[] = [];
  let likes: Record<string, string[]> = {};
  let matches: string[] = [];
  let participants: string[] = [];
  try {
    config = JSON.parse(row.config_json) as KinoDeckConfig;
  } catch {
    // default
  }
  try {
    deck = JSON.parse(row.deck_json) as KinoItem[];
  } catch {
    deck = [];
  }
  try {
    likes = JSON.parse(row.likes_json) as Record<string, string[]>;
  } catch {
    likes = {};
  }
  try {
    matches = JSON.parse(row.matches_json) as string[];
  } catch {
    matches = [];
  }
  try {
    participants = JSON.parse(row.participants_json) as string[];
  } catch {
    participants = [];
  }
  return {
    code: row.code,
    config,
    deck,
    likes,
    matches,
    participants,
    updatedAt: row.updated_at,
  };
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'Database unavailable.' }, { status: 503 });
  }

  await purgeExpiredKinomatchRooms(db);

  const { code: rawCode } = await context.params;
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return NextResponse.json({ error: 'Invalid room code.' }, { status: 400 });
  }

  const row = await db
    .prepare('SELECT * FROM kinomatch_rooms WHERE code = ?')
    .bind(code)
    .first<RoomRow>();

  if (!row) {
    return NextResponse.json({ error: 'Комната не найдена или истёк срок (24 часа).' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, room: parseRoom(row) });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'Database unavailable.' }, { status: 503 });
  }

  await purgeExpiredKinomatchRooms(db);

  const { code: rawCode } = await context.params;
  const code = String(rawCode || '').trim().toUpperCase();
  const row = await db
    .prepare('SELECT * FROM kinomatch_rooms WHERE code = ?')
    .bind(code)
    .first<RoomRow>();

  if (!row) {
    return NextResponse.json({ error: 'Комната не найдена или устарела.' }, { status: 404 });
  }

  let body: {
    action?: 'join' | 'swipe';
    participantId?: string;
    movieId?: string;
    decision?: 'like' | 'pass';
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const participantId = String(body.participantId || '').trim().slice(0, 64);
  if (!participantId) {
    return NextResponse.json({ error: 'participantId required.' }, { status: 400 });
  }

  const room = parseRoom(row);
  if (!room.participants.includes(participantId)) {
    room.participants.push(participantId);
  }

  let newMatch: KinoItem | null = null;

  if (body.action === 'swipe' && body.movieId) {
    const movieId = String(body.movieId).trim();
    if (body.decision === 'like') {
      const currentLikes = new Set(room.likes[participantId] ?? []);
      currentLikes.add(movieId);
      room.likes[participantId] = Array.from(currentLikes);

      // Check if 2+ distinct participants liked this movieId
      const likersCount = Object.values(room.likes).filter((arr) => arr.includes(movieId)).length;
      if (likersCount >= 2 && !room.matches.includes(movieId)) {
        room.matches.push(movieId);
        newMatch = room.deck.find((item) => item.id === movieId) ?? null;
      }
    }
  }

  const now = Date.now();
  await db
    .prepare(
      `UPDATE kinomatch_rooms
       SET likes_json = ?, matches_json = ?, participants_json = ?, updated_at = ?
       WHERE code = ?`
    )
    .bind(
      JSON.stringify(room.likes),
      JSON.stringify(room.matches),
      JSON.stringify(room.participants),
      now,
      code
    )
    .run();

  return NextResponse.json({
    ok: true,
    newMatch,
    room: {
      ...room,
      updatedAt: now,
    },
  });
}
