import { NextRequest, NextResponse } from 'next/server';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { isConnectedAppsGmailEnabled } from '@/lib/expoFlags';
import {
  buildGmailAuthUrl,
  disconnectGmail,
  getGmailConnectionStatus,
} from '@/lib/gmailConnectedService';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const listingId = req.nextUrl.searchParams.get('listingId')?.trim() || '';
    if (!listingId) {
      return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });
    }
    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const enabled = isConnectedAppsGmailEnabled(listingId);
    if (!enabled) {
      return NextResponse.json({ success: true, enabled: false, connected: false, email: null, authUrl: null });
    }
    const effectiveUserId = access.userId || (access.isSuperAdmin ? access.listing.userId : null);
    const status = await getGmailConnectionStatus(listingId);
    const authUrl = effectiveUserId ? buildGmailAuthUrl({ listingId, userId: effectiveUserId }) : null;
    return NextResponse.json({
      success: true,
      enabled: true,
      connected: status.connected,
      email: status.email,
      scopes: status.scopes,
      authUrl,
    });
  } catch (err: any) {
    console.error('[GET /api/ai/connected-apps/gmail]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to check Gmail status' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const listingId = req.nextUrl.searchParams.get('listingId')?.trim() || '';
    if (!listingId) {
      return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });
    }
    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    await disconnectGmail(listingId);
    return NextResponse.json({ success: true, connected: false });
  } catch (err: any) {
    console.error('[DELETE /api/ai/connected-apps/gmail]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to disconnect Gmail' }, { status: 500 });
  }
}
