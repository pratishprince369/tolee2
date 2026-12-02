import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// GET /api/scratch/[cardToken]
// Security: NEVER returns rewardSnapshot or claimCode until status transitions to SCRATCHED or REDEEMED.
export async function GET(_req: Request, { params }: { params: { cardToken: string } }) {
  try {
    const token = String(params.cardToken || '').trim();
    if (!token) {
      return NextResponse.json({ success: false, error: 'Invalid scratch card token.' }, { status: 400 });
    }

    const card = await prisma.scratchCard.findUnique({
      where: { cardToken: token },
      include: {
        listing: { select: { id: true, brandName: true, slug: true, logoUrl: true, city: true, whatsappNumber: true, isDemo: true } },
        campaign: { select: { name: true, rulesText: true } },
      },
    });

    if (!card) {
      return NextResponse.json({ success: false, error: 'Scratch card not found.' }, { status: 404 });
    }

    let effectiveStatus = card.status;
    if ((card.status === 'ISSUED' || card.status === 'SCRATCHED') && new Date() > new Date(card.expiresAt)) {
      await prisma.scratchCard.update({ where: { id: card.id }, data: { status: 'EXPIRED' } }).catch(() => {});
      effectiveStatus = 'EXPIRED';
    }

    const revealed = effectiveStatus === 'SCRATCHED' || effectiveStatus === 'REDEEMED';

    return NextResponse.json({
      success: true,
      card: {
        id: card.id,
        status: effectiveStatus,
        customerName: card.customerName,
        issuedAt: card.issuedAt,
        scratchedAt: card.scratchedAt,
        redeemedAt: card.redeemedAt,
        expiresAt: card.expiresAt,
        brandName: card.listing.brandName,
        brandLogo: card.listing.logoUrl,
        brandSlug: card.listing.slug,
        brandCity: card.listing.city,
        campaignName: card.campaign.name,
        rulesText: card.campaign.rulesText,
        isDemo: Boolean(card.listing.isDemo || card.claimCode.startsWith('DEMO-')),
        // Strictly withheld while ISSUED
        reward: revealed ? card.rewardSnapshot : null,
        claimCode: revealed ? card.claimCode : null,
      },
    });
  } catch (err: any) {
    console.error('[GET /api/scratch/[cardToken]]:', err);
    return NextResponse.json({ success: false, error: 'Failed to load scratch card' }, { status: 500 });
  }
}
