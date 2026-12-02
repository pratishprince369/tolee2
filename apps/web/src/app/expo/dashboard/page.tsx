import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { RetailerDashboardClient } from '@/components/expo/RetailerDashboardClient';

export const dynamic = 'force-dynamic';

export default async function ExpoRetailerDashboardPage({
  searchParams,
}: {
  searchParams?: { demo?: string; listingId?: string };
}) {
  const preferDemo = searchParams?.demo === '1' || searchParams?.demo === 'true';
  const actor = await getExpoRetailerActor({
    preferDemo,
    requestedListingId: searchParams?.listingId || null,
  });

  if (actor.demoDisabled) {
    redirect('/expo/demo?disabled=1');
  }

  if (!actor.userId) {
    redirect('/auth/signin?callbackUrl=/expo/dashboard');
  }

  return (
    <Suspense fallback={<div className="p-8 text-center text-xs">Loading Retailer Dashboard...</div>}>
      <RetailerDashboardClient />
    </Suspense>
  );
}
