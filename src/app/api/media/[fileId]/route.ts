import { NextRequest, NextResponse } from 'next/server';

/**
 * Streams or redirects Google Drive media files stored in Knowledge_Media.
 * - Images (?kind=image or ?thumb=1): redirects to optimized Google Drive thumbnail (w1200 / w2000).
 * - Videos (?kind=video or ?raw=1): proxies stream with full HTTP Range / 206 Partial Content support
 *   for smooth seeking in iOS Safari and Chrome <video controls playsInline>.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId: rawId } = await context.params;
  const fileId = decodeURIComponent(rawId || '').trim();

  if (!fileId || !/^[a-zA-Z0-9_-]{8,120}$/.test(fileId)) {
    return NextResponse.json({ error: 'Invalid Google Drive fileId.' }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const kind = (searchParams.get('kind') || '').toLowerCase();
  const isThumb = searchParams.get('thumb') === '1';
  const isRaw = searchParams.get('raw') === '1';
  const size = searchParams.get('sz') || 'w1200';

  // Fast CDN thumbnail redirect for images & video posters
  if (isThumb || (kind === 'image' && !isRaw)) {
    const thumbUrl = `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=${encodeURIComponent(size)}`;
    return NextResponse.redirect(thumbUrl, 302);
  }

  // Video or raw binary stream proxy with HTTP Range support
  const rangeHeader = request.headers.get('range');
  const upstreamHeaders: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (compatible; BEbetterMediaProxy/1.0)',
  };
  if (rangeHeader) {
    upstreamHeaders['Range'] = rangeHeader;
  }

  const driveUrls = [
    `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}&confirm=t`,
  ];

  for (const targetUrl of driveUrls) {
    try {
      const upstream = await fetch(targetUrl, {
        method: 'GET',
        headers: upstreamHeaders,
        redirect: 'follow',
      });

      if (!upstream.ok && upstream.status !== 206) {
        continue;
      }

      const contentType = upstream.headers.get('content-type') || '';
      // If Google returned an HTML virus-scan warning page instead of the media stream, try next URL
      if (contentType.includes('text/html')) {
        continue;
      }

      const respHeaders = new Headers();
      respHeaders.set(
        'Content-Type',
        contentType || (kind === 'video' ? 'video/mp4' : 'application/octet-stream')
      );
      respHeaders.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      respHeaders.set('Cache-Control', 'private, max-age=3600');

      const contentLength = upstream.headers.get('content-length');
      if (contentLength) respHeaders.set('Content-Length', contentLength);

      const contentRange = upstream.headers.get('content-range');
      if (contentRange) respHeaders.set('Content-Range', contentRange);

      return new NextResponse(upstream.body, {
        status: upstream.status === 206 ? 206 : 200,
        headers: respHeaders,
      });
    } catch {
      // Try fallback URL
    }
  }

  // Graceful fallback to Google Drive viewer if direct stream was blocked
  return NextResponse.redirect(
    `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`,
    302
  );
}
