import React from 'react';
import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { Metadata } from 'next';
import { ExpoMicrositeView } from '../components/ExpoMicrositeView';
import { Boutique79MicrositeView } from '../components/Boutique79MicrositeView';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { isCashfreeConfigured } from '@/lib/cashfree';

interface PageProps {
  params: {
    slug: string;
  };
  searchParams?: {
    src?: string;
    qrId?: string;
    scan?: string;
    offers?: string;
  };
}

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const listing = await prisma.expoListing.findUnique({
    where: { slug: params.slug },
    include: { microsite: true }
  });

  if (!listing || listing.status !== 'APPROVED') {
    return {
      title: 'Business Not Found | Tolee Expo',
    };
  }

  return {
    title: `${listing.brandName} | Official Virtual Stall | Tolee Expo`,
    description: listing.shortDescription || listing.offerDescription,
    openGraph: {
      title: `${listing.brandName} - ${listing.productName}`,
      description: listing.offerDescription,
      images: [listing.coverUrl || listing.thumbnailUrl || 'https://tolee.in/logo.png'],
    },
  };
}

export default async function ExpoBusinessMicrositePage({ params, searchParams }: PageProps) {
  const session = await getServerSession(authOptions);
  const currentUserId = (session?.user as any)?.id || null;

  const listing = await prisma.expoListing.findUnique({
    where: { slug: params.slug },
    include: {
      microsite: {
        include: {
          products: { orderBy: { sortOrder: 'asc' } },
          gallery: { orderBy: { sortOrder: 'asc' } },
          sections: { where: { isVisible: true }, orderBy: { sortOrder: 'asc' } }
        }
      },
      package: true,
      qrStandee: { select: { id: true, standeeCode: true } },
    }
  });

  // Strict approval & active state check
  if (!listing || listing.status !== 'APPROVED' || (listing.microsite && !listing.microsite.isActive)) {
    notFound();
  }

  const resolvedEntitlements = await resolveRetailerEntitlements({ listingId: listing.id });
  if (resolvedEntitlements.hasAssignment && resolvedEntitlements.isExpired && resolvedEntitlements.expiryMode === 'HIDDEN') {
    notFound();
  }

  const isOwner = Boolean(currentUserId && currentUserId === listing.userId);
  let initialFollowStatus: 'approved' | 'pending' | null = null;
  if (currentUserId && currentUserId !== listing.userId) {
    const f = await prisma.follow.findFirst({
      where: { followerId: currentUserId, followingId: listing.userId },
      select: { status: true },
    }).catch(() => null);
    if (f) initialFollowStatus = f.status === 'pending' ? 'pending' : 'approved';
  }

  // Increment views count asynchronously in background
  if (listing.microsite) {
    prisma.expoMicrosite.update({
      where: { id: listing.microsite.id },
      data: { viewsCount: { increment: 1 } }
    }).catch(() => {});
  }

  const qrStandeeCode =
    searchParams?.qrId ||
    (searchParams?.src === 'qr' ? listing.qrStandee?.standeeCode || null : null);

  const isCounterScan = searchParams?.scan === '1';
  const isOffersScan = searchParams?.offers === '1';
  const cashfreeActive = Boolean((listing as any).cashfreeEnabled && isCashfreeConfigured());

  if (listing.microsite?.template === 'boutique-79bakers') {
    return (
      <Boutique79MicrositeView
        listing={listing}
        isOwner={isOwner}
        qrStandeeCode={qrStandeeCode}
        qrStandeeId={listing.qrStandee?.id || null}
        isCounterScan={isCounterScan}
        isOffersScan={isOffersScan}
        cashfreeActive={cashfreeActive}
      />
    );
  }

  return (
    <ExpoMicrositeView
      listing={listing}
      isOwner={isOwner}
      isPackageExpired={Boolean(resolvedEntitlements.hasAssignment && resolvedEntitlements.isExpired)}
      initialFollowStatus={initialFollowStatus}
      qrStandeeCode={qrStandeeCode}
      qrStandeeId={listing.qrStandee?.id || null}
      isCounterScan={isCounterScan}
      isOffersScan={isOffersScan}
      cashfreeActive={cashfreeActive}
    />
  );
}
