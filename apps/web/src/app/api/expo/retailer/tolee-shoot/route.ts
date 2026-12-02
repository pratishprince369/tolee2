import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { createSystemNotification } from '@/lib/notification-service';

export const dynamic = 'force-dynamic';

// GET /api/expo/retailer/tolee-shoot?listingId=...
export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (!resolved.listing || resolved.listing.userId !== userId) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    const [shoots, eligibleCustomers] = await Promise.all([
      prisma.toleeShoot.findMany({
        where: { senderId: userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.retailerCustomer.findMany({
        where: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          toleeShootOptIn: true,
          linkedUserId: { not: null },
        },
        select: { id: true, name: true, linkedUserId: true, source: true, tags: true },
      }),
    ]);

    return NextResponse.json({
      success: true,
      shoots,
      eligibleCustomers,
      monthlyLimit: resolved.entitlements.monthlyToleeShootLimit,
      usedThisMonth: resolved.usage.toleeShootsThisMonth,
    });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/tolee-shoot]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/expo/retailer/tolee-shoot — Send promotional Tolee Shoot strictly to opted-in retailer customers/followers
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const title = String(body.title || '').trim();
    const content = String(body.content || '').trim();
    const mediaUrl = body.mediaUrl ? String(body.mediaUrl).trim() : null;
    const customerIds = Array.isArray(body.customerIds) ? body.customerIds.map(String) : [];

    if (!content) {
      return NextResponse.json({ success: false, error: 'Campaign message content is required.' }, { status: 400 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId: body.listingId });
    if (!resolved.listing || resolved.listing.userId !== userId) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }
    if (!resolved.canUseFeature('toleeShoot')) {
      return NextResponse.json({ success: false, error: 'Tolee Shoot is not active in your current package.' }, { status: 403 });
    }
    if (resolved.usage.toleeShootsThisMonth >= resolved.entitlements.monthlyToleeShootLimit) {
      return NextResponse.json({ success: false, error: 'Monthly Tolee Shoot quota reached for your package.' }, { status: 429 });
    }

    const sender = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, promotionalRestricted: true },
    });
    if (!sender || sender.promotionalRestricted) {
      return NextResponse.json({ success: false, error: 'Your promotional sending access is currently restricted.' }, { status: 403 });
    }

    // Strictly query RetailerCustomer owned by THIS retailer who opted in and have linked Tolee accounts
    const targetedCustomers = await prisma.retailerCustomer.findMany({
      where: {
        listingId: resolved.listing.id,
        ownerUserId: userId,
        toleeShootOptIn: true,
        linkedUserId: { not: null },
        ...(customerIds.length > 0 ? { id: { in: customerIds } } : {}),
      },
      select: { linkedUserId: true },
    });

    const rawRecipientIds = Array.from(
      new Set(targetedCustomers.map((c) => c.linkedUserId).filter((id): id is string => Boolean(id && id !== userId)))
    );

    if (rawRecipientIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'No opted-in Tolee-linked customers selected. Customers who follow your QR standee/microsite appear here automatically.',
        },
        { status: 400 }
      );
    }

    // Respect global receivePromotions & PromotionalMute
    const [eligibleUsers, mutes] = await Promise.all([
      prisma.user.findMany({
        where: {
          id: { in: rawRecipientIds },
          isSuspended: false,
          isBanned: false,
          receivePromotions: true,
        },
        select: { id: true },
      }),
      prisma.promotionalMute.findMany({
        where: { senderId: userId, userId: { in: rawRecipientIds } },
        select: { userId: true },
      }),
    ]);

    const mutedSet = new Set(mutes.map((m) => m.userId));
    const finalTargetIds = eligibleUsers.map((u) => u.id).filter((id) => !mutedSet.has(id));

    if (finalTargetIds.length === 0) {
      return NextResponse.json({ success: false, error: 'All targeted customers have opted out of promotions.' }, { status: 400 });
    }

    const shoot = await prisma.toleeShoot.create({
      data: {
        senderId: userId,
        title: title || `${resolved.listing.brandName} Offer`,
        content,
        mediaUrl,
        targetingType: 'RETAILER_CUSTOMERS',
        targetGroups: JSON.stringify([resolved.listing.id]),
        contentType: 'STORE',
        contentId: resolved.listing.id,
        status: 'sent',
      },
    });

    let deliveredCount = 0;
    for (const targetId of finalTargetIds) {
      try {
        let chat = await prisma.chat.findFirst({
          where: {
            isGroupChat: false,
            AND: [
              { participants: { some: { userId } } },
              { participants: { some: { userId: targetId } } },
            ],
          },
        });
        if (!chat) {
          chat = await prisma.chat.create({
            data: {
              isGroupChat: false,
              isPromotion: true,
              status: 'accepted',
              initiatorId: userId,
              participants: { create: [{ userId }, { userId: targetId }] },
            },
          });
        }
        await prisma.message.create({
          data: {
            chatId: chat.id,
            senderId: userId,
            content: `${title ? `📢 ${title}\n\n` : ''}${content}\n\n🏪 Visit: /expo/${resolved.listing.slug}`,
            mediaUrl,
            mediaType: mediaUrl ? 'image' : null,
            isPromotion: true,
            shootId: shoot.id,
          },
        });
        await createSystemNotification({
          userId: targetId,
          type: 'promotion',
          title: `${resolved.listing.brandName}: ${title || 'New Offer'}`,
          body: content.slice(0, 120),
          link: `/chat?id=${chat.id}`,
        }).catch(() => {});
        deliveredCount++;
      } catch {
        // Continue delivering to remaining recipients
      }
    }

    const updatedShoot = await prisma.toleeShoot.update({
      where: { id: shoot.id },
      data: { deliveredCount },
    });

    return NextResponse.json({ success: true, shoot: updatedShoot, deliveredCount });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/tolee-shoot]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
