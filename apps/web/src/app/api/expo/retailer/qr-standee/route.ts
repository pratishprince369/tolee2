import { NextResponse } from 'next/server';
import crypto from 'crypto';
import QRCode from 'qrcode';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { isValidUpiId } from '@/lib/gstBillingEngine';

export const dynamic = 'force-dynamic';

function getBaseSiteUrl(): string {
  return process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.tolee.in';
}

// GET /api/expo/retailer/qr-standee?listingId=...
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

    if (resolved.hasAssignment && !resolved.canUseFeature('qrStandee') && !resolved.isInGracePeriod) {
      return NextResponse.json({ success: false, error: 'QR Standee is locked in your current package.' }, { status: 403 });
    }

    let standee = await prisma.qRStandee.findUnique({
      where: { listingId: resolved.listing.id },
    });

    if (!standee) {
      const code = `st_${crypto.randomBytes(6).toString('hex')}`;
      standee = await prisma.qRStandee.create({
        data: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          standeeCode: code,
          targetUrl: `${getBaseSiteUrl()}/expo/${resolved.listing.slug}?src=qr&qrId=${code}`,
        },
      });
    }

    const counterQrUrl = `${getBaseSiteUrl()}/expo/${resolved.listing.slug}?scan=1`;
    const offersQrUrl = `${getBaseSiteUrl()}/expo/${resolved.listing.slug}?offers=1`;
    const [qrDataUrl, counterQrDataUrl, offersQrDataUrl, listingMeta] = await Promise.all([
      QRCode.toDataURL(standee.targetUrl, {
        width: 600,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      }),
      QRCode.toDataURL(counterQrUrl, {
        width: 600,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      }),
      QRCode.toDataURL(offersQrUrl, {
        width: 600,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      }),
      prisma.expoListing.findUnique({
        where: { id: resolved.listing.id },
        select: { upiId: true },
      }),
    ]);

    const recentScans = await prisma.qRScanEvent.findMany({
      where: { standeeId: standee.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, isUniqueScan: true, convertedFollow: true, convertedEnquiry: true, createdAt: true },
    });

    const repeatScans = Math.max(0, standee.totalScans - standee.uniqueScans);

    return NextResponse.json({
      success: true,
      standee: {
        ...standee,
        repeatScans,
      },
      qrDataUrl,
      counterQrUrl,
      counterQrDataUrl,
      offersQrUrl,
      offersQrDataUrl,
      upiId: listingMeta?.upiId || null,
      upiValid: isValidUpiId(listingMeta?.upiId),
      recentScans,
      methodology: 'Unique visitors combine authenticated userId, a persistent 30-day anonymous browser cookie (tolee_qr_vid), and daily salted IP+User-Agent hashing so repeated refreshes do not inflate unique scan metrics.',
    });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/qr-standee]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
