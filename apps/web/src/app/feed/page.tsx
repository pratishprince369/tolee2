import React, { Suspense } from 'react';
import { FeedStream } from '@/components/FeedStream';
import FeedLoading from './loading';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { prismaAI } from '@/lib/prisma-ai';
import { publishDailyNewsBatch } from '@/lib/newsAutoPublisher';
import { publishYouTubeVideosBatch } from '@/lib/youtubeAutoPublisher';
import { triggerBackgroundReelsPublisherIfNeeded } from '@/lib/reelsBundleAutoPublisher';
import { resolveUserGeoContext } from '@/lib/geoContent';
import { loadFreshFeedBatch } from '@/lib/feedAssemblyService';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Feed | Tolee',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function GlobalFeedPage() {
  const session = await getServerSession(authOptions);

  if (!session?.user) {
    redirect('/');
  }

  const currentUserId = (session?.user as any)?.id;
  let userGeo: any = { countryCode: 'IN', countryName: 'India', isIndia: true, newsLanguageNames: ['Hindi', 'Marathi', 'English'] };
  try {
    userGeo = await resolveUserGeoContext(currentUserId);
    // Throttled background publishers (non-blocking)
    triggerBackgroundReelsPublisherIfNeeded(userGeo.countryCode);
  } catch (geoErr) {
    console.error('[GlobalFeedPage] Geo/background publisher fallback:', geoErr);
  }

  void (async () => {
    try {
      const latestAIPost = await prismaAI.post.findFirst({
        where: { isArchived: false, status: 'published', location: userGeo.countryName },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      const timeSince = latestAIPost ? Date.now() - new Date(latestAIPost.createdAt).getTime() : Infinity;
      if (timeSince > 6 * 60 * 60 * 1000) {
        publishDailyNewsBatch(false, userGeo.countryCode).catch(() => {});
        publishYouTubeVideosBatch(false).catch(() => {});
      }
    } catch {}
  })();

  let batch = { posts: [] as any[], sessionId: '', visitSeed: '', hasMore: false };
  try {
    batch = await loadFreshFeedBatch({
      userId: currentUserId,
      limit: 25,
    });
  } catch (err) {
    console.error('[GlobalFeedPage] Failed to assemble fresh feed:', err);
  }

  return (
    <Suspense fallback={<FeedLoading />}>
      <FeedStream
        initialPosts={batch.posts}
        initialSessionId={batch.sessionId}
        initialVisitSeed={batch.visitSeed}
        initialHasMore={batch.hasMore}
      />
    </Suspense>
  );
}
