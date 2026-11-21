import { NextRequest, NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';
import { parseTripMetadata, type TripPhoto } from '@/lib/trip-utils';
import { scheduleGoogleSheetsMirror } from '@/lib/sheets-bridge';
import type { TripRow } from '@/lib/schema';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const tripId = searchParams.get('tripId');
  const token = searchParams.get('token');

  if (!tripId || !token) {
    return NextResponse.json({ error: 'tripId and token are required.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 unavailable.' }, { status: 503 });
  }

  const trip = await db
    .prepare(`SELECT id, drive_folder_id, waypoints_json FROM trips WHERE id = ? AND share_token = ? LIMIT 1`)
    .bind(tripId, token)
    .first<TripRow>();

  if (!trip) {
    return NextResponse.json({ error: 'Invalid trip or token.' }, { status: 403 });
  }

  const meta = parseTripMetadata(trip.waypoints_json);
  const folderId = trip.drive_folder_id || getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') || '';
  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');

  let drivePhotos: TripPhoto[] = [];

  if (webhookUrl && folderId) {
    try {
      const listUrl = new URL(webhookUrl);
      listUrl.searchParams.set('action', 'list_drive_photos');
      listUrl.searchParams.set('folder_id', folderId);
      const res = await fetch(listUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'follow',
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          photos?: Array<Record<string, unknown>>;
          files?: Array<Record<string, unknown>>;
        };
        const rawList = Array.isArray(json.photos)
          ? json.photos
          : Array.isArray(json.files)
            ? json.files
            : [];
        drivePhotos = rawList
          .filter((f) => f && typeof f === 'object' && (f.url || f.id))
          .map((f, idx) => {
            const fileId = String(f.id ?? f.fileId ?? `drive-${idx}`);
            const directUrl =
              typeof f.url === 'string' && f.url
                ? f.url
                : `https://drive.google.com/uc?export=view&id=${fileId}`;
            const thumbUrl =
              typeof f.thumbUrl === 'string' && f.thumbUrl
                ? f.thumbUrl
                : `https://drive.google.com/thumbnail?id=${fileId}&sz=w1000`;
            return {
              id: fileId,
              name: String(f.name ?? `photo-${idx + 1}.jpg`),
              url: directUrl,
              thumbUrl,
              uploadedBy: typeof f.uploadedBy === 'string' ? f.uploadedBy : undefined,
              uploadedAt:
                typeof f.uploadedAt === 'string' ? f.uploadedAt : new Date().toISOString(),
            };
          });
      }
    } catch {
      // Fall back silently to photos stored in D1 metadata
    }
  }

  // Merge Drive listing with D1 metadata photos (deduplicated by id/url)
  const mergedMap = new Map<string, TripPhoto>();
  for (const p of [...drivePhotos, ...meta.photos]) {
    mergedMap.set(p.id || p.url, p);
  }

  return NextResponse.json({
    ok: true,
    folderId,
    photos: Array.from(mergedMap.values()),
  });
}

export async function POST(request: NextRequest) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 unavailable.' }, { status: 503 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data.' }, { status: 400 });
  }

  const tripId = String(formData.get('tripId') ?? '');
  const token = String(formData.get('token') ?? '');
  const uploadedBy = String(formData.get('uploadedBy') ?? 'Friend').trim() || 'Friend';
  const file = formData.get('file');

  if (!tripId || !token || !file || !(file instanceof File)) {
    return NextResponse.json({ error: 'tripId, token, and original image file are required.' }, { status: 400 });
  }

  if (file.size > 20 * 1024 * 1024) {
    return NextResponse.json({ error: 'Максимальный размер одного фото — 20 МБ.' }, { status: 400 });
  }

  const trip = await db
    .prepare(
      `SELECT id, user_id, title, dates, share_token, drive_folder_id, gpx_data, transit_json, waypoints_json
       FROM trips WHERE id = ? AND share_token = ? LIMIT 1`
    )
    .bind(tripId, token)
    .first<TripRow>();

  if (!trip) {
    return NextResponse.json({ error: 'Invalid trip or token.' }, { status: 403 });
  }

  const folderId =
    String(formData.get('folderId') ?? '').trim() ||
    trip.drive_folder_id ||
    getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') ||
    '';

  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');
  if (!webhookUrl) {
    return NextResponse.json(
      { error: 'GOOGLE_SHEETS_WEBHOOK_URL не настроен для загрузки в Google Drive.' },
      { status: 500 }
    );
  }

  try {
    // Original binary quality — zero compression!
    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);

    const driveRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: JSON.stringify({
        action: 'upload_drive_photo',
        folder_id: folderId,
        trip_id: trip.id,
        trip_title: trip.title,
        file_name: file.name || `photo-${Date.now()}.jpg`,
        mime_type: file.type || 'image/jpeg',
        uploaded_by: uploadedBy,
        base64,
      }),
    });

    const rawBody = await driveRes.text();
    let parsedDrive: Record<string, unknown> | null = null;
    try {
      parsedDrive = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      parsedDrive = null;
    }

    const fileId =
      (parsedDrive && (parsedDrive.fileId || parsedDrive.id))
        ? String(parsedDrive.fileId ?? parsedDrive.id)
        : null;
    const driveUrl =
      parsedDrive && typeof parsedDrive.url === 'string' && parsedDrive.url
        ? parsedDrive.url
        : fileId
          ? `https://drive.google.com/uc?export=view&id=${fileId}`
          : null;
    const thumbUrl =
      parsedDrive && typeof parsedDrive.thumbnailUrl === 'string' && parsedDrive.thumbnailUrl
        ? parsedDrive.thumbnailUrl
        : fileId
          ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1000`
          : undefined;

    if (!driveRes.ok || !driveUrl) {
      return NextResponse.json(
        {
          ok: false,
          needsAppsScriptAction: true,
          folderId,
          error:
            'Google Apps Script не вернул ссылку на файл (убедитесь, что в вебхуке добавлен обработчик action: "upload_drive_photo").',
          details: rawBody.slice(0, 220),
        },
        { status: 502 }
      );
    }

    const photo: TripPhoto = {
      id: fileId || crypto.randomUUID(),
      name: file.name || 'photo.jpg',
      url: driveUrl,
      thumbUrl: thumbUrl || driveUrl,
      uploadedBy,
      uploadedAt: new Date().toISOString(),
      sizeBytes: file.size,
    };

    // Persist photo reference into trips.waypoints_json in D1
    const meta = parseTripMetadata(trip.waypoints_json);
    const updatedMeta = {
      ...meta,
      photos: [photo, ...meta.photos.filter((p) => p.id !== photo.id)],
    };
    const nextWaypointsJson = JSON.stringify(updatedMeta);

    await db
      .prepare(`UPDATE trips SET waypoints_json = ? WHERE id = ?`)
      .bind(nextWaypointsJson, trip.id)
      .run();

    scheduleGoogleSheetsMirror({
      action: 'upsert',
      table: 'trips',
      id: trip.id,
      data: {
        ...trip,
        waypoints_json: nextWaypointsJson,
      },
    });

    return NextResponse.json({ ok: true, photo }, { status: 201 });
  } catch (err) {
    console.error('[api/drive/photos] Upload failed:', err);
    return NextResponse.json(
      { error: 'Не удалось загрузить фото в Google Drive.', details: String(err) },
      { status: 500 }
    );
  }
}
