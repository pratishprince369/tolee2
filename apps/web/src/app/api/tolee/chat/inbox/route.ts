import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { getToleeChatInbox } from '@/lib/toleeChatInboxService';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id;
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const limit = Number(searchParams.get('limit') || 20);
  const inbox = await getToleeChatInbox(userId, { limit });

  if (!inbox.success) {
    return NextResponse.json(inbox, { status: 500 });
  }
  return NextResponse.json(inbox, { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } });
}
