import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { getUserUnreadSummary } from '@/lib/whatsappInboxService';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const sync = searchParams.get('sync') !== '0';
    const summary = await getUserUnreadSummary(userId, sync);

    return NextResponse.json(
      { success: true, ...summary },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/unread]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load unread summary' }, { status: 500 });
  }
}
