import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';
import { parseIcsEventsForDate } from '@/lib/ics-parser';

const ICS_CACHE_TTL_SEC = 720; // 12 minutes
const ICS_CACHE_KEY = 'https://gcal-ics-cache.bbtr.cz/feed-v1';

function getTodayPragueISO(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Prague',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

async function fetchIcsWithCache(icsUrl: string, forceRefresh: boolean): Promise<{ text: string; cached: boolean }> {
  const cfCache =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheReq = new Request(ICS_CACHE_KEY, { method: 'GET' });

  if (cfCache && !forceRefresh) {
    const hit = await cfCache.match(cacheReq);
    if (hit) {
      return { text: await hit.text(), cached: true };
    }
  }

  const upstream = await fetch(icsUrl, {
    headers: { Accept: 'text/calendar, text/plain, */*' },
    redirect: 'follow',
  });

  if (!upstream.ok) {
    throw new Error(`Google Calendar ICS returned HTTP ${upstream.status}`);
  }

  const text = await upstream.text();

  if (cfCache) {
    const toStore = new Response(text, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Cache-Control': `public, max-age=${ICS_CACHE_TTL_SEC}`,
      },
    });
    try {
      await cfCache.put(cacheReq, toStore);
    } catch {
      // Cache API put is best-effort
    }
  }

  return { text, cached: false };
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const rawDate = (url.searchParams.get('date') || '').trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getTodayPragueISO();
  const forceRefresh = url.searchParams.get('refresh') === '1';

  const icsUrl = (getServerEnv('GCAL_ICS_URL') || '').trim();
  if (!icsUrl) {
    return NextResponse.json({
      ok: true,
      configured: false,
      date,
      events: [],
    });
  }

  try {
    const { text, cached } = await fetchIcsWithCache(icsUrl, forceRefresh);
    const events = parseIcsEventsForDate(text, date);

    return NextResponse.json(
      {
        ok: true,
        configured: true,
        cached,
        date,
        events,
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=60',
        },
      }
    );
  } catch (err) {
    console.error('[api/calendar/events] Error:', err);
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        date,
        events: [],
        error: String(err),
      },
      { status: 502 }
    );
  }
}
