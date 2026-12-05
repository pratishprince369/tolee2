import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';

export const dynamic = 'force-dynamic';

async function checkIsSuperAdmin(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(SUPER_ADMIN_COOKIE)?.value;
  if (token && verifySuperAdminToken(token)) return true;

  const session = await getServerSession(authOptions);
  if (!session?.user) return false;
  const email = (session.user as any).email as string | undefined;
  const role = (session.user as any).role as string | undefined;
  const superAdminEmail = process.env.SUPER_ADMIN_EMAIL;
  return Boolean(
    (superAdminEmail && email && email.toLowerCase() === superAdminEmail.toLowerCase()) ||
      role === 'SUPER_ADMIN'
  );
}

export async function GET(req: NextRequest) {
  try {
    const isAdmin = await checkIsSuperAdmin(req);
    if (!isAdmin) {
      return NextResponse.json({ success: false, error: 'Forbidden: Super Admin access required' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const shootId = searchParams.get('shootId')?.trim() || '';

    // Single shoot detail drill-down
    if (shootId) {
      const detail = await prisma.whatsAppShoot.findUnique({
        where: { id: shootId },
        include: {
          messages: {
            orderBy: { messageNumber: 'asc' },
            select: {
              id: true,
              messageNumber: true,
              recipient: true,
              recipientName: true,
              message: true,
              status: true,
              errorMessage: true,
              sentAt: true,
            },
          },
        },
      });
      if (!detail) {
        return NextResponse.json({ success: false, error: 'Shoot not found' }, { status: 404 });
      }
      return NextResponse.json({ success: true, shoot: detail });
    }

    const dateFilter = searchParams.get('date') || 'all';
    const typeFilter = (searchParams.get('type') || 'all').toLowerCase();
    const statusFilter = searchParams.get('status') || 'all';
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const filterUserId = searchParams.get('userId')?.trim() || '';

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let dateGte: Date | undefined;
    if (dateFilter === 'today') dateGte = todayStart;
    else if (dateFilter === '7d') dateGte = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    else if (dateFilter === '30d') dateGte = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const realWhere = { status: { not: 'DEMO_SIMULATED' } };

    // 1. Real DB aggregate summary counts (never loaded from a capped list)
    const [
      allUsersGroups,
      todayUsersGroups,
      liveCount,
      totalShoots,
      todayShoots,
      sumTotals,
      liveShootsRaw,
    ] = await Promise.all([
      prisma.whatsAppShoot.groupBy({ by: ['userId'], where: realWhere }),
      prisma.whatsAppShoot.groupBy({
        by: ['userId'],
        where: { ...realWhere, createdAt: { gte: todayStart } },
      }),
      prisma.whatsAppShoot.count({ where: { ...realWhere, status: 'RUNNING' } }),
      prisma.whatsAppShoot.count({ where: realWhere }),
      prisma.whatsAppShoot.count({ where: { ...realWhere, createdAt: { gte: todayStart } } }),
      prisma.whatsAppShoot.aggregate({
        where: realWhere,
        _sum: { sentCount: true, failedCount: true },
      }),
      prisma.whatsAppShoot.findMany({
        where: { ...realWhere, status: 'RUNNING' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    // 2. Filtered history / user drill-down list
    const listWhere: any = { ...realWhere };
    if (dateGte) listWhere.createdAt = { gte: dateGte };
    if (statusFilter !== 'all') listWhere.status = statusFilter;
    if (filterUserId) listWhere.userId = filterUserId;
    if (typeFilter === 'retail') {
      listWhere.sessionId = { startsWith: 'retail:' };
    } else if (typeFilter === 'normal') {
      listWhere.OR = [{ sessionId: null }, { NOT: { sessionId: { startsWith: 'retail:' } } }];
    }

    const shootsRaw = await prisma.whatsAppShoot.findMany({
      where: listWhere,
      orderBy: { createdAt: 'desc' },
      take: filterUserId ? 100 : 150,
    });

    // Gather all userIds & retail listingIds to resolve names/phones/shops in 2 batch queries
    const combinedShoots = [...liveShootsRaw, ...shootsRaw];
    const userIds = Array.from(new Set(combinedShoots.map((s) => s.userId)));
    const retailListingIds = Array.from(
      new Set(
        combinedShoots
          .map((s) => (s.sessionId?.startsWith('retail:') ? s.sessionId.slice(7) : null))
          .filter((x): x is string => Boolean(x))
      )
    );

    const [users, listingsById, listingsByUser] = await Promise.all([
      userIds.length
        ? prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true, phone: true, email: true, username: true },
          })
        : Promise.resolve([]),
      retailListingIds.length
        ? prisma.expoListing.findMany({
            where: { id: { in: retailListingIds } },
            select: { id: true, brandName: true, slug: true, userId: true },
          })
        : Promise.resolve([]),
      userIds.length
        ? prisma.expoListing.findMany({
            where: { userId: { in: userIds }, isDemo: false },
            select: { id: true, brandName: true, slug: true, userId: true },
          })
        : Promise.resolve([]),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const listingIdMap = new Map(listingsById.map((l) => [l.id, l]));
    const userListingMap = new Map(listingsByUser.map((l) => [l.userId, l]));

    const enrich = (s: (typeof combinedShoots)[number]) => {
      const u = userMap.get(s.userId);
      const explicitListingId = s.sessionId?.startsWith('retail:') ? s.sessionId.slice(7) : null;
      const listing = explicitListingId ? listingIdMap.get(explicitListingId) : null;
      const isRetail = Boolean(explicitListingId);
      const fallbackListing = !isRetail && !s.broadcastId ? userListingMap.get(s.userId) : null;
      const resolvedType: 'Retail' | 'Normal' = isRetail ? 'Retail' : 'Normal';
      const shopName = listing?.brandName || (isRetail ? fallbackListing?.brandName : null) || null;
      const processed = (s.sentCount || 0) + (s.failedCount || 0);
      const remaining = Math.max(0, (s.totalMessages || 0) - processed);

      return {
        id: s.id,
        userId: s.userId,
        userName: u?.name || u?.username || u?.email || 'Unknown User',
        userPhone: u?.phone || u?.email || '-',
        type: resolvedType,
        shopName,
        title: s.title,
        messagePreview: String(s.templateMessage || '').slice(0, 100),
        templateMessage: s.templateMessage,
        totalMessages: s.totalMessages,
        sentCount: s.sentCount,
        failedCount: s.failedCount,
        remainingCount: remaining,
        status: s.status,
        startedAt: (s.startedAt || s.createdAt).toISOString(),
        completedAt: s.completedAt ? s.completedAt.toISOString() : null,
      };
    };

    const liveShoots = liveShootsRaw.map(enrich);
    let shoots = shootsRaw.map(enrich);
    if (q) {
      shoots = shoots.filter(
        (s) =>
          s.userName.toLowerCase().includes(q) ||
          s.userPhone.toLowerCase().includes(q) ||
          (s.shopName && s.shopName.toLowerCase().includes(q)) ||
          s.title.toLowerCase().includes(q)
      );
    }

    return NextResponse.json(
      {
        success: true,
        summary: {
          totalUsers: allUsersGroups.length,
          todayUsers: todayUsersGroups.length,
          liveRightNow: liveCount,
          totalShoots,
          todayShoots,
          totalSent: sumTotals._sum.sentCount || 0,
          totalFailed: sumTotals._sum.failedCount || 0,
        },
        liveShoots,
        shoots,
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/super-admin/whatsapp-shoots]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load WhatsApp shoots' }, { status: 500 });
  }
}
