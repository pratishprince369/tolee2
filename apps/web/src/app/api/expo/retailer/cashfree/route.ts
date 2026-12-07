import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { isCashfreeConfigured } from '@/lib/cashfree';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const listingId = String(req.nextUrl.searchParams.get('listingId') || '').trim();
  if (!listingId) return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });

  const access = await verifyExpoListingAccess(listingId);
  if (!access.allowed || !access.listing) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
  }

  const [listing, ledger] = await Promise.all([
    prisma.expoListing.findUnique({ where: { id: listingId }, select: { cashfreeEnabled: true } }),
    prisma.shopWalletLedger.findMany({
      where: { listingId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);

  const runningBalance = ledger[0]?.runningBalance ?? 0;
  return NextResponse.json({
    success: true,
    cashfreeEnabled: Boolean(listing?.cashfreeEnabled),
    isSandboxConfigured: isCashfreeConfigured(),
    runningBalance,
    ledger,
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const listingId = String(body.listingId || '').trim();
  if (!listingId) return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });

  const access = await verifyExpoListingAccess(listingId);
  if (!access.allowed) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
  }

  const cashfreeEnabled = Boolean(body.cashfreeEnabled);
  const updated = await prisma.expoListing.update({
    where: { id: listingId },
    data: { cashfreeEnabled },
    select: { id: true, cashfreeEnabled: true },
  });

  return NextResponse.json({ success: true, ...updated });
}
