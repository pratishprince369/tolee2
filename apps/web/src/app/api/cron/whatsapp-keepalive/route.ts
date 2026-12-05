import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { EvolutionEngine, isExternalEvolutionConfigured } from '@/lib/evolutionApiService';
import { resolveRetailerEvolutionInstance } from '@/lib/retailerWhatsappInstance';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!isExternalEvolutionConfigured()) {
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

    let healedRetail = 0;
    let aliveRetail = 0;
    let deadRetail = 0;

    for (const rc of retailerConfigs) {
      const { instanceName, instanceToken } = await resolveRetailerEvolutionInstance(rc.listingId);
      const st = await EvolutionEngine.ensureInstanceConnected(instanceName, instanceToken).catch(() => null);
      if (st?.state === 'open') {
        if (st.reconnected) healedRetail++;
        else aliveRetail++;
      } else {
        deadRetail++;
      }
    }

    let healedUsers = 0;
    let aliveUsers = 0;
    let deadUsers = 0;

    for (const us of userSessions) {
      const instanceName = `tolee_user_${us.userId}`;
      const instanceToken = `tolee_token_${instanceName}`;
      const st = await EvolutionEngine.ensureInstanceConnected(instanceName, instanceToken).catch(() => null);
      if (st?.state === 'open') {
        if (st.reconnected) healedUsers++;
        else aliveUsers++;
      } else {
        deadUsers++;
      }
    }

    return NextResponse.json({
      success: true,
      retail: { alive: aliveRetail, healed: healedRetail, dead: deadRetail },
      users: { alive: aliveUsers, healed: healedUsers, dead: deadUsers },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Keepalive failed' }, { status: 500 });
  }
}
