import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/cloudflare';

export async function GET(request: NextRequest) {
  const clientId = (getServerEnv('POLAR_CLIENT_ID') || '').trim();
  const origin = request.nextUrl.origin;

  if (!clientId) {
    return NextResponse.redirect(new URL('/sport?polar_error=missing_config', origin));
  }

  const redirectUri = origin.includes('bbtr.cz')
    ? 'https://bbtr.cz/api/polar/callback'
    : `${origin}/api/polar/callback`;

  const authUrl = new URL('https://flow.polar.com/oauth2/authorization');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'accesslink.read_all');

  return NextResponse.redirect(authUrl.toString());
}
