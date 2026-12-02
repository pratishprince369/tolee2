import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';

export const dynamic = 'force-dynamic';

// GET /api/expo/retailer/overview?listingId=...
export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const requestedListingId = searchParams.get('listingId');

    const userListings = await prisma.expoListing.findMany({
      where: { userId },
      select: { id: true, brandName: true, slug: true, status: true },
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

    // Also include any pending email invites for user's email
    const userEmail = (session?.user as any)?.email?.toLowerCase();
    const pendingInvites = userEmail
      ? await prisma.expoPackageAssignment.findMany({
          where: { retailerEmail: userEmail, status: 'PENDING_CLAIM' },
          select: { id: true, businessName: true, packageNameSnapshot: true, createdAt: true },
        })
      : [];

    return NextResponse.json({
      success: true,
      userListings,
      listing: fullListing,
      pendingInvites,
      entitlementState: {
        hasAssignment: resolved.hasAssignment,
        isActive: resolved.isActive,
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
