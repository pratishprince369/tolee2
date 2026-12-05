import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { EvolutionEngine, isExternalEvolutionConfigured } from '@/lib/evolutionApiService';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const instanceName = `tolee_user_${userId}`;
    const instanceToken = `tolee_token_${instanceName}`;
    const dbSession = await prisma.whatsAppSession.findUnique({ where: { userId } });

    let connected = false;
    let phoneNumber: string | null = null;
    let profileName: string | null = null;

    if (isExternalEvolutionConfigured()) {
      const live = await EvolutionEngine.ensureInstanceConnected(instanceName, instanceToken).catch(() => null);
      if (live && live.state === 'open' && Boolean(live.phoneNumber)) {
        connected = true;
        phoneNumber = live.phoneNumber || null;
        profileName = live.profileName || null;
      }
    }

    const nextStatus = connected ? 'CONNECTED' : 'DISCONNECTED';
    const connectedAt = connected ? dbSession?.lastConnectedAt || new Date() : null;

    await prisma.whatsAppSession.upsert({
      where: { userId },
      create: {
        userId,
        openwaSessionId: instanceName,
        phoneNumber: connected ? phoneNumber : null,
        status: nextStatus,
        lastConnectedAt: connectedAt,
        lastActivityAt: new Date(),
      },
      update: {
        status: nextStatus,
        phoneNumber: connected ? phoneNumber : null,
        lastConnectedAt: connectedAt,
        lastActivityAt: new Date(),
      },
    });

    if (connected && dbSession?.status !== 'CONNECTED') {
      import('@/lib/whatsappInboxService')
        .then(({ syncWhatsAppInboxForUser }) => syncWhatsAppInboxForUser(userId, { fullSync: true }))
        .catch(() => {});
    }

    const [chatCount, messageCount] = await Promise.all([
      prisma.whatsAppChat.count({ where: { userId } }).catch(() => 0),
      prisma.whatsAppMessage.count({ where: { userId } }).catch(() => 0),
    ]);

    return NextResponse.json(
      {
        success: true,
        connected,
        status: nextStatus,
        phoneNumber,
        profileName,
        connectedAt: connectedAt ? connectedAt.toISOString() : null,
        lastSyncAt: dbSession?.lastActivityAt ? dbSession.lastActivityAt.toISOString() : new Date().toISOString(),
        syncStats: { chatCount, messageCount },
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/status]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Status check failed' }, { status: 500 });
  }
}
