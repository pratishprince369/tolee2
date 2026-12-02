import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { createSystemNotification } from '@/lib/notification-service';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function getBaseSiteUrl(): string {
  return process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.tolee.in';
}

// GET /api/expo/retailer/scratch-cards?listingId=...
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (!resolved.listing || resolved.listing.userId !== userId || Boolean(resolved.listing.isDemo) !== actor.isDemoActor) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    const now = new Date();
    // Auto-expire past-due unredeemed cards strictly in DB
    await prisma.scratchCard.updateMany({
      where: {
        listingId: resolved.listing.id,
        status: { in: ['ISSUED', 'SCRATCHED'] },
        expiresAt: { lt: now },
      },
      data: { status: 'EXPIRED' },
    }).catch(() => {});

    const [campaigns, cards] = await Promise.all([
      prisma.scratchCardCampaign.findMany({
        where: { listingId: resolved.listing.id, ownerUserId: userId },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.scratchCard.findMany({
        where: { listingId: resolved.listing.id, ownerUserId: userId },
        orderBy: { issuedAt: 'desc' },
        include: {
          campaign: { select: { name: true, rewardType: true, rewardTitle: true } },
        },
        take: 100,
      }),
    ]);

    const summary = {
      issued: cards.length,
      scratched: cards.filter((c) => c.status === 'SCRATCHED' || c.status === 'REDEEMED').length,
      redeemed: cards.filter((c) => c.status === 'REDEEMED').length,
      expired: cards.filter((c) => c.status === 'EXPIRED').length,
      outstanding: cards.filter((c) => c.status === 'ISSUED' || c.status === 'SCRATCHED').length,
    };

    return NextResponse.json({
      success: true,
      isDemoMode: Boolean(resolved.listing.isDemo || actor.isDemoActor),
      campaigns,
      cards,
      summary,
      monthlyLimit: resolved.entitlements.monthlyScratchCardLimit,
      usedThisMonth: resolved.usage.scratchCardsThisMonth,
    });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/scratch-cards]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/expo/retailer/scratch-cards
export async function POST(req: Request) {
  try {
    if (apiRateLimiter.isRateLimited(`retailer_scratch_post_${getClientIp()}`)) {
      return createRateLimitResponse(60);
    }
    const body = await req.json();
    const actor = await getExpoRetailerActor({ requestedListingId: body.listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const action = String(body.action || '');
    const resolved = await resolveRetailerEntitlements({ userId, listingId: body.listingId });
    if (!resolved.listing || resolved.listing.userId !== userId || Boolean(resolved.listing.isDemo) !== actor.isDemoActor) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }
    if (!resolved.canUseFeature('scratchCard')) {
      return NextResponse.json({ success: false, error: 'Scratch Card system is locked for your current package.' }, { status: 403 });
    }

    if (action === 'CREATE_CAMPAIGN') {
      const name = String(body.name || '').trim();
      const rewardTitle = String(body.rewardTitle || '').trim();
      const rewardValue = String(body.rewardValue || '').trim();
      const validTypes = ['DISCOUNT_PCT', 'FIXED_DISCOUNT', 'GIFT', 'SPECIAL_OFFER'] as const;
      const rewardType = validTypes.includes(body.rewardType) ? body.rewardType : 'DISCOUNT_PCT';
      const validUntil = body.validUntil ? new Date(body.validUntil) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      if (!name || !rewardTitle || !rewardValue) {
        return NextResponse.json({ success: false, error: 'Campaign name, reward title, and reward value are required.' }, { status: 400 });
      }

      const campaign = await prisma.scratchCardCampaign.create({
        data: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          name,
          rewardType,
          rewardValue,
          rewardTitle,
          rulesText: body.rulesText ? String(body.rulesText).trim() : null,
          validUntil,
          totalAvailable: Math.max(1, Math.round(Number(body.totalAvailable) || 100)),
          maxPerCustomer: Math.max(1, Math.round(Number(body.maxPerCustomer) || 1)),
          status: 'ACTIVE',
        },
      });

      return NextResponse.json({ success: true, campaign }, { status: 201 });
    }

    if (action === 'TOGGLE_CAMPAIGN_STATUS') {
      const campaignId = String(body.campaignId || '').trim();
      const status = body.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE';
      const updated = await prisma.scratchCardCampaign.updateMany({
        where: { id: campaignId, listingId: resolved.listing.id, ownerUserId: userId },
        data: { status },
      });
      if (updated.count === 0) {
        return NextResponse.json({ success: false, error: 'Campaign not found' }, { status: 404 });
      }
      return NextResponse.json({ success: true });
    }

    if (action === 'ISSUE_CARD') {
      const campaignId = String(body.campaignId || '').trim();
      const rawPhone = String(body.customerPhone || '').trim();
      const customerName = body.customerName ? String(body.customerName).trim() : 'Valued Customer';
      const cleanPhone = rawPhone.replace(/[^0-9+]/g, '');

      if (!campaignId || cleanPhone.length < 8) {
        return NextResponse.json({ success: false, error: 'Campaign and valid customer mobile number are required.' }, { status: 400 });
      }

      if (resolved.usage.scratchCardsThisMonth >= resolved.entitlements.monthlyScratchCardLimit) {
        return NextResponse.json({ success: false, error: 'Monthly scratch card quota reached.' }, { status: 429 });
      }

      const campaign = await prisma.scratchCardCampaign.findFirst({
        where: { id: campaignId, listingId: resolved.listing.id, ownerUserId: userId },
      });
      if (!campaign || campaign.status !== 'ACTIVE' || new Date() > new Date(campaign.validUntil)) {
        return NextResponse.json({ success: false, error: 'Selected reward campaign is inactive or expired.' }, { status: 400 });
      }
      if (campaign.issuedCount >= campaign.totalAvailable) {
        return NextResponse.json({ success: false, error: 'Campaign reward inventory exhausted.' }, { status: 400 });
      }

      // Per-customer duplicate & cap protection
      const existingForPhone = await prisma.scratchCard.count({
        where: { campaignId: campaign.id, customerPhone: cleanPhone },
      });
      if (existingForPhone >= campaign.maxPerCustomer) {
        return NextResponse.json(
          { success: false, error: `Customer ${cleanPhone} already reached the max limit (${campaign.maxPerCustomer}) for this campaign.` },
          { status: 409 }
        );
      }

      const isDemo = Boolean(resolved.listing.isDemo || actor.isDemoActor);

      // Link registered Tolee user ONLY for real non-demo listings (strict demo isolation)
      const matchedUser = isDemo
        ? null
        : await prisma.user.findFirst({
            where: {
              OR: [
                { phone: cleanPhone },
                { phone: cleanPhone.replace(/^\+?91/, '') },
              ],
            },
            select: { id: true, name: true },
          }).catch(() => null);

      let customer = await prisma.retailerCustomer.findFirst({
        where: { listingId: resolved.listing.id, ownerUserId: userId, phone: cleanPhone },
      });
      if (!customer) {
        customer = await prisma.retailerCustomer.create({
          data: {
            listingId: resolved.listing.id,
            ownerUserId: userId,
            linkedUserId: matchedUser?.id || null,
            name: customerName || matchedUser?.name || 'Customer',
            phone: cleanPhone,
            source: 'SCRATCH_CARD',
          },
        });
      }

      // Secure server-side token + demo-prefixed code in Demo Mode (never production codes)
      const cardToken = isDemo
        ? `demo_${crypto.randomBytes(12).toString('hex')}`
        : crypto.randomBytes(16).toString('hex');
      const claimCode = `${isDemo ? 'DEMO' : 'TL'}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      // Server-side secure RNG: reward snapshot chosen securely on backend
      const rewardSnapshot = {
        type: campaign.rewardType,
        value: campaign.rewardValue,
        title: campaign.rewardTitle,
        rules: isDemo ? 'DEMO REWARD — NOT VALID FOR REAL PURCHASES.' : (campaign.rulesText || null),
        isDemo,
      };

      const card = await prisma.$transaction(async (tx) => {
        const created = await tx.scratchCard.create({
          data: {
            campaignId: campaign.id,
            listingId: resolved.listing.id,
            ownerUserId: userId,
            customerId: customer!.id,
            customerPhone: cleanPhone,
            customerName: customerName || customer!.name,
            customerUserId: matchedUser?.id || null,
            cardToken,
            claimCode,
            rewardSnapshot,
            status: 'ISSUED',
            expiresAt: campaign.validUntil,
            deliveryChannel: isDemo ? 'DEMO_PREVIEW' : (matchedUser ? 'TOLEE_NOTIFICATION_AND_LINK' : 'SHARE_LINK'),
          },
        });

        await tx.scratchCardCampaign.update({
          where: { id: campaign.id },
          data: { issuedCount: { increment: 1 } },
        });

        return created;
      });

      const shareUrl = `${getBaseSiteUrl()}/scratch/${cardToken}`;
      if (!isDemo && matchedUser?.id) {
        await createSystemNotification({
          userId: matchedUser.id,
          type: 'scratch_card_reward',
          title: `You got a Scratch Card from ${resolved.listing.brandName}!`,
          body: `Tap to scratch and reveal your reward from ${campaign.name}.`,
          link: `/scratch/${cardToken}`,
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        demoMode: isDemo,
        card,
        shareUrl,
        whatsappShareHref: isDemo
          ? null
          : `https://wa.me/${cleanPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
              `Thank you for shopping at ${resolved.listing.brandName}! Scratch your Tolee reward card here: ${shareUrl}`
            )}`,
      }, { status: 201 });
    }

    if (action === 'REDEEM_BY_CODE') {
      const claimCode = String(body.claimCode || '').trim().toUpperCase();
      if (!claimCode) {
        return NextResponse.json({ success: false, error: 'Claim code is required to redeem.' }, { status: 400 });
      }

      const card = await prisma.scratchCard.findFirst({
        where: { listingId: resolved.listing.id, ownerUserId: userId, claimCode },
      });
      if (!card) {
        return NextResponse.json({ success: false, error: 'Invalid claim code for this store.' }, { status: 404 });
      }
      if (new Date() > new Date(card.expiresAt)) {
        await prisma.scratchCard.update({ where: { id: card.id }, data: { status: 'EXPIRED' } });
        return NextResponse.json({ success: false, error: 'This scratch card has expired.' }, { status: 410 });
      }
      if (card.status === 'ISSUED') {
        return NextResponse.json({ success: false, error: 'Customer has not scratched this card yet.' }, { status: 400 });
      }
      if (card.status === 'REDEEMED') {
        return NextResponse.json({ success: false, error: 'Reward already redeemed once. Duplicate redemption blocked.' }, { status: 409 });
      }
      if (card.status !== 'SCRATCHED') {
        return NextResponse.json({ success: false, error: `Card status is ${card.status}.` }, { status: 400 });
      }

      // Atomic single-use transition SCRATCHED -> REDEEMED
      const updated = await prisma.scratchCard.updateMany({
        where: { id: card.id, status: 'SCRATCHED' },
        data: {
          status: 'REDEEMED',
          redeemedAt: new Date(),
          redeemedByActor: userId,
        },
      });
      if (updated.count === 0) {
        return NextResponse.json({ success: false, error: 'Reward already redeemed.' }, { status: 409 });
      }

      await prisma.scratchCardCampaign.update({
        where: { id: card.campaignId },
        data: { redeemedCount: { increment: 1 } },
      }).catch(() => {});

      return NextResponse.json({ success: true, message: 'Reward verified and marked REDEEMED.' });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/scratch-cards]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
