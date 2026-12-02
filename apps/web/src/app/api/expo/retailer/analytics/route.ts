import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';

export const dynamic = 'force-dynamic';

function resolveDateRange(range: string, fromParam?: string | null, toParam?: string | null) {
  const now = new Date();
  let start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  let end = now;

  if (range === 'today') {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (range === '7d') {
    start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (range === '90d') {
    start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  } else if (range === 'custom' && fromParam) {
    const parsedFrom = new Date(fromParam);
    if (!isNaN(parsedFrom.getTime())) start = parsedFrom;
    if (toParam) {
      const parsedTo = new Date(toParam);
      if (!isNaN(parsedTo.getTime())) {
        parsedTo.setHours(23, 59, 59, 999);
        end = parsedTo;
      }
    }
  }

  return { start, end };
}

// GET /api/expo/retailer/analytics?listingId=...&range=today|7d|30d|90d|custom&from=...&to=...
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const range = searchParams.get('range') || '30d';
    const { start, end } = resolveDateRange(range, searchParams.get('from'), searchParams.get('to'));

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (!resolved.listing || resolved.listing.userId !== userId || Boolean(resolved.listing.isDemo) !== actor.isDemoActor) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    const lid = resolved.listing.id;

    const [
      events,
      visitorSessions,
      qrStandee,
      qrEvents,
      enquiriesCount,
      newCustomersCount,
      followersCount,
      toleeShoots,
      whatsappShoots,
      scratchSummary,
    ] = await Promise.all([
      prisma.analyticsEvent.findMany({
        where: { expoListingId: lid, createdAt: { gte: start, lte: end } },
        select: { eventType: true, qrStandeeId: true, sessionId: true, createdAt: true },
      }),
      prisma.visitorSession.findMany({
        where: { expoListingId: lid, updatedAt: { gte: start, lte: end } },
        select: { sessionId: true, referrer: true, utmSource: true, qrStandeeId: true },
      }),
      prisma.qRStandee.findUnique({ where: { listingId: lid } }),
      prisma.qRScanEvent.findMany({
        where: { listingId: lid, createdAt: { gte: start, lte: end } },
        select: { isUniqueScan: true, convertedFollow: true, convertedEnquiry: true, createdAt: true },
      }),
      prisma.expoEnquiry.count({
        where: { listingId: lid, createdAt: { gte: start, lte: end } },
      }),
      prisma.retailerCustomer.count({
        where: { listingId: lid, createdAt: { gte: start, lte: end } },
      }),
      resolved.listing.isDemo
        ? Promise.resolve(14)
        : prisma.follow.count({
            where: { followingId: userId, createdAt: { gte: start, lte: end } },
          }),
      prisma.toleeShoot.findMany({
        where: { senderId: userId, createdAt: { gte: start, lte: end } },
        select: { id: true, title: true, deliveredCount: true, seenCount: true, clickCount: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.whatsAppShoot.findMany({
        where: { userId, createdAt: { gte: start, lte: end } },
        select: { id: true, title: true, totalMessages: true, sentCount: true, failedCount: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.scratchCard.groupBy({
        by: ['status'],
        where: { listingId: lid, issuedAt: { gte: start, lte: end } },
        _count: { _all: true },
      }),
    ]);

    const pageViews = events.filter((e) => e.eventType === 'microsite_view').length;
    const productViews = events.filter((e) => e.eventType === 'product_view').length;
    const galleryViews = events.filter((e) => e.eventType === 'gallery_view').length;
    const whatsappClicks = events.filter((e) => e.eventType === 'whatsapp_click').length;
    const qrAttributedVisits = events.filter((e) => e.eventType === 'microsite_view' && Boolean(e.qrStandeeId)).length;

    const uniqueSessionSet = new Set(events.filter((e) => e.eventType === 'microsite_view').map((e) => e.sessionId));
    const uniqueVisitors = uniqueSessionSet.size;
    const repeatVisitors = Math.max(0, pageViews - uniqueVisitors);

    const trafficSourceMap = new Map<string, number>();
    for (const vs of visitorSessions) {
      const src = vs.utmSource || vs.referrer || 'Direct';
      trafficSourceMap.set(src, (trafficSourceMap.get(src) || 0) + 1);
    }

    const totalQrScansPeriod = qrEvents.length;
    const uniqueQrScansPeriod = qrEvents.filter((q) => q.isUniqueScan).length;

    const dailyMap = new Map<string, { date: string; visitors: number; productViews: number; qrScans: number }>();
    const bumpDay = (d: Date, field: 'visitors' | 'productViews' | 'qrScans') => {
      const key = new Date(d).toISOString().slice(0, 10);
      const row = dailyMap.get(key) || { date: key, visitors: 0, productViews: 0, qrScans: 0 };
      row[field] += 1;
      dailyMap.set(key, row);
    };
    for (const ev of events) {
      if (ev.eventType === 'microsite_view') bumpDay(ev.createdAt, 'visitors');
      if (ev.eventType === 'product_view') bumpDay(ev.createdAt, 'productViews');
    }
    for (const qv of qrEvents) {
      bumpDay(qv.createdAt, 'qrScans');
    }
    const dailySeries = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    return NextResponse.json({
      success: true,
      isDemoMode: Boolean(resolved.listing.isDemo || actor.isDemoActor),
      range: { start: start.toISOString(), end: end.toISOString() },
      dailySeries,
      websiteAnalytics: {
        totalPageViews: pageViews,
        lifetimeMicrositeViews: resolved.listing.microsite?.viewsCount || 0,
        uniqueVisitors,
        repeatVisitors,
        productViews,
        galleryViews,
        enquirySubmissions: enquiriesCount,
        whatsappClicks,
        qrAttributedVisits,
        trafficSources: Array.from(trafficSourceMap.entries()).map(([source, count]) => ({ source, count })),
      },
      qrAnalytics: {
        lifetimeTotalScans: qrStandee?.totalScans || 0,
        lifetimeUniqueScans: qrStandee?.uniqueScans || 0,
        lifetimeRepeatScans: Math.max(0, (qrStandee?.totalScans || 0) - (qrStandee?.uniqueScans || 0)),
        attributedFollows: qrStandee?.attributedFollows || 0,
        attributedEnquiries: qrStandee?.attributedEnquiries || 0,
        periodTotalScans: totalQrScansPeriod,
        periodUniqueScans: uniqueQrScansPeriod,
      },
      customerAnalytics: {
        newCustomers: newCustomersCount,
        newEnquiries: enquiriesCount,
        newFollowers: followersCount,
      },
      campaignAnalytics: {
        toleeShoots,
        whatsappShoots,
        scratchSummary: scratchSummary.reduce((acc: Record<string, number>, row) => {
          acc[row.status] = row._count._all;
          return acc;
        }, {}),
      },
    });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/analytics]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
