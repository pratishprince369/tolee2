import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, context: { params: { shootId: string } }) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const shootId = String(context?.params?.shootId || '').trim();
    const shoot = await prisma.whatsAppShoot.findFirst({
      where: { id: shootId, userId },
      include: {
        messages: {
          orderBy: { messageNumber: 'asc' },
          select: {
            id: true,
            recipient: true,
            recipientName: true,
            status: true,
            errorMessage: true,
            customVar: true,
          },
        },
      },
    });

    if (!shoot) {
      return NextResponse.json({ success: false, error: 'Shoot not found.' }, { status: 404 });
    }

    const failures = shoot.messages
      .filter((m) => m.status === 'FAILED')
      .map((m) => ({
        phone: m.recipient,
        reason: m.errorMessage || 'message failed to send',
      }));

    return NextResponse.json(
      {
        success: true,
        shootId: shoot.id,
        title: shoot.title,
        status: shoot.status,
        total: shoot.totalMessages,
        sent: shoot.sentCount,
        delivered: shoot.sentCount,
        failed: shoot.failedCount,
        failures,
        startedAt: shoot.startedAt ? shoot.startedAt.toISOString() : shoot.createdAt.toISOString(),
        finishedAt: shoot.completedAt ? shoot.completedAt.toISOString() : null,
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/shoots/[shootId]/report]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load report' }, { status: 500 });
  }
}
