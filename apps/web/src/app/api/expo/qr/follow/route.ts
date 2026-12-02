import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// POST /api/expo/qr/follow — attributes a Tolee follow back to QR standee & creates CRM record when permitted
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const listingId = String(body.listingId || '').trim();
    const standeeCode = body.standeeCode ? String(body.standeeCode).trim() : null;
    if (!listingId) {
      return NextResponse.json({ success: false, error: 'Listing ID required' }, { status: 400 });
    }

    const listing = await prisma.expoListing.findUnique({
      where: { id: listingId },
      select: { id: true, userId: true, brandName: true },
    });
    if (!listing) {
      return NextResponse.json({ success: false, error: 'Listing not found' }, { status: 404 });
    }

    // Confirm real Follow exists before attributing
    const follow = await prisma.follow.findFirst({
      where: { followerId: userId, followingId: listing.userId },
      select: { id: true, status: true },
    });
    if (!follow) {
      return NextResponse.json({ success: false, error: 'Follow not active' }, { status: 400 });
    }

    let qrStandeeId: string | null = null;
    if (standeeCode) {
      const standee = await prisma.qRStandee.findFirst({
        where: { standeeCode, listingId: listing.id },
        select: { id: true },
      });
      if (standee) {
        qrStandeeId = standee.id;
        await prisma.qRStandee.update({
          where: { id: standee.id },
          data: { attributedFollows: { increment: 1 } },
        }).catch(() => {});
      }
    }

    // Upsert permitted public follower details into RetailerCustomer (never expose private phone without consent)
    const followerUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, username: true },
    });
    if (followerUser) {
      const existing = await prisma.retailerCustomer.findFirst({
        where: { listingId: listing.id, linkedUserId: followerUser.id },
        select: { id: true },
      });
      if (!existing) {
        await prisma.retailerCustomer.create({
          data: {
            listingId: listing.id,
            ownerUserId: listing.userId,
            linkedUserId: followerUser.id,
            name: followerUser.name || followerUser.username || 'Tolee Follower',
            source: qrStandeeId ? 'QR_FOLLOW' : 'TOLEE_FOLLOW',
            toleeShootOptIn: true,
          },
        }).catch(() => {});
      }
    }

    return NextResponse.json({ success: true, attributedQr: Boolean(qrStandeeId) });
  } catch (err: any) {
    console.error('[POST /api/expo/qr/follow]:', err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
