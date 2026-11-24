import { NextRequest, NextResponse } from 'next/server';
import { getGoogleOAuthConfig, GMAIL_SCOPES } from '@/lib/gmail-auth';

export async function GET(request: NextRequest) {
  const cfg = getGoogleOAuthConfig();
  const origin = new URL(request.url).origin;

  if (!cfg) {
    return NextResponse.redirect(`${origin}/business?gmail_error=missing_config`);
  }

  const redirectUri = `${origin}/api/gmail/callback`;
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GMAIL_SCOPES);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');

  return NextResponse.redirect(authUrl.toString());
}
