'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { headers } from 'next/headers';
import { extractPublicIdFromUrl, extractResourceTypeFromUrl, destroyMultipleAssets } from '@/lib/cloudinary-cleanup';
import { createSystemNotification, createSystemNotificationsMany } from '@/lib/notification-service';
import { getSimulationSettings, getSimulatedEngagement, generateDynamicComments, detectCountryCode, getAICacheSync } from '@/lib/simulation';
import { runNewsAIPipeline } from '@/lib/aiNews';
import { getMediaThumbnail, getStreamableVideoUrl } from '@/lib/media';
import { CURATED_AUDIO_LIBRARY } from '@/lib/audioLibrary';
import { getActiveBoostMembership } from '@/lib/membership-service';
import { resolveUserGeoContext, isTextAllowedForGeo, scorePostForGeo } from '@/lib/geoContent';

export async function createPost(data: {
  content?: string;
  postType: string;
  media?: { type: string; url: string } | null;
  toleeIds?: string[];
  location?: string | null;
  subLocation?: string | null;
  status?: string;
  isAnonymous?: boolean;
  // News fields
  headline?: string;
  summary?: string;
  category?: string;
  metaDescription?: string;
  keywords?: string;
  tags?: string;
  // Reel audio fields
  songId?: string;
  audioStartTime?: number;
  audioEndTime?: number;
  audioDuration?: number;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'You must be logged in to post.' };
    }
    const userId = (session.user as any).id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { postingRestricted: true, reelsRestricted: true }
    });

    if (user?.postingRestricted) {
      return { success: false, error: 'You are restricted from creating posts.' };
    }

    if (data.media?.type === 'video' && user?.reelsRestricted) {
      return { success: false, error: 'You are restricted from uploading reels.' };
    }

    const { writeLimiter, getClientIp } = require('@/lib/rate-limit');
    const ip = getClientIp();
    if (writeLimiter.isRateLimited(ip)) {
      return { success: false, error: 'Too many requests. Please cool down.' };
    }

    const isDraft = data.status?.toLowerCase() === 'draft';
    const { sanitizeText } = require('@/lib/sanitize');
    
    // For news postType, the "headline" is the primary visual text. We sanitize the headline or content
    const safeContent = sanitizeText(data.content || '', 15000);
    const safeHeadline = sanitizeText(data.headline || '', 200);

    if (data.postType === 'news' && !isDraft && (!safeHeadline || !safeHeadline.trim())) {
      return { success: false, error: 'Headline is mandatory for news posts.' };
    }

    if (!isDraft && safeContent) {
      // AI Panchayat Content Moderation Check
      const { moderateContent } = require('@/lib/aiPanchayat');
      const moderation = await moderateContent({
        userId,
        contentType: 'post',
        content: safeContent
      });

      if (moderation.isFlagged) {
        return { 
          success: false, 
          error: `🚨 Post flagged by AI Panchayat: ${moderation.reason} Your trust score is now ${moderation.newScore}%.` 
        };
      }
    }

    let targetToleeIds = data.toleeIds;
    if (!isDraft && (!targetToleeIds || targetToleeIds.length === 0)) {
      const userMember = await prisma.toleeMember.findFirst({
        where: { userId, status: 'approved' },
        select: { toleeId: true }
      });
      if (userMember?.toleeId) {
        targetToleeIds = [userMember.toleeId];
      } else {
        const defaultTolee = await prisma.tolee.findFirst({
          select: { id: true }
        });
        if (defaultTolee?.id) {
          targetToleeIds = [defaultTolee.id];
        }
      }
    }

    if (!isDraft && (!targetToleeIds || targetToleeIds.length === 0)) {
      return { success: false, error: 'Please select at least one Tolee.' };
    }

    // CRITICAL: Reject blob URLs
    if (data.media?.url?.startsWith('blob:')) {
      return { success: false, error: 'Internal Error: Temporary media URL detected. Upload failed.' };
    }

    // Create the post first
    let mediaPublicIds: string | null = null;
    let mediaResourceTypes: string | null = null;

    if (data.media?.url) {
      const urls = data.media.url.split(/,(?=https?:\/\/)/);
      const ids = urls.map(url => extractPublicIdFromUrl(url.trim())).filter(Boolean) as string[];
      const types = urls.map(url => extractResourceTypeFromUrl(url.trim()));
      
      if (ids.length > 0) {
        mediaPublicIds = ids.join(',');
        mediaResourceTypes = types.join(',');
      }
    }

    // Auto-generate URL slug for news posts on the backend
    let slug: string | undefined = undefined;
    if (data.postType === 'news') {
      const rawHeadline = data.headline || 'Untitled News';
      slug = rawHeadline.toLowerCase().trim()
        .replace(/[^\w\s-]/g, '')
        .replace(/[\s_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      
      if (!slug) {
        slug = `news-${Date.now()}`;
      }

      // Ensure uniqueness
      const existingSlug = await prisma.newsPost.findFirst({ where: { slug } });
      if (existingSlug) {
        slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
      }
    }

    let newsCategory = data.category || 'General News';
    let newsSummary = data.summary || '';
    let newsContent = data.content || '';
    let newsMetaDesc = data.metaDescription || '';
    let newsKeywords = data.keywords || '';
    let newsTags = data.tags || '';
    let newsReadingTime = 2;
    let newsScoreAnalysis = null;
    let postStatus = isDraft ? 'draft' : 'published';
    let aiReport = null;

    if (data.postType === 'news' && !isDraft) {
      try {
        const aiPromise = runNewsAIPipeline({
          headline: data.headline || 'Untitled News',
          content: data.content || '',
          mediaUrls: data.media ? data.media.url : null
        });

        const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000));
        const aiResult: any = await Promise.race([aiPromise, timeoutPromise]);

        if (aiResult) {
          newsCategory = aiResult.category || newsCategory;
          newsSummary = aiResult.summary || newsSummary;
          newsContent = aiResult.content || newsContent;
          newsMetaDesc = aiResult.metaDescription || newsMetaDesc;
          newsKeywords = aiResult.keywords || newsKeywords;
          newsTags = aiResult.tags || newsTags;
          newsReadingTime = aiResult.readingTime || newsReadingTime;
          newsScoreAnalysis = aiResult.scoreAnalysis;

          if (!aiResult.clean) {
            postStatus = 'flagged_ai';
            aiReport = aiResult.moderationReason;
          }
        }
      } catch (aiErr) {
        console.error("AI news pipeline failed or timed out, using fallback inputs:", aiErr);
      }
    }

    let validSongId: string | null = null;
    if (data.songId) {
      try {
        let song = await prisma.song.findUnique({ where: { id: data.songId } });
        if (!song) {
          const curated = CURATED_AUDIO_LIBRARY.find((c) => c.id === data.songId);
          if (curated) {
            let artist = await prisma.artist.findFirst({ where: { name: curated.artist } });
            if (!artist) {
              artist = await prisma.artist.create({
                data: { name: curated.artist, bio: 'Tolee Artist', avatar: curated.coverUrl },
              });
            }
            song = await prisma.song.create({
              data: {
                id: curated.id,
                title: curated.title,
                artistId: artist.id,
                audioUrl: curated.url,
                coverUrl: curated.coverUrl,
                duration: curated.duration || 120,
                genre: curated.genre || 'Music',
              },
            });
          }
        }
        if (song) {
          validSongId = song.id;
        }
      } catch (err) {
        console.warn('Error resolving songId for post:', err);
      }
    }

    const post = await prisma.post.create({
      data: {
        caption: data.postType === 'news' ? (safeHeadline || 'Untitled News') : (safeContent || ''),
        postType: data.postType,
        mediaUrls: data.media ? data.media.url : null,
        mediaTypes: data.media ? data.media.type : null,
        mediaPublicIds,
        mediaResourceTypes,
        location: data.location || null,
        subLocation: data.subLocation || null,
        status: postStatus,
        aiReport,
        authorId: userId,
        isAnonymous: !!data.isAnonymous,
        tolees: targetToleeIds && targetToleeIds.length > 0 ? {
          create: targetToleeIds.map(id => ({
            toleeId: id
          }))
        } : undefined,
        newsRelation: data.postType === 'news' ? {
          create: {
            headline: data.headline || 'Untitled News',
            slug: slug!,
            summary: newsSummary,
            category: newsCategory,
            content: newsContent || data.content || '',
            metaDescription: newsMetaDesc,
            keywords: newsKeywords,
            tags: newsTags,
            viewsCount: 0,
            seoScore: 80,
            aeoScore: 75,
            geoScore: 70,
            scoreAnalysis: newsScoreAnalysis,
            readingTime: newsReadingTime
          }
        } : undefined,
        reelAudio: validSongId ? {
          create: {
            songId: validSongId,
            startTime: data.audioStartTime ?? 0,
            endTime: data.audioEndTime ?? (data.audioDuration ?? 30),
            duration: data.audioDuration ?? 30,
          }
        } : undefined
      },
      include: {
        author: true,
        tolees: {
          include: {
            tolee: true
          }
        }
      }
    });

    // Handle advanced AI matchmaking for requirement posts
    if (data.postType === 'requirement') {
      try {
        const { matchRequirement } = require('@/lib/aiMatchmaker');
        await matchRequirement({
          id: post.id,
          caption: safeContent,
          location: data.location || null,
          authorId: userId,
          authorName: session?.user?.name || 'User'
        });
      } catch (matchErr) {
        console.error("Error running AI Matchmaker on new post:", matchErr);
      }
    }

    const tolees = targetToleeIds && targetToleeIds.length > 0
      ? await prisma.tolee.findMany({
          where: { id: { in: targetToleeIds } },
          select: { slug: true }
        })
      : [];

    revalidatePath('/feed');
    tolees.forEach((t: any) => {
       revalidatePath(`/t/${t.slug}`);
    });
    
    return { success: true, post };
  } catch (error) {
    console.error("Error creating post:", error);
    return { success: false, error: 'Something went wrong while creating your post.' };
  }
}

