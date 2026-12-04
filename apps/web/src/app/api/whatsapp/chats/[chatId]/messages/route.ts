import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { getUserChatMessages } from '@/lib/whatsappInboxService';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ chatId: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { chatId } = await context.params;
    const { searchParams } = new URL(req.url);
    const page = Number(searchParams.get('page') || 1);
    const limit = Number(searchParams.get('limit') || 40);

    const result = await getUserChatMessages(userId, decodeURIComponent(chatId), { page, limit, sync: true });
    if (!result.chat) {
      return NextResponse.json({ success: false, error: 'Chat not found' }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, ...result },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/chats/[chatId]/messages]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load messages' }, { status: 500 });
  }
}
