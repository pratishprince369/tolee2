import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { prisma } from '@/lib/prisma';
import { fetchMspBalance } from '@/lib/mspPanelClient';
import {
  getOrCreateSmmMarginConfig,
  importSmmServicesFromCsv,
  syncSmmServicesFromGateway,
} from '@/lib/smmServiceRepo';

export const dynamic = 'force-dynamic';

async function checkIsSuperAdmin(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(SUPER_ADMIN_COOKIE)?.value;
  if (token && verifySuperAdminToken(token)) return true;

  const session = await getServerSession(authOptions);
  if (!session?.user) return false;
  const email = (session.user as any).email;
  const role = (session.user as any).role;
  const superAdminEmail = process.env.SUPER_ADMIN_EMAIL;
  return Boolean(
    (superAdminEmail && email && email.toLowerCase() === superAdminEmail.toLowerCase()) ||
      role === 'SUPER_ADMIN' ||
      role === 'admin'
  );
}

export async function GET(req: NextRequest) {
  if (!(await checkIsSuperAdmin(req))) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [marginConfig, orders, agg, servicesCount, catRows] = await Promise.all([
      getOrCreateSmmMarginConfig(),
      prisma.smmOrder.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.smmOrder.aggregate({
        _sum: { mspCost: true, toleePrice: true, marginAmount: true },
        _count: { id: true },
      }),
      prisma.smmService.count({ where: { isActive: true } }),
      prisma.smmService.findMany({
        where: { isActive: true },
        distinct: ['category'],
        select: { category: true },
        orderBy: { category: 'asc' },
      }),
    ]);

    let mspBalance: { balance: number; currency: string } | null = null;
    let mspError: string | null = null;
    try {
      mspBalance = await fetchMspBalance();
    } catch (e: any) {
      mspError = e?.message || 'Unable to reach MSP API';
    }

    return NextResponse.json({
      success: true,
      marginConfig,
      mspBalance,
      mspError,
      servicesCount,
      categories: catRows.map((c) => c.category),
      orders,
      profitSummary: {
        orderCount: agg._count.id || 0,
        totalMspCost: Number((agg._sum.mspCost || 0).toFixed(2)),
        totalRevenue: Number((agg._sum.toleePrice || 0).toFixed(2)),
        totalProfit: Number((agg._sum.marginAmount || 0).toFixed(2)),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load SMM admin' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await checkIsSuperAdmin(req))) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    if (action === 'SYNC_SERVICES') {
      const res = await syncSmmServicesFromGateway();
      if (res.error) {
        return NextResponse.json({ success: false, error: res.error }, { status: 502 });
      }
      return NextResponse.json({ success: true, syncedCount: res.syncedCount });
    }

    if (action === 'IMPORT_CSV') {
      const csvText = String(body.csvText || '');
      const count = await importSmmServicesFromCsv(csvText);
      return NextResponse.json({ success: true, syncedCount: count });
    }

    if (action === 'UPDATE_MARGINS') {
      const defaultPercent = Math.max(0, Number(body.defaultPercent ?? 30));
      const categoryMargins = body.categoryMargins && typeof body.categoryMargins === 'object' ? body.categoryMargins : {};
      const serviceMargins = body.serviceMargins && typeof body.serviceMargins === 'object' ? body.serviceMargins : {};

      const existing = await prisma.smmMarginConfig.findFirst();
      const updated = existing
        ? await prisma.smmMarginConfig.update({
            where: { id: existing.id },
            data: { defaultPercent, categoryMargins, serviceMargins },
          })
        : await prisma.smmMarginConfig.create({
            data: { defaultPercent, categoryMargins, serviceMargins },
          });

      return NextResponse.json({ success: true, marginConfig: updated });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Admin SMM action failed' }, { status: 500 });
  }
}