export async function getPosts(options?: { mediaType?: string; postType?: string; limit?: number }) {
  try {
    const session = await getServerSession(authOptions);
    const currentUserId = (session?.user as any)?.id;

    const simSettings = await getSimulationSettings();
    const isSimOn = simSettings.simulationMode;

    const limit = options?.limit || 30;
    const mediaType = options?.mediaType;
    const postType = options?.postType;

    // 🛡️ Bandwidth Safeguard: Removed aggressive 90s auto-publish trigger from getPosts().
    // Publishing is now handled ONLY via feed/page.tsx (6hr interval) and cron route with 10/day cap.

    // Query user's joined Tolee IDs for group-based feed access
    let userJoinedToleeIds: string[] = [];
    if (currentUserId) {
      try {
        const memberships = await prisma.toleeMember.findMany({
          where: { userId: currentUserId, status: 'approved' },
          select: { toleeId: true }
        });
        userJoinedToleeIds = memberships.map((m: any) => m.toleeId);
      } catch {}
    }

    // Determine viewed post history to support ranking de-prioritization for simulated content
    let viewedPostIds: string[] = [];
    if (isSimOn && currentUserId) {
      try {
        const recentViews = await prisma.view.findMany({
          where: {
            viewer_user_id: currentUserId,
            createdAt: {
              gte: new Date(Date.now() - 7 * 24 * 3600 * 1000)
            }
          },
          select: { contentId: true },
          take: 1000
        });
        viewedPostIds = Array.from(new Set(recentViews.map((v: any) => v.contentId).filter(Boolean))) as string[];
      } catch {}
    }

    // Fetch all published posts
    let posts = await prisma.post.findMany({
      where: {
        isArchived: false,
        status: 'published',
        ...(postType ? { postType } : {}),
        ...(mediaType ? { mediaTypes: { contains: mediaType } } : {}),
        AND: [
          ...(!isSimOn ? [{
            OR: [
              { isSimulation: false },
              ...(currentUserId ? [{ authorId: currentUserId }] : [])
            ]
          }] : []),
          currentUserId ? {
            OR: [
              // 1. Any public post from a non-private author
              {
                author: { isPrivate: false },
                visibility: 'public'
              },
              // 2. User's own posts
              {
                authorId: currentUserId
              },
              // 3. Posts from authors the user follows
              {
                author: {
                  followers: {
                    some: {
                      followerId: currentUserId,
                      status: 'approved'
                    }
                  }
                }
              },
              // 4. CRITICAL: Posts from ANY group (Tolee) where the user is a member
              ...(userJoinedToleeIds.length > 0 ? [{
                tolees: {
                  some: {
                    toleeId: { in: userJoinedToleeIds }
                  }
                }
              }] : []),
              // 5. Posts in public groups
              {
                tolees: {
                  some: {
                    tolee: { isPrivate: false }
                  }
                },
                visibility: 'public'
              },
              // 6. Posts delivered to user via Tolee Viral Control test audience
              {
                distributionDeliveries: {
                  some: {
                    recipientUserId: currentUserId,
                    status: 'delivered'
                  }
                }
              }
            ]
          } : {
            visibility: 'public',
            author: {
              isPrivate: false
            }
          }
        ]
      },
      orderBy: { createdAt: 'desc' },
      take: isSimOn ? 250 : 150, // Grab an ample pool so real user content is never crowded out
      select: {
        id: true,
        caption: true,
        postType: true,
        mediaUrls: true,
        mediaTypes: true,
        visibility: true,
        shareCount: true,
        location: true,
        subLocation: true,
        viralCount: true,
        getItDownCount: true,
        createdAt: true,
        worldProjectId: true,
        isSimulation: true,
        isAnonymous: true,
        newsRelation: {
          select: {
            id: true,
            headline: true,
            slug: true,
            summary: true,
            category: true,
            readingTime: true,
            viewsCount: true,
          }
        },
        reelAudio: {
          select: {
            songId: true,
            startTime: true,
            endTime: true,
            duration: true,
            song: {
              select: {
                id: true,
                title: true,
                audioUrl: true,
                coverUrl: true,
                artist: { select: { id: true, name: true } },
                album: { select: { id: true, title: true } },
              }
            }
          }
        },
        worldProject: {
          select: {
            id: true,
            type: true,
            name: true,
            slug: true,
            description: true,
            bannerImage: true,
          }
        },
        author: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true,
            isPrivate: true
          }
        },
        tolees: {
          select: {
            tolee: {
              select: {
                id: true,
                name: true,
                slug: true,
                ownerId: true,
                category: true
              }
            }
          }
        },
        likes: {
          select: {
            userId: true
          }
        },
        savedBy: {
          select: {
            userId: true
          }
        },
        reposts: {
          orderBy: { createdAt: 'desc' },
          select: {
            userId: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                name: true,
                username: true,
                avatar: true
              }
            }
          }
        },
        _count: {
          select: {
            likes: true,
            comments: true,
            reposts: true,
            views: true
          }
        },
        comments: {
          where: !isSimOn ? { isSimulation: false } : {},
          orderBy: { createdAt: 'desc' },
          take: 3,
          select: {
            id: true,
            content: true,
            author: {
              select: {
                name: true,
                username: true,
                avatar: true
              }
            }
          }
        }
      }
    });

    // Dynamic Pexels Injection for simulated reels
    if (isSimOn && mediaType === 'video') {
      try {
        const aiCache = getAICacheSync('IN');
        const cachedVideos = aiCache.mediaAssets?.filter(m => m.type === 'video') || [];

        if (cachedVideos.length > 0) {
          const simUsers = await prisma.user.findMany({
            where: { isSimulation: true },
            take: 15
          });

          if (simUsers.length > 0) {
            // Shuffle and take up to 15
            const shuffledVideos = [...cachedVideos].sort(() => 0.5 - Math.random()).slice(0, 15);
            const dynamicReels = shuffledVideos.map((video, idx) => {
              const author = simUsers[idx % simUsers.length];
              return {
                id: `pexels_dyn_reel_${idx}_${Date.now()}`,
                caption: video.caption,
                postType: 'reel',
                mediaUrls: video.url,
                mediaTypes: 'video',
                visibility: 'public',
                shareCount: Math.floor(Math.random() * 100),
                location: author.location,
                subLocation: null,
                createdAt: new Date(Date.now() - idx * 10 * 60 * 1000),
                isSimulation: true,
                author: {
                  id: author.id,
                  name: author.name,
                  username: author.username,
                  avatar: author.avatar,
                  isPrivate: false
                },
                tolees: [],
                likes: [],
                savedBy: [],
                reposts: [],
                _count: {
                  likes: Math.floor(Math.random() * 200 + 10),
                  comments: Math.floor(Math.random() * 10 + 1),
                  reposts: Math.floor(Math.random() * 5),
                  views: Math.floor(Math.random() * 1000 + 100)
                },
                comments: []
              };
            });
            posts.push(...dynamicReels);
          }
        } else {
          // Fallback to fetch on-the-fly from Pexels API
          const apiKey = process.env.PEXELS_API_KEY;
          if (apiKey && apiKey.trim() !== '') {
            const categories = ['nature', 'fitness', 'cooking', 'travel', 'technology', 'dance', 'comedy', 'lifestyle'];
            const randomCat = categories[Math.floor(Math.random() * categories.length)];
            const randomPage = Math.floor(Math.random() * 5) + 1; // page 1-5
            
            const res = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(randomCat)}&per_page=15&page=${randomPage}`, {
              headers: { 'Authorization': apiKey }
            });
            
            if (res.ok) {
              const data = await res.json();
              if (data && Array.isArray(data.videos)) {
                const simUsers = await prisma.user.findMany({
                  where: { isSimulation: true },
                  take: 15
                });
                
                if (simUsers.length > 0) {
                  const captionsList = aiCache.reelCaptions[randomCat] || aiCache.reelCaptions.general || ['Awesome video! #reels'];
                  
                  const dynamicReels = data.videos.map((video: any, idx: number) => {
                    const author = simUsers[idx % simUsers.length];
                    const file = video.video_files?.find((f: any) => f.width && f.height && f.height > f.width) || video.video_files?.[0];
                    
                    if (!file?.link) return null;
                    
                    const caption = captionsList[idx % captionsList.length] || 'Enjoying this! 🌟 #reels';
                    
                    return {
                      id: `pexels_dyn_${video.id}_${Date.now()}`,
                      caption,
                      postType: 'reel',
                      mediaUrls: file.link,
                      mediaTypes: 'video',
                      visibility: 'public',
                      shareCount: Math.floor(Math.random() * 100),
                      location: author.location,
                      subLocation: null,
                      createdAt: new Date(Date.now() - idx * 10 * 60 * 1000),
                      isSimulation: true,
                      author: {
                        id: author.id,
                        name: author.name,
                        username: author.username,
                        avatar: author.avatar,
                        isPrivate: false
                      },
                      tolees: [],
                      likes: [],
                      savedBy: [],
                      reposts: [],
                      _count: {
                        likes: Math.floor(Math.random() * 200 + 10),
                        comments: Math.floor(Math.random() * 10 + 1),
                        reposts: Math.floor(Math.random() * 5),
                        views: Math.floor(Math.random() * 1000 + 100)
                      },
                      comments: []
                    };
                  }).filter(Boolean);
                  
                  posts.push(...(dynamicReels as any[]));
                }
              }
            }
          }
        }
      } catch (err) {
        console.error('[Dynamic Reels Pexels Fetch/Cache Failed]:', err);
      }
    }

    // Dynamic Pexels Injection for simulated media (feed: both images and videos)
    if (isSimOn && !mediaType) {
      try {
        const aiCache = getAICacheSync('IN');
        const cachedMedia = aiCache.mediaAssets || [];

        if (cachedMedia.length > 0) {
          const simUsers = await prisma.user.findMany({
            where: { isSimulation: true },
            take: 20
          });

          if (simUsers.length > 0) {
            // Shuffle and take up to 20 media items (mix of images and videos)
            const shuffledMedia = [...cachedMedia].sort(() => 0.5 - Math.random()).slice(0, 20);
            const dynamicPosts = shuffledMedia.map((media, idx) => {
              const author = simUsers[idx % simUsers.length];
              return {
                id: `pexels_dyn_feed_${idx}_${Date.now()}`,
                caption: media.caption,
                postType: 'regular',
                mediaUrls: media.url,
                mediaTypes: media.type,
                visibility: 'public',
                shareCount: Math.floor(Math.random() * 50),
                location: author.location,
                subLocation: null,
                createdAt: new Date(Date.now() - idx * 12 * 60 * 1000),
                isSimulation: true,
                author: {
                  id: author.id,
                  name: author.name,
                  username: author.username,
                  avatar: author.avatar,
                  isPrivate: false
                },
                tolees: [],
                likes: [],
                savedBy: [],
                reposts: [],
                _count: {
                  likes: Math.floor(Math.random() * 150 + 5),
                  comments: Math.floor(Math.random() * 8),
                  reposts: Math.floor(Math.random() * 3),
                  views: Math.floor(Math.random() * 500 + 50)
                },
                comments: []
              };
            });
            posts.push(...dynamicPosts);
          }
        } else {
          // Fallback to fetch on-the-fly from Pexels API
          const apiKey = process.env.PEXELS_API_KEY;
          if (apiKey && apiKey.trim() !== '') {
            const categories = ['nature', 'fitness', 'cooking', 'travel', 'technology', 'dance', 'comedy', 'lifestyle'];
            const randomCat = categories[Math.floor(Math.random() * categories.length)];
            const randomPage = Math.floor(Math.random() * 5) + 1; // page 1-5
            
            const res = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(randomCat)}&per_page=15&page=${randomPage}`, {
              headers: { 'Authorization': apiKey }
            });
            
            if (res.ok) {
              const data = await res.json();
              if (data && Array.isArray(data.photos)) {
                const simUsers = await prisma.user.findMany({
                  where: { isSimulation: true },
                  take: 15
                });
                
                if (simUsers.length > 0) {
                  const captionsList = aiCache.captions[randomCat] || aiCache.captions.general || ['Love this vibe! 📸'];
                  
                  const dynamicImages = data.photos.map((photo: any, idx: number) => {
                    const author = simUsers[idx % simUsers.length];
                    const caption = captionsList[idx % captionsList.length] || 'Loving this moment! 🌟';
                    
                    return {
                      id: `pexels_dyn_img_${photo.id}_${Date.now()}`,
                      caption,
                      postType: 'regular',
                      mediaUrls: photo.src?.large || null,
                      mediaTypes: 'image',
                      visibility: 'public',
                      shareCount: Math.floor(Math.random() * 50),
                      location: author.location,
                      subLocation: null,
                      createdAt: new Date(Date.now() - idx * 12 * 60 * 1000),
                      isSimulation: true,
                      author: {
                        id: author.id,
                        name: author.name,
                        username: author.username,
                        avatar: author.avatar,
                        isPrivate: false
                      },
                      tolees: [],
                      likes: [],
                      savedBy: [],
                      reposts: [],
                      _count: {
                        likes: Math.floor(Math.random() * 150 + 5),
                        comments: Math.floor(Math.random() * 8),
                        reposts: Math.floor(Math.random() * 3),
                        views: Math.floor(Math.random() * 500 + 50)
                      },
                      comments: []
                    };
                  }).filter((p: any) => p.mediaUrls);
                  
                  posts.push(...(dynamicImages as any[]));
                }
              }
            }
          }
        }
      } catch (err) {
        console.error('[Dynamic Images Pexels Fetch/Cache Failed]:', err);
      }
    }

    let listings: any[] = [];
    if (currentUserId && !mediaType) { // only fetch marketplace listings for general feed (not reels)
      const joinedToleeIds = userJoinedToleeIds;

      listings = await prisma.listing.findMany({
        where: {
          status: 'active',
          OR: [
            { sellerId: currentUserId },
            joinedToleeIds.length > 0 ? {
              tolees: {
                some: {
                  toleeId: { in: joinedToleeIds }
                }
              }
            } : undefined
          ].filter(Boolean) as any[]
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          title: true,
          description: true,
          price: true,
          currency: true,
          images: true,
          category: true,
          condition: true,
          locationText: true,
          createdAt: true,
          viewCount: true,
          seller: {
            select: {
              id: true,
              name: true,
              username: true,
              avatar: true
            }
          },
          tolees: {
            select: {
              tolee: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  ownerId: true
                }
              }
            }
          }
        }
      });
    }

    const mappedListings = listings.map(listing => ({
      id: listing.id,
      caption: listing.description,
      postType: 'listing',
      mediaUrls: listing.images?.split(/,(?=https?:\/\/)/)[0] || listing.images || null,
      mediaTypes: 'image',
      visibility: 'public',
      shareCount: 0,
      location: listing.locationText,
      subLocation: null,
      createdAt: listing.createdAt,
      author: listing.seller,
      tolees: listing.tolees,
      likes: [],
      savedBy: [],
      reposts: [],
      _count: {
        likes: 0,
        comments: 0,
        reposts: 0,
        views: listing.viewCount
      },
      comments: [],
      title: listing.title,
      price: listing.price,
      currency: listing.currency,
      category: listing.category,
      condition: listing.condition,
      locationText: listing.locationText,
      isSimulation: false
    }));

    const combinedPosts = [...posts, ...mappedListings];

    let finalPosts = combinedPosts;

    if (isSimOn) {
      const userGeo = await resolveUserGeoContext(currentUserId);

      // PERSONALIZATION DATA
      const likedPostIds = currentUserId ? (await prisma.like.findMany({
        where: { userId: currentUserId },
        select: { postId: true }
      })).map((l: any) => l.postId) : [];

      const savedPostIds = currentUserId ? (await prisma.savedPost.findMany({
        where: { userId: currentUserId },
        select: { postId: true }
      })).map((s: any) => s.postId) : [];

      const followedAuthorIds = currentUserId ? (await prisma.follow.findMany({
        where: { followerId: currentUserId, status: 'approved' },
        select: { followingId: true }
      })).map((f: any) => f.followingId) : [];

      const joinedToleeCategories = currentUserId ? (await prisma.toleeMember.findMany({
        where: { userId: currentUserId, status: 'approved' },
        select: { tolee: { select: { category: true } } }
      })).map((m: any) => m.tolee?.category).filter(Boolean) as string[] : [];

      // Filter out foreign-script simulated/automated posts mismatched to user's geo
      const geoFilteredPosts = combinedPosts.filter(p => {
        if (!p.isSimulation && p.postType !== 'news') return true;
        return isTextAllowedForGeo(
          `${p.newsRelation?.headline || ''} ${p.caption || ''}`,
          userGeo,
          p.location,
          p.newsRelation?.language
        );
      });

      // ANTI-REPETITION FILTER: Strictly prioritize unviewed posts over viewed posts
      const unviewed = geoFilteredPosts.filter(p => !viewedPostIds.includes(p.id));
      const alreadyViewed = geoFilteredPosts.filter(p => viewedPostIds.includes(p.id));
      const candidates = unviewed.length >= 10 ? unviewed : [...unviewed, ...alreadyViewed];

      // PERSONALIZATION & VIDEO FEATURED SCORING
      const scoredCandidates = candidates.map(post => {
        let score = 1.0;
        
        // Freshness boost: newer posts get higher priority
        const ageInHours = (Date.now() - new Date(post.createdAt).getTime()) / (3600 * 1000);
        score += Math.max(0, 8.0 - (ageInHours / 12)); // boost up to +8.0 for very fresh posts

        // Heavily penalize already-viewed posts (-50.0) so fresh unviewed posts always lead
        if (viewedPostIds.includes(post.id)) {
          score -= 50.0;
        }

        const authorId = post.author?.id || post.authorId;

        // 🌟 HIGHEST PRIORITY: If post belongs to the current logged in user, prioritize at top (+50.0)
        if (currentUserId && authorId === currentUserId) {
          score += 50.0;
        }

        // 🌟 REAL USER BOOST: Real human community members get strong priority (+35.0)
        if (!post.isSimulation) {
          score += 35.0;
        }

        // 👥 SHARED GROUP (TOLEE) BOOST: Posts from groups the current user is a member of (+20.0)
        const postToleeIds = (post.tolees || []).map((t: any) => t.toleeId || t.tolee?.id).filter(Boolean);
        if (userJoinedToleeIds.length > 0 && postToleeIds.some((id: string) => userJoinedToleeIds.includes(id))) {
          score += 20.0;
        }

        // 🎬 FEATURED BOOST FOR YOUTUBE CATEGORY VIDEO POSTS (+5.0)
        const isVideoPost = 
          post.postType === 'video' || 
          post.postType === 'news' || 
          Boolean(post.newsRelation) ||
          (typeof post.mediaUrls === 'string' && (
            post.mediaUrls.includes('youtube.com') || 
            post.mediaUrls.includes('youtu.be') || 
            post.mediaUrls.includes('ytimg.com')
          ));

        if (isVideoPost) {
          score += 5.0;
        }

        // Follow boost
        if (authorId && followedAuthorIds.includes(authorId)) {
          score += 5.0;
        }

        // Like/Save boosts
        if (likedPostIds.includes(post.id) || savedPostIds.includes(post.id)) {
          score += 1.0;
        }

        // Category matching boost based on user's interests (joined Tolees)
        const postCategory = post.category || (post.tolees?.[0]?.tolee?.category);
        if (postCategory && joinedToleeCategories.includes(postCategory)) {
          score += 2.0;
        }

        // 📍 User Location / Country / Language relevance boost
        score += scorePostForGeo(post, userGeo);

        // Randomize slightly so they don't see the exact same order each refresh
        score *= (0.8 + Math.random() * 0.4);

        return { post, score };
      });

      const targetSize = Math.min(limit, candidates.length);
      const mixed: any[] = [];

      if (postType === 'reel') {
        // Prioritize fast CDN reels and real user reels, demoting legacy Google Drive reels
        mixed.push(...scoredCandidates.sort((a, b) => {
          const aIsDrive = a.post.mediaUrls && (a.post.mediaUrls.includes('drive.usercontent.google.com') || a.post.mediaUrls.includes('drive.google.com'));
          const bIsDrive = b.post.mediaUrls && (b.post.mediaUrls.includes('drive.usercontent.google.com') || b.post.mediaUrls.includes('drive.google.com'));
          if (aIsDrive && !bIsDrive) return 1;
          if (!aIsDrive && bIsDrive) return -1;
          return b.score - a.score;
        }).slice(0, targetSize).map(c => c.post));
      } else {
        // Split into Real and Simulation pools
        const realPool = scoredCandidates.filter(c => !c.post.isSimulation).sort((a, b) => b.score - a.score).map(c => c.post);
        const simPool = scoredCandidates.filter(c => c.post.isSimulation).sort((a, b) => b.score - a.score).map(c => c.post);

        // MIXING ALGORITHM: Prioritize real user posts while reserving up to 25% slots for simulated/scraped reels
        const reservedSimSlots = Math.min(simPool.length, Math.floor(targetSize * 0.25));
        const selectedReal = realPool.slice(0, Math.max(1, targetSize - reservedSimSlots));
        const remainingSlots = Math.max(0, targetSize - selectedReal.length);
        const selectedSim = simPool.slice(0, remainingSlots);

        mixed.push(...selectedReal, ...selectedSim);
      }

      // SPACING OUT posts by the same author to prevent consecutive identical posters
      for (let i = 1; i < mixed.length; i++) {
        const currentAuthor = mixed[i].author?.id || mixed[i].authorId;
        const prevAuthor = mixed[i - 1].author?.id || mixed[i - 1].authorId;
        if (currentAuthor && currentAuthor === prevAuthor) {
          for (let j = i + 1; j < mixed.length; j++) {
            const nextAuthor = mixed[j].author?.id || mixed[j].authorId;
            if (nextAuthor && nextAuthor !== currentAuthor) {
              const temp = mixed[i];
              mixed[i] = mixed[j];
              mixed[j] = temp;
              break;
            }
          }
        }
      }

      finalPosts = mixed;
    } else {
      // Simulation is OFF: sort by date descending
      finalPosts = combinedPosts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    // Separate real user posts from automated/simulated content to keep real posts upfront
    const realUserPosts = finalPosts.filter((p: any) => !p.isSimulation);
    const automatedPosts = finalPosts.filter((p: any) => p.isSimulation);

    // For automated content, interleave Video and News
    const newsList: any[] = [];
    const videoList: any[] = [];

    for (const p of automatedPosts) {
      const isVid = p.postType === 'reel' || 
                    p.postType === 'video' ||
                    Boolean(p.newsRelation && p.mediaUrls && (p.mediaUrls.includes('youtube') || p.mediaUrls.includes('youtu.be'))) ||
                    (p.mediaTypes && p.mediaTypes.includes('video')) || 
                    (p.mediaUrls && (p.mediaUrls.includes('youtube') || p.mediaUrls.includes('.mp4') || p.mediaUrls.includes('youtu.be')));
      if (isVid) {
        videoList.push(p);
      } else {
        newsList.push(p);
      }
    }

    const interleavedAuto: any[] = [];
    let nIdx = 0;
    let vIdx = 0;
    while (nIdx < newsList.length || vIdx < videoList.length) {
      if (vIdx < videoList.length) interleavedAuto.push(videoList[vIdx++]);
      if (nIdx < newsList.length) interleavedAuto.push(newsList[nIdx++]);
    }

    finalPosts = [...realUserPosts, ...interleavedAuto];

    const mappedPosts = finalPosts.map((post: any) => {
      if (isSimOn && post.isSimulation) {
        const eng = getSimulatedEngagement(post.id);
        return {
          ...post,
          savesCount: eng.saves,
          _count: {
            likes: eng.likes,
            comments: eng.comments,
            reposts: post._count?.reposts || eng.shares,
            views: eng.views,
            saves: eng.saves
          },
        };
      }
      return post;
    });

    return { success: true, posts: mappedPosts.slice(0, limit) };
  } catch (error) {
    console.error("Error fetching posts:", error);
    return { success: false, posts: [] };
  }
}


