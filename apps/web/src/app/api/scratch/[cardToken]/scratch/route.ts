import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// POST /api/scratch/[cardToken]/scratch — completes authorized scratch and reveals server-generated reward
export async function POST(_req: Request, { params }: { params: { cardToken: string } }) {
  try {
    const token = String(params.cardToken || '').trim();
    if (!token) {
      return NextResponse.json({ success: false, error: 'Invalid scratch card token.' }, { status: 400 });
    }

    const card = await prisma.scratchCard.findUnique({ where: { cardToken: token } });
    if (!card) {
      return NextResponse.json({ success: false, error: 'Scratch card not found.' }, { status: 404 });
    }

    if (new Date() > new Date(card.expiresAt)) {
      await prisma.scratchCard.update({ where: { id: card.id }, data: { status: 'EXPIRED' } }).catch(() => {});
      return NextResponse.json({ success: false, error: 'This scratch card has expired.' }, { status: 410 });
    }

    if (card.status === 'VOID' || card.status === 'EXPIRED') {
      return NextResponse.json({ success: false, error: `Scratch card is ${card.status}.` }, { status: 400 });
    }

    if (card.status === 'ISSUED') {
      const updated = await prisma.scratchCard.updateMany({
        where: { id: card.id, status: 'ISSUED' },
        data: { status: 'SCRATCHED', scratchedAt: new Date() },
      });
      if (updated.count > 0) {
        await prisma.scratchCardCampaign.update({
          where: { id: card.campaignId },
          data: { scratchedCount: { increment: 1 } },
        }).catch(() => {});
      }
    }

    const refreshed = await prisma.scratchCard.findUnique({ where: { id: card.id } });
    return NextResponse.json({
      success: true,
      status: refreshed?.status,
      reward: refreshed?.rewardSnapshot,
      claimCode: refreshed?.claimCode,
      scratchedAt: refreshed?.scratchedAt,
    });
  } catch (err: any) {
    console.error('[POST /api/scratch/[cardToken]/scratch]:', err);
    return NextResponse.json({ success: false, error: 'Failed to scratch card' }, { status: 500 });
  }
}
