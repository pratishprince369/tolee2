import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { loadFreshFeedBatch } from '@/lib/feedAssemblyService';
import { triggerBackgroundReelsPublisherIfNeeded } from '@/lib/reelsBundleAutoPublisher';
import { resolveUserGeoContext } from '@/lib/geoContent';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// GET /api/feed?limit=25&sessionId=...&visitSeed=...&excludeIds=...&fingerprint=...&refresh=1
export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id || null;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '25', 10), 5), 50);
    const isRefresh = searchParams.get('refresh') === '1';
    const sessionId = isRefresh ? null : searchParams.get('sessionId');
    const visitSeed = isRefresh ? null : searchParams.get('visitSeed');
    const fingerprint = searchParams.get('fingerprint');
    const expandFallback = searchParams.get('expandFallback') === '1';
    const excludeIds = (searchParams.get('excludeIds') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const userGeo = await resolveUserGeoContext(userId);
    triggerBackgroundReelsPublisherIfNeeded(userGeo.countryCode);

    const batch = await loadFreshFeedBatch({
      userId,
      fingerprint,
      limit,
      sessionId,
      visitSeed,
      excludeIds,
      expandFallback,
    });

    return NextResponse.json(
      {
        success: true,
        posts: batch.posts,
        sessionId: batch.sessionId,
        visitSeed: batch.visitSeed,
        hasMore: batch.hasMore,
        meta: batch.meta,
      },
      {
        headers: {
          'Cache-Control': 'private, no-cache, no-store, must-revalidate',
        },
      }
    );
  } catch (err: any) {
    console.error('[GET /api/feed]:', err);
    return NextResponse.json({ success: false, error: 'Failed to load fresh feed' }, { status: 500 });
  }
}
