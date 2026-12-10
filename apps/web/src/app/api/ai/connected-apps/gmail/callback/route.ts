import { NextRequest, NextResponse } from 'next/server';
import { isConnectedAppsGmailEnabled } from '@/lib/expoFlags';
import { exchangeAndSaveGmailCode, verifyGmailOAuthState } from '@/lib/gmailConnectedService';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')?.trim() || '';
  const stateRaw = req.nextUrl.searchParams.get('state')?.trim() || '';
  const state = verifyGmailOAuthState(stateRaw);
  const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in')
    .trim()
    .replace(/\/+$/, '');

  if (!code || !state || !isConnectedAppsGmailEnabled(state.listingId)) {
    return NextResponse.redirect(`${origin}/expo/dashboard?gmail=error`);
  }

  try {
    await exchangeAndSaveGmailCode({
      code,
      listingId: state.listingId,
      userId: state.userId,
    });
    return NextResponse.redirect(
      `${origin}/expo/dashboard?listingId=${encodeURIComponent(state.listingId)}&gmail=connected`
    );
  } catch (err: any) {
    console.error('[GET /api/ai/connected-apps/gmail/callback]:', err?.message || err);
    return NextResponse.redirect(
      `${origin}/expo/dashboard?listingId=${encodeURIComponent(state.listingId)}&gmail=error`
    );
  }
}