export async function toggleLike(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    const existingLike = await prisma.like.findUnique({
      where: {
        userId_postId: {
          userId,
          postId
        }
      }
    });

    if (existingLike) {
      await prisma.like.delete({
        where: {
          userId_postId: {
            userId,
            postId
          }
        }
      });
      return { success: true, liked: false };
    } else {
      await prisma.like.create({
        data: {
          userId,
          postId
        }
      });

      // Create notification for post author
      const post = await prisma.post.findUnique({
        where: { id: postId },
        include: { author: true }
      });

      const user = await prisma.user.findUnique({
        where: { id: userId }
      });

      if (post && user && post.authorId !== userId) {
        await createSystemNotification({
          userId: post.authorId,
          type: 'like',
          message: `${user.username || user.name} liked your post.`,
          link: `/post/${postId}?highlight=like`,
          data: {
            type: 'like',
            target_type: 'post',
            target_id: postId,
            post_id: postId,
          }
        });
      }

      return { success: true, liked: true };
    }
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return { success: true, liked: true };
    }
    if (error?.code === 'P2025') {
      return { success: true, liked: false };
    }
    console.error("Error toggling like:", error);
    return { success: false, error: 'Failed to toggle like' };
  }
}

export async function addComment(postId: string, content: string, parentId?: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { commentRestricted: true }
    });

    if (user?.commentRestricted) {
      return { success: false, error: 'You are restricted from sending comments.' };
    }

    const { writeLimiter, getClientIp } = require('@/lib/rate-limit');
    const ip = getClientIp();
    if (writeLimiter.isRateLimited(ip)) {
      return { success: false, error: 'Too many requests. Please cool down.' };
    }

    const { sanitizeText } = require('@/lib/sanitize');
    const safeContent = sanitizeText(content || '', 2000);

    if (!safeContent) {
      return { success: false, error: 'Comment cannot be empty.' };
    }

    const comment = await prisma.comment.create({
      data: {
        content: safeContent,
        postId,
        authorId: userId,
        parentId: parentId || null
      },
      include: {
        author: true
      }
    });

    // Create notification for post author
    const post = await prisma.post.findUnique({
      where: { id: postId },
      include: { newsRelation: true }
    });

    if (post) {
      const commentIdParam = parentId || comment.id;
      let linkUrl = '';
      if (post.postType === 'reel') {
        linkUrl = `/reels?videoId=${postId}&commentId=${commentIdParam}`;
      } else if (post.newsRelation) {
        linkUrl = `/news/${post.newsRelation.slug}?commentId=${commentIdParam}`;
      } else {
        linkUrl = `/post/${postId}?commentId=${commentIdParam}`;
      }
      if (parentId) {
        linkUrl += `&replyId=${comment.id}`;
      }

      // 1. Notify Post Author (only for top-level comments)
      if (post.authorId !== userId && !parentId) {
        const itemType = post.postType === 'reel' ? 'reel' : post.newsRelation ? 'news article' : 'post';
        await createSystemNotification({
          userId: post.authorId,
          type: 'comment',
          message: `${comment.author.username || comment.author.name} commented on your ${itemType}: "${safeContent.substring(0, 20)}${safeContent.length > 20 ? '...' : ''}"`,
          link: linkUrl,
          data: {
            type: 'comment',
            target_type: 'comment',
            target_id: comment.id,
            post_id: postId,
            comment_id: comment.id
          }
        });
      }

      // 2. Notify Parent Comment Author & Thread Participants (for replies)
      let parentCommentAuthorId: string | null = null;
      if (parentId) {
        const parentComment = await prisma.comment.findUnique({
          where: { id: parentId },
          include: { author: true }
        });
        if (parentComment) {
          parentCommentAuthorId = parentComment.authorId;
          if (parentComment.authorId !== userId) {
            await createSystemNotification({
              userId: parentComment.authorId,
              type: 'reply',
              message: `${comment.author.username || comment.author.name} replied to your comment: "${safeContent.substring(0, 20)}${safeContent.length > 20 ? '...' : ''}"`,
              link: linkUrl,
              data: {
                type: 'reply',
                target_type: 'reply',
                target_id: comment.id,
                post_id: postId,
                comment_id: parentId,
                reply_id: comment.id
              }
            });
          }

          // Thread participation notification for others
          const otherReplies = await prisma.comment.findMany({
            where: {
              parentId,
              authorId: {
                notIn: [userId, post.authorId, parentComment.authorId].filter(Boolean) as string[]
              }
            },
            select: { authorId: true }
          });
          const uniqueOtherUserIds: string[] = Array.from(new Set(otherReplies.map((r: any) => r.authorId as string)));
          for (const otherUserId of uniqueOtherUserIds) {
            await createSystemNotification({
              userId: otherUserId,
              type: 'reply',
              message: `${comment.author.username || comment.author.name} replied in a thread you participated in.`,
              link: linkUrl,
              data: {
                type: 'reply',
                target_type: 'reply',
                target_id: comment.id,
                post_id: postId,
                comment_id: parentId,
                reply_id: comment.id
              }
            });
          }
        }
      }

      // 3. Notify Tagged Mentions (@username)
      const mentions = safeContent.match(/@(\w+)/g);
      if (mentions) {
        const mentionedUsernames = mentions.map((m: string) => m.slice(1));
        const usersToNotify = await prisma.user.findMany({
          where: {
            username: { in: mentionedUsernames },
            id: { not: userId }
          },
          select: { id: true }
        });
        for (const u of usersToNotify) {
          const alreadyNotified = u.id === post.authorId || (parentCommentAuthorId && u.id === parentCommentAuthorId);
          if (!alreadyNotified) {
            await createSystemNotification({
              userId: u.id,
              type: 'mention',
              message: `${comment.author.username || comment.author.name} mentioned you in a comment.`,
              link: linkUrl
            });
          }
        }
      }
    }

    return { success: true, comment };
  } catch (error) {
    console.error("Error adding comment:", error);
    return { success: false, error: 'Failed to add comment' };
  }
}

