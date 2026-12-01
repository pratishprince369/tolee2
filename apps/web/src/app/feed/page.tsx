import React, { Suspense } from 'react';
import { FeedStream } from '@/components/FeedStream';
import FeedLoading from './loading';
import { getPosts } from '@/actions/post';
import { prisma } from '@/lib/prisma';
import { prismaAI } from '@/lib/prisma-ai'; // 🛡️ AI content from tolee-1 DB
import { batchGetPostDistributionStats } from '@/lib/viralDistributionService';

import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';

import { publishDailyNewsBatch } from '@/lib/newsAutoPublisher';
import { publishYouTubeVideosBatch } from '@/lib/youtubeAutoPublisher';
import { triggerBackgroundReelsPublisherIfNeeded } from '@/lib/reelsBundleAutoPublisher';
import { getSimulatedEngagement } from '@/lib/simulation';
import { resolveUserGeoContext, isTextAllowedForGeo, scorePostForGeo } from '@/lib/geoContent';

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
  const userGeo = await resolveUserGeoContext(currentUserId);

  // ⚡ Keep fresh geo-targeted Google Drive + TikTok + Instagram reels synced in background (throttled)
  triggerBackgroundReelsPublisherIfNeeded(userGeo.countryCode);

  // 🛡️ Bandwidth Safeguard: Auto-publish fresh localized news & videos in background (non-blocking)
  void (async () => {
    try {
      const latestAIPost = await prismaAI.post.findFirst({
        where: { isArchived: false, status: 'published', location: userGeo.countryName },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true }
      });
      const timeSince = latestAIPost ? Date.now() - new Date(latestAIPost.createdAt).getTime() : Infinity;
      if (timeSince > 6 * 60 * 60 * 1000) { // 6 hours interval per region
        publishDailyNewsBatch(false, userGeo.countryCode).catch(() => {});
        publishYouTubeVideosBatch(false).catch(() => {});
      }
    } catch (e) {}
  })();

  // Fetch real posts from Main DB and AI posts from AI DB concurrently
  let dbPosts: any[] = [];
  try {
    const aiPostsPromise = prismaAI.post.findMany({
      where: { isArchived: false, status: 'published' },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true, caption: true, postType: true, mediaUrls: true, mediaTypes: true,
        visibility: true, createdAt: true, isAnonymous: true, location: true, subLocation: true,
        newsRelation: { select: { id: true, headline: true, slug: true, summary: true, category: true, readingTime: true, language: true, sourceUrl: true, viewsCount: true } },
        author: { select: { id: true, name: true, username: true, avatar: true } },
        tolees: { select: { tolee: { select: { name: true, slug: true, ownerId: true } } } },
        _count: { select: { likes: true, comments: true, views: true } },
      }
    }).catch((err) => {
      console.error("Failed to load AI posts from tolee-1", err);
      return [];
    });

    const localizedNewsPromise = prisma.post.findMany({
      where: {
        isArchived: false,
        status: 'published',
        visibility: 'public',
        postType: 'news',
        newsRelation: {
          language: { in: userGeo.newsLanguageNames },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 15,
      select: {
        id: true, caption: true, postType: true, mediaUrls: true, mediaTypes: true,
        visibility: true, createdAt: true, isAnonymous: true, location: true, subLocation: true,
        isSimulation: true, viralCount: true, getItDownCount: true,
        newsRelation: { select: { id: true, headline: true, slug: true, summary: true, category: true, readingTime: true, language: true, sourceUrl: true, viewsCount: true } },
        author: { select: { id: true, name: true, username: true, avatar: true, isPrivate: true } },
        tolees: { select: { tolee: { select: { name: true, slug: true, ownerId: true } } } },
        likes: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        savedBy: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        reposts: { orderBy: { createdAt: 'desc' }, take: 1, select: { userId: true, user: { select: { id: true, name: true, username: true, avatar: true } } } },
        _count: { select: { likes: true, comments: true, views: true, reposts: true } },
      },
    }).catch(() => []);

    const socialReelsPromise = prisma.post.findMany({
      where: {
        isArchived: false,
        status: 'published',
        visibility: 'public',
        postType: 'reel',
        mediaUrls: { not: null },
        OR: [
          { mediaPublicIds: { startsWith: 'tt_' } },
          { mediaPublicIds: { startsWith: 'ig_' } },
          { mediaResourceTypes: 'cloudinary', isSimulation: true },
        ],
        AND: [
          {
            OR: [
              { sourceValidation: null },
              { sourceValidation: { validationStatus: 'READY' } },
            ],
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: {
        id: true, caption: true, postType: true, mediaUrls: true, mediaTypes: true,
        visibility: true, createdAt: true, isAnonymous: true, location: true, subLocation: true,
        isSimulation: true, viralCount: true, getItDownCount: true,
        author: { select: { id: true, name: true, username: true, avatar: true, isPrivate: true } },
        tolees: { select: { tolee: { select: { name: true, slug: true, ownerId: true } } } },
        likes: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        savedBy: currentUserId ? { where: { userId: currentUserId }, select: { userId: true } } : false,
        reposts: { orderBy: { createdAt: 'desc' }, take: 1, select: { userId: true, user: { select: { id: true, name: true, username: true, avatar: true } } } },
        _count: { select: { likes: true, comments: true, views: true, reposts: true } },
      }
    }).catch((err) => {
      console.error("Failed to load social reels for feed", err);
      return [];
    });

    const [res, aiPosts, localizedNews, socialReels] = await Promise.all([
      getPosts({ limit: 50 }),
      aiPostsPromise,
      localizedNewsPromise,
      socialReelsPromise,
    ]);

    const mainPosts = res?.success && res.posts ? res.posts : [];
    const seenMainIds = new Set(mainPosts.map((p: any) => p.id));

    const uniqueLocalizedNews = (localizedNews || [])
      .filter((n: any) => !seenMainIds.has(n.id));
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

    if (combinedMainAndReels.length > 0) {
      const authorIds = Array.from(new Set(combinedMainAndReels.map((p: any) => p.author?.id).filter(Boolean)));

      // Query follow statuses of these authors for the current user
      let followedAuthorIds: string[] = [];
      let pendingFollowAuthorIds: string[] = [];
      if (currentUserId && authorIds.length > 0) {
        const follows = await prisma.follow.findMany({
          where: {
            followerId: currentUserId,
            followingId: { in: authorIds }
          },
          select: { followingId: true, status: true }
        });
        followedAuthorIds = follows.filter((f: any) => f.status === 'approved').map((f: any) => f.followingId);
        pendingFollowAuthorIds = follows.filter((f: any) => f.status === 'pending').map((f: any) => f.followingId);
      }

      const allPostIds = [
        ...combinedMainAndReels.map((p: any) => p.id),
        ...((aiPosts as any[]) || []).map((p: any) => p.id),
      ];
      distributionStatsMap = await batchGetPostDistributionStats(allPostIds, currentUserId);

      dbPosts = combinedMainAndReels.map((post: any) => {
        const dStats = distributionStatsMap.get(post.id);
        const viralCount = post.viralCount ?? dStats?.viral_count ?? 0;
        const getItDownCount = post.getItDownCount ?? dStats?.get_it_down_count ?? 0;
        const viralPercentage = dStats?.viral_percentage ?? 0;
        const getItDownPercentage = dStats?.get_it_down_percentage ?? 0;
        const currentUserVote = dStats?.current_user_vote ?? null;

        // Find the first tolee name
        const firstTolee = post.tolees?.[0]?.tolee;
        const likedByMe = currentUserId ? post.likes?.some((like: any) => like.userId === currentUserId) : false;
        const savedByMe = currentUserId ? post.savedBy?.some((save: any) => save.userId === currentUserId) : false;
        const repostedByMe = currentUserId ? post.reposts?.some((rep: any) => rep.userId === currentUserId) : false;
        const repostsCount = post._count?.reposts || 0;

        const mostRecentRepost = post.reposts?.[0];
        const resharedByUser = mostRecentRepost ? {
          username: mostRecentRepost.user.username,
          name: mostRecentRepost.user.name,
          avatar: mostRecentRepost.user.avatar || '/default-user-avatar.svg'
        } : null;
        
        const isFollowing = post.author?.id ? followedAuthorIds.includes(post.author.id) : false;
        const followStatus = post.author?.id 
          ? (pendingFollowAuthorIds.includes(post.author.id) ? 'pending' : (isFollowing ? 'approved' : null))
          : null;
        
        const isAnon = !!post.isAnonymous;
        return {
          id: post.id,
          authorId: isAnon ? null : post.author?.id,
          authorIsPrivate: isAnon ? false : (post.author?.isPrivate || false),
          isFollowing: isAnon ? false : isFollowing,
          followStatus: isAnon ? null : followStatus,
          visibility: post.visibility,
          author: isAnon ? 'Anonymous' : (post.author?.username || post.author?.name || 'Anonymous'),
          authorAvatar: isAnon ? '/default-user-avatar.svg' : (post.author?.avatar || '/default-user-avatar.svg'),
          toleeName: firstTolee?.name || 'Tolee',
          toleeSlug: firstTolee?.slug || 'group',
          role: (firstTolee?.ownerId && post.author?.id && firstTolee.ownerId === post.author.id && !isAnon) ? 'Admin' : 'Member',
          time: `${new Date(post.createdAt).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' })} | ${new Date(post.createdAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}`,
          content: post.caption || '',
          image: post.mediaTypes && post.mediaTypes.split(',')[0] === 'image' ? post.mediaUrls?.split(/,(?=https?:\/\/)/)[0] : null,
          video: post.mediaTypes && post.mediaTypes.split(',')[0] === 'video' ? post.mediaUrls?.split(/,(?=https?:\/\/)/)[0] : null,
          mediaUrls: post.mediaUrls,
          mediaTypes: post.mediaTypes,
          likes: post._count?.likes || 0,
          comments: post._count?.comments || 0,
          views: post._count?.views || 0,
          reposts: repostsCount,
          isWin: post.postType === 'win',
          postType: post.postType,
          location: post.location,
          subLocation: post.subLocation,
          likedByMe,
          savedByMe,
          repostedByMe,
          commentsList: post.comments || [],
          resharedByUser,
          viralCount,
          getItDownCount,
          viralPercentage,
          getItDownPercentage,
          currentUserVote,
          // Listing fields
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

    const aiPostsMapped = (aiPosts || []).map((post: any) => {
      const dStats = (typeof distributionStatsMap !== 'undefined' && distributionStatsMap) ? distributionStatsMap.get(post.id) : null;
      const viralCount = post.viralCount ?? dStats?.viral_count ?? 0;
      const getItDownCount = post.getItDownCount ?? dStats?.get_it_down_count ?? 0;
      const viralPercentage = dStats?.viral_percentage ?? 0;
      const getItDownPercentage = dStats?.get_it_down_percentage ?? 0;
      const currentUserVote = dStats?.current_user_vote ?? null;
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
        viralCount,
        getItDownCount,
        viralPercentage,
        getItDownPercentage,
        currentUserVote,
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
        _isAIPost: true, // Flag to identify AI posts in feed
      };
    });

    // Separate user's own posts, geo-matched social reels, real community posts, and geo-matched news
    const sortByGeoAndDate = (a: any, b: any) => {
      const geoDiff = scorePostForGeo(b, userGeo) - scorePostForGeo(a, userGeo);
      if (geoDiff !== 0) return geoDiff;
      return (b.createdAt ? new Date(b.createdAt).getTime() : 0) -
        (a.createdAt ? new Date(a.createdAt).getTime() : 0);
    };

    const allMerged = [...dbPosts, ...aiPostsMapped].filter((p) => {
      const isMine = Boolean(currentUserId && p.authorId === currentUserId);
      if (isMine || (!p._isAIPost && !p.isSimulation && p.postType !== 'news')) return true;
      return isTextAllowedForGeo(
        `${p.newsRelation?.headline || ''} ${p.content || ''}`,
        userGeo,
        p.location,
        p.newsRelation?.language
      );
    });

    const myPosts = allMerged
      .filter((p) => Boolean(currentUserId && p.authorId === currentUserId))
      .sort(sortByGeoAndDate);
    const myPostIds = new Set(myPosts.map((p) => p.id));

    const socialReelFeed = allMerged
      .filter((p) => !myPostIds.has(p.id) && p._isSocialReel && p.video)
      .sort(sortByGeoAndDate);
    const socialReelIds = new Set(socialReelFeed.map((p) => p.id));

    const otherPosts = allMerged
      .filter((p) => !myPostIds.has(p.id) && !socialReelIds.has(p.id))
      .sort((a, b) => {
        const isRealUserA = !a._isAIPost && !a.isSimulation && a.postType !== 'news';
        const isRealUserB = !b._isAIPost && !b.isSimulation && b.postType !== 'news';
        if (isRealUserA && !isRealUserB) return -1;
        if (!isRealUserA && isRealUserB) return 1;
        return sortByGeoAndDate(a, b);
      });

    // Interleave TikTok/Instagram/Drive reels every 3 feed posts so they appear visibly right in the Feed
    const interleavedOthers: any[] = [];
    let reelIdx = 0;
    for (let i = 0; i < otherPosts.length; i++) {
      interleavedOthers.push(otherPosts[i]);
      if ((i + 1) % 3 === 0 && reelIdx < socialReelFeed.length) {
        interleavedOthers.push(socialReelFeed[reelIdx++]);
      }
    }
    while (reelIdx < socialReelFeed.length) {
      interleavedOthers.push(socialReelFeed[reelIdx++]);
    }

    dbPosts = [...myPosts, ...interleavedOthers];
  } catch (err) {
    console.error("Failed to load AI posts from tolee-1", err);
  }

  return (
    <Suspense fallback={<FeedLoading />}>
      <FeedStream initialPosts={dbPosts} />
    </Suspense>
  );
}
