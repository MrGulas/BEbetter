import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';

export async function GET(request: NextRequest) {
  const clientId = (getServerEnv('STRAVA_CLIENT_ID') || '').trim();
  const origin = request.nextUrl.origin;

  if (!clientId) {
    return NextResponse.redirect(new URL('/sport?strava_error=missing_config', origin));
  }

  const redirectUri = origin.includes('bbtr.cz')
    ? 'https://bbtr.cz/api/strava/callback'
    : `${origin}/api/strava/callback`;

  const authUrl = new URL('https://www.strava.com/oauth/authorize');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('approval_prompt', 'auto');
  authUrl.searchParams.set('scope', 'read,activity:read_all');

  return NextResponse.redirect(authUrl.toString());
}