export async function getComments(postId: string) {
  try {
    const simSettings = await getSimulationSettings();
    const isSimOn = simSettings.simulationMode;

    let comments = await prisma.comment.findMany({
      where: {
        postId,
        ...(!isSimOn ? { isSimulation: false } : {})
      },
      include: { 
        author: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true
          }
        } 
      },
      orderBy: { createdAt: 'desc' }
    });

    if (isSimOn) {
      const session = await getServerSession(authOptions);
      const currentUserId = session?.user ? (session.user as any).id : null;
      const countryCode = await detectCountryCode(currentUserId);
      const eng = getSimulatedEngagement(postId);
      // Generate comments corresponding to the engagement distribution
      const simComments = generateDynamicComments(postId, Math.min(eng.comments, 15), countryCode);
      comments = [...comments, ...simComments].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }

    return { success: true, comments };
  } catch (error) {
    console.error("Error fetching comments:", error);
    return { success: false, error: 'Failed to fetch comments' };
  }
}

export async function getLikes(postId: string) {
  try {
    const likes = await prisma.like.findMany({
      where: { postId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true
          }
        }
      }
    });
    return { success: true, likes: likes.map((l: any) => l.user) };
  } catch (error) {
    console.error("Error fetching likes:", error);
    return { success: false, error: 'Failed to fetch likes' };
  }
}

export async function toggleSavePost(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    const existingSave = await prisma.savedPost.findUnique({
      where: {
        userId_postId: {
          userId,
          postId
        }
      }
    });

    if (existingSave) {
      await prisma.savedPost.delete({
        where: {
          userId_postId: {
            userId,
            postId
          }
        }
      });
      return { success: true, saved: false };
    } else {
      await prisma.savedPost.create({
        data: {
          userId,
          postId
        }
      });
      return { success: true, saved: true };
    }
  } catch (error) {
    console.error("Error toggling save:", error);
    return { success: false, error: 'Failed to toggle save post' };
  }
}

export async function toggleRepost(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    const existingRepost = await prisma.repost.findUnique({
      where: {
        userId_postId: {
          userId,
          postId
        }
      }
    });

    if (existingRepost) {
      await prisma.repost.delete({
        where: {
          userId_postId: {
            userId,
            postId
          }
        }
      });
      return { success: true, reposted: false };
    } else {
      await prisma.repost.create({
        data: {
          userId,
          postId
        }
      });

      // Create notification for post author if reposting others' post
      const post = await prisma.post.findUnique({
        where: { id: postId }
      });
      const user = await prisma.user.findUnique({
        where: { id: userId }
      });

      if (post && user && post.authorId !== userId) {
        await createSystemNotification({
          userId: post.authorId,
          type: 'repost',
          message: `${user.username || user.name} reposted your post.`,
          link: `/post/${postId}`
        });
      }

      return { success: true, reposted: true };
    }
  } catch (error) {
    console.error("Error toggling repost:", error);
    return { success: false, error: 'Failed to toggle repost' };
  }
}

export async function getJoinedTolees() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, tolees: [] };
    }
    const userId = (session.user as any).id;

    const memberships = await prisma.toleeMember.findMany({
      where: {
        userId,
        status: 'approved'
      },
      include: {
        tolee: {
          select: {
            id: true,
            name: true,
            slug: true,
            avatar: true
          }
        }
      }
    });

    const tolees = memberships.map((m: any) => m.tolee).filter(Boolean);
    return { success: true, tolees };
  } catch (error) {
    console.error("Error fetching joined tolees:", error);
    return { success: false, tolees: [] };
  }
}

export async function resharePostToTolees(postId: string, toleeIds: string[]) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    if (!toleeIds || toleeIds.length === 0) {
      return { success: false, error: 'No Tolee groups selected' };
    }

    // 1. Create or ensure Repost record exists for this user-post pair
    const existingRepost = await prisma.repost.findUnique({
      where: {
        userId_postId: {
          userId,
          postId
        }
      }
    });

    if (!existingRepost) {
      await prisma.repost.create({
        data: {
          userId,
          postId
        }
      });

      // Notify original author
      const post = await prisma.post.findUnique({
        where: { id: postId }
      });
      const user = await prisma.user.findUnique({
        where: { id: userId }
      });
      if (post && user && post.authorId !== userId) {
        await createSystemNotification({
          userId: post.authorId,
          type: 'repost',
          message: `${user.username || user.name} reposted your post.`,
          link: `/post/${postId}`
        });
      }
    }

    // 2. Link post to the selected Tolees via PostTolee
    for (const toleeId of toleeIds) {
      const existingLink = await prisma.postTolee.findUnique({
        where: {
          postId_toleeId: {
            postId,
            toleeId
          }
        }
      });

      if (!existingLink) {
        await prisma.postTolee.create({
          data: {
            postId,
            toleeId
          }
        });
      }
    }

    // Revalidate paths
    const tolees = await prisma.tolee.findMany({
      where: { id: { in: toleeIds } },
      select: { slug: true }
    });

    revalidatePath('/feed');
    tolees.forEach((t: any) => {
      revalidatePath(`/t/${t.slug}`);
    });

    return { success: true };
  } catch (error) {
    console.error("Error resharing post:", error);
    return { success: false, error: 'Failed to reshare post' };
  }
}

export async function getReposts(postId: string) {
  try {
    const reposts = await prisma.repost.findMany({
      where: { postId },
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true
          }
        }
      }
    });
    return { success: true, reposts: reposts.map((r: any) => ({ ...r.user, repostedAt: r.createdAt })) };
  } catch (error) {
    console.error("Error fetching reposts:", error);
    return { success: false, error: 'Failed to fetch reposts' };
  }
}

export async function recordView(contentId: string, contentType: 'post' | 'reel' | 'screen', deviceFingerprint?: string) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user ? (session.user as any).id : null;
    
    if (!userId && !deviceFingerprint) {
      return { success: false, error: 'Cannot track view without identification' };
    }

    const reqHeaders = headers();
    const ip_address = reqHeaders.get('x-forwarded-for') || reqHeaders.get('x-real-ip') || '';
    const user_agent = reqHeaders.get('user-agent') || '';

    // Create a robust unique hash for DB uniqueness check with rolling 24-hour date suffix
    const todayStr = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const viewer_hash = userId 
      ? `user_${userId}_${todayStr}` 
      : `anon_${deviceFingerprint}_${ip_address.split(',')[0]}_${todayStr}`;

    const isScreen = contentType === 'screen';

    await prisma.view.create({
      data: {
        contentId,
        contentType,
        viewer_user_id: userId,
        device_fingerprint: deviceFingerprint,
        ip_address,
        user_agent,
        viewer_hash,
        postId: isScreen ? null : contentId,
        screenVideoId: isScreen ? contentId : null
      }
    });

    // If it is a screen video, we also increment the viewsCount field in the ScreenVideo table
    if (isScreen) {
      await prisma.screenVideo.update({
        where: { id: contentId },
        data: { viewsCount: { increment: 1 } }
      }).catch((err: any) => console.error("Error incrementing ScreenVideo viewsCount:", err));
    }

    // Sync unified UserContentImpression store for cross-visit freshness & cooldown tracking
    const { recordImpressionBatch } = await import('@/lib/freshnessEngine');
    await recordImpressionBatch({
      userId,
      fingerprint: deviceFingerprint,
      events: [{ contentId, contentType, stage: 'seen' }],
    }).catch(() => {});

    return { success: true };
  } catch (error: any) {
    if (error?.code === 'P2002') {
      // Unique constraint failed = User/Device has already viewed this within 24 hours! 
      // This is expected and ensures accurate counts, so we silently succeed.
      return { success: true, duplicate: true };
    }
    console.error("Error recording view:", error);
    return { success: false, error: 'Failed to record view' };
  }
}

