import { prisma } from '@/lib/prisma';
import { POSTING_ACCOUNTS, compressAndOptimizeReelVideo } from '@/lib/reelsBundleAutoPublisher';

const APIFY_TOKEN = process.env.APIFY_API_TOKEN || '';

// Actors from https://github.com/cporter202/tiktok-instagram-scraping-apis
const INSTAGRAM_ACTOR = 'apify~instagram-scraper';
const TIKTOK_ACTOR = 'clockworks~free-tiktok-scraper';

/**
 * Thematic Instagram & TikTok scraping targets for the 5 automated Tolee accounts
 */
export const SOCIAL_ACCOUNT_TARGETS: Record<string, { instagram: string[]; tiktokHashtags: string[] }> = {
  // 1. loktimes369@gmail.com (@suman_kumar) -> Movies & Cinema
  'loktimes369@gmail.com': {
    instagram: [
      'https://www.instagram.com/explore/tags/movieclips/',
      'https://www.instagram.com/explore/tags/bollywoodreels/',
      'https://www.instagram.com/filmfare/reels/'
    ],
    tiktokHashtags: ['movieclips', 'cinema', 'bollywood']
  },
  // 2. adsvidia369@gmail.com (@adsvia) -> Cricket, Sports & AI/Tech
  'adsvidia369@gmail.com': {
    instagram: [
      'https://www.instagram.com/explore/tags/cricketreels/',
      'https://www.instagram.com/explore/tags/cricketlovers/',
      'https://www.instagram.com/explore/tags/aitechnology/'
    ],
    tiktokHashtags: ['cricket', 'indiancricket', 'tech']
  },
  // 3. vadapavwaledada@gmail.com (@vsdapav) -> Satisfying, Art & Animation
  'vadapavwaledada@gmail.com': {
    instagram: [
      'https://www.instagram.com/explore/tags/satisfyingvideos/',
      'https://www.instagram.com/explore/tags/artreels/',
      'https://www.instagram.com/explore/tags/animationreels/'
    ],
    tiktokHashtags: ['satisfying', 'oddlysatisfying', 'art']
  },
  // 4. updatesontimes@gmail.com (@updatesontimes) -> Business, Space & Motivation
  'updatesontimes@gmail.com': {
    instagram: [
      'https://www.instagram.com/explore/tags/businessreels/',
      'https://www.instagram.com/explore/tags/spacereels/',
      'https://www.instagram.com/explore/tags/motivationreels/'
    ],
    tiktokHashtags: ['business', 'entrepreneur', 'space']
  },
  // 5. rinkugupta90282@gmail.com (@rinku_sharma) -> Gym, Fitness & Lifestyle
  'rinkugupta90282@gmail.com': {
    instagram: [
      'https://www.instagram.com/explore/tags/gymreels/',
      'https://www.instagram.com/explore/tags/fitnessmotivation/',
      'https://www.instagram.com/explore/tags/travelreels/'
    ],
    tiktokHashtags: ['gym', 'fitness', 'workout']
  }
};

export const INSTAGRAM_ACCOUNT_TARGETS: Record<string, string[]> = Object.fromEntries(
  Object.entries(SOCIAL_ACCOUNT_TARGETS).map(([k, v]) => [k, v.instagram])
);

export interface ScrapedReelVideoItem {
  shortCode: string;
  platform: 'instagram' | 'tiktok';
  videoUrl: string;
  posterUrl: string;
  caption: string;
}

function formatScrapedCaption(raw: string, fallbackLabel: string): string {
  const cleaned = (raw || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[#@][\w.-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 5) {
    return `${fallbackLabel} #viral #reels #tolee`;
  }
  return `${cleaned.slice(0, 150)} #viral #reels #tolee`;
}

/**
 * Scrapes public Instagram videos/reels via Apify actor (apify~instagram-scraper)
 */
export async function scrapeInstagramVideosViaApify(
  targetUrls: string[],
  limit = 4
): Promise<ScrapedReelVideoItem[]> {
  if (!APIFY_TOKEN || targetUrls.length === 0) return [];
  const apiUrl = `https://api.apify.com/v2/acts/${INSTAGRAM_ACTOR}/run-sync-get-dataset-items?token=${APIFY_TOKEN}&timeout=50`;

  // Pick 1 rotating URL per run to keep Apify sync execution fast and avoid timeouts
  const pickedUrl = targetUrls[Math.floor(Math.random() * targetUrls.length)];

  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        directUrls: [pickedUrl],
        resultsType: 'posts',
        resultsLimit: limit
      }),
      signal: AbortSignal.timeout(55000)
    });

    if (!res.ok) {
      console.warn(`[Apify Instagram Scraper] API returned status ${res.status}`);
      return [];
    }

    const data = await res.json();
    if (!Array.isArray(data)) return [];

    const videos: ScrapedReelVideoItem[] = [];

    for (const item of data) {
      const rawVideo = item.videoUrl || item.childPosts?.find((c: any) => c.videoUrl)?.videoUrl;
      const code = item.shortCode || item.id;

      if (rawVideo && code) {
        videos.push({
          shortCode: `ig_${code}`,
          platform: 'instagram',
          videoUrl: rawVideo,
          posterUrl: item.displayUrl || '',
          caption: formatScrapedCaption(item.caption || '', 'Trending Instagram Reel')
        });
      }
    }

    return videos;
  } catch (err: any) {
    console.error('[Apify Instagram Scraper Notice]:', err.message || err);
    return [];
  }
}

