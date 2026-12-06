import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isWhatsAppGatewayConfigured, wakeAndVerifySession } from '@/lib/whatsappConnection';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!isWhatsAppGatewayConfigured()) {
      return NextResponse.json({ success: true, skipped: 'EVOLUTION_GO_URL not set' });
    }

    const [retailerConfigs, userSessions] = await Promise.all([
      prisma.retailerWhatsappConfig.findMany({
        where: { mode: 'EVOLUTION_QR', connectionStatus: 'CONNECTED' },
        select: { listingId: true },
        take: 100,
      }),
      prisma.whatsAppSession.findMany({
        where: { status: 'CONNECTED' },
        select: { userId: true },
        take: 100,
      }),
    ]);

    let aliveRetail = 0;
    let deadRetail = 0;

    for (const rc of retailerConfigs) {
      const st = await wakeAndVerifySession({ kind: 'retailer', listingId: rc.listingId }).catch(() => null);
      if (st?.connected) aliveRetail++;
      else deadRetail++;
    }

    let aliveUsers = 0;
    let deadUsers = 0;

    for (const us of userSessions) {
      const st = await wakeAndVerifySession({ kind: 'user', userId: us.userId }).catch(() => null);
      if (st?.connected) aliveUsers++;
      else deadUsers++;
    }

    return NextResponse.json({
      success: true,
      retail: { alive: aliveRetail, dead: deadRetail },
      users: { alive: aliveUsers, dead: deadUsers },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Keepalive failed' }, { status: 500 });
  }
}