export async function submitPlaybackSession(data: {
  contentId: string;
  contentType: 'post' | 'reel' | 'screen';
  watchTime: number;
  videoDuration: number;
  playbackStart: string; // ISO string
  playbackEnd: string;   // ISO string
  deviceFingerprint?: string;
  trafficSource?: string;
  referrer?: string;
  language?: string;
  isAutomation?: boolean;
}) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user ? (session.user as any).id : null;
    
    const reqHeaders = headers();
    const ip_address = reqHeaders.get('x-forwarded-for') || reqHeaders.get('x-real-ip') || '';
    const user_agent = reqHeaders.get('user-agent') || '';

    // Approximate geolocation from headers
    const country = reqHeaders.get('x-vercel-ip-country') || 'India';
    const city = reqHeaders.get('x-vercel-ip-city') || 'Mumbai';

    // Parse User Agent to identify OS, Browser, Device Type
    let deviceType = 'desktop';
    let os = 'Unknown';
    let browser = 'Other';

    const ua = user_agent.toLowerCase();
    
    // Simple device detection
    if (ua.includes('ipad') || ua.includes('tablet')) {
      deviceType = 'tablet';
    } else if (ua.includes('mobile') || ua.includes('android') || ua.includes('iphone') || ua.includes('ipod')) {
      deviceType = 'mobile';
    }

    // OS detection
    if (ua.includes('windows')) os = 'Windows';
    else if (ua.includes('macintosh') || ua.includes('mac os')) os = 'macOS';
    else if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) os = 'iOS';
    else if (ua.includes('android')) os = 'Android';
    else if (ua.includes('linux')) os = 'Linux';

    // Browser detection
    if (ua.includes('firefox')) browser = 'Firefox';
    else if (ua.includes('chrome') || ua.includes('crios')) browser = 'Chrome';
    else if (ua.includes('safari') && !ua.includes('chrome')) browser = 'Safari';
    else if (ua.includes('edge') || ua.includes('edg')) browser = 'Edge';

    // Spam Detection Pipeline
    let isSpam = false;
    let spamReason: string | null = null;

    // Rule 1: Headless / Automation tools
    if (
      data.isAutomation ||
      ua.includes('headlesschrome') ||
      ua.includes('puppeteer') ||
      ua.includes('selenium') ||
      ua.includes('playwright') ||
      ua.includes('phantomjs') ||
      ua.includes('bot') ||
      ua.includes('crawl') ||
      ua.includes('spider') ||
      ua.includes('wget') ||
      ua.includes('curl')
    ) {
      isSpam = true;
      spamReason = 'AUTOMATED_AGENT';
    }

    // Rule 2: Impossible Playback / Tampering (Elapsed duration vs watchTime)
    const startMs = new Date(data.playbackStart).getTime();
    const endMs = new Date(data.playbackEnd).getTime();
    const elapsedSeconds = (endMs - startMs) / 1000;

    if (!isSpam && data.watchTime > elapsedSeconds * 1.5 + 2) {
      isSpam = true;
      spamReason = 'SPEED_TAMPERING';
    }

    // Rule 3: Extreme Spikes Rate Limiting (recent sessions per video/device/IP)
    if (!isSpam) {
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
      const recentSessionsCount = await prisma.videoPlaybackSession.count({
        where: {
          contentId: data.contentId,
          createdAt: { gte: tenMinutesAgo },
          OR: [
            data.deviceFingerprint ? { device_fingerprint: data.deviceFingerprint } : undefined,
            ip_address ? { ip_address: ip_address.split(',')[0] } : undefined,
          ].filter(Boolean) as any[]
        }
      });

      if (recentSessionsCount >= 10) {
        isSpam = true;
        spamReason = 'RATE_LIMIT_EXCEEDED';
      }
    }

    // Checkpoints reached
    const ratio = data.videoDuration > 0 ? (data.watchTime / data.videoDuration) : 0;
    const reached10s = data.watchTime >= 10;
    const reached25 = ratio >= 0.25;
    const reached50 = ratio >= 0.50;
    const reached75 = ratio >= 0.75;
    const reached100 = ratio >= 0.98; // Allow slight buffer for completion

    // Determine view threshold eligibility
    // Videos < 30s: 5s continuous watch. Videos >= 30s: 10s continuous watch.
    const viewThreshold = data.videoDuration < 30 ? 5 : 10;
    const meetsThreshold = data.watchTime >= viewThreshold;
    const isVerified = !isSpam && meetsThreshold;

    const isScreen = data.contentType === 'screen';

    // Create session record
    const playbackSession = await prisma.videoPlaybackSession.create({
      data: {
        contentId: data.contentId,
        contentType: data.contentType,
        viewer_user_id: userId,
        device_fingerprint: data.deviceFingerprint,
        ip_address: ip_address.split(',')[0],
        user_agent,
        watchTime: data.watchTime,
        videoDuration: data.videoDuration,
        completionRate: ratio * 100,
        playbackStart: new Date(data.playbackStart),
        playbackEnd: new Date(data.playbackEnd),
        deviceType,
        browser,
        os,
        country,
        city,
        language: data.language || 'en',
        referrer: data.referrer || 'direct',
        trafficSource: data.trafficSource || 'feed',
        isVerified,
        isSpam,
        spamReason,
        reached10s,
        reached25,
        reached50,
        reached75,
        reached100,
        postId: isScreen ? null : data.contentId,
        screenVideoId: isScreen ? data.contentId : null
      }
    });

    // If verified, record verified public view
    if (isVerified) {
      await recordView(data.contentId, data.contentType, data.deviceFingerprint);
    }

    // Record watch depth / completion / skip signal in UserContentImpression
    const { recordImpressionBatch } = await import('@/lib/freshnessEngine');
    const isSkipSignal = !isSpam && data.watchTime > 0 && data.watchTime < 2.2 && ratio < 0.2;
    await recordImpressionBatch({
      userId,
      fingerprint: data.deviceFingerprint,
      events: [
        {
          contentId: data.contentId,
          contentType: data.contentType,
          stage: isSkipSignal ? 'skipped' : 'watched',
          watchSeconds: data.watchTime,
          pctWatched: Math.min(100, Math.round(ratio * 100)),
          completed: reached75,
        },
      ],
    }).catch(() => {});

    return { 
      success: true, 
      verified: isVerified, 
      spam: isSpam, 
      playbackSessionId: playbackSession.id 
    };

  } catch (error) {
    console.error("Error submitting playback session:", error);
    return { success: false, error: 'Failed to record playback session' };
  }
}

export async function updatePostVisibility(postId: string, visibility: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    // Check if user is author
    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: { authorId: true }
    });

    if (!post) {
      return { success: false, error: 'Post not found' };
    }

    if (post.authorId !== userId) {
      return { success: false, error: 'You are not authorized to edit this post.' };
    }

    const updatedPost = await prisma.post.update({
      where: { id: postId },
      data: { visibility },
      select: {
        id: true,
        visibility: true
      }
    });

    revalidatePath('/feed');
    const postTolees = await prisma.postTolee.findMany({
      where: { postId },
      include: { tolee: { select: { slug: true } } }
    });
    postTolees.forEach((pt: any) => {
      revalidatePath(`/t/${pt.tolee.slug}`);
    });

    return { success: true, post: updatedPost };
  } catch (error) {
    console.error("Error updating post visibility:", error);
    return { success: false, error: 'Failed to update visibility.' };
  }
}

export async function editPostCaption(postId: string, caption: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: { authorId: true }
    });

    if (!post) {
      return { success: false, error: 'Post not found' };
    }

    if (post.authorId !== userId) {
      return { success: false, error: 'You are not authorized to edit this post.' };
    }

    const updatedPost = await prisma.post.update({
      where: { id: postId },
      data: { caption },
      select: {
        id: true,
        caption: true
      }
    });

    revalidatePath('/feed');
    const postTolees = await prisma.postTolee.findMany({
      where: { postId },
      include: { tolee: { select: { slug: true } } }
    });
    postTolees.forEach((pt: any) => {
      revalidatePath(`/t/${pt.tolee.slug}`);
    });

    return { success: true, post: updatedPost };
  } catch (error) {
    console.error("Error editing post:", error);
    return { success: false, error: 'Failed to edit post.' };
  }
}


export async function deletePostPermanently(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    // Check if user is author
    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: { 
        authorId: true,
        mediaUrls: true,
        mediaPublicIds: true,
        mediaResourceTypes: true
      }
    });

    if (!post) {
      return { success: false, error: 'Post not found' };
    }

    if (post.authorId !== userId) {
      return { success: false, error: 'You are not authorized to delete this post.' };
    }

    // Clean up post media from Cloudinary!
    if (post.mediaUrls || post.mediaPublicIds) {
      let idsToDestroy: string[] = [];
      let typesToDestroy: string[] = [];
      
      if (post.mediaPublicIds) {
        idsToDestroy = post.mediaPublicIds.split(',').map((s: string) => s.trim()).filter(Boolean);
        if (post.mediaResourceTypes) {
          typesToDestroy = post.mediaResourceTypes.split(',').map((s: string) => s.trim());
        }
      } else if (post.mediaUrls) {
        // Fallback for legacy posts: extract from URLs
        const urls = post.mediaUrls.split(/,(?=https?:\/\/)/).map((s: string) => s.trim()).filter(Boolean);
        idsToDestroy = urls.map((url: string) => extractPublicIdFromUrl(url)).filter(Boolean) as string[];
        typesToDestroy = urls.map((url: string) => extractResourceTypeFromUrl(url));
      }
      
      if (idsToDestroy.length > 0) {
        // Synchronous cleanup to prevent server environment from terminating unfinished requests
        await destroyMultipleAssets(idsToDestroy, typesToDestroy);
      }
    }

    // Get the tolee slugs before deleting so we can revalidate their pages
    const postTolees = await prisma.postTolee.findMany({
      where: { postId },
      include: { tolee: { select: { slug: true } } }
    });

    // Execute deletion inside transaction
    await prisma.$transaction(async (tx: any) => {
      // 1. Delete comments child replies first to avoid recursive key violation
      await tx.comment.deleteMany({
        where: {
          postId,
          parentId: { not: null }
        }
      });

      // 2. Delete parent comments
      await tx.comment.deleteMany({
        where: {
          postId,
          parentId: null
        }
      });

      // 3. Delete likes
      await tx.like.deleteMany({
        where: { postId }
      });

      // 4. Delete saved posts
      await tx.savedPost.deleteMany({
        where: { postId }
      });

      // 5. Delete reposts
      await tx.repost.deleteMany({
        where: { postId }
      });

      // 6. Delete post-tolee associations
      await tx.postTolee.deleteMany({
        where: { postId }
      });

      // 7. Delete views
      await tx.view.deleteMany({
        where: { contentId: postId, contentType: 'post' }
      });

      // 8. Delete the post itself
      await tx.post.delete({
        where: { id: postId }
      });
    });

    revalidatePath('/feed');
    postTolees.forEach((pt: any) => {
      revalidatePath(`/t/${pt.tolee.slug}`);
    });

    return { success: true };
  } catch (error) {
    console.error("Error deleting post:", error);
    return { success: false, error: 'Failed to delete post.' };
  }
}

export async function incrementShareCount(postId: string) {
  try {
    if (!postId) {
      return { success: false, error: 'Post ID is required' };
    }

    const updatedPost = await prisma.post.update({
      where: { id: postId },
      data: {
        shareCount: {
          increment: 1
        }
      },
      select: {
        id: true,
        shareCount: true
      }
    });

    try {
      revalidatePath('/feed');
      const postTolees = await prisma.postTolee.findMany({
        where: { postId },
        include: { tolee: { select: { slug: true } } }
      });
      postTolees.forEach((pt: any) => {
        if (pt.tolee?.slug) {
          revalidatePath(`/t/${pt.tolee.slug}`);
        }
      });
    } catch (_) {}

    return { success: true, shareCount: updatedPost.shareCount };
  } catch (error) {
    console.error("Error incrementing share count:", error);
    return { success: false, error: 'Failed to increment share count.' };
  }
}

export interface RecentShareRecipient {
  id: string; // userId or 'group:' + toleeId
  name: string;
  username: string;
  avatar: string;
  isGroup?: boolean;
  hasStory?: boolean;
  isVerified?: boolean;
}

export async function getRecentShareRecipients(searchQuery?: string): Promise<{
  success: boolean;
  recipients?: RecentShareRecipient[];
  error?: string;
}> {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;

    const trimmedQuery = searchQuery?.trim();

    if (trimmedQuery) {
      // 1. Search users by name or username
      const matchedUsers = await prisma.user.findMany({
        where: {
          AND: [
            userId ? { id: { not: userId } } : {},
            {
              OR: [
                { name: { contains: trimmedQuery, mode: 'insensitive' } },
                { username: { contains: trimmedQuery, mode: 'insensitive' } }
              ]
            }
          ]
        },
        select: {
          id: true,
          name: true,
          username: true,
          avatar: true,
          image: true,
          isVerified: true
        },
        take: 15
      });

      // 2. Search groups
      const matchedTolees = await prisma.tolee.findMany({
        where: {
          name: { contains: trimmedQuery, mode: 'insensitive' }
        },
        select: {
          id: true,
          name: true,
          slug: true,
          avatar: true
        },
        take: 6
      });

      // Story check for matched users
      const userIds = matchedUsers.map(u => u.id);
      const activeStories = await prisma.story.findMany({
        where: {
          authorId: { in: userIds },
          expiresAt: { gt: new Date() }
        },
        select: { authorId: true }
      });
      const activeStorySet = new Set(activeStories.map(s => s.authorId));

      const recipients: RecentShareRecipient[] = [
        ...matchedUsers.map(u => ({
          id: u.id,
          name: u.name || u.username || 'User',
          username: u.username || '',
          avatar: u.avatar || u.image || '/default-user-avatar.svg',
          isGroup: false,
          hasStory: activeStorySet.has(u.id),
          isVerified: u.isVerified || false
        })),
        ...matchedTolees.map(t => ({
          id: `group:${t.id}`,
          name: t.name,
          username: t.slug,
          avatar: t.avatar || '/default-tolee-avatar.svg',
          isGroup: true,
          hasStory: false,
          isVerified: false
        }))
      ];

      return { success: true, recipients };
    }

    // Default: Return actual recent chat contacts (Instagram-style)
    const recipients: RecentShareRecipient[] = [];
    const seenUserIds = new Set<string>();

    if (userId) {
      // A. Recent Personal Chat conversations
      const userDms = await prisma.chat.findMany({
        where: {
          isGroupChat: false,
          participants: {
            some: { userId }
          }
        },
        include: {
          participants: true,
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { createdAt: true }
          }
        },
        take: 30
      });

      // Sort by latest message date or chat date
      const sortedDms = userDms.sort((a, b) => {
        const timeA = a.messages[0]?.createdAt?.getTime() || a.createdAt.getTime();
        const timeB = b.messages[0]?.createdAt?.getTime() || b.createdAt.getTime();
        return timeB - timeA;
      });

      const otherUserIds: string[] = [];
      for (const dm of sortedDms) {
        const other = dm.participants.find(p => p.userId !== userId);
        if (other && !seenUserIds.has(other.userId)) {
          seenUserIds.add(other.userId);
          otherUserIds.push(other.userId);
        }
      }

      if (otherUserIds.length > 0) {
        const users = await prisma.user.findMany({
          where: { id: { in: otherUserIds } },
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true,
            image: true,
            isVerified: true
          }
        });

        const activeStories = await prisma.story.findMany({
          where: {
            authorId: { in: otherUserIds },
            expiresAt: { gt: new Date() }
          },
          select: { authorId: true }
        });
        const activeStorySet = new Set(activeStories.map(s => s.authorId));

        const userMap = new Map<string, any>(users.map((u: any) => [u.id, u]));

        // Keep order of most recently active
        for (const uid of otherUserIds) {
          const u = userMap.get(uid) as any;
          if (u) {
            recipients.push({
              id: u.id,
              name: u.name || u.username || 'User',
              username: u.username || '',
              avatar: u.avatar || u.image || '/default-user-avatar.svg',
              isGroup: false,
              hasStory: activeStorySet.has(u.id),
              isVerified: u.isVerified || false
            });
          }
        }
      }

      // B. User's joined Tolee groups
      const userTolees = await prisma.toleeMember.findMany({
        where: { userId, status: 'approved' },
        include: {
          tolee: {
            select: { id: true, name: true, slug: true, avatar: true }
          }
        },
        take: 6
      });

      for (const tm of userTolees) {
        recipients.push({
          id: `group:${tm.tolee.id}`,
          name: tm.tolee.name,
          username: tm.tolee.slug,
          avatar: tm.tolee.avatar || '/default-tolee-avatar.svg',
          isGroup: true,
          hasStory: false,
          isVerified: false
        });
      }

      // C. If user has few contacts (< 9), fill with people they follow
      if (recipients.length < 9) {
        const follows = await prisma.follow.findMany({
          where: { followerId: userId },
          include: {
            following: {
              select: {
                id: true,
                name: true,
                username: true,
                avatar: true,
                image: true,
                isVerified: true
              }
            }
          },
          take: 12
        });

        for (const f of follows) {
          if (f.following && !seenUserIds.has(f.following.id)) {
            seenUserIds.add(f.following.id);
            recipients.push({
              id: f.following.id,
              name: f.following.name || f.following.username || 'User',
              username: f.following.username || '',
              avatar: f.following.avatar || f.following.image || '/default-user-avatar.svg',
              isGroup: false,
              hasStory: false,
              isVerified: f.following.isVerified || false
            });
          }
        }
      }
    }

    // Fallback: If still few or unauthenticated, show active verified creators / official profiles
    if (recipients.length < 6) {
      const publicUsers = await prisma.user.findMany({
        where: {
          isVerified: true,
          ...(userId ? { id: { not: userId } } : {})
        },
        select: {
          id: true,
          name: true,
          username: true,
          avatar: true,
          image: true,
          isVerified: true
        },
        take: 6
      });

      for (const pu of publicUsers) {
        if (!seenUserIds.has(pu.id)) {
          seenUserIds.add(pu.id);
          recipients.push({
            id: pu.id,
            name: pu.name || pu.username || 'User',
            username: pu.username || '',
            avatar: pu.avatar || pu.image || '/default-user-avatar.svg',
            isGroup: false,
            hasStory: false,
            isVerified: pu.isVerified || false
          });
        }
      }
    }

    return { success: true, recipients };
  } catch (error) {
    console.error("Error fetching recent share recipients:", error);
    return { success: false, error: 'Failed to load recipients.' };
  }
}

