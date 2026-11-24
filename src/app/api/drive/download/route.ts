import { NextRequest, NextResponse } from 'next/server';
import { getD1Database } from '@/lib/cloudflare';

/**
 * Streams an original-quality Google Drive image directly to the browser with
 * Content-Disposition: attachment so multi-file downloads work reliably on mobile & desktop.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get('fileId')?.trim();
  const fileName = searchParams.get('name')?.trim() || 'photo.jpg';
  const tripId = searchParams.get('tripId')?.trim();
  const token = searchParams.get('token')?.trim();

  if (!fileId || !tripId || !token) {
    return NextResponse.json({ error: 'Missing fileId, tripId, or token.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 unavailable.' }, { status: 503 });
  }

  const valid = await db
    .prepare(`SELECT id FROM trips WHERE id = ? AND share_token = ? LIMIT 1`)
    .bind(tripId, token)
    .first<{ id: string }>();

  if (!valid) {
    return NextResponse.json({ error: 'Invalid trip token.' }, { status: 403 });
  }

  try {
    const driveDirectUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    const upstream = await fetch(driveDirectUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000),
    });

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: `Не удалось скачать оригинал из Drive (HTTP ${upstream.status}).` },
        { status: 502 }
      );
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    // If Google returned an HTML warning page instead of the file, redirect user to Drive directly
    if (contentType.includes('text/html')) {
      return NextResponse.redirect(
        `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
        302
      );
    }

    const safeFileName = fileName.replace(/["\\\r\n]/g, '_');

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${safeFileName}"`,
        'Cache-Control': 'private, max-age=300',
      },
    });
  } catch (err) {
    console.error('[api/drive/download] failed:', err);
    return NextResponse.json({ error: 'Ошибка скачивания файла.' }, { status: 500 });
  }
}
