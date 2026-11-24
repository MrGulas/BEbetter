import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const cleanCode = code.trim().toUpperCase().slice(0, 8);
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ ok: false, error: 'D1 unavailable.' }, { status: 503 });
  }

  const existing = await db
    .prepare('SELECT code FROM watch_rooms WHERE code = ? LIMIT 1')
    .bind(cleanCode)
    .first<{ code: string }>();

  if (!existing) {
    return NextResponse.json({ ok: false, error: 'Комната не найдена.' }, { status: 404 });
  }

  const now = new Date().toISOString();
  await db
    .prepare("UPDATE watch_rooms SET status = 'playing', updated_at = ? WHERE code = ?")
    .bind(now, cleanCode)
    .run();

  return NextResponse.json({ ok: true, code: cleanCode, status: 'playing', updatedAt: now });
}
