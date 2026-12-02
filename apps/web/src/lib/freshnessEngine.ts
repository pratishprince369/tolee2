import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { scorePostForGeo, type UserGeoContext } from '@/lib/geoContent';

export type ContentStage = 'rendered' | 'seen' | 'watched' | 'skipped' | 'interacted' | 'not_interested';

export interface ImpressionEventInput {
  contentId: string;
  contentType: 'post' | 'reel' | 'screen' | 'news' | 'video';
  stage: ContentStage;
  watchSeconds?: number;
  pctWatched?: number;
  completed?: boolean;
  sessionId?: string;
}

export interface FreshnessPolicyConfig {
  seenCooldownHours: number;
  skipCooldownHours: number;
  maxResurfacedPerBatch: number;
  maxSameCreatorInWindow: number;
}

export const DEFAULT_FEED_POLICY: FreshnessPolicyConfig = {
  seenCooldownHours: 24,
  skipCooldownHours: 72,
  maxResurfacedPerBatch: 3,
  maxSameCreatorInWindow: 2,
};

export const DEFAULT_REELS_POLICY: FreshnessPolicyConfig = {
  seenCooldownHours: 18,
  skipCooldownHours: 72,
  maxResurfacedPerBatch: 2,
  maxSameCreatorInWindow: 2,
};

export function resolveActorKey(userId?: string | null, fingerprint?: string | null): string | null {
  if (userId) return `user:${userId}`;
  const cleanFp = (fingerprint || '').trim();
  if (cleanFp && cleanFp !== 'server' && cleanFp !== 'anonymous') {
    return `fp:${cleanFp}`;
  }
  return null;
}

function deterministicUnitHash(seed: string, id: string): number {
  const hex = crypto.createHash('sha1').update(`${seed}:${id}`).digest('hex').slice(0, 8);
  return parseInt(hex, 16) / 0xffffffff;
}

/**
 * Batch updates UserContentImpression while separating:
 * - API fetch (never recorded here)
 * - Rendered on screen (renderedCount only; no seen cooldown yet)
 * - Genuinely seen (viewport dwell threshold passed -> sets impressionCount & cooldownUntil)
 * - Meaningfully watched / skipped / interacted / not_interested
 */
