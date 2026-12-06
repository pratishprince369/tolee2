import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getWhatsAppStatus } from '@/lib/whatsappConnection';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const live = await getWhatsAppStatus({ kind: 'user', userId }, { syncDb: true });
    const dbSession = await prisma.whatsAppSession.findUnique({ where: { userId } }).catch(() => null);
    const [chatCount, messageCount] = await Promise.all([
      prisma.whatsAppChat.count({ where: { userId } }).catch(() => 0),
      prisma.whatsAppMessage.count({ where: { userId } }).catch(() => 0),
    ]);

    return NextResponse.json(
      {
        success: true,
        connected: live.connected,
        state: live.state,
        status: live.connected ? 'CONNECTED' : 'DISCONNECTED',
        phoneNumber: live.phoneNumber,
        profileName: live.profileName,
        connectedAt: live.connected && dbSession?.lastConnectedAt ? dbSession.lastConnectedAt.toISOString() : null,
        lastSyncAt: dbSession?.lastActivityAt ? dbSession.lastActivityAt.toISOString() : new Date().toISOString(),
        syncStats: { chatCount, messageCount },
        ...(live.error ? { error: live.error } : {}),
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/status]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Status check failed' }, { status: 500 });
  }
}
