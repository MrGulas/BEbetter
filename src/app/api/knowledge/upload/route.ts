import { NextRequest, NextResponse } from 'next/server';
import { getD1Database, getServerEnv } from '@/lib/cloudflare';
import { buildUpsertStatement, scheduleGoogleSheetsMirror } from '@/lib/sheets-bridge';

const KNOWLEDGE_FOLDER_NAME = 'Knowledge_Media';
const MAX_FILE_BYTES = 35 * 1024 * 1024; // 35 MB safety limit per file in Worker

function arrayBufferToBase64(buffer: ArrayBuffer): string {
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

function formatFileSizeMB(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function formatDefaultTitle(fileName: string, isVideo: boolean): string {
  const cleanBase = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  const isGeneric =
    !cleanBase ||
    /^(image|img|photo|screenshot|pasted|blob|video|vid|mov|mp4|pxl|dsc|whatsapp|telegram)[\s\d]*$/i.test(
      cleanBase
    );

  if (!isGeneric && cleanBase.length >= 3) {
    return cleanBase.slice(0, 90);
  }

  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Prague',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    return `${isVideo ? 'Видео' : 'Скриншот'} ${get('day')}.${get('month')} ${get('hour')}:${get('minute')}`;
  } catch {
    return isVideo ? 'Видео из галереи' : 'Скриншот';
  }
}

async function uploadFileToDriveWebhook(params: {
  webhookUrl: string;
  rootFolderId: string;
  fileName: string;
  mimeType: string;
  base64: string;
}): Promise<{ fileId: string; folderId?: string }> {
  const payloadJson = JSON.stringify({
    action: 'upload_drive_photo',
    scope: 'knowledge',
    subfolder_path: KNOWLEDGE_FOLDER_NAME,
    parent_folder_id: params.rootFolderId,
    folder_id: params.rootFolderId,
    trip_id: 'knowledge_media',
    trip_title: KNOWLEDGE_FOLDER_NAME,
    file_name: params.fileName,
    mime_type: params.mimeType,
    uploaded_by: 'owner',
    base64: params.base64,
  });

  let lastError = 'Не удалось загрузить файл на Google Drive.';

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(params.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        body: payloadJson,
      });
      const rawBody = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      const fileId = String(parsed?.fileId ?? parsed?.id ?? '').trim();
      if (res.ok && fileId) {
        return {
          fileId,
          folderId: typeof parsed?.folderId === 'string' ? parsed.folderId : undefined,
        };
      }

      const errText =
        parsed && typeof parsed.error === 'string'
          ? parsed.error
          : `Google Drive webhook HTTP ${res.status}`;
      lastError = errText;

      const transient =
        !res.ok || /timeout|rate|busy|lock|service invoked|unavailable/i.test(errText);
      if (!transient || attempt === 2) break;
    } catch (err) {
      lastError = String(err);
      if (attempt === 2) break;
    }
    await new Promise((r) => setTimeout(r, 700 + attempt * 800));
  }

  throw new Error(lastError);
}

export async function POST(request: NextRequest) {
  const db = getD1Database();
  if (!db) {
    return NextResponse.json({ error: 'Cloudflare D1 unavailable.' }, { status: 503 });
  }

  const webhookUrl = (getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL') || '').trim();
  const rootFolderId = (getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') || '').trim();

  if (!webhookUrl || !rootFolderId) {
    return NextResponse.json(
      {
        error:
          'GOOGLE_SHEETS_WEBHOOK_URL или NEXT_PUBLIC_DRIVE_FOLDER_ID не настроены в Cloudflare Worker.',
      },
      { status: 500 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data.' }, { status: 400 });
  }

  const rawFiles = [
    ...formData.getAll('files'),
    ...formData.getAll('file'),
  ].filter((item): item is File => item instanceof File && item.size > 0);

  if (rawFiles.length === 0) {
    return NextResponse.json({ error: 'Не передан ни один файл.' }, { status: 400 });
  }

  const customTitle = String(formData.get('title') ?? '').trim();
  const customType = String(formData.get('collection_type') ?? '').trim();
  const customTags = String(formData.get('category_tags') ?? '').trim();
  const customDuration = Number(formData.get('duration_min') ?? 0) || 0;
  const customNotes = String(formData.get('notes_md') ?? '').trim();
  const customStatus = String(formData.get('status') ?? 'inbox').trim() || 'inbox';

  const createdItems: Record<string, unknown>[] = [];
  const errors: Array<{ file: string; error: string }> = [];

  for (const file of rawFiles) {
    if (file.size > MAX_FILE_BYTES) {
      errors.push({
        file: file.name,
        error: `Файл превышает лимит 35 МБ (${formatFileSizeMB(file.size)}).`,
      });
      continue;
    }

    const mime = file.type || (/\.(mp4|mov|webm|m4v)$/i.test(file.name) ? 'video/mp4' : 'image/jpeg');
    const isVideo = mime.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const base64 = arrayBufferToBase64(buffer);
      const safeName = file.name || `${isVideo ? 'reel' : 'screenshot'}-${Date.now()}.${isVideo ? 'mp4' : 'png'}`;

      const uploaded = await uploadFileToDriveWebhook({
        webhookUrl,
        rootFolderId,
        fileName: safeName,
        mimeType: mime,
        base64,
      });

      const kind = isVideo ? 'video' : 'image';
      const proxyCoverUrl = `/api/media/${encodeURIComponent(uploaded.fileId)}?kind=${kind}`;
      const sizeStr = formatFileSizeMB(file.size);
      const itemTitle =
        rawFiles.length === 1 && customTitle
          ? customTitle
          : formatDefaultTitle(safeName, isVideo);

      const rowPayload: Record<string, unknown> = {
        id: crypto.randomUUID(),
        collection_type: customType || (isVideo ? 'video' : 'resource'),
        title: itemTitle,
        subtitle: `${isVideo ? 'Видео' : 'Скриншот'} • ${sizeStr}`,
        category_tags: customTags || null,
        mood_tags: null,
        rating: null,
        duration_min: customDuration > 0 ? customDuration : isVideo ? 10 : 5,
        status: customStatus,
        cover_url: proxyCoverUrl,
        notes_md: customNotes || null,
        added_by: 'owner',
        created_at: new Date().toISOString(),
      };

      const { statement, record, pkValue } = buildUpsertStatement(db, 'collections', rowPayload);
      await statement.run();

      scheduleGoogleSheetsMirror({
        action: 'upsert',
        table: 'collections',
        id: pkValue,
        data: record,
      });

      createdItems.push(record);
    } catch (err) {
      errors.push({ file: file.name, error: String(err) });
    }
  }

  if (createdItems.length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: errors[0]?.error || 'Не удалось загрузить файлы на Google Drive.',
        errors,
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    items: createdItems,
    errors,
  });
}
