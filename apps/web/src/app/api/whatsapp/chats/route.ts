import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { listUserWhatsAppChats, syncWhatsAppInboxForUser } from '@/lib/whatsappInboxService';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const limit = Number(searchParams.get('limit') || 30);
    const forceSync = searchParams.get('sync') !== '0';

    let partialHistoryNote: string | null = null;
    if (forceSync) {
      const syncRes = await syncWhatsAppInboxForUser(userId, { syncMessagesForTopChats: 8 });
      partialHistoryNote = syncRes.partialHistoryNote;
    }

    const chats = await listUserWhatsAppChats(userId, { limit, sync: false });
    return NextResponse.json(
      { success: true, chats, count: chats.length, partialHistoryNote },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/chats]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load chats' }, { status: 500 });
  }
}