export async function sharePostToFriends(
  postId: string, 
  friendIds: string[], 
  shareUrl: string, 
  previewText: string
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const currentUserId = (session.user as any).id;
    const userId = currentUserId;
    const senderName = session.user.name || 'A friend';

    if (friendIds.length === 0) {
      return { success: false, error: 'No friends selected.' };
    }

    // 1. Try finding in Post
    let postDetails = await prisma.post.findUnique({
      where: { id: postId },
      include: {
        author: {
          select: {
            id: true,
            username: true,
            name: true,
            avatar: true,
            image: true
          }
        },
        _count: {
          select: {
            likes: true,
            comments: true,
            views: true
          }
        }
      }
    });

    // 2. Try finding in ScreenVideo
    let screenDetails = null;
    if (!postDetails) {
      screenDetails = await prisma.screenVideo.findUnique({
        where: { id: postId },
        include: {
          user: {
            select: {
              id: true,
              username: true,
              name: true,
              avatar: true,
              image: true
            }
          },
          _count: {
            select: {
              likes: true,
              comments: true,
              views: true
            }
          }
        }
      });
    }

    // 3. Try finding in NewsPost
    let newsDetails = null;
    if (!postDetails && !screenDetails) {
      newsDetails = await prisma.newsPost.findFirst({
        where: { OR: [{ id: postId }, { slug: postId }, { postId: postId }] },
        include: {
          post: {
            include: {
              author: {
                select: {
                  id: true,
                  username: true,
                  name: true,
                  avatar: true,
                  image: true
                }
              },
              _count: {
                select: {
                  likes: true,
                  comments: true,
                  views: true
                }
              }
            }
          }
        }
      });
    }

    // 4. Try finding in Listing
    let listingDetails = null;
    if (!postDetails && !screenDetails && !newsDetails) {
      listingDetails = await prisma.listing.findUnique({
        where: { id: postId },
        include: {
          seller: {
            select: {
              id: true,
              username: true,
              name: true,
              avatar: true,
              image: true
            }
          }
        }
      });
    }

    const isVideo = postDetails
      ? (postDetails.postType === 'reel')
      : (screenDetails ? true : false);

    let contentType = 'feed';
    let creatorId = '';
    let creatorName = 'Creator';
    let creatorUsername = 'creator';
    let creatorAvatar = '/default-user-avatar.svg';
    let thumbnailUrl = '';
    let title = 'Shared Content';
    let caption = previewText || '';
    let likesCount = 0;
    let viewsCount = 0;

    let newsCategory = '';
    let newsReadingTime = 1;
    let newsPublisher = 'Tolee News';
    let listingPrice = 0;
    let listingLocation = '';

    if (postDetails) {
      creatorId = postDetails.author.id;
      creatorName = postDetails.author.name || 'Creator';
      creatorUsername = postDetails.author.username || 'creator';
      creatorAvatar = postDetails.author.avatar || postDetails.author.image || '/default-user-avatar.svg';
      
      if (postDetails.postType === 'reel') {
        contentType = 'reel';
      } else if (postDetails.postType === 'news') {
        contentType = 'news';
        const associatedNews = await prisma.newsPost.findUnique({ where: { postId: postDetails.id } });
        if (associatedNews) {
          newsCategory = associatedNews.category || '';
          newsReadingTime = associatedNews.readingTime || 1;
          newsPublisher = creatorName;
        }
      } else if (postDetails.postType === 'requirement') {
        contentType = 'requirement';
      } else {
        contentType = 'feed';
      }

      thumbnailUrl = postDetails.mediaUrls ? postDetails.mediaUrls.split(/,(?=https?:\/\/)/)[0] : '';
      title = postDetails.caption || (contentType === 'requirement' ? 'Requirement' : 'Shared Post');
      caption = previewText || postDetails.caption || '';
      likesCount = postDetails._count?.likes || 0;
      viewsCount = postDetails._count?.views || 0;

    } else if (screenDetails) {
      contentType = 'screen';
      creatorId = screenDetails.userId;
      creatorName = screenDetails.user.name || 'Creator';
      creatorUsername = screenDetails.user.username || 'creator';
      creatorAvatar = screenDetails.user.avatar || screenDetails.user.image || '/default-user-avatar.svg';
      thumbnailUrl = screenDetails.thumbnailUrl || (screenDetails.muxPlaybackId ? `https://image.mux.com/${screenDetails.muxPlaybackId}/thumbnail.png?width=640&height=360&fit_mode=smartcrop` : '') || screenDetails.mediaUrl || '';
      title = screenDetails.title || 'Shared Screen Video';
      caption = previewText || screenDetails.description || '';
      likesCount = screenDetails.likesCount || screenDetails._count?.likes || 0;
      viewsCount = screenDetails.viewsCount || screenDetails._count?.views || 0;

    } else if (newsDetails) {
      contentType = 'news';
      const author = newsDetails.post?.author;
      creatorId = author?.id || '';
      creatorName = author?.name || 'Creator';
      creatorUsername = author?.username || 'creator';
      creatorAvatar = author?.avatar || author?.image || '/default-user-avatar.svg';
      
      thumbnailUrl = newsDetails.post?.mediaUrls?.split(/,(?=https?:\/\/)/)[0] || '';
      title = newsDetails.headline || 'Shared News Article';
      caption = previewText || newsDetails.summary || '';
      likesCount = newsDetails.post?._count?.likes || 0;
      viewsCount = newsDetails.viewsCount || 0;
      newsCategory = newsDetails.category || '';
      newsReadingTime = newsDetails.readingTime || 1;
      newsPublisher = creatorName;

    } else if (listingDetails) {
      contentType = 'marketplace';
      creatorId = listingDetails.seller.id;
      creatorName = listingDetails.seller.name || 'Seller';
      creatorUsername = listingDetails.seller.username || 'seller';
      creatorAvatar = listingDetails.seller.avatar || listingDetails.seller.image || '/default-user-avatar.svg';
      
      thumbnailUrl = listingDetails.images?.split(',')[0] || '';
      title = listingDetails.title || 'Marketplace Item';
      caption = previewText || listingDetails.description || '';
      likesCount = 0;
      viewsCount = listingDetails.viewCount || 0;
      listingPrice = listingDetails.price || 0;
      listingLocation = listingDetails.locationText || '';
    }

    if (!thumbnailUrl) {
      if (contentType === 'news') {
        thumbnailUrl = 'https://images.unsplash.com/photo-1504711434969-e33886168f5c?w=400&auto=format&fit=crop';
      } else if (contentType === 'reel') {
        thumbnailUrl = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=400&auto=format&fit=crop';
      } else if (contentType === 'marketplace') {
        thumbnailUrl = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&auto=format&fit=crop';
      } else {
        thumbnailUrl = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=400&auto=format&fit=crop';
      }
    }

    // Deliver content to each selected friend or group
    for (const friendId of friendIds) {
      let chatId = null;
      let isGroup = false;

      if (friendId.startsWith('group:')) {
        const toleeIdOrChatId = friendId.replace('group:', '');
        isGroup = true;
        try {
          let groupChat = await prisma.chat.findFirst({
            where: {
              OR: [
                { id: toleeIdOrChatId },
                { toleeId: toleeIdOrChatId },
                { tolee: { id: toleeIdOrChatId } }
              ],
              isGroupChat: true
            }
          });

          if (!groupChat) {
            const tolee = await prisma.tolee.findUnique({ where: { id: toleeIdOrChatId } });
            if (tolee) {
              groupChat = await prisma.chat.create({
                data: {
                  name: tolee.name,
                  isGroupChat: true,
                  toleeId: tolee.id
                }
              });
            }
          }

          if (groupChat) {
            chatId = groupChat.id;
          }
        } catch (err) {
          console.error("Error resolving group chat in sharePostToFriends:", err);
          continue;
        }
      } else {
        // 1. Get or create DM (inlined to avoid circular dependency)
        try {
          const existingDms = await prisma.chat.findMany({
            where: {
              isGroupChat: false,
              participants: {
                some: { userId }
              }
            },
            include: {
              participants: true
            }
          });

          const targetChat = (existingDms as any[]).find((chat: any) => 
            chat.participants.some((p: any) => p.userId === friendId)
          );

          if (targetChat) {
            if (targetChat.status === 'declined') {
              await prisma.chat.update({
                where: { id: targetChat.id },
                data: { status: 'pending', requestSenderId: null }
              });
            }
            chatId = targetChat.id;
          } else {
            const newChat = await prisma.chat.create({
              data: {
                isGroupChat: false,
                status: 'pending',
                requestSenderId: null,
                participants: {
                  create: [
                    { userId },
                    { userId: friendId }
                  ]
                }
              }
            });
            chatId = newChat.id;
          }
        } catch (err) {
          console.error("Error inline creating personal chat in sharePostToFriends:", err);
          continue;
        }
      }

      if (!chatId) continue;

      // 2. Format a message that recipient will receive
      let msgContent;
      if (postDetails || screenDetails || newsDetails || listingDetails) {
        const origin = shareUrl ? new URL(shareUrl).origin : 'https://tolee.in';
        const finalShareUrl = (contentType === 'reel')
          ? `${origin}/reel/${postId}` 
          : contentType === 'screen' 
          ? `${origin}/screen/watch/${postId}` 
          : contentType === 'news' 
          ? `${origin}/news/${postId}` 
          : contentType === 'marketplace' 
          ? `${origin}/marketplace/listing/${postId}` 
          : `${origin}/post/${postId}`;

        const mediaCount = postDetails?.mediaUrls 
          ? postDetails.mediaUrls.split(/,(?=https?:\/\/)/).length 
          : 1;

        const deepLink = (contentType === 'reel')
          ? `/reel/${postId}`
          : contentType === 'screen'
          ? `/screen/watch/${postId}`
          : contentType === 'news'
          ? `/news/${postId}`
          : contentType === 'marketplace'
          ? `/marketplace/listing/${postId}`
          : `/post/${postId}`;

        const payload = {
          type: contentType === 'reel' ? 'shared_video' : 'shared_post',
          contentType: contentType,
          videoId: postId,
          creatorId,
          creatorName,
          creatorUsername,
          creatorAvatar,
          thumbnailUrl,
          title,
          caption,
          likesCount,
          viewsCount,
          shareUrl: finalShareUrl,
          deepLink,
          mediaCount,
          newsCategory,
          newsReadingTime,
          newsPublisher,
          listingPrice,
          listingLocation
        };
        msgContent = `__SHARED_CONTENT__:${JSON.stringify(payload)}`;
      } else {
        msgContent = `📢 Shared a Post/Reel from Tolee:\n"${previewText}"\n\n🔗 ${shareUrl}`;
      }

      // 3. Create the message
      const createdSharedMsg = await prisma.message.create({
        data: {
          content: msgContent,
          senderId: currentUserId,
          chatId
        }
      });

      // 4. Send a notification to the friend if personal chat
      if (!isGroup) {
        await createSystemNotification({
          userId: friendId,
          type: 'chat',
          message: `${senderName} shared a post with you: "${previewText.substring(0, 30)}${previewText.length > 30 ? '...' : ''}"`,
          link: `/chat?chatId=${chatId}&msgId=${createdSharedMsg.id}`,
          data: {
            type: 'chat',
            target_type: 'message',
            target_id: createdSharedMsg.id,
            chat_id: chatId,
            message_id: createdSharedMsg.id
          }
        }).catch(() => null);
      }
    }

    // 5. Increment share count
    let updatedShareCount = 1;
    try {
      const updatedPost = await prisma.post.update({
        where: { id: postId },
        data: {
          shareCount: {
            increment: friendIds.length
          }
        },
        select: {
          id: true,
          shareCount: true
        }
      });
      if (updatedPost?.shareCount !== undefined) {
        updatedShareCount = updatedPost.shareCount;
      }
    } catch (_) {
      // If it's a ScreenVideo reel
      try {
        const updatedScreen = await prisma.screenVideo.update({
          where: { id: postId },
          data: {
            sharesCount: {
              increment: friendIds.length
            }
          },
          select: { sharesCount: true }
        });
        if (updatedScreen?.sharesCount !== undefined) {
          updatedShareCount = updatedScreen.sharesCount;
        }
      } catch (_) {}
    }

    try {
      revalidatePath('/feed');
      const postTolees = await prisma.postTolee.findMany({
        where: { postId },
        include: { tolee: { select: { slug: true } } }
      });
      postTolees.forEach((pt: any) => {
        if (pt.tolee?.slug) {
          revalidatePath(`/t/${pt.tolee.slug}`);
        }
      });
    } catch (_) {}

    return { success: true, shareCount: updatedShareCount };
  } catch (error) {
    console.error("Error sharing post to friends:", error);
    return { success: false, error: 'Failed to share post with friends.' };
  }
}

