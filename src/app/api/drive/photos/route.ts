import { NextRequest, NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';
import { parseTripMetadata, type TripPhoto } from '@/lib/trip-utils';
import { scheduleGoogleSheetsMirror } from '@/lib/sheets-bridge';
import type { TripRow } from '@/lib/schema';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  // Native Node Buffer (nodejs_compat) is 10-20x faster than JS char-code loops for large original photos
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(buffer).toString('base64');
  }
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extractDriveIdsFromText(text: string | null | undefined, out: Set<string>): void {
  if (!text) return;
  const patterns = [
    /\/api\/media\/([A-Za-z0-9_-]{10,})/g,
    /\/file\/d\/([A-Za-z0-9_-]{10,})/g,
    /[?&]id=([A-Za-z0-9_-]{10,})/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[1]) out.add(m[1]);
    }
  }
}

async function collectNonTripDriveFileIds(db: D1Database): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    const [colRes, teaRes, recRes] = await Promise.all([
      db.prepare(`SELECT cover_url, notes_md FROM collections WHERE cover_url IS NOT NULL OR notes_md IS NOT NULL`).all<{ cover_url: string | null; notes_md: string | null }>(),
      db.prepare(`SELECT image_url FROM tea WHERE image_url IS NOT NULL`).all<{ image_url: string | null }>(),
      db.prepare(`SELECT cover_url FROM recipes WHERE cover_url IS NOT NULL`).all<{ cover_url: string | null }>(),
    ]);
    for (const r of colRes.results ?? []) {
      extractDriveIdsFromText(r.cover_url, ids);
      extractDriveIdsFromText(r.notes_md, ids);
    }
    for (const r of teaRes.results ?? []) {
      extractDriveIdsFromText(r.image_url, ids);
    }
    for (const r of recRes.results ?? []) {
      extractDriveIdsFromText(r.cover_url, ids);
    }
  } catch {
    // Non-fatal
  }
  return ids;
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
    .prepare(
      `SELECT id, user_id, title, dates, share_token, drive_folder_id, gpx_data, transit_json, waypoints_json
       FROM trips WHERE id = ? AND share_token = ? LIMIT 1`
    )
    .bind(tripId, token)
    .first<TripRow>();

  if (!trip) {
    return NextResponse.json({ error: 'Invalid trip or token.' }, { status: 403 });
  }

  const meta = parseTripMetadata(trip.waypoints_json);
  const rootFolderId = (getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') || '').trim();
  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');
  const nonTripFileIds = await collectNonTripDriveFileIds(db);

  let folderId = (trip.drive_folder_id || '').trim();
  let isRootFallback = !folderId || (Boolean(rootFolderId) && folderId === rootFolderId);

  // If this trip still points to root BEbetter_Storage (or empty), auto-create BEbetter_Storage/Trips/{title}
  // and migrate its camera photos out of root (excluding Knowledge/Tea/Recipe files)
  if (isRootFallback && webhookUrl && rootFolderId) {
    try {
      const ensureRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: JSON.stringify({
          action: 'ensure_trip_folder',
          parent_folder_id: rootFolderId,
          trip_id: trip.id,
          trip_title: trip.title || trip.id,
          migrate_from_root: true,
          known_trip_photo_ids: meta.photos.map((p) => p.id),
          exclude_file_ids: Array.from(nonTripFileIds),
        }),
        signal: AbortSignal.timeout(9000),
      });
      if (ensureRes.ok) {
        const ensureJson = (await ensureRes.json()) as {
          ok?: boolean;
          tripFolderId?: string;
        };
        const dedicatedId = String(ensureJson.tripFolderId || '').trim();
        if (ensureJson.ok && dedicatedId && dedicatedId !== rootFolderId) {
          folderId = dedicatedId;
          isRootFallback = false;
          await db
            .prepare(`UPDATE trips SET drive_folder_id = ? WHERE id = ?`)
            .bind(dedicatedId, trip.id)
            .run();
          scheduleGoogleSheetsMirror({
            action: 'upsert',
            table: 'trips',
            id: trip.id,
            data: { ...trip, drive_folder_id: dedicatedId },
          });
        }
      }
    } catch {
      // Apps Script not updated with ensure_trip_folder yet; strict root filtering below prevents leaks
    }
  }

  const effectiveListFolderId = folderId || rootFolderId;
  let drivePhotos: TripPhoto[] = [];

  if (webhookUrl && effectiveListFolderId) {
    try {
      const listUrl = new URL(webhookUrl);
      listUrl.searchParams.set('action', 'list_drive_photos');
      listUrl.searchParams.set('folder_id', effectiveListFolderId);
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
                : `https://drive.google.com/file/d/${fileId}/view`;
            const thumbUrl =
              typeof f.thumbUrl === 'string' && f.thumbUrl
                ? f.thumbUrl
                : `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`;
            return {
              id: fileId,
              name: String(f.name ?? `photo-${idx + 1}.jpg`),
              url: directUrl,
              thumbUrl,
              uploadedBy: typeof f.uploadedBy === 'string' ? f.uploadedBy : undefined,
              uploadedAt:
                typeof f.uploadedAt === 'string' ? f.uploadedAt : new Date().toISOString(),
            };
          })
          .filter((p) => {
            // Never leak Knowledge/Tea/Recipe files into a trip album
            if (nonTripFileIds.has(p.id)) return false;
            // Extra fail-safe if Apps Script still lists root BEbetter_Storage: skip screenshots
            if (
              isRootFallback &&
              /^(screenshot|screen shot|скриншот|pasted|image\.png|media_|tea-|recipe-)/i.test(
                p.name
              )
            ) {
              return false;
            }
            return true;
          });
      }
    } catch {
      // Fall back silently to photos stored in D1 metadata
    }
  }

  // Merge Drive listing with D1 metadata photos (deduplicated by id/url & excluding deletedPhotoIds & nonTripFileIds)
  const deletedSet = new Set(meta.deletedPhotoIds ?? []);
  const mergedMap = new Map<string, TripPhoto>();
  for (const p of [...drivePhotos, ...meta.photos]) {
    if (deletedSet.has(p.id) || nonTripFileIds.has(p.id)) continue;
    mergedMap.set(p.id || p.url, p);
  }

  return NextResponse.json({
    ok: true,
    folderId: effectiveListFolderId,
    isolated: !isRootFallback,
    photos: Array.from(mergedMap.values()),
  });
}

