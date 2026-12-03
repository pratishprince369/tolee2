import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { computeToleeRatePer1000 } from '@/lib/mspPanelClient';
import { getOrCreateSmmMarginConfig, syncSmmServicesFromGateway } from '@/lib/smmServiceRepo';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const refresh = searchParams.get('refresh') === '1';

    let syncWarning: string | undefined;
    const existingCount = await prisma.smmService.count({ where: { isActive: true } });

    if (refresh || existingCount === 0) {
      const syncRes = await syncSmmServicesFromGateway();
      if (syncRes.error) {
        syncWarning = syncRes.error;
      }
    }

    const [services, marginConfig] = await Promise.all([
      prisma.smmService.findMany({
        where: { isActive: true },
        orderBy: [{ category: 'asc' }, { mspServiceId: 'asc' }],
      }),
      getOrCreateSmmMarginConfig(),
    ]);

    const session = await getServerSession(authOptions);
    let walletBalance: number | null = null;
    if ((session?.user as any)?.id) {
      const wallet = await prisma.wallet.findUnique({
        where: { userId: (session!.user as any).id },
        select: { balance: true },
      });
      walletBalance = wallet?.balance ?? 0;
    }

    // Never expose mspRatePer1000 or margin internals to client
    const publicServices = services.map((s) => ({
      id: s.id,
      serviceId: s.mspServiceId,
      name: s.name,
      category: s.category,
      type: s.type,
      ratePer1000: computeToleeRatePer1000(s.mspRatePer1000, s.category, s.mspServiceId, marginConfig),
      min: s.min,
      max: s.max,
      refill: s.refill,
      cancel: s.cancel,
      description: s.description,
      speed: s.speed || '0–5 min start',
    }));

    const lastSyncedAt = services.reduce<Date | null>(
      (acc, s) => (!acc || s.lastSyncedAt > acc ? s.lastSyncedAt : acc),
      null
    );

    return NextResponse.json({
      success: true,
      services: publicServices,
      lastSyncedAt,
      walletBalance,
      syncWarning,
    });
  } catch (err: any) {
    console.error('[GET /api/smm/services]:', err);
    return NextResponse.json(
      { success: false, error: 'Unable to load SMM services right now. Please try again.' },
      { status: 500 }
    );
  }
}