export async function archivePost(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    // Check if user is author
    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: { authorId: true }
    });

    if (!post) {
      return { success: false, error: 'Post not found' };
    }

    if (post.authorId !== userId) {
      return { success: false, error: 'You are not authorized to archive this post.' };
    }

    const updatedPost = await prisma.post.update({
      where: { id: postId },
      data: { isArchived: true },
      select: {
        id: true,
        isArchived: true
      }
    });

    revalidatePath('/feed');
    const postTolees = await prisma.postTolee.findMany({
      where: { postId },
      include: { tolee: { select: { slug: true } } }
    });
    postTolees.forEach((pt: any) => {
      revalidatePath(`/t/${pt.tolee.slug}`);
    });

    return { success: true, post: updatedPost };
  } catch (error) {
    console.error("Error archiving post:", error);
    return { success: false, error: 'Failed to archive post.' };
  }
}

export async function restorePost(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized' };
    }
    const userId = (session.user as any).id;

    // Check if user is author
    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: { authorId: true }
    });

    if (!post) {
      return { success: false, error: 'Post not found' };
    }

    if (post.authorId !== userId) {
      return { success: false, error: 'You are not authorized to restore this post.' };
    }

    const updatedPost = await prisma.post.update({
      where: { id: postId },
      data: { isArchived: false },
      select: {
        id: true,
        isArchived: true
      }
    });

    revalidatePath('/feed');
    const postTolees = await prisma.postTolee.findMany({
      where: { postId },
      include: { tolee: { select: { slug: true } } }
    });
    postTolees.forEach((pt: any) => {
      revalidatePath(`/t/${pt.tolee.slug}`);
    });

    return { success: true, post: updatedPost };
  } catch (error) {
    console.error("Error restoring post:", error);
    return { success: false, error: 'Failed to restore post.' };
  }
}

export async function getArchivedPosts() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user || !(session.user as any).id) {
      return { success: false, error: 'Unauthorized', posts: [] };
    }
    const userId = (session.user as any).id;

    const posts = await prisma.post.findMany({
      where: {
        authorId: userId,
        isArchived: true
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        caption: true,
        postType: true,
        mediaUrls: true,
        mediaTypes: true,
        visibility: true,
        shareCount: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            likes: true,
            comments: true,
            views: true
          }
        }
      }
    });

    return { success: true, posts };
  } catch (error) {
    console.error("Error fetching archived posts:", error);
    return { success: false, error: 'Failed to fetch archived posts.', posts: [] };
  }
}

export async function getDraftPosts() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;

    if (!userId) {
      return { success: false, error: 'Unauthorized', posts: [] };
    }

    const posts = await prisma.post.findMany({
      where: {
        authorId: userId,
        status: 'DRAFT',
      },
      orderBy: {
        createdAt: 'desc'
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            username: true,
            image: true,
            isVerified: true
          }
        },
        tolees: {
          select: {
            id: true,
            name: true,
            slug: true
          }
        }
      }
    });

    return { success: true, posts };
  } catch (error) {
    console.error("Error fetching draft posts:", error);
    return { success: false, error: 'Failed to fetch draft posts.', posts: [] };
  }
}

export async function publishDraftPost(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;

    if (!userId) {
      return { success: false, error: 'Unauthorized' };
    }

    // Verify ownership
    const existingPost = await prisma.post.findFirst({
      where: {
        id: postId,
        authorId: userId
      },
      select: {
        id: true,
        tolees: {
          select: {
             slug: true
          }
        }
      }
    });

    if (!existingPost) {
      return { success: false, error: 'Post not found or unauthorized' };
    }

    const updatedPost = await prisma.post.update({
      where: { id: postId },
      data: {
        status: 'published',
        createdAt: new Date() // reset published date to now
      }
    });

    revalidatePath('/feed');
    existingPost.tolees.forEach((t: any) => {
      revalidatePath(`/t/${t.slug}`);
    });

    return { success: true, post: updatedPost };
  } catch (error) {
    console.error("Error publishing draft post:", error);
    return { success: false, error: 'Failed to publish draft.' };
  }
}

export async function getReels(skip = 0, take = 20) {
  try {
    const session = await getServerSession(authOptions);
    const currentUserId = (session?.user as any)?.id;

    const simSettings = await getSimulationSettings();
    const isSimOn = simSettings.simulationMode;

    const posts = await prisma.post.findMany({
      where: {
        ...(!isSimOn ? { isSimulation: false } : {}),
        isArchived: false,
        status: 'published',
        mediaTypes: 'video',
        mediaUrls: { not: null },
        ...(currentUserId ? {
          OR: [
            // Public author
            {
              author: { isPrivate: false },
              visibility: 'public'
            },
            // My own posts
            {
              authorId: currentUserId
            },
            // Posts from private users I follow (approved)
            {
              author: {
                isPrivate: true,
                followers: {
                  some: {
                    followerId: currentUserId,
                    status: 'approved'
                  }
                }
              },
              visibility: 'public'
            }
          ]
        } : {
          visibility: 'public',
          author: {
            isPrivate: false
          }
        })
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      select: {
        id: true,
        caption: true,
        postType: true,
        mediaUrls: true,
        mediaTypes: true,
        visibility: true,
        shareCount: true,
        location: true,
        subLocation: true,
        viralCount: true,
        getItDownCount: true,
        createdAt: true,
        worldProjectId: true,
        worldProject: {
          select: {
            id: true,
            type: true,
            name: true,
            slug: true,
            description: true,
            bannerImage: true,
          }
        },
        author: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true,
            isPrivate: true
          }
        },
        tolees: {
          select: {
            tolee: {
              select: {
                id: true,
                name: true,
                slug: true,
                ownerId: true
              }
            }
          }
        },
        likes: {
          select: {
            userId: true
          }
        },
        savedBy: {
          select: {
            userId: true
          }
        },
        reposts: {
          orderBy: { createdAt: 'desc' },
          select: {
            userId: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                name: true,
                username: true,
                avatar: true
              }
            }
          }
        },
        _count: {
          select: {
            likes: true,
            comments: true,
            reposts: true,
            views: true
          }
        }
      }
    });

    const authorIds = posts.map((p: any) => p.author.id);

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

    // Query active stories for these authors
    let authorsWithActiveStories: string[] = [];
    if (authorIds.length > 0) {
      const activeStories = await prisma.story.findMany({
        where: {
          authorId: { in: authorIds },
          expiresAt: { gte: new Date() }
        },
        select: { authorId: true }
      });
      authorsWithActiveStories = activeStories.map((s: any) => s.authorId);
    }

    const reels = posts.map((post: any) => {
      const firstTolee = post.tolees?.[0]?.tolee;
      const likedByMe = currentUserId ? post.likes.some((like: any) => like.userId === currentUserId) : false;
      const savedByMe = currentUserId ? post.savedBy.some((save: any) => save.userId === currentUserId) : false;
      const repostedByMe = currentUserId ? post.reposts.some((rep: any) => rep.userId === currentUserId) : false;
      const repostsCount = post._count?.reposts || 0;

      const mostRecentRepost = post.reposts?.[0];
      const resharedByUser = mostRecentRepost ? {
        username: mostRecentRepost.user.username,
        name: mostRecentRepost.user.name,
        avatar: mostRecentRepost.user.avatar || '/default-user-avatar.svg'
      } : null;

      const isFollowing = followedAuthorIds.includes(post.author.id);
      const followStatus = pendingFollowAuthorIds.includes(post.author.id) 
        ? 'pending' 
        : (isFollowing ? 'approved' : null);

      const hasActiveStory = authorsWithActiveStories.includes(post.author.id);
      
      const eng = isSimOn ? getSimulatedEngagement(post.id) : null;

      return {
        id: post.id,
        authorId: post.author.id,
        authorIsPrivate: post.author.isPrivate || false,
        visibility: post.visibility,
        video: post.mediaUrls ? getStreamableVideoUrl(post.mediaUrls.split(/,(?=https?:\/\/)/)[0]) : '',
        author: post.author.username || 'user',
        authorAvatar: post.author.avatar || '/default-user-avatar.svg',
        toleeName: firstTolee?.name || null,
        toleeSlug: firstTolee?.slug || null,
        toleeId: firstTolee?.id || null,
        role: firstTolee?.ownerId === post.author.id ? 'Admin' : 'Member',
        caption: post.caption || '',
        likes: eng ? eng.likes : (post.likes?.length || 0),
        comments: eng ? eng.comments : (post.comments?.length || 0),
        views: eng ? eng.views : (post._count?.views || 0),
        shares: eng ? String(eng.shares) : '0',
        reposts: eng ? eng.shares : repostsCount,
        audio: 'Original Audio',
        isVerified: false,
        likedByMe,
        savedByMe,
        repostedByMe,
        resharedByUser,
        isFollowing,
        followStatus,
        hasActiveStory,
        location: post.location || null,
        subLocation: post.subLocation || null,
        createdAt: post.createdAt,
        duration: 15,
        aspectRatio: '9:16',
        videoType: 'hls',
        audioInfo: 'Original Audio',
      };
    });

    return { success: true, reels };
  } catch (error) {
    console.error("Error fetching reels:", error);
    return { success: false, error: 'Failed to fetch reels.', reels: [] };
  }
}

export async function checkPostStatus(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        visibility: true,
        authorId: true,
        author: {
          select: {
            id: true,
            username: true
          }
        }
      }
    });

    if (!post) {
      return { success: true, status: 'deleted' };
    }

    if (post.visibility === 'only_me') {
      const userId = session?.user ? (session.user as any).id : null;
      if (post.authorId !== userId) {
        return { success: true, status: 'private' };
      }
    }

    return { success: true, status: 'active', post };
  } catch (error) {
    console.error("Error checking post status:", error);
    return { success: false, error: 'Failed to verify post status' };
  }
}