export async function recordImpressionBatch(params: {
  userId?: string | null;
  fingerprint?: string | null;
  events: ImpressionEventInput[];
}): Promise<{ processed: number; skippedInvalid: number }> {
  const actorKey = resolveActorKey(params.userId, params.fingerprint);
  if (!actorKey || !Array.isArray(params.events) || params.events.length === 0) {
    return { processed: 0, skippedInvalid: params.events?.length || 0 };
  }

  // Merge duplicate events for the same (contentId, contentType) within a batch
  const merged = new Map<string, ImpressionEventInput & { hasSeen: boolean; hasRender: boolean }>();
  let skippedInvalid = 0;

  for (const raw of params.events.slice(0, 60)) {
    const contentId = String(raw?.contentId || '').trim();
    const contentType = raw?.contentType;
    if (!contentId || !contentType) {
      skippedInvalid++;
      continue;
    }
    const key = `${contentType}::${contentId}`;
    const prev = merged.get(key);
    const stage = raw.stage;
    if (!prev) {
      merged.set(key, {
        ...raw,
        contentId,
        hasSeen: stage === 'seen' || stage === 'watched' || stage === 'completed' as any,
        hasRender: stage === 'rendered',
      });
    } else {
      prev.watchSeconds = Math.max(prev.watchSeconds || 0, Number(raw.watchSeconds) || 0);
      prev.pctWatched = Math.max(prev.pctWatched || 0, Number(raw.pctWatched) || 0);
      prev.completed = Boolean(prev.completed || raw.completed);
      prev.hasSeen = prev.hasSeen || stage === 'seen' || stage === 'watched';
      prev.hasRender = prev.hasRender || stage === 'rendered';
      if (stage === 'not_interested' || stage === 'skipped' || stage === 'interacted' || stage === 'watched') {
        prev.stage = stage;
      }
    }
  }

  const now = new Date();
  let processed = 0;

  // Execute compact per-item idempotent upserts in parallel batches of 10
  const entries = Array.from(merged.values());
  for (let i = 0; i < entries.length; i += 10) {
    const chunk = entries.slice(i, i + 10);
    await Promise.all(
      chunk.map(async (ev) => {
        try {
          const watchSec = Math.max(0, Number(ev.watchSeconds) || 0);
          const pct = Math.min(100, Math.max(0, Number(ev.pctWatched) || 0));
          const isSkip = ev.stage === 'skipped' || (ev.stage === 'watched' && watchSec > 0 && watchSec < 2.2 && pct < 20);
          const isCompleted = Boolean(ev.completed || pct >= 80);
          const cooldownHours = ev.stage === 'not_interested'
            ? 24 * 30
            : isSkip
              ? DEFAULT_FEED_POLICY.skipCooldownHours
              : ev.contentType === 'reel'
                ? DEFAULT_REELS_POLICY.seenCooldownHours
                : DEFAULT_FEED_POLICY.seenCooldownHours;

          const nextCooldown =
            ev.hasSeen || ev.stage === 'skipped' || ev.stage === 'not_interested'
              ? new Date(now.getTime() + cooldownHours * 3600 * 1000)
              : undefined;

          const existing = await prisma.userContentImpression.findUnique({
            where: {
              actorKey_contentId_contentType: {
                actorKey,
                contentId: ev.contentId,
                contentType: ev.contentType,
              },
            },
            select: { id: true, maxWatchSeconds: true, pctWatched: true, impressionCount: true },
          });

          if (!existing) {
            await prisma.userContentImpression.create({
              data: {
                actorKey,
                userId: params.userId || null,
                contentId: ev.contentId,
                contentType: ev.contentType,
                firstImpressionAt: now,
                lastImpressionAt: now,
                impressionCount: ev.hasSeen || isSkip ? 1 : 0,
                renderedCount: ev.hasRender ? 1 : 0,
                maxWatchSeconds: watchSec,
                totalWatchSeconds: watchSec,
                pctWatched: pct,
                completed: isCompleted,
                skipped: isSkip,
                interacted: ev.stage === 'interacted',
                notInterested: ev.stage === 'not_interested',
                lastSessionId: ev.sessionId || null,
                cooldownUntil: nextCooldown || null,
              },
            });
          } else {
            await prisma.userContentImpression.update({
              where: { id: existing.id },
              data: {
                ...(params.userId ? { userId: params.userId } : {}),
                lastImpressionAt: now,
                ...(ev.hasSeen || isSkip ? { impressionCount: { increment: 1 } } : {}),
                ...(ev.hasRender ? { renderedCount: { increment: 1 } } : {}),
                ...(watchSec > existing.maxWatchSeconds ? { maxWatchSeconds: watchSec } : {}),
                ...(watchSec > 0 ? { totalWatchSeconds: { increment: watchSec } } : {}),
                ...(pct > existing.pctWatched ? { pctWatched: pct } : {}),
                ...(isCompleted ? { completed: true, skipped: false } : {}),
                ...(isSkip ? { skipped: true } : {}),
                ...(ev.stage === 'interacted' ? { interacted: true } : {}),
                ...(ev.stage === 'not_interested' ? { notInterested: true } : {}),
                ...(ev.sessionId ? { lastSessionId: ev.sessionId } : {}),
                ...(nextCooldown ? { cooldownUntil: nextCooldown } : {}),
              },
            });
          }

          // Mark PostDistributionDelivery seen when genuinely viewed
          if (params.userId && ev.hasSeen && (ev.contentType === 'post' || ev.contentType === 'reel')) {
            await prisma.postDistributionDelivery.updateMany({
              where: {
                postId: ev.contentId,
                userId: params.userId,
                status: { in: ['queued', 'delivered'] },
              },
              data: { status: 'seen', seenAt: now },
            }).catch(() => {});
          }

          processed++;
        } catch {
          skippedInvalid++;
        }
      })
    );
  }

  return { processed, skippedInvalid };
}

export interface UserFreshnessContext {
  actorKey: string | null;
  impressionMap: Map<string, {
    impressionCount: number;
    lastImpressionAt: Date;
    maxWatchSeconds: number;
    pctWatched: number;
    completed: boolean;
    skipped: boolean;
    interacted: boolean;
    notInterested: boolean;
    cooldownUntil: Date | null;
  }>;
  legacyViewedIds: Set<string>;
  followedAuthorIds: Set<string>;
  joinedToleeIds: Set<string>;
  joinedCategories: Set<string>;
  likedIds: Set<string>;
  savedIds: Set<string>;
}

/**
 * Single fast DB fetch of user's impression history + interaction graph for freshness ranking.
 */
