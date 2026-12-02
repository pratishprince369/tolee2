import React, { Suspense } from 'react';
import { getServerSession } from 'next-auth/next';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { RetailerDashboardClient } from '@/components/expo/RetailerDashboardClient';

export const dynamic = 'force-dynamic';

export default async function ExpoRetailerDashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect('/auth/signin?callbackUrl=/expo/dashboard');
  }

  return (
    <Suspense fallback={<div className="p-8 text-center text-xs">Loading Retailer Dashboard...</div>}>
      <RetailerDashboardClient />
    </Suspense>
  );
}
