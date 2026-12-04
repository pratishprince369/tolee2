import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { EvolutionEngine } from '@/lib/evolutionApiService';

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

    const live = await EvolutionEngine.getConnectionState(instanceName, instanceToken).catch(() => null);
    if (live && live.state === 'open' && live.phoneNumber) {
      return NextResponse.json(
        {
          success: true,
          connected: true,
          phoneNumber: live.phoneNumber,
          qrImage: null,
          expiresInSeconds: 0,
        },
        { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
      );
    }

    const evo = await EvolutionEngine.connectInstance(instanceName);
    if (!evo.success || !evo.qrCodeDataUrl) {
      return NextResponse.json(
        { success: false, error: evo.error || 'Unable to generate WhatsApp QR code.' },
        { status: 502 }
      );
    }

    await prisma.whatsAppSession.upsert({
      where: { userId },
      create: {
        userId,
        openwaSessionId: instanceName,
        status: 'DISCONNECTED',
        phoneNumber: null,
        lastConnectedAt: null,
        lastActivityAt: new Date(),
      },
      update: {
        status: 'DISCONNECTED',
        phoneNumber: null,
        lastConnectedAt: null,
        lastActivityAt: new Date(),
      },
    });

    return NextResponse.json(
      {
        success: true,
        connected: false,
        qrImage: evo.qrCodeDataUrl,
        expiresInSeconds: 45,
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/qr]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load QR' }, { status: 500 });
  }
}
