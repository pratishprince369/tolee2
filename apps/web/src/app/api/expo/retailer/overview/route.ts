import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureDefaultExpoPackages, normalizeEntitlements, resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { ensureExpoDemoProvisioned } from '@/lib/expoDemoService';

export const dynamic = 'force-dynamic';

// GET /api/expo/retailer/overview?listingId=...
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedListingId = searchParams.get('listingId');
    const preferDemo = searchParams.get('demo') === '1' || searchParams.get('demo') === 'true';

    const actor = await getExpoRetailerActor({ preferDemo, requestedListingId });
    if (actor.demoDisabled) {
      return NextResponse.json({ success: false, error: 'Live demo access is currently paused by Super Admin.' }, { status: 403 });
    }
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (actor.isDemoActor) {
      await ensureExpoDemoProvisioned();
    }

    const userListings = await prisma.expoListing.findMany({
      where: {
        userId,
        isDemo: actor.isDemoActor,
      },
      select: { id: true, brandName: true, slug: true, status: true, isDemo: true },
      orderBy: { createdAt: 'desc' },
    });

    const targetListingId =
      requestedListingId && userListings.some((l) => l.id === requestedListingId)
        ? requestedListingId
        : userListings[0]?.id || null;

    const resolved = await resolveRetailerEntitlements({
      userId,
      listingId: targetListingId,
    });

    let fullListing: any = null;
    if (resolved.listing?.id || targetListingId) {
      const lid = resolved.listing?.id || targetListingId;
      fullListing = await prisma.expoListing.findUnique({
        where: { id: lid! },
        include: {
          package: true,
          qrStandee: true,
          microsite: {
            include: {
              products: { orderBy: { sortOrder: 'asc' } },
              gallery: { orderBy: { sortOrder: 'asc' } },
              sections: { orderBy: { sortOrder: 'asc' } },
            },
          },
          enquiries: { orderBy: { createdAt: 'desc' }, take: 100 },
          _count: {
            select: { enquiries: true, customers: true, scratchCards: true },
          },
        },
      });
    }

    await ensureDefaultExpoPackages();
    const activePackages = await prisma.expoPackage.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
    });

    // Overview KPI breakdown (strictly scoped to this listing/owner)
    let kpis = {
      uniqueVisitors: 0,
      productViews: 0,
      newFollowers: 0,
      whatsappCampaigns: 0,
      scratchCardsIssued: fullListing?._count?.scratchCards || 0,
      scratchCardsRedeemed: 0,
    };

    if (fullListing?.id) {
      const [uniqueSessions, prodViews, followers, waShoots, redeemedScratch] = await Promise.all([
        prisma.visitorSession.count({ where: { expoListingId: fullListing.id } }),
        prisma.analyticsEvent.count({ where: { expoListingId: fullListing.id, eventType: 'product_view' } }),
        fullListing.isDemo
          ? Promise.resolve(fullListing.qrStandee?.attributedFollows || 14)
          : prisma.follow.count({ where: { followingId: userId } }),
        prisma.whatsAppShoot.count({ where: { userId } }),
        prisma.scratchCard.count({ where: { listingId: fullListing.id, status: 'REDEEMED' } }),
      ]);
      kpis = {
        uniqueVisitors: uniqueSessions,
        productViews: prodViews,
        newFollowers: followers,
        whatsappCampaigns: waShoots,
        scratchCardsIssued: fullListing._count?.scratchCards || 0,
        scratchCardsRedeemed: redeemedScratch,
      };
    }

    // Also include pending invites for normal non-demo user
    const userRow = !actor.isDemoActor
      ? await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }).catch(() => null)
      : null;
    const userEmail = userRow?.email?.toLowerCase();
    const pendingInvites = userEmail
      ? await prisma.expoPackageAssignment.findMany({
          where: { retailerEmail: userEmail, status: 'PENDING_CLAIM' },
          select: { id: true, businessName: true, packageNameSnapshot: true, createdAt: true },
        })
      : [];

    return NextResponse.json({
      success: true,
      isDemoMode: Boolean(actor.isDemoActor || fullListing?.isDemo),
      demoSessionId: actor.demoSessionId,
      userListings,
      listing: fullListing,
      pendingInvites,
      kpis,
      packages: activePackages.map((p) => ({
        ...p,
        entitlements: normalizeEntitlements(p.entitlements),
      })),
      entitlementState: {
        hasAssignment: resolved.hasAssignment,
        isActive: resolved.isActive,
        isTrial: resolved.isTrial,
        isFrozen: resolved.isFrozen,
        trialEndsAt: resolved.trialEndsAt,
        renewalSoon: resolved.renewalSoon,
        isInGracePeriod: resolved.isInGracePeriod,
        isExpired: resolved.isExpired,
        isSuspended: resolved.isSuspended,
        isCancelled: resolved.isCancelled,
        daysRemaining: resolved.daysRemaining,
        expiryMode: resolved.expiryMode,
        canEditMicrosite: resolved.canEditMicrosite,
        entitlements: resolved.entitlements,
        usage: resolved.usage,
        assignment: resolved.assignment
          ? {
              id: resolved.assignment.id,
              status: resolved.assignment.status,
              packageNameSnapshot: resolved.assignment.packageNameSnapshot,
              packageTierSnapshot: resolved.assignment.packageTierSnapshot,
              amountConfigured: resolved.assignment.amountConfigured,
              activationDate: resolved.assignment.activationDate,
              expiryDate: resolved.assignment.expiryDate,
              graceUntil: resolved.assignment.graceUntil,
              suspensionReason: resolved.assignment.suspensionReason,
              notes: resolved.assignment.notes,
              payments: resolved.assignment.payments || [],
              externalServices: resolved.assignment.externalServices || [],
            }
          : null,
      },
    });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/overview]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