export async function loadUserFreshnessContext(params: {
  userId?: string | null;
  fingerprint?: string | null;
  contentTypes?: Array<'post' | 'reel' | 'screen' | 'news' | 'video'>;
}): Promise<UserFreshnessContext> {
  const actorKey = resolveActorKey(params.userId, params.fingerprint);
  const impressionMap: UserFreshnessContext['impressionMap'] = new Map();
  const legacyViewedIds = new Set<string>();
  const followedAuthorIds = new Set<string>();
  const joinedToleeIds = new Set<string>();
  const joinedCategories = new Set<string>();
  const likedIds = new Set<string>();
  const savedIds = new Set<string>();

  if (!actorKey && !params.userId) {
    return {
      actorKey,
      impressionMap,
      legacyViewedIds,
      followedAuthorIds,
      joinedToleeIds,
      joinedCategories,
      likedIds,
      savedIds,
    };
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);

  const [impressions, legacyViews, follows, members, likes, saves] = await Promise.all([
    actorKey
      ? prisma.userContentImpression.findMany({
          where: {
            actorKey,
            ...(params.contentTypes?.length ? { contentType: { in: params.contentTypes } } : {}),
            lastImpressionAt: { gte: thirtyDaysAgo },
          },
          orderBy: { lastImpressionAt: 'desc' },
          take: 800,
          select: {
            contentId: true,
            impressionCount: true,
            lastImpressionAt: true,
            maxWatchSeconds: true,
            pctWatched: true,
            completed: true,
            skipped: true,
            interacted: true,
            notInterested: true,
            cooldownUntil: true,
          },
        }).catch(() => [])
      : Promise.resolve([]),
    prisma.view.findMany({
      where: {
        createdAt: { gte: new Date(Date.now() - 14 * 24 * 3600 * 1000) },
        ...(params.contentTypes?.length ? { contentType: { in: params.contentTypes } } : {}),
        OR: [
          ...(params.userId ? [{ viewer_user_id: params.userId }] : []),
          ...(params.fingerprint ? [{ device_fingerprint: params.fingerprint }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 400,
      select: { contentId: true, createdAt: true },
    }).catch(() => []),
    params.userId
      ? prisma.follow.findMany({
          where: { followerId: params.userId, status: 'approved' },
          select: { followingId: true },
        }).catch(() => [])
      : Promise.resolve([]),
    params.userId
      ? prisma.toleeMember.findMany({
          where: { userId: params.userId, status: 'approved' },
          select: { toleeId: true, tolee: { select: { category: true } } },
        }).catch(() => [])
      : Promise.resolve([]),
    params.userId
      ? prisma.like.findMany({
          where: { userId: params.userId },
          orderBy: { createdAt: 'desc' },
          take: 300,
          select: { postId: true },
        }).catch(() => [])
      : Promise.resolve([]),
    params.userId
      ? prisma.savedPost.findMany({
          where: { userId: params.userId },
          orderBy: { createdAt: 'desc' },
          take: 300,
          select: { postId: true },
        }).catch(() => [])
      : Promise.resolve([]),
  ]);

  for (const imp of impressions as any[]) {
    impressionMap.set(imp.contentId, imp);
  }
  for (const v of legacyViews as any[]) {
    if (!v.contentId) continue;
    legacyViewedIds.add(v.contentId);
    if (!impressionMap.has(v.contentId)) {
      // Backfill legacy view into ephemeral impression state using a 18h cooldown
      const createdAt = new Date(v.createdAt);
      impressionMap.set(v.contentId, {
        impressionCount: 1,
        lastImpressionAt: createdAt,
        maxWatchSeconds: 0,
        pctWatched: 0,
        completed: false,
        skipped: false,
        interacted: false,
        notInterested: false,
        cooldownUntil: new Date(createdAt.getTime() + 18 * 3600 * 1000),
      });
    }
  }
  for (const f of follows as any[]) followedAuthorIds.add(f.followingId);
  for (const m of members as any[]) {
    joinedToleeIds.add(m.toleeId);
    if (m.tolee?.category) joinedCategories.add(String(m.tolee.category).toLowerCase());
  }
  for (const l of likes as any[]) likedIds.add(l.postId);
  for (const s of saves as any[]) savedIds.add(s.postId);

  return {
    actorKey,
    impressionMap,
    legacyViewedIds,
    followedAuthorIds,
    joinedToleeIds,
    joinedCategories,
    likedIds,
    savedIds,
  };
}

/**
 * Ranks Feed or Reels candidates with strict Freshness + Repeat Control + Creator Diversity:
 * 1) Never seen -> Highest priority
 * 2) Cooldown expired & high affinity -> Limited resurfacing allowed
 * 3) Recently seen / inside cooldown -> Heavily demoted, used only as fallback so Feed never blanks
 * 4) Prevents adjacent identical creators or video URLs; deterministic jitter per visitSeed keeps pagination stable.
 */
export function rankWithFreshnessControl<T extends { id: string }>(params: {
  candidates: T[];
  ctx: UserFreshnessContext;
  surface: 'feed' | 'reels';
  userGeo: UserGeoContext;
  userId?: string | null;
  limit: number;
  sessionSeed?: string;
  excludeIds?: Set<string>;
  policy?: FreshnessPolicyConfig;
}): {
  items: T[];
  stats: { unseenCount: number; resurfacedCount: number; cooldownFallbackCount: number };
} {
  const {
    candidates,
    ctx,
    surface,
    userGeo,
    userId,
    limit,
    sessionSeed = new Date().toISOString().slice(0, 13),
    excludeIds = new Set<string>(),
  } = params;
  const policy = params.policy || (surface === 'reels' ? DEFAULT_REELS_POLICY : DEFAULT_FEED_POLICY);
  const nowMs = Date.now();

  const unseenPool: Array<{ item: T; score: number }> = [];
  const cooledPool: Array<{ item: T; score: number }> = [];
  const cooldownFallbackPool: Array<{ item: T; score: number }> = [];

  for (const item of candidates as any[]) {
    if (!item?.id || excludeIds.has(item.id)) continue;

    const imp = ctx.impressionMap.get(item.id);
    if (imp?.notInterested) continue; // User explicitly hid/rejected

    const isViewed = Boolean(imp && imp.impressionCount > 0) || ctx.legacyViewedIds.has(item.id);
    const cooldownMs = imp?.cooldownUntil
      ? new Date(imp.cooldownUntil).getTime()
      : imp?.lastImpressionAt
        ? new Date(imp.lastImpressionAt).getTime() + policy.seenCooldownHours * 3600 * 1000
        : 0;
    const inCooldown = isViewed && cooldownMs > nowMs;

    const authorId = item.author?.id || item.authorId || null;
    const isMine = Boolean(userId && authorId === userId);
    const isLiked = ctx.likedIds.has(item.id);
    const isSaved = ctx.savedIds.has(item.id);
    const isFollowed = Boolean(authorId && ctx.followedAuthorIds.has(authorId));
    const itemToleeIds = (item.tolees || []).map((t: any) => t.toleeId || t.tolee?.id).filter(Boolean);
    const inJoinedGroup = itemToleeIds.some((tid: string) => ctx.joinedToleeIds.has(tid));
    const cat = String(item.category || item.tolees?.[0]?.tolee?.category || '').toLowerCase();
    const catMatch = Boolean(cat && ctx.joinedCategories.has(cat));

    const ageHours = item.createdAt ? Math.max(0, (nowMs - new Date(item.createdAt).getTime()) / 3600000) : 48;
    const freshnessScore = Math.max(0, 18 - ageHours / 8);

    const likes = item._count?.likes ?? item.likes ?? 0;
    const comments = item._count?.comments ?? item.comments ?? 0;
    const shares = item._count?.reposts ?? item.shares ?? 0;
    const engagementQuality = Math.min(12, Math.log10(1 + likes * 2 + comments * 3 + shares * 4) * 3.5);

    const geoScore =
      userGeo?.countryName && Array.isArray(userGeo?.preferredLanguages)
        ? scorePostForGeo(
            {
              location: item.location,
              caption: item.caption || item.content || '',
              newsRelation: item.newsRelation,
            },
            userGeo
          )
        : 0;

    let score = freshnessScore + engagementQuality + geoScore;

    if (isMine && ageHours < 6) score += 28; // Newly created own post shows right away
    if (!item.isSimulation && !item._isAIPost) score += 16; // Prioritize real community posts
    if (isFollowed) score += 14;
    if (inJoinedGroup) score += 10;
    if (catMatch) score += 6;

    // Reels/Video depth & interaction nuance (do NOT confuse liked/saved with seen!)
    if (isSaved || isLiked) score += 4;
    if (imp?.skipped) score -= 28;
    if (imp?.completed && isViewed) score += 3; // Completed & high relevance eligible after cooldown

    // Stable visit-specific tie-breaker jitter so every return visit rotates fresh candidates
    score += deterministicUnitHash(sessionSeed, item.id) * 6;

    if (!isViewed) {
      unseenPool.push({ item, score: score + 100 });
    } else if (!inCooldown && !imp?.skipped) {
      cooledPool.push({ item, score: score + 12 - (imp?.impressionCount || 1) * 4 });
    } else {
      cooldownFallbackPool.push({ item, score: score - 120 - (imp?.impressionCount || 1) * 8 });
    }
  }

  unseenPool.sort((a, b) => b.score - a.score);
  cooledPool.sort((a, b) => b.score - a.score);
  cooldownFallbackPool.sort((a, b) => b.score - a.score);

  const selected: T[] = [];
  const selectedIds = new Set<string>();
  const creatorCount = new Map<string, number>();

  const tryPickFrom = (pool: Array<{ item: T; score: number }>, capCount: number) => {
    let added = 0;
    for (const { item } of pool) {
      if (selected.length >= limit || added >= capCount) break;
      if (selectedIds.has(item.id)) continue;

      const authorId = (item as any).author?.id || (item as any).authorId || 'anon';
      const lastItem = selected[selected.length - 1] as any;
      const lastAuthor = lastItem ? (lastItem.author?.id || lastItem.authorId || 'anon') : null;
      if (lastAuthor && lastAuthor === authorId) continue;

      const cCount = creatorCount.get(authorId) || 0;
      if (cCount >= policy.maxSameCreatorInWindow && pool.length > limit) continue;

      selected.push(item);
      selectedIds.add(item.id);
      creatorCount.set(authorId, cCount + 1);
      added++;
    }
    return added;
  };

  const unseenPicked = tryPickFrom(unseenPool, limit);
  const resurfacedPicked =
    selected.length < limit ? tryPickFrom(cooledPool, policy.maxResurfacedPerBatch) : 0;

  let cooldownPicked = 0;
  // Pass 2: if still under limit (ignoring strict creator window cap to never render blank)
  if (selected.length < limit) {
    for (const pool of [unseenPool, cooledPool, cooldownFallbackPool]) {
      for (const { item } of pool) {
        if (selected.length >= limit) break;
        if (selectedIds.has(item.id)) continue;
        selected.push(item);
        selectedIds.add(item.id);
        if (pool === cooldownFallbackPool) cooldownPicked++;
      }
    }
  }

  // Final adjacent-creator swap pass to guarantee zero consecutive repeats
  for (let i = 1; i < selected.length; i++) {
    const curAuth = (selected[i] as any).author?.id || (selected[i] as any).authorId;
    const prevAuth = (selected[i - 1] as any).author?.id || (selected[i - 1] as any).authorId;
    if (curAuth && curAuth === prevAuth) {
      for (let j = i + 1; j < selected.length; j++) {
        const nextAuth = (selected[j] as any).author?.id || (selected[j] as any).authorId;
        if (nextAuth && nextAuth !== curAuth) {
          const tmp = selected[i];
          selected[i] = selected[j];
          selected[j] = tmp;
          break;
        }
      }
    }
  }

  return {
    items: selected,
    stats: {
      unseenCount: unseenPicked,
      resurfacedCount: resurfacedPicked,
      cooldownFallbackCount: cooldownPicked,
    },
  };
}

/**
 * Manages RecommendationSession state for stable intra-visit pagination and cross-visit freshness.
 */
export async function syncRecommendationSession(params: {
  actorKey: string | null;
  userId?: string | null;
  surface: 'feed' | 'reels';
  sessionId?: string | null;
  newDeliveredIds?: string[];
}): Promise<{ sessionId: string; deliveredIds: string[] }> {
  const { actorKey, userId, surface, sessionId, newDeliveredIds = [] } = params;
  if (!actorKey) {
    return { sessionId: sessionId || `anon_${Date.now()}`, deliveredIds: newDeliveredIds };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 4 * 3600 * 1000);

  if (sessionId) {
    const existing = await prisma.recommendationSession.findUnique({
      where: { id: sessionId },
      select: { id: true, actorKey: true, deliveredIds: true },
    }).catch(() => null);

    if (existing && existing.actorKey === actorKey) {
      const mergedIds = Array.from(new Set([...(existing.deliveredIds || []), ...newDeliveredIds])).slice(-400);
      if (newDeliveredIds.length > 0) {
        await prisma.recommendationSession.update({
          where: { id: existing.id },
          data: {
            deliveredIds: mergedIds,
            batchCount: { increment: 1 },
            lastServedAt: now,
            expiresAt,
          },
        }).catch(() => {});
      }
      return { sessionId: existing.id, deliveredIds: mergedIds };
    }
  }

  const created = await prisma.recommendationSession.create({
    data: {
      actorKey,
      userId: userId || null,
      surface,
      deliveredIds: newDeliveredIds.slice(-400),
      expiresAt,
    },
    select: { id: true, deliveredIds: true },
  });

  return { sessionId: created.id, deliveredIds: created.deliveredIds };
}
