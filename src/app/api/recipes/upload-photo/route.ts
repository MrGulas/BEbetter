import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';

const LIFESTYLE_MEDIA_FOLDER = 'Lifestyle_Media';
const MAX_BYTES = 15 * 1024 * 1024;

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

export async function POST(request: NextRequest) {
  const webhookUrl = (getServerEnv('GOOGLE_SHEETS_WEBHOOK_URL') || '').trim();
  const rootFolderId = (getServerEnv('NEXT_PUBLIC_DRIVE_FOLDER_ID') || '').trim();

  if (!webhookUrl || !rootFolderId) {
    return NextResponse.json(
      { error: 'Google Drive не настроен в Cloudflare Worker.' },
      { status: 500 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!file || !(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Выберите изображение для загрузки.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Фото превышает лимит 15 МБ.' }, { status: 400 });
  }

  try {
    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    const payload = JSON.stringify({
      action: 'upload_drive_photo',
      scope: 'lifestyle',
      subfolder_path: LIFESTYLE_MEDIA_FOLDER,
      parent_folder_id: rootFolderId,
      folder_id: rootFolderId,
      trip_id: 'lifestyle_media',
      trip_title: LIFESTYLE_MEDIA_FOLDER,
      file_name: file.name || `recipe-${Date.now()}.jpg`,
      mime_type: file.type || 'image/jpeg',
      uploaded_by: 'owner',
      base64,
    });

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      body: payload,
    });
    const raw = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      parsed = null;
    }

    const fileId = String(parsed?.fileId ?? parsed?.id ?? '').trim();
    if (!res.ok || !fileId) {
      return NextResponse.json(
        { error: String(parsed?.error || `Google Drive HTTP ${res.status}`) },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      fileId,
      imageUrl: `/api/media/${encodeURIComponent(fileId)}?kind=image`,
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