/**
 * Scrapes public TikTok videos via Apify actor (clockworks~free-tiktok-scraper)
 * from the tiktok-instagram-scraping-apis catalog
 */
export async function scrapeTikTokVideosViaApify(
  hashtags: string[],
  limit = 3
): Promise<ScrapedReelVideoItem[]> {
  if (!APIFY_TOKEN || hashtags.length === 0) return [];
  const apiUrl = `https://api.apify.com/v2/acts/${TIKTOK_ACTOR}/run-sync-get-dataset-items?token=${APIFY_TOKEN}&timeout=50`;

  const pickedTag = hashtags[Math.floor(Math.random() * hashtags.length)];

  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hashtags: [pickedTag],
        resultsPerPage: limit,
        shouldDownloadVideos: true
      }),
      signal: AbortSignal.timeout(55000)
    });

    if (!res.ok) {
      console.warn(`[Apify TikTok Scraper] API returned status ${res.status}`);
      return [];
    }

    const data = await res.json();
    if (!Array.isArray(data)) return [];

    const videos: ScrapedReelVideoItem[] = [];

    for (const item of data) {
      if (item.isSlideshow || item.isAd) continue;
      const rawVideo = item.mediaUrls?.[0] || item.videoMeta?.downloadAddr;
      const code = item.id;

      if (rawVideo && code) {
        videos.push({
          shortCode: `tt_${code}`,
          platform: 'tiktok',
          videoUrl: rawVideo,
          posterUrl: item.videoMeta?.coverUrl || item.videoMeta?.originalCoverUrl || '',
          caption: formatScrapedCaption(item.text || '', `Trending #${pickedTag} Reel`)
        });
      }
    }

    return videos;
  } catch (err: any) {
    console.error('[Apify TikTok Scraper Notice]:', err.message || err);
    return [];
  }
}

/**
 * Automatically scrapes TikTok + Instagram videos via Apify, compresses to Cloudinary CDN,
 * and posts across the 5 automated accounts alongside Google Drive bundle reels.
 */