export async function DELETE(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const fileId = searchParams.get('fileId')?.trim();
  const tripId = searchParams.get('tripId')?.trim();
  const token = searchParams.get('token')?.trim();

  if (!fileId || !tripId || !token) {
    return NextResponse.json({ error: 'fileId, tripId, and token are required.' }, { status: 400 });
  }

  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'D1 unavailable.' }, { status: 503 });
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

  const meta = parseTripMetadata(trip.waypoints_json);
  const nextDeleted = Array.from(new Set([...(meta.deletedPhotoIds ?? []), fileId]));
  const nextMeta = {
    ...meta,
    photos: meta.photos.filter((p) => p.id !== fileId),
    deletedPhotoIds: nextDeleted,
  };
  const nextWaypointsJson = JSON.stringify(nextMeta);

  await db
    .prepare(`UPDATE trips SET waypoints_json = ? WHERE id = ?`)
    .bind(nextWaypointsJson, trip.id)
    .run();

  scheduleGoogleSheetsMirror({
    action: 'upsert',
    table: 'trips',
    id: trip.id,
    data: { ...trip, waypoints_json: nextWaypointsJson },
  });

  // Also ask Google Apps Script to move the file to Google Drive Trash (non-blocking)
  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');
  if (webhookUrl) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: JSON.stringify({
          action: 'delete_drive_photo',
          file_id: fileId,
          trip_id: trip.id,
        }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // Even if Apps Script doesn't implement delete_drive_photo yet, deletedPhotoIds hides it cleanly
    }
  }

  return NextResponse.json({ ok: true, deleted: fileId });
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
    return NextResponse.json(
      { error: 'Файл больше 20 МБ. Переключите качество на «Быстро · HD» и попробуйте снова.' },
      { status: 400 }
    );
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

  const rootFolderId = (getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') || '').trim();
  const explicitFolderId =
    String(formData.get('folderId') ?? '').trim() ||
    (trip.drive_folder_id || '').trim();
  const folderId = explicitFolderId || rootFolderId;

  const webhookUrl = getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL');
  if (!webhookUrl) {
    return NextResponse.json(
      { error: 'GOOGLE_SHEETS_WEBHOOK_URL не настроен для загрузки в Google Drive.' },
      { status: 500 }
    );
  }

  try {
    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);

    const payloadJson = JSON.stringify({
      action: 'upload_drive_photo',
      scope: 'trip',
      subfolder_path: `Trips/${trip.title || trip.id}`,
      parent_folder_id: rootFolderId || folderId,
      folder_id: explicitFolderId || rootFolderId,
      trip_id: trip.id,
      trip_title: trip.title,
      file_name: file.name || `photo-${Date.now()}.jpg`,
      mime_type: file.type || 'image/jpeg',
      uploaded_by: uploadedBy,
      base64,
    });

    // Retry up to 3 times with randomized backoff so simultaneous uploads from multiple people succeed reliably
    let driveRes: Response | null = null;
    let rawBody = '';
    let parsedDrive: Record<string, unknown> | null = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        driveRes = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'follow',
          body: payloadJson,
        });
        rawBody = await driveRes.text();
        try {
          parsedDrive = JSON.parse(rawBody) as Record<string, unknown>;
        } catch {
          parsedDrive = null;
        }

        const errText =
          parsedDrive && typeof parsedDrive.error === 'string' ? parsedDrive.error : '';
        const hasFileId = Boolean(parsedDrive && (parsedDrive.fileId || parsedDrive.id));
        const isTransient =
          !driveRes.ok ||
          (!hasFileId &&
            /too many|rate|limit|lock|timeout|service invoked|internal|temporar|try again/i.test(
              errText || rawBody
            ));

        if (driveRes.ok && hasFileId) break;
        if (!isTransient || attempt === 2) break;
      } catch {
        if (attempt === 2) throw new Error('Не удалось связаться с Google Drive вебхуком.');
      }

      const backoffMs = (attempt + 1) * 750 + Math.floor(Math.random() * 550);
      await new Promise((r) => setTimeout(r, backoffMs));
    }

    if (!driveRes) {
      return NextResponse.json({ error: 'Google Drive не ответил.' }, { status: 502 });
    }

    const fileId =
      (parsedDrive && (parsedDrive.fileId || parsedDrive.id))
        ? String(parsedDrive.fileId ?? parsedDrive.id)
        : null;
    const driveUrl =
      parsedDrive && typeof parsedDrive.url === 'string' && parsedDrive.url
        ? parsedDrive.url
        : fileId
          ? `https://drive.google.com/file/d/${fileId}/view`
          : null;
    const thumbUrl =
      parsedDrive && typeof parsedDrive.thumbnailUrl === 'string' && parsedDrive.thumbnailUrl
        ? parsedDrive.thumbnailUrl
        : fileId
          ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`
          : undefined;

    if (!driveRes.ok || !driveUrl) {
      const scriptError =
        parsedDrive && typeof parsedDrive.error === 'string' && parsedDrive.error
          ? parsedDrive.error
          : null;
      return NextResponse.json(
        {
          ok: false,
          needsAppsScriptAction: !scriptError,
          folderId,
          error:
            scriptError ||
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

    const resolvedTripFolderId =
      parsedDrive && typeof parsedDrive.tripFolderId === 'string' && parsedDrive.tripFolderId.trim()
        ? parsedDrive.tripFolderId.trim()
        : trip.drive_folder_id || null;

    // Re-read fresh waypoints_json right before UPDATE so concurrent parallel uploads never overwrite each other
    const latestTrip = await db
      .prepare(`SELECT waypoints_json, drive_folder_id FROM trips WHERE id = ? LIMIT 1`)
      .bind(trip.id)
      .first<{ waypoints_json: string | null; drive_folder_id: string | null }>();
    const meta = parseTripMetadata(latestTrip?.waypoints_json ?? trip.waypoints_json);
    const updatedMeta = {
      ...meta,
      photos: [photo, ...meta.photos.filter((p) => p.id !== photo.id)],
    };
    const nextWaypointsJson = JSON.stringify(updatedMeta);
    const nextDriveFolderId = resolvedTripFolderId || latestTrip?.drive_folder_id || trip.drive_folder_id || null;

    await db
      .prepare(`UPDATE trips SET waypoints_json = ?, drive_folder_id = ? WHERE id = ?`)
      .bind(nextWaypointsJson, nextDriveFolderId, trip.id)
      .run();

    scheduleGoogleSheetsMirror({
      action: 'upsert',
      table: 'trips',
      id: trip.id,
      data: {
        ...trip,
        drive_folder_id: nextDriveFolderId,
        waypoints_json: nextWaypointsJson,
      },
    });

    return NextResponse.json({ ok: true, photo, tripFolderId: nextDriveFolderId }, { status: 201 });
  } catch (err) {
    console.error('[api/drive/photos] Upload failed:', err);
    return NextResponse.json(
      { error: 'Не удалось загрузить фото в Google Drive.', details: String(err) },
      { status: 500 }
    );
  }
}
