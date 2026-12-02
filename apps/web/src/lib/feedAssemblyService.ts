import { getPosts } from '@/actions/post';
import { prisma } from '@/lib/prisma';
import { prismaAI } from '@/lib/prisma-ai';
import { batchGetPostDistributionStats } from '@/lib/viralDistributionService';
import { getSimulatedEngagement } from '@/lib/simulation';
import { isTextAllowedForGeo, resolveUserGeoContext } from '@/lib/geoContent';
import {
  DEFAULT_FEED_POLICY,
  loadUserFreshnessContext,
  rankWithFreshnessControl,
  resolveActorKey,
  syncRecommendationSession,
} from '@/lib/freshnessEngine';

export interface FreshFeedResult {
  posts: any[];
  sessionId: string;
  visitSeed: string;
  hasMore: boolean;
  meta: {
    unseenCount: number;
    resurfacedCount: number;
    cooldownFallbackCount: number;
    totalCandidates: number;
  };
}

/**
 * Shared Fresh Feed Loader used by both SSR /feed and GET /api/feed pagination.
 * Enforces cross-visit freshness, repeat cooldowns, creator diversity, and non-empty fallback.
 */
export async function loadFreshFeedBatch(params: {
  userId?: string | null;
  fingerprint?: string | null;
  limit?: number;
  sessionId?: string | null;
  visitSeed?: string | null;
  excludeIds?: string[];
  expandFallback?: boolean;
}): Promise<FreshFeedResult> {
  const limit = Math.min(Math.max(params.limit || 25, 5), 50);
  const currentUserId = params.userId || null;
  const userGeo = await resolveUserGeoContext(currentUserId);
  const actorKey = resolveActorKey(currentUserId, params.fingerprint);

  const visitSeed = params.visitSeed || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const excludeSet = new Set<string>(params.excludeIds || []);

  // Load user's persistent impression + interaction graph in parallel with content pools
  const candidatePoolLimit = params.expandFallback ? 140 : 80;

  const [freshnessCtx, res, aiPosts, localizedNews, socialReels] = await Promise.all([
    loadUserFreshnessContext({
      userId: currentUserId,
      fingerprint: params.fingerprint,
      contentTypes: ['post', 'news', 'video', 'reel'],
    }),
    getPosts({ limit: candidatePoolLimit }),
    prismaAI.post.findMany({
      where: {
        isArchived: false,
        status: 'published',
        visibility: 'public',
        NOT: [{ mediaUrls: { contains: '/image/upload/' } }],
      },
      orderBy: { createdAt: 'desc' },
      take: params.expandFallback ? 70 : 40,
      include: {
        author: { select: { id: true, name: true, username: true, avatar: true, isVerified: true } },
        newsRelation: true,
        tolees: { include: { tolee: { select: { id: true, name: true, slug: true, ownerId: true } } } },
        _count: { select: { likes: true, comments: true, views: true } },
      },
    }).catch(() => []),
    prisma.post.findMany({
      where: {
        postType: 'news',
        status: 'published',
        isArchived: false,
        visibility: 'public',
        ...(userGeo.newsLanguageNames.length > 0
          ? { newsRelation: { is: { language: { in: userGeo.newsLanguageNames } } } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 18,
      include: {
        author: { select: { id: true, name: true, username: true, avatar: true, isVerified: true, isPrivate: true } },
        newsRelation: true,
        tolees: { include: { tolee: { select: { id: true, name: true, slug: true, ownerId: true } } } },
        likes: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        savedBy: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        reposts: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { userId: true, user: { select: { id: true, name: true, username: true, avatar: true } } },
        },
        _count: { select: { likes: true, comments: true, views: true, reposts: true } },
      },
    }).catch(() => []),
    prisma.post.findMany({
      where: {
        postType: 'reel',
        status: 'published',
        isArchived: false,
        mediaTypes: 'video',
        mediaUrls: { not: null },
        visibility: 'public',
        OR: [
          { sourceValidation: null },
          { sourceValidation: { validationStatus: 'READY' } },
        ],
        AND: [
          {
            OR: [
              { mediaPublicIds: { startsWith: 'tt_' } },
              { mediaPublicIds: { startsWith: 'ig_' } },
              { mediaPublicIds: { startsWith: 'tol_' } },
              { isSimulation: true },
            ],
          },
        ],
        NOT: [
          { mediaUrls: { contains: '/image/upload/' } },
          { mediaUrls: { contains: 'pexels.com' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: params.expandFallback ? 50 : 35,
      include: {
        author: { select: { id: true, name: true, username: true, avatar: true, isVerified: true, isPrivate: true } },
        tolees: { include: { tolee: { select: { id: true, name: true, slug: true, ownerId: true } } } },
        likes: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        savedBy: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        reposts: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { userId: true, user: { select: { id: true, name: true, username: true, avatar: true } } },
        },
        _count: { select: { likes: true, comments: true, views: true, reposts: true } },
      },
    }).catch(() => []),
  ]);

  // If existing active RecommendationSession already delivered items during THIS visit, exclude them on loadMore
  const sessionState = await syncRecommendationSession({
    actorKey,
    userId: currentUserId,
    surface: 'feed',
    sessionId: params.sessionId,
  });
  if (params.sessionId) {
    for (const prevId of sessionState.deliveredIds) {
      excludeSet.add(prevId);
    }
  }

  const mainPosts = res?.success && res.posts ? res.posts : [];
  const seenMainIds = new Set(mainPosts.map((p: any) => p.id));

  const uniqueLocalizedNews = (localizedNews || []).filter((n: any) => !seenMainIds.has(n.id));
  uniqueLocalizedNews.forEach((n: any) => seenMainIds.add(n.id));

  const uniqueSocialReels = (socialReels || [])
    .filter((r: any) => !seenMainIds.has(r.id) && isTextAllowedForGeo(r.caption, userGeo, r.location))
    .map((r: any) => {
      const eng = getSimulatedEngagement(r.id);
      return {
        ...r,
        _isSocialReel: true,
        _count: {
          likes: Math.max(r._count?.likes || 0, eng.likes),
          comments: Math.max(r._count?.comments || 0, eng.comments),
          reposts: Math.max(r._count?.reposts || 0, eng.shares),
          views: Math.max(r._count?.views || 0, eng.views),
        },
      };
    });

  const combinedMainAndReels = [...mainPosts, ...uniqueLocalizedNews, ...uniqueSocialReels];
  let distributionStatsMap = new Map<string, any>();
  let mappedMainPosts: any[] = [];

  if (combinedMainAndReels.length > 0) {
    const authorIds = Array.from(new Set(combinedMainAndReels.map((p: any) => p.author?.id).filter(Boolean)));
    let followedAuthorIds: string[] = [];
    let pendingFollowAuthorIds: string[] = [];
    if (currentUserId && authorIds.length > 0) {
      const follows = await prisma.follow.findMany({
        where: { followerId: currentUserId, followingId: { in: authorIds } },
        select: { followingId: true, status: true },
      }).catch(() => []);
      followedAuthorIds = follows.filter((f: any) => f.status === 'approved').map((f: any) => f.followingId);
      pendingFollowAuthorIds = follows.filter((f: any) => f.status === 'pending').map((f: any) => f.followingId);
    }

    const allPostIds = [
      ...combinedMainAndReels.map((p: any) => p.id),
      ...((aiPosts as any[]) || []).map((p: any) => p.id),
    ];
    distributionStatsMap = await batchGetPostDistributionStats(allPostIds, currentUserId);

    mappedMainPosts = combinedMainAndReels.map((post: any) => {
      const dStats = distributionStatsMap.get(post.id);
      const firstTolee = post.tolees?.[0]?.tolee;
      const likedByMe = currentUserId ? post.likes?.some((like: any) => like.userId === currentUserId) : false;
      const savedByMe = currentUserId ? post.savedBy?.some((save: any) => save.userId === currentUserId) : false;
      const repostedByMe = currentUserId ? post.reposts?.some((rep: any) => rep.userId === currentUserId) : false;
      const mostRecentRepost = post.reposts?.[0];
      const resharedByUser = mostRecentRepost
        ? {
            username: mostRecentRepost.user.username,
            name: mostRecentRepost.user.name,
            avatar: mostRecentRepost.user.avatar || '/default-user-avatar.svg',
          }
        : null;
      const isFollowing = post.author?.id ? followedAuthorIds.includes(post.author.id) : false;
      const followStatus = post.author?.id
        ? pendingFollowAuthorIds.includes(post.author.id)
          ? 'pending'
          : isFollowing
            ? 'approved'
            : null
        : null;
      const isAnon = Boolean(post.isAnonymous);

      return {
        id: post.id,
        authorId: isAnon ? null : post.author?.id,
        authorIsPrivate: isAnon ? false : post.author?.isPrivate || false,
        isFollowing: isAnon ? false : isFollowing,
        followStatus: isAnon ? null : followStatus,
        visibility: post.visibility,
        author: isAnon ? 'Anonymous' : post.author?.username || post.author?.name || 'Anonymous',
        authorAvatar: isAnon ? '/default-user-avatar.svg' : post.author?.avatar || '/default-user-avatar.svg',
        toleeName: firstTolee?.name || 'Tolee',
        toleeSlug: firstTolee?.slug || 'group',
        role:
          firstTolee?.ownerId && post.author?.id && firstTolee.ownerId === post.author.id && !isAnon
            ? 'Admin'
            : 'Member',
        time: `${new Date(post.createdAt).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' })} | ${new Date(post.createdAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}`,
        content: post.caption || '',
        image: post.mediaTypes && post.mediaTypes.split(',')[0] === 'image' ? post.mediaUrls?.split(/,(?=https?:\/\/)/)[0] : null,
        video: post.mediaTypes && post.mediaTypes.split(',')[0] === 'video' ? post.mediaUrls?.split(/,(?=https?:\/\/)/)[0] : null,
        mediaUrls: post.mediaUrls,
        mediaTypes: post.mediaTypes,
        likes: post._count?.likes || 0,
        comments: post._count?.comments || 0,
        views: post._count?.views || 0,
        reposts: post._count?.reposts || 0,
        isWin: post.postType === 'win',
        postType: post.postType,
        location: post.location,
        subLocation: post.subLocation,
        likedByMe,
        savedByMe,
        repostedByMe,
        commentsList: post.comments || [],
        resharedByUser,
        viralCount: post.viralCount ?? dStats?.viral_count ?? 0,
        getItDownCount: post.getItDownCount ?? dStats?.get_it_down_count ?? 0,
        viralPercentage: dStats?.viral_percentage ?? 0,
        getItDownPercentage: dStats?.get_it_down_percentage ?? 0,
        currentUserVote: dStats?.current_user_vote ?? null,
        title: post.title || null,
        price: post.price || null,
        currency: post.currency || null,
        category: post.category || null,
        condition: post.condition || null,
        locationText: post.locationText || null,
        worldProjectId: post.worldProjectId || null,
        worldProject: post.worldProject || null,
        newsRelation: post.newsRelation || null,
        reelAudio: post.reelAudio || null,
        createdAt: post.createdAt,
        isSimulation: post.isSimulation || false,
        _isSocialReel: Boolean(post._isSocialReel || post.postType === 'reel'),
      };
    });
  }

  const aiPostsMapped = ((aiPosts as any[]) || []).map((post: any) => {
    const dStats = distributionStatsMap.get(post.id);
    const firstTolee = post.tolees?.[0]?.tolee;
    return {
      id: post.id,
      authorId: post.author?.id,
      authorIsPrivate: false,
      isFollowing: false,
      followStatus: null,
      visibility: post.visibility || 'public',
      author: post.author?.username || post.author?.name || 'Tolee News',
      authorAvatar: post.author?.avatar || '/default-user-avatar.svg',
      toleeName: firstTolee?.name || 'Tolee',
      toleeSlug: firstTolee?.slug || 'group',
      role: 'Admin',
      time: `${new Date(post.createdAt).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' })} | ${new Date(post.createdAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}`,
      content: post.caption || '',
      image: post.mediaTypes && post.mediaTypes.split(',')[0] === 'image' ? post.mediaUrls?.split(/,(?=https?:\/\/)/)[0] : null,
      video: post.mediaTypes && post.mediaTypes.split(',')[0] === 'video' ? post.mediaUrls?.split(/,(?=https?:\/\/)/)[0] : null,
      mediaUrls: post.mediaUrls,
      mediaTypes: post.mediaTypes,
      likes: post._count?.likes || 0,
      comments: post._count?.comments || 0,
      views: post._count?.views || 0,
      reposts: 0,
      isWin: false,
      postType: post.postType,
      location: post.location,
      subLocation: post.subLocation,
      likedByMe: false,
      savedByMe: false,
      repostedByMe: false,
      commentsList: [],
      resharedByUser: null,
      viralCount: post.viralCount ?? dStats?.viral_count ?? 0,
      getItDownCount: post.getItDownCount ?? dStats?.get_it_down_count ?? 0,
      viralPercentage: dStats?.viral_percentage ?? 0,
      getItDownPercentage: dStats?.get_it_down_percentage ?? 0,
      currentUserVote: dStats?.current_user_vote ?? null,
      title: post.title || null,
      price: post.price || null,
      currency: post.currency || null,
      category: post.category || null,
      condition: post.condition || null,
      locationText: post.locationText || null,
      worldProjectId: null,
      worldProject: null,
      newsRelation: post.newsRelation || null,
      createdAt: post.createdAt,
      _isAIPost: true,
    };
  });

  // Deduplicate by ID + Geo-language filter
  const uniqueMap = new Map<string, any>();
  for (const p of [...mappedMainPosts, ...aiPostsMapped]) {
    if (!p?.id || uniqueMap.has(p.id)) continue;
    const isMine = Boolean(currentUserId && p.authorId === currentUserId);
    if (!isMine && (p._isAIPost || p.isSimulation || p.postType === 'news')) {
      const allowed = isTextAllowedForGeo(
        `${p.newsRelation?.headline || ''} ${p.content || ''}`,
        userGeo,
        p.location,
        p.newsRelation?.language
      );
      if (!allowed) continue;
    }
    uniqueMap.set(p.id, p);
  }

  const allMerged = Array.from(uniqueMap.values());

  // Rank reels and regular feed items separately with the SAME shared freshness engine, then interleave cleanly
  const reelCandidates = allMerged.filter((p) => p._isSocialReel && p.video);
  const regularCandidates = allMerged.filter((p) => !(p._isSocialReel && p.video));

  const rankedReels = rankWithFreshnessControl({
    candidates: reelCandidates,
    ctx: freshnessCtx,
    surface: 'feed',
    userGeo,
    userId: currentUserId,
    limit: Math.max(4, Math.ceil(limit * 0.3)),
    sessionSeed: `${visitSeed}_reels`,
    excludeIds: excludeSet,
    policy: DEFAULT_FEED_POLICY,
  });

  const rankedRegular = rankWithFreshnessControl({
    candidates: regularCandidates,
    ctx: freshnessCtx,
    surface: 'feed',
    userGeo,
    userId: currentUserId,
    limit,
    sessionSeed: `${visitSeed}_posts`,
    excludeIds: excludeSet,
    policy: DEFAULT_FEED_POLICY,
  });

  // Interleave 1 fresh reel after every 3 feed posts while respecting overall batch size
  const combinedOrdered: any[] = [];
  let rIdx = 0;
  for (let i = 0; i < rankedRegular.items.length && combinedOrdered.length < limit; i++) {
    combinedOrdered.push(rankedRegular.items[i]);
    if ((i + 1) % 3 === 0 && rIdx < rankedReels.items.length && combinedOrdered.length < limit) {
      combinedOrdered.push(rankedReels.items[rIdx++]);
    }
  }
  while (rIdx < rankedReels.items.length && combinedOrdered.length < limit) {
    combinedOrdered.push(rankedReels.items[rIdx++]);
  }

  // Record delivered batch IDs on RecommendationSession (for intra-visit pagination ONLY — never marks seen!)
  const updatedSession = await syncRecommendationSession({
    actorKey,
    userId: currentUserId,
    surface: 'feed',
    sessionId: sessionState.sessionId,
    newDeliveredIds: combinedOrdered.map((p) => p.id),
  });

  const totalRemaining = Math.max(0, allMerged.length - excludeSet.size - combinedOrdered.length);

  return {
    posts: combinedOrdered,
    sessionId: updatedSession.sessionId,
    visitSeed,
    hasMore: totalRemaining > 0,
    meta: {
      unseenCount: rankedRegular.stats.unseenCount + rankedReels.stats.unseenCount,
      resurfacedCount: rankedRegular.stats.resurfacedCount + rankedReels.stats.resurfacedCount,
      cooldownFallbackCount:
        rankedRegular.stats.cooldownFallbackCount + rankedReels.stats.cooldownFallbackCount,
      totalCandidates: allMerged.length,
    },
  };
}