export async function publishSocialScrapedReelsBatch(
  maxPerAccount = 2,
  maxAccountsPerRun = 2
): Promise<{
  success: boolean;
  count: number;
  logs: string[];
}> {
  const logs: string[] = [];
  logs.push(`[Apify TikTok + IG Engine] Starting batch at ${new Date().toISOString()}...`);

  if (!APIFY_TOKEN) {
    logs.push('Skipped: APIFY_API_TOKEN is not configured.');
    return { success: false, count: 0, logs };
  }

  try {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const DAILY_SOCIAL_CAP = 4; // Up to 4 TikTok/IG reels per account/day (alongside 10 Google Drive reels/day)

    const emails = POSTING_ACCOUNTS.map(a => a.email);
    const dbUsers = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true, email: true, username: true }
    });

    if (dbUsers.length === 0) {
      logs.push('Error: No target automated accounts found in database.');
      return { success: false, count: 0, logs };
    }

    const userMap = new Map<string, { id: string; email: string; username: string }>();
    dbUsers.forEach((u: any) => userMap.set(u.email, u));

    const defaultTolee = await prisma.tolee.findFirst({ select: { id: true } });

    // Check 24h social scraped quota per account
    const social24hCounts = new Map<string, number>();
    for (const acc of POSTING_ACCOUNTS) {
      const u = userMap.get(acc.email);
      if (!u) continue;
      const count = await prisma.post.count({
        where: {
          authorId: u.id,
          postType: 'reel',
          createdAt: { gte: oneDayAgo },
          OR: [
            { mediaPublicIds: { startsWith: 'ig_' } },
            { mediaPublicIds: { startsWith: 'tt_' } }
          ]
        }
      });
      social24hCounts.set(acc.email, count);
    }

    // Balance across the 5 accounts by prioritizing accounts with fewest social reels in the last 24h
    const eligibleAccounts = POSTING_ACCOUNTS
      .filter(acc => userMap.has(acc.email) && (social24hCounts.get(acc.email) || 0) < DAILY_SOCIAL_CAP)
      .sort((a, b) => (social24hCounts.get(a.email) || 0) - (social24hCounts.get(b.email) || 0))
      .slice(0, maxAccountsPerRun);

    if (eligibleAccounts.length === 0) {
      logs.push(`All 5 accounts have reached their daily cap of ${DAILY_SOCIAL_CAP} TikTok/IG reels/day.`);
      return { success: true, count: 0, logs };
    }

    // 30-day deduplication window
    const recentPosts = await prisma.post.findMany({
      where: {
        postType: 'reel',
        createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
      },
      select: { mediaPublicIds: true }
    });

    const usedCodes = new Set<string>();
    recentPosts.forEach(p => {
      if (p.mediaPublicIds) {
        p.mediaPublicIds.split(',').forEach(c => usedCodes.add(c.trim()));
      }
    });

    let totalPublished = 0;

    for (const acc of eligibleAccounts) {
      const u = userMap.get(acc.email);
      const targets = SOCIAL_ACCOUNT_TARGETS[acc.email];
      if (!u || !targets) continue;

      logs.push(`Scraping TikTok & Instagram for @${u.username} (${acc.preferredCategory})...`);

      const [tiktokItems, instagramItems] = await Promise.all([
        scrapeTikTokVideosViaApify(targets.tiktokHashtags, 3),
        scrapeInstagramVideosViaApify(targets.instagram, 4)
      ]);

      // Interleave TikTok and Instagram items so both platforms get published
      const combined: ScrapedReelVideoItem[] = [];
      const maxLen = Math.max(tiktokItems.length, instagramItems.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < tiktokItems.length) combined.push(tiktokItems[i]);
        if (i < instagramItems.length) combined.push(instagramItems[i]);
      }

      const freshItems = combined.filter(i => !usedCodes.has(i.shortCode));
      let accountPublished = 0;

      for (const item of freshItems) {
        if (accountPublished >= maxPerAccount) break;

        usedCodes.add(item.shortCode);

        // Compress and persist video on Cloudinary CDN (never fall back to Google Drive proxy for TikTok/IG)
        const optimized = await compressAndOptimizeReelVideo(item.shortCode, item.videoUrl);
        if (optimized.resourceType !== 'cloudinary') {
          logs.push(`Skipping ${item.shortCode}: Cloudinary upload unavailable.`);
          continue;
        }

        const poster = optimized.posterUrl || item.posterUrl;
        const mediaUrls = `${optimized.videoUrl},${poster}`;
        const postTimestamp = new Date();

        const created = await prisma.post.create({
          data: {
            caption: item.caption,
            postType: 'reel',
            mediaUrls,
            mediaTypes: 'video',
            mediaPublicIds: item.shortCode,
            mediaResourceTypes: 'cloudinary',
            status: 'published',
            visibility: 'public',
            authorId: u.id,
            isSimulation: true,
            createdAt: postTimestamp,
            tolees: defaultTolee ? { create: [{ toleeId: defaultTolee.id }] } : undefined,
            sourceValidation: {
              create: {
                sourceType: 'cloudinary',
                sourceFileId: item.shortCode,
                sourceUrl: optimized.videoUrl,
                validationStatus: 'READY',
                lastValidatedAt: postTimestamp,
                lastPlaybackSuccessAt: postTimestamp,
                consecutiveFailureCount: 0,
                publishedAt: postTimestamp,
              }
            }
          },
          select: { id: true }
        });

        accountPublished++;
        totalPublished++;
        logs.push(`Published [${item.platform}/${acc.preferredCategory}] reel for @${u.username} -> ${created.id}`);
      }
    }

    logs.push(`Apify TikTok + IG batch complete. Successfully posted ${totalPublished} compressed Reels.`);
    return { success: true, count: totalPublished, logs };
  } catch (err: any) {
    logs.push(`[Fatal Error] publishSocialScrapedReelsBatch failed: ${err.message}`);
    return { success: false, count: 0, logs };
  }
}

export async function publishInstagramReelsBatch(maxPerAccount = 2) {
  return publishSocialScrapedReelsBatch(maxPerAccount, 5);
}