export async function incrementStoryShare(postId: string) {
  try {
    const analytics = await prisma.postStoryAnalytics.upsert({
      where: { postId },
      create: { postId, storyShares: 1 },
      update: { storyShares: { increment: 1 } }
    });
    return { success: true, analytics };
  } catch (error) {
    console.error("Error incrementing story share:", error);
    return { success: false, error: 'Failed to update story share count' };
  }
}

export async function incrementViewOriginalPostClick(postId: string) {
  try {
    const analytics = await prisma.postStoryAnalytics.upsert({
      where: { postId },
      create: { postId, viewPostClicks: 1 },
      update: { viewPostClicks: { increment: 1 } }
    });
    return { success: true, analytics };
  } catch (error) {
    console.error("Error incrementing view post clicks:", error);
    return { success: false, error: 'Failed to update view post clicks count' };
  }
}

export async function incrementStoryEngagement(postId: string) {
  try {
    const analytics = await prisma.postStoryAnalytics.upsert({
      where: { postId },
      create: { postId, engagementCount: 1 },
      update: { engagementCount: { increment: 1 } }
    });
    return { success: true, analytics };
  } catch (error) {
    console.error("Error incrementing story engagement count:", error);
    return { success: false, error: 'Failed to update engagement count' };
  }
}

export async function getPostStoryAnalytics(postId: string) {
  try {
    const analytics = await prisma.postStoryAnalytics.findUnique({
      where: { postId }
    });
    return {
      success: true,
      analytics: analytics || {
        storyShares: 0,
        storyViews: 0,
        viewPostClicks: 0,
        engagementCount: 0
      }
    };
  } catch (error) {
    console.error("Error fetching story analytics:", error);
    return { success: false, error: 'Failed to fetch story analytics' };
  }
}

/**
 * Returns real Instagram-style post insights and boost campaign performance metrics.
 * No simulated data - all values are direct database counts and real tracking events.
 */
export async function getPostInsightsAction(postId: string) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return { success: false, error: 'Unauthorized' };
    }

    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        authorId: true,
        caption: true,
        mediaUrls: true,
        views: true,
        shareCount: true,
        createdAt: true,
        _count: {
          select: {
            likes: true,
            comments: true,
            reposts: true,
            savedBy: true
          }
        }
      }
    });

    if (!post) {
      return { success: false, error: 'Post not found' };
    }

    // Check user's active Boost Membership (Tolee Unlimited Boost Membership)
    const boostMembership = await getActiveBoostMembership(userId);
    const isFreeBoostEligible = !!boostMembership;
    const daysRemaining = boostMembership
      ? Math.max(0, Math.ceil((boostMembership.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
      : 0;

    // Find any Boost Campaign linked to this post
    const boostCampaign = await prisma.campaign.findFirst({
      where: {
        postBoostId: postId
      },
      include: {
        adSets: {
          include: {
            ads: {
              select: {
                id: true
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    let boostMetrics = null;
    if (boostCampaign) {
      const adIds = boostCampaign.adSets.flatMap((adSet: any) => adSet.ads.map((a: any) => a.id));
      
      // Real ad analytics counts from tracking table
      const [realImpressions, realClicks] = await Promise.all([
        prisma.adAnalytics.count({
          where: {
            adId: { in: adIds },
            type: 'impression'
          }
        }),
        prisma.adAnalytics.count({
          where: {
            adId: { in: adIds },
            type: 'click'
          }
        })
      ]);

      const primaryAdSet = boostCampaign.adSets[0];

      boostMetrics = {
        campaignId: boostCampaign.id,
        campaignName: boostCampaign.name,
        status: boostCampaign.status,
        startDate: primaryAdSet?.startDate || boostCampaign.createdAt,
        endDate: primaryAdSet?.endDate || null,
        budgetAmount: primaryAdSet?.budgetAmount || 0,
        isFreeBoost: true,
        impressions: realImpressions,
        clicks: realClicks
      };
    }

    // Real engagement total
    const likes = post._count.likes;
    const comments = post._count.comments;
    const shares = (post.shareCount || 0) + post._count.reposts;
    const saves = post._count.savedBy;
    const totalInteractions = likes + comments + shares + saves;

    return {
      success: true,
      insights: {
        postId: post.id,
        createdAt: post.createdAt,
        reach: Math.max(post.views, boostMetrics?.impressions || 0),
        views: post.views,
        interactions: {
          likes,
          comments,
          shares,
          saves,
          total: totalInteractions
        },
        boostMetrics,
        freeBoost: {
          isEligible: isFreeBoostEligible,
          daysRemaining,
          joinDate: post.createdAt
        }
      }
    };
  } catch (error: any) {
    console.error('Error fetching post insights:', error);
    return { success: false, error: error.message || 'Failed to load insights' };
  }
}

let pexelsCache: string[] = [];

export async function getFreshPexelsVideoUrl(category = 'nature'): Promise<string | null> {
  const apiKey = process.env.PEXELS_API_KEY;
  if (!apiKey || apiKey.trim() === '') return null;

  if (pexelsCache.length > 0) {
    return pexelsCache.pop() || null;
  }

  try {
    const randomPage = Math.floor(Math.random() * 10) + 1;
    const res = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(category)}&per_page=10&page=${randomPage}`, {
      headers: { 'Authorization': apiKey }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.videos) && data.videos.length > 0) {
        // Pick a random video that is vertical
        const shuffled = [...data.videos].sort(() => 0.5 - Math.random());
        const links: string[] = [];
        for (const video of shuffled) {
          const file = video.video_files?.find((f: any) => f.width && f.height && f.height > f.width) || video.video_files?.[0];
          if (file?.link) {
            links.push(file.link);
          }
        }
        if (links.length > 0) {
          const result = links.pop() || null;
          pexelsCache = [...pexelsCache, ...links];
          return result;
        }
      }
    }
  } catch (err) {
    console.error('[getFreshPexelsVideoUrl error]:', err);
  }
  return null;
}

export async function checkPostAvailability(postId: string) {
  try {
    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: { status: true, visibility: true }
    });
    if (post) {
      if (post.status !== 'published' || post.visibility === 'private') {
        return { success: true, available: false };
      }
      return { success: true, available: true };
    }

    const screenVid = await prisma.screenVideo.findUnique({
      where: { id: postId },
      select: { status: true, visibility: true }
    });
    if (screenVid) {
      if (screenVid.status !== 'published' || screenVid.visibility === 'private') {
        return { success: true, available: false };
      }
      return { success: true, available: true };
    }

    const news = await prisma.newsPost.findFirst({
      where: { OR: [{ id: postId }, { slug: postId }, { postId: postId }] }
    });
    if (news) {
      return { success: true, available: true };
    }

    const listing = await prisma.listing.findUnique({
      where: { id: postId },
      select: { status: true }
    });
    if (listing) {
      if (listing.status !== 'active') {
        return { success: true, available: false };
      }
      return { success: true, available: true };
    }

    return { success: true, available: false };
  } catch (err) {
    return { success: false, available: false };
  }
}

// ─── Deep Linking: Fetch a single post by ID ───────────────────────────────
export async function getPostById(id: string) {
  try {
    const session = await getServerSession(authOptions);
    const currentUserId = (session?.user as any)?.id;

    const post = await prisma.post.findUnique({
      where: { id },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            username: true,
            avatar: true,
            image: true,
            isPrivate: true,
          },
        },
        tolees: {
          select: {
            tolee: {
              select: { id: true, name: true, slug: true, ownerId: true },
            },
          },
        },
        likes: { select: { userId: true } },
        savedBy: { select: { userId: true } },
        reposts: {
          orderBy: { createdAt: 'desc' },
          include: {
            user: {
              select: { id: true, name: true, username: true, avatar: true },
            },
          },
        },
        comments: {
          where: { parentId: null },
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: {
            author: {
              select: { id: true, name: true, username: true, avatar: true, image: true },
            },
            replies: {
              orderBy: { createdAt: 'asc' },
              take: 5,
              include: {
                author: {
                  select: { id: true, name: true, username: true, avatar: true, image: true },
                },
              },
            },
          },
        },
        newsRelation: {
          select: {
            id: true,
            headline: true,
            slug: true,
            summary: true,
            category: true,
            readingTime: true,
            viewsCount: true,
          },
        },
        reelAudio: {
          select: {
            songId: true,
            startTime: true,
            endTime: true,
            duration: true,
            song: {
              select: {
                id: true,
                title: true,
                audioUrl: true,
                coverUrl: true,
                artist: { select: { id: true, name: true } },
                album: { select: { id: true, title: true } },
              },
            },
          },
        },
        _count: {
          select: { likes: true, comments: true, reposts: true, views: true },
        },
      },
    });

    if (!post) return { success: false, post: null, error: 'Post not found' };

    // Authorization check
    const isOwner = post.authorId === currentUserId;
    const isPublic = post.visibility === 'public' && !post.author?.isPrivate;
    if (!isOwner && !isPublic && post.visibility === 'only_me') {
      return { success: false, post: null, error: 'Not authorized' };
    }

    const firstTolee = post.tolees?.[0]?.tolee;
    const likedByMe = currentUserId ? post.likes.some((l: any) => l.userId === currentUserId) : false;
    const savedByMe = currentUserId ? post.savedBy.some((s: any) => s.userId === currentUserId) : false;
    const repostedByMe = currentUserId ? post.reposts.some((r: any) => r.userId === currentUserId) : false;

    // Serialize comments with pure string dates and plain objects
    const serializedComments = (post.comments || []).map((c: any) => ({
      id: c.id,
      content: c.content,
      createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
      likesCount: 0,
      likedByMe: false,
      author: c.author ? {
        id: c.author.id,
        name: c.author.name || c.author.username || 'User',
        username: c.author.username || c.author.name || 'user',
        avatar: c.author.avatar || c.author.image || '/default-user-avatar.svg',
      } : {
        id: 'unknown',
        name: 'User',
        username: 'user',
        avatar: '/default-user-avatar.svg',
      },
      replies: (c.replies || []).map((r: any) => ({
        id: r.id,
        content: r.content,
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
        author: r.author ? {
          id: r.author.id,
          name: r.author.name || r.author.username || 'User',
          username: r.author.username || r.author.name || 'user',
          avatar: r.author.avatar || r.author.image || '/default-user-avatar.svg',
        } : {
          id: 'unknown',
          name: 'User',
          username: 'user',
          avatar: '/default-user-avatar.svg',
        },
      })),
    }));

    // Extract first image or video safely
    const mediaUrlsList = post.mediaUrls ? post.mediaUrls.split(/,(?=https?:\/\/)/).filter(Boolean) : [];
    const mediaTypesList = post.mediaTypes ? post.mediaTypes.split(',') : [];
    const firstMediaType = mediaTypesList[0] || (post.postType === 'reel' ? 'video' : 'image');
    const firstMediaUrl = mediaUrlsList[0] || null;

    const mappedPost = {
      id: post.id,
      authorId: post.author?.id || null,
      author: post.author?.username || post.author?.name || 'creator',
      authorName: post.author?.name || post.author?.username || 'Tolee Creator',
      authorAvatar: post.author?.avatar || post.author?.image || '/default-user-avatar.svg',
      authorIsPrivate: post.author?.isPrivate || false,
      toleeName: firstTolee?.name || null,
      toleeSlug: firstTolee?.slug || null,
      postType: post.postType || 'normal',
      caption: post.caption || '',
      mediaUrls: post.mediaUrls || '',
      mediaTypes: post.mediaTypes || '',
      image: firstMediaType === 'image' ? firstMediaUrl : null,
      video: firstMediaType === 'video' ? firstMediaUrl : null,
      visibility: post.visibility || 'public',
      location: post.location || null,
      subLocation: post.subLocation || null,
      likes: post._count?.likes || 0,
      comments: post._count?.comments || 0,
      reposts: post._count?.reposts || 0,
      views: post._count?.views || 0,
      likedByMe,
      savedByMe,
      repostedByMe,
      commentsList: serializedComments,
      newsRelation: post.newsRelation ? {
        id: post.newsRelation.id,
        headline: post.newsRelation.headline,
        slug: post.newsRelation.slug,
        summary: post.newsRelation.summary,
        category: post.newsRelation.category,
        readingTime: post.newsRelation.readingTime,
        viewsCount: post.newsRelation.viewsCount,
      } : null,
      createdAt: post.createdAt ? new Date(post.createdAt).toISOString() : new Date().toISOString(),
      isSimulation: post.isSimulation || false,
      reelAudio: post.reelAudio || null,
    };

    return { success: true, post: mappedPost };
  } catch (err) {
    console.error('[getPostById] Error:', err);
    return { success: false, post: null, error: 'Server error' };
  }
}
