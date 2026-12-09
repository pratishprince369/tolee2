'use client';

import React, { useState, useEffect, useRef, useCallback, memo } from 'react';
import { getContentPermanentUrl, copyContentUrl } from '@/lib/shareService';
import { useSession } from 'next-auth/react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Heart, MessageCircle, Send, MoreVertical, Music,
  Volume2, VolumeX, ShieldCheck, Plus, Bookmark, Repeat,
  ChevronUp, ChevronDown, Eye, Rocket, MapPin, Smile, X,
  Loader2, AlertCircle, ChevronLeft, Camera, Image as ImageIcon
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getOrCreatePersonalChat } from '@/actions/chat';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MediaItem } from '@/components/UploadContext';
import {
  createPost, toggleLike, addComment, getComments,
  toggleSavePost, toggleRepost, getReposts, recordView,
  updatePostVisibility, deletePostPermanently, editPostCaption, getReels,
  getFreshPexelsVideoUrl
} from '@/actions/post';
import { toggleFollow } from '@/actions/user';
import dynamic from 'next/dynamic';
import { HLSVideo, getSoundPreference, setSoundPreference, getDeviceNetworkStats, setGlobalActiveVideo } from '@/components/HLSVideo';
import { useNetworkConfig } from '@/hooks/useNetworkConfig';
import { videoMetadataCache } from '@/lib/videoCache';
import { formatViewCount } from '@/lib/utils';
import { AdTracker } from '@/components/AdTracker';
import { fetchEligibleAds } from '@/actions/ads';
import { isVideoUrl, getMediaThumbnail, getPosterUrl, parseMediaUrls, isGoogleDriveUrl } from '@/lib/media';
import { YouTubeReelPlayer } from '@/components/YouTubeReelPlayer';
import { extractYouTubeVideoId, decodeHtmlEntities } from '@/lib/youtube';
import { ToleeMediaPicker } from '@/lib/toleeMediaPicker';
import { Capacitor } from '@capacitor/core';
import { ViralControlButtons } from '@/components/ViralControlButtons';

const UnifiedCreatePostModal = dynamic(
  () => import('@/components/UnifiedCreatePostModal').then((m) => m.UnifiedCreatePostModal),
  { ssr: false }
);
const InstagramReelsCameraModal = dynamic(
  () => import('@/components/InstagramReelsCameraModal').then((m) => m.InstagramReelsCameraModal),
  { ssr: false }
);
const ReShareModal = dynamic(() => import('@/components/ReShareModal').then(m => m.ReShareModal), { ssr: false });
const ShareModal = dynamic(() => import('@/components/ShareModal').then(m => m.ShareModal), { ssr: false });
const QuickBoostModal = dynamic(() => import('@/components/QuickBoostModal').then(m => m.QuickBoostModal), { ssr: false });

const getValidAvatarUrl = (url: string | null | undefined): string => {
  if (!url || url === 'null' || url === 'undefined' || url.trim() === '') {
    return '/default-user-avatar.svg';
  }
  return url;
};

/* ═══════════════════════════════════════════════════════════════════════
   Custom hook: tracks which .reel-container is ≥ 50% visible inside
   a given scroll container. Returns the `data-index` of that element.
   ═══════════════════════════════════════════════════════════════════════ */
function useActiveReelIndex(
  containerRef: React.RefObject<HTMLDivElement | null>,
  reelCount: number,
  enabled: boolean = true,
): number {
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  activeIndexRef.current = activeIndex;

  useEffect(() => {
    if (!enabled || reelCount === 0) return;
    const container = containerRef.current;
    if (!container) return;

    const muteAndPauseInactiveSlides = (activeIdx: number) => {
      try {
        container.querySelectorAll('.reel-container').forEach((slide) => {
          const idx = Number(slide.getAttribute('data-index'));
          if (idx !== activeIdx) {
            slide.querySelectorAll('video').forEach((v) => {
              try {
                v.pause();
                v.muted = true;
                v.volume = 0;
              } catch (e) {}
            });
            slide.querySelectorAll('iframe').forEach((f) => {
              try {
                f.contentWindow?.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*');
              } catch (e) {}
            });
          }
        });
      } catch (e) {}
    };

    // 1. Smooth RAF-throttled scroll handler (zero DOM layout thrashing)
    let rafId: number | null = null;
    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const h = container.clientHeight;
        if (!h) return;
        const dominantIndex = Math.round(container.scrollTop / h);
        const currentActiveY = activeIndexRef.current * h;
        const diffY = Math.abs(container.scrollTop - currentActiveY);

        // Immediate audio cutoff when user swipes away (>15% screen height)
        if (diffY > h * 0.15) {
          muteAndPauseInactiveSlides(dominantIndex);
        }

        if (dominantIndex !== activeIndexRef.current && dominantIndex >= 0 && dominantIndex < reelCount) {
          muteAndPauseInactiveSlides(dominantIndex);
          activeIndexRef.current = dominantIndex;
          setActiveIndex(dominantIndex);
        }
      });
    };

    container.addEventListener('scroll', handleScroll, { passive: true });

    // 2. Secondary confirmation via IntersectionObserver with 0.5 threshold
    const observer = new IntersectionObserver(
      (entries) => {
        let best: IntersectionObserverEntry | null = null;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            if (!best || entry.intersectionRatio > best.intersectionRatio) {
              best = entry;
            }
          }
        }
        if (best) {
          const idx = Number((best.target as HTMLElement).getAttribute('data-index'));
          if (!isNaN(idx) && idx !== activeIndexRef.current && idx >= 0 && idx < reelCount) {
            muteAndPauseInactiveSlides(idx);
            activeIndexRef.current = idx;
            setActiveIndex(idx);
          }
        }
      },
      { root: container, threshold: [0.5, 0.75] }
    );

    const slides = container.querySelectorAll('.reel-container');
    slides.forEach((s) => observer.observe(s));

    // Re-observe virtualized slides swapped in as the user scrolls past the initial window
    const mutationObserver = new MutationObserver(() => {
      container.querySelectorAll('.reel-container').forEach((s) => observer.observe(s));
    });
    mutationObserver.observe(container, { childList: true });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', handleScroll);
      mutationObserver.disconnect();
      observer.disconnect();
    };
  }, [reelCount, containerRef, enabled]);

  return activeIndex;
}

/* ═══════════════════════════════════════════════════════════════════════
   useIsDesktop — detects lg breakpoint (1024px) via matchMedia.
   Returns false on SSR (safe default: mobile-first).
   This is CRITICAL: both layouts are always in the DOM (just CSS-hidden).
   We must force isActive=false in the hidden layout so its videos never play.
   ═══════════════════════════════════════════════════════════════════════ */
function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(false); // start false (mobile-first SSR safe)
  useEffect(() => {
    const mql = window.matchMedia('(min-width: 1024px)');
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches); // set immediately on mount
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);
  return isDesktop;
}

/* ═══════════════════════════════════════════════════════════════════════
   Main ReelsStream Component
   ═══════════════════════════════════════════════════════════════════════ */
export function ReelsStream({
  initialReels,
  initialSessionId,
  initialVisitSeed,
}: {
  initialReels: any[];
  initialSessionId?: string;
  initialVisitSeed?: string;
}) {
  const { data: session } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => {
      setGlobalActiveVideo(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tolee_pause_all_videos'));
      }
    };
  }, []);

  const handleAdClick = async (e: React.MouseEvent, ad: any) => {
    e.preventDefault();
    e.stopPropagation();
    const advertiserId = ad.adSet?.campaign?.user?.id;
    if (!advertiserId) {
      if (ad.destinationUrl) window.open(ad.destinationUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    if (session?.user && (session.user as any).id === advertiserId) {
      router.push('/ads-manager');
      return;
    }

    try {
      const res = await getOrCreatePersonalChat(advertiserId);
      if (res.success && res.chatId) {
        router.push(`/chat?id=${res.chatId}&tab=personal`);
      } else {
        if (ad.destinationUrl) window.open(ad.destinationUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      console.error('Chat redirection error:', err);
      if (ad.destinationUrl) window.open(ad.destinationUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const [reels, setReels] = useState(initialReels);
  const sessionIdRef = useRef<string>(initialSessionId || '');
  const visitSeedRef = useRef<string>(initialVisitSeed || '');
  const lastReturnRefreshAtRef = useRef<number>(Date.now());
  const activeReelIdRef = useRef<string>('');

  useEffect(() => {
    setReels(initialReels);
    if (initialSessionId) sessionIdRef.current = initialSessionId;
    if (initialVisitSeed) visitSeedRef.current = initialVisitSeed;
  }, [initialReels, initialSessionId, initialVisitSeed]);
  // Instagram-style Reels Upload Flow
  const reelsFileInputRef = useRef<HTMLInputElement>(null);
  const [isUnifiedModalOpen, setIsUnifiedModalOpen] = useState(false);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [isCreateChoiceOpen, setIsCreateChoiceOpen] = useState(false);
  const [isPickingMedia, setIsPickingMedia] = useState(false);
  const [reelsPreloadedMedia, setReelsPreloadedMedia] = useState<MediaItem[]>([]);

  // Preload heavy modal bundles in idle background so opening them is instantaneous
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const preloadModals = () => {
      import('@/components/UnifiedCreatePostModal').catch(() => {});
      import('@/components/InstagramReelsCameraModal').catch(() => {});
    };
    if ('requestIdleCallback' in window) {
      (window as any).requestIdleCallback(preloadModals);
    } else {
      setTimeout(preloadModals, 1200);
    }
  }, []);

  const triggerGalleryPicker = useCallback(async () => {
    setIsCreateChoiceOpen(false);
    // 1. Native mobile (Capacitor Android / iOS)
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
      try {
        setIsPickingMedia(true);
        const assets = await ToleeMediaPicker.openMediaPicker({ mode: 'all', multiple: true });
        if (assets && assets.length > 0) {
          const items: MediaItem[] = assets.map((a) => ({
            type: a.type,
            url: a.uri,
            file: a.file,
          }));
          setIsCameraModalOpen(false);
          setReelsPreloadedMedia(items);
          setIsUnifiedModalOpen(true);
        }
      } catch (err) {
        console.warn('[ReelsStream] Native media picker fallback:', err);
        if (reelsFileInputRef.current) {
          reelsFileInputRef.current.accept = 'image/*,video/*';
          reelsFileInputRef.current.click();
        }
      } finally {
        setIsPickingMedia(false);
      }
      return;
    }

    // 2. Web fallback: HTML5 file input with standard MIME wildcards
    if (reelsFileInputRef.current) {
      reelsFileInputRef.current.accept = 'image/*,video/*';
      reelsFileInputRef.current.click();
    }
  }, []);

  const handleReelsUploadClick = () => {
    if (!session?.user) {
      router.push('/login');
      return;
    }
    setIsCreateChoiceOpen(true);
  };

  // Register global openInstagramCamera so in-app media picker camera button can trigger camera modal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as any).openInstagramCamera = () => {
      setIsCameraModalOpen(true);
    };
    return () => {
      delete (window as any).openInstagramCamera;
    };
  }, []);

  // Auto-open Reel creator when navigated from Tolee Songs ("Use in Reel")
  useEffect(() => {
    if (searchParams?.get('action') === 'create') {
      setIsCreateChoiceOpen(true);
    }
  }, [searchParams]);

  const handleCameraMediaCaptured = (item: MediaItem) => {
    setReelsPreloadedMedia([item]);
    setIsCameraModalOpen(false);
    setIsUnifiedModalOpen(true);
  };

  const handleReelsFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const items: MediaItem[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|avi|mkv|webm|3gp|m4v)$/i.test(file.name);
        const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif|svg)$/i.test(file.name);
        if (!isVideo && !isImage) continue;
        items.push({
          type: isVideo ? 'video' : 'image',
          url: URL.createObjectURL(file),
          file,
        });
      }

      if (items.length === 0) {
        alert('Please select a valid video or photo.');
        return;
      }

      if (reelsFileInputRef.current) reelsFileInputRef.current.value = '';
      setIsCameraModalOpen(false);
      setReelsPreloadedMedia(items);
      setIsUnifiedModalOpen(true);
    }
  };

  const [followStates, setFollowStates] = useState<Record<string, 'approved' | 'pending' | null>>(() => {
    const initialStates: Record<string, 'approved' | 'pending' | null> = {};
    initialReels.forEach((reel) => {
      if (reel.authorId) {
        initialStates[reel.authorId] = reel.followStatus || (reel.isFollowing ? 'approved' : null);
      }
    });
    return initialStates;
  });

  const isLoadingMore = useRef(false);
  const hasMoreRef = useRef(true);
  // Start cursor null so shuffled initialReels don't skip newer DB reels; excludeIds prevents duplicates
  const nextCursorRef = useRef<string | null>(null);

  // STEP 16: Active session deduplication tracking
  const sessionLoadedReelIds = useRef(new Set<string>());
  const displayedVideoUrls = useRef(new Set<string>());

  // Hydrate session viewed history across page reloads & navigations
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = JSON.parse(sessionStorage.getItem('tolee_viewed_reels') || '[]');
        if (Array.isArray(stored)) {
          stored.forEach((id: string) => {
            if (typeof id === 'string') sessionLoadedReelIds.current.add(id);
          });
        }
      } catch {}
    }
  }, []);

  // Sync displayed IDs and video URLs with reels state
  useEffect(() => {
    reels.forEach((r: any) => {
      if (r?.id) sessionLoadedReelIds.current.add(r.id);
      const vKey = (r?.video || '').split('?')[0].toLowerCase();
      if (vKey) displayedVideoUrls.current.add(vKey);
      if (r?.id) videoMetadataCache.set(r.id, r);
    });
  }, [reels]);

  const loadMoreReels = useCallback(async () => {
    if (isLoadingMore.current || !hasMoreRef.current) return;
    isLoadingMore.current = true;

    try {
      const cursorParam = nextCursorRef.current ? `&cursor=${encodeURIComponent(nextCursorRef.current)}` : '';
      const fp = typeof window !== 'undefined' ? localStorage.getItem('device_fingerprint') || '' : '';
      const fpParam = fp ? `&fingerprint=${encodeURIComponent(fp)}` : '';
      
      // Send recently displayed reel IDs to prevent immediate duplicate delivery
      const excludeList = Array.from(sessionLoadedReelIds.current).slice(-80).join(',');
      const excludeParam = excludeList ? `&excludeIds=${encodeURIComponent(excludeList)}` : '';
      const sessionParam = sessionIdRef.current ? `&sessionId=${encodeURIComponent(sessionIdRef.current)}` : '';
      const seedParam = visitSeedRef.current ? `&visitSeed=${encodeURIComponent(visitSeedRef.current)}` : '';

      const res = await fetch(`/api/reels?limit=10${cursorParam}${excludeParam}${fpParam}${sessionParam}${seedParam}`, {
        cache: 'no-store'
      }).then(r => r.json()).catch(() => null);

      if (res && res.success && Array.isArray(res.data)) {
        const newReels = res.data;
        hasMoreRef.current = Boolean(res.hasMore);
        if (res.nextCursor) {
          nextCursorRef.current = res.nextCursor;
        }
        if (res.sessionId) sessionIdRef.current = res.sessionId;
        if (res.visitSeed) visitSeedRef.current = res.visitSeed;

        if (newReels.length > 0) {
          setReels((prev) => {
            const existingIds = new Set(prev.map((r: any) => r.id));
            const existingVideos = new Set(
              prev.map((r: any) => (r.video || '').split('?')[0].toLowerCase()).filter(Boolean)
            );

            // Step 16: Zero duplicates guarantee by ID & clean video stream URL
            const uniqueNewReels = newReels.filter((r: any) => {
              if (!r || !r.id || existingIds.has(r.id) || sessionLoadedReelIds.current.has(r.id)) return false;
              const vKey = (r.video || '').split('?')[0].toLowerCase();
              if (vKey && (existingVideos.has(vKey) || displayedVideoUrls.current.has(vKey))) return false;

              existingIds.add(r.id);
              sessionLoadedReelIds.current.add(r.id);
              if (vKey) {
                existingVideos.add(vKey);
                displayedVideoUrls.current.add(vKey);
              }
              videoMetadataCache.set(r.id, r);
              return true;
            });

            if (uniqueNewReels.length === 0) {
              // If incoming batch had duplicates, but more exist in database, advance cursor
              if (res.hasMore && res.nextCursor) {
                setTimeout(() => {
                  isLoadingMore.current = false;
                  loadMoreReels();
                }, 50);
              } else {
                hasMoreRef.current = false;
              }
              return prev;
            }

            return [...prev, ...uniqueNewReels];
          });
        } else if (res.hasMore && res.nextCursor) {
          setTimeout(() => {
            isLoadingMore.current = false;
            loadMoreReels();
          }, 50);
        }
      } else {
        // Network or server glitch; keep hasMoreRef so user can retry upon scrolling
      }
    } catch (err) {
      console.error('Failed to load more reels:', err);
    } finally {
      isLoadingMore.current = false;
    }
  }, []);

  const handleFollowAuthor = async (authorId: string, authorName: string, reelId?: string) => {
    const currentStatus = followStates[authorId] || null;
    
    const targetReel = reels.find(r => r.authorId === authorId);
    const isPrivate = targetReel?.authorIsPrivate || false;

    const nextStatus = currentStatus ? null : (isPrivate ? 'pending' : 'approved');

    // Optimistic state update
    setFollowStates(prev => ({ ...prev, [authorId]: nextStatus }));

    const result = await toggleFollow(authorId, reelId);
    if (!result.success) {
      // Revert state
      setFollowStates(prev => ({ ...prev, [authorId]: currentStatus }));
      alert(result.error || "Failed to follow user");
    } else {
      const finalStatus = (result.status !== undefined ? result.status : (result.isFollowing ? 'approved' : null)) as 'approved' | 'pending' | null;
      setFollowStates(prev => ({ ...prev, [authorId]: finalStatus }));
    }
  };

  const [isMuted, setIsMuted] = useState(() => getSoundPreference());

  const handleSetIsMuted = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    if (typeof val === 'function') {
      setIsMuted((prev) => {
        const next = val(prev);
        setSoundPreference(next);
        return next;
      });
    } else {
      setIsMuted(val);
      setSoundPreference(val);
    }
  }, []);

  useEffect(() => {
    const handlePrefChange = (e: Event) => {
      const customEvent = e as CustomEvent;
      setIsMuted(customEvent.detail.isMuted);
    };
    window.addEventListener('tolee_sound_pref_change', handlePrefChange);
    return () => {
      window.removeEventListener('tolee_sound_pref_change', handlePrefChange);
    };
  }, []);

  const [hiddenReelIds, setHiddenReelIds] = useState<string[]>([]);
  // Detect screen size — used to disable isActive in the hidden layout
  const isDesktop = useIsDesktop();

  // Separate scroll containers for mobile & desktop
  const mobileScrollRef = useRef<HTMLDivElement>(null);
  const desktopScrollRef = useRef<HTMLDivElement>(null);

  const visibleReels = reels.filter((r: any) => !hiddenReelIds.includes(r.id));

  // Ads and Boost State
  const [sponsoredAds, setSponsoredAds] = useState<any[]>([]);
  const [isQuickBoostOpen, setIsQuickBoostOpen] = useState(false);
  const [quickBoostType, setQuickBoostType] = useState<'post' | 'reel' | 'listing'>('reel');
  const [quickBoostTargetId, setQuickBoostTargetId] = useState('');

  // Fetch sponsored ads on mount
  useEffect(() => {
    fetchEligibleAds({ limit: 10 }).then((res) => {
      if (Array.isArray(res)) {
        setSponsoredAds(res);
      }
    }).catch((err) => console.error('Failed to load sponsored ads:', err));
  }, []);

  // Step 16: Same-session duplicate protection
  const displayedReelIds = new Set<string>();
  const itemsToRender: any[] = [];
  let adIndex = 0;
  visibleReels.forEach((reel, index) => {
    if (displayedReelIds.has(reel.id)) return;
    displayedReelIds.add(reel.id);
    itemsToRender.push({ type: 'reel', data: reel });
    if ((index + 1) % 4 === 0 && sponsoredAds.length > 0) {
      itemsToRender.push({ type: 'ad', data: sponsoredAds[adIndex % sponsoredAds.length] });
      adIndex++;
    }
  });

  // Independent active-index tracking for each layout
  const mobileActiveIndex = useActiveReelIndex(mobileScrollRef, itemsToRender.length, mounted && !isDesktop);
  const desktopActiveIndex = useActiveReelIndex(desktopScrollRef, itemsToRender.length, mounted && isDesktop);

  const viewedReelsRef = useRef<Set<string>>(new Set());
  const viewTimerRef = useRef<NodeJS.Timeout | null>(null);
  const failedReelsSessionSet = useRef<Set<string>>(new Set());
  const consecutiveFailuresRef = useRef<number>(0);
  const [feedRecoveryMode, setFeedRecoveryMode] = useState(false);

  // Sync active reel to browser URL only when viewing individual reel pages (/reel/[id])
  useEffect(() => {
    const activeIdx = isDesktop ? desktopActiveIndex : mobileActiveIndex;
    const activeItem = itemsToRender[activeIdx];
    const activeId = activeItem?.type === 'reel' ? activeItem.data?.id : (activeItem?.data?.id || activeItem?.id);
    if (activeId) {
      activeReelIdRef.current = activeId;
    }
    if (activeItem && activeId && typeof window !== 'undefined') {
      const currentPath = window.location.pathname;
      // Do not replace URL when browsing the general /reels stream to prevent Next.js router state corruption
      if (currentPath.startsWith('/reel/')) {
        const targetUrl = `/reel/${activeId}`;
        if (currentPath !== targetUrl) {
          try {
            window.history.replaceState(window.history.state, '', targetUrl);
          } catch (e) {}
        }
      }
    }
  }, [mobileActiveIndex, desktopActiveIndex, isDesktop, itemsToRender]);

  // Refresh fresh unseen reels when user returns to Reels after >= 60s away
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = async () => {
      if (document.visibilityState !== 'visible') return;
      const elapsed = Date.now() - lastReturnRefreshAtRef.current;
      const activeIdx = isDesktop ? desktopActiveIndex : mobileActiveIndex;
      if (elapsed < 60_000 || activeIdx > 0) return;
      try {
        const fp = typeof window !== 'undefined' ? localStorage.getItem('device_fingerprint') || '' : '';
        const fpParam = fp ? `&fingerprint=${encodeURIComponent(fp)}` : '';
        const res = await fetch(`/api/reels?limit=12&refresh=1${fpParam}`, { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null);
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          setReels(res.data);
          hasMoreRef.current = Boolean(res.hasMore);
          nextCursorRef.current = res.nextCursor || null;
          if (res.sessionId) sessionIdRef.current = res.sessionId;
          if (res.visitSeed) visitSeedRef.current = res.visitSeed;
          lastReturnRefreshAtRef.current = Date.now();
        }
      } catch {}
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [isDesktop, desktopActiveIndex, mobileActiveIndex]);

  // Record view ONLY when video is verified active, ready, and playing
  const handlePlaybackSuccess = useCallback((reelId: string) => {
    consecutiveFailuresRef.current = 0;
    setFeedRecoveryMode(false);

    if (!reelId || viewedReelsRef.current.has(reelId)) return;
    if (activeReelIdRef.current && activeReelIdRef.current !== reelId) return;

    if (viewTimerRef.current) clearTimeout(viewTimerRef.current);
    viewTimerRef.current = setTimeout(() => {
      if (activeReelIdRef.current && activeReelIdRef.current !== reelId) return;
      if (!viewedReelsRef.current.has(reelId)) {
        viewedReelsRef.current.add(reelId);
        sessionLoadedReelIds.current.add(reelId);
        // Report verified playback success to backend
        fetch('/api/video/report-failure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reelId, status: 'success' }),
        }).catch(() => {});
        try {
          const stored = JSON.parse(sessionStorage.getItem('tolee_viewed_reels') || '[]');
          if (Array.isArray(stored) && !stored.includes(reelId)) {
            stored.push(reelId);
            sessionStorage.setItem('tolee_viewed_reels', JSON.stringify(stored.slice(-250)));
          }
        } catch {}
        let fp = localStorage.getItem('device_fingerprint');
        if (!fp) {
          fp = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2);
          localStorage.setItem('device_fingerprint', fp);
        }
        fetch(`/api/reels/${reelId}/view`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fingerprint: fp }),
        }).catch(() => {
          recordView(reelId, 'reel', fp!).catch(() => {});
        });
        fetch('/api/impressions/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fingerprint: fp,
            events: [{ contentId: reelId, contentType: 'reel', stage: 'seen', watchDurationSec: 2 }],
          }),
        }).catch(() => {});
      }
    }, 2000);
  }, []);

  const network = useNetworkConfig();
  const lastIndexRef = useRef(0);
  const [direction, setDirection] = useState<'down' | 'up'>('down');
  const [deviceStats, setDeviceStats] = useState({ preloadCount: 5, maxBuffer: 10, lowRAM: false });
  const [isLowBattery, setIsLowBattery] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const conn = (navigator as any).connection;
    const updateStats = () => {
      setDeviceStats(getDeviceNetworkStats());
    };
    updateStats();
    if (conn) {
      conn.addEventListener('change', updateStats);
      return () => conn.removeEventListener('change', updateStats);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('getBattery' in navigator)) return;
    let batteryObj: any = null;
    
    const handleBatteryChange = () => {
      if (batteryObj) {
        setIsLowBattery(!batteryObj.charging && batteryObj.level <= 0.2);
      }
    };

    (navigator as any).getBattery().then((battery: any) => {
      batteryObj = battery;
      handleBatteryChange();
      battery.addEventListener('chargingchange', handleBatteryChange);
      battery.addEventListener('levelchange', handleBatteryChange);
    });

    return () => {
      if (batteryObj) {
        batteryObj.removeEventListener('chargingchange', handleBatteryChange);
        batteryObj.removeEventListener('levelchange', handleBatteryChange);
      }
    };
  }, []);

  useEffect(() => {
    const activeIndex = isDesktop ? desktopActiveIndex : mobileActiveIndex;
    if (activeIndex > lastIndexRef.current) {
      setDirection('down');
    } else if (activeIndex < lastIndexRef.current) {
      setDirection('up');
    }
    lastIndexRef.current = activeIndex;
  }, [mobileActiveIndex, desktopActiveIndex, isDesktop]);

  const activeIndex = isDesktop ? desktopActiveIndex : mobileActiveIndex;

  // Step 18: Defer next video buffer preload until current video has begun smooth playback
  const [activeVideoPlaying, setActiveVideoPlaying] = useState(false);
  const activePlayTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setActiveVideoPlaying(false);
    if (activePlayTimerRef.current) clearTimeout(activePlayTimerRef.current);
    // Allow ~800ms for current video to start playing smoothly before preloading next buffer
    activePlayTimerRef.current = setTimeout(() => {
      setActiveVideoPlaying(true);
    }, 800);
    return () => {
      if (activePlayTimerRef.current) clearTimeout(activePlayTimerRef.current);
    };
  }, [activeIndex]);

  const getPreloadParams = (idx: number) => {
    if (idx === activeIndex) {
      return { shouldLoad: true, preload: 'auto' as const };
    }

    const distance = idx - activeIndex;

    // Past slide - keep at most 1 previous slide ready with preload none
    if (distance === -1) {
      return { shouldLoad: true, preload: 'none' as const };
    }

    // Future slide window: rolling 5-reel preload window (Phase 4)
    if (distance >= 1 && distance <= 5) {
      // Conservative 2-reel limit under slow network or low RAM / battery
      if ((network.isLowPower || network.effectiveType === '2g' || network.effectiveType === 'slow-2g' || isLowBattery || deviceStats.lowRAM) && distance > 2) {
        return { shouldLoad: false, preload: 'none' as const };
      }

      const nextItem = itemsToRender[idx];
      const nextVideoUrl = nextItem?.data?.video || nextItem?.data?.mediaUrls || '';
      const isNextDrive = isGoogleDriveUrl(nextVideoUrl);

      // Next immediate reel (distance 1):
      if (distance === 1) {
        if (isNextDrive) {
          return { shouldLoad: true, preload: 'metadata' as const };
        }
        return {
          shouldLoad: true,
          preload: activeVideoPlaying ? ('auto' as const) : ('metadata' as const),
        };
      }

      // Next 2 to 5 upcoming reels: preload metadata to prime headers & video pipeline
      return {
        shouldLoad: true,
        preload: 'metadata' as const,
      };
    }

    // Distant slides: unmount / release video resources
    return { shouldLoad: false, preload: 'none' as const };
  };
  
  const shouldLoadSlide = (idx: number) => {
    return getPreloadParams(idx).shouldLoad;
  };

  /* ── Modal state ── */
  const [activeCommentReel, setActiveCommentReel] = useState<string | null>(null);
  const [activeRepostReel, setActiveRepostReel] = useState<string | null>(null);
  const [activeOptionsReel, setActiveOptionsReel] = useState<any | null>(null);
  const [modalComments, setModalComments] = useState<any[]>([]);
  const [modalReposts, setModalReposts] = useState<any[]>([]);
  const [isModalLoading, setIsModalLoading] = useState(false);
  const [isRepostModalLoading, setIsRepostModalLoading] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [reshareModalOpen, setReshareModalOpen] = useState(false);
  const [selectedPostIdForReshare, setSelectedPostIdForReshare] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [selectedReelForShare, setSelectedReelForShare] = useState<any | null>(null);

  const isAnyModalOpen = Boolean(
    isCreateChoiceOpen ||
    isCameraModalOpen ||
    isUnifiedModalOpen ||
    activeCommentReel ||
    activeRepostReel ||
    activeOptionsReel ||
    reshareModalOpen ||
    shareModalOpen ||
    isQuickBoostOpen
  );

  useEffect(() => {
    if (isAnyModalOpen) {
      setGlobalActiveVideo(null);
    }
  }, [isAnyModalOpen]);

  useEffect(() => {
    // When the user approaches the end of the loaded reels (5 or fewer remaining), prefetch next batch
    const remaining = reels.length - activeIndex;
    if (reels.length > 0 && remaining <= 5) {
      loadMoreReels();
    }
  }, [activeIndex, reels.length, loadMoreReels]);

  // Automatic backfill if initial batch has fewer than 5 reels
  useEffect(() => {
    if (reels.length < 5) {
      loadMoreReels();
    }
  }, [reels.length, loadMoreReels]);

  /* ── Desktop arrow navigation ── */
  const scrollToReel = useCallback((containerRef: React.RefObject<HTMLDivElement | null>, idx: number) => {
    const container = containerRef.current;
    if (!container) return;
    const safeIdx = Math.max(0, Math.min(idx, itemsToRender.length - 1));
    const targetTop = safeIdx * container.clientHeight;
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [itemsToRender.length]);

  // Desktop keyboard navigation (ArrowUp, ArrowDown, PageUp, PageDown)
  useEffect(() => {
    if (!mounted || !isDesktop) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (isAnyModalOpen) return;

      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        if (desktopActiveIndex < itemsToRender.length - 1) {
          scrollToReel(desktopScrollRef, desktopActiveIndex + 1);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        if (desktopActiveIndex > 0) {
          scrollToReel(desktopScrollRef, desktopActiveIndex - 1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mounted, isDesktop, desktopActiveIndex, itemsToRender.length, isAnyModalOpen, scrollToReel]);

  const scrolledTargetVideoRef = useRef<string | null>(null);

  useEffect(() => {
    if (!mounted || itemsToRender.length === 0) return;
    const targetVideoId = searchParams?.get('videoId');
    if (!targetVideoId || scrolledTargetVideoRef.current === targetVideoId) return;

    const idx = itemsToRender.findIndex(item => item.type === 'reel' && item.data.id === targetVideoId);
    if (idx === -1) return;

    // Server already prepends targetVideoId at index 0; never hijack user scroll on subsequent renders
    if (idx === 0) {
      scrolledTargetVideoRef.current = targetVideoId;
      return;
    }

    const timer = setTimeout(() => {
      scrolledTargetVideoRef.current = targetVideoId;
      if (isDesktop) {
        scrollToReel(desktopScrollRef, idx);
      } else {
        scrollToReel(mobileScrollRef, idx);
      }
      // NOTE: Do NOT call openCommentsModal here.
      // Comments should only open when the user explicitly taps the comment button.
    }, 150);

    return () => clearTimeout(timer);
  }, [mounted, searchParams, itemsToRender, isDesktop, scrollToReel]);

  const [retriedUrls, setRetriedUrls] = useState<Record<string, number>>({});

  const handlePlaybackFailed = useCallback(async (index: number, errDetail: string) => {
    const item = itemsToRender[index];
    if (!item) return;

    const currentActiveIndex = isDesktop ? desktopActiveIndex : mobileActiveIndex;
    if (index !== currentActiveIndex) return; // Only act if it is the currently visible reel

    const reelId = item.type === 'reel' ? item.data?.id : (item.data?.id || item.id);
    if (reelId) {
      failedReelsSessionSet.current.add(reelId);
      // Immediately notify backend to validate & exclude from all feeds
      fetch('/api/video/report-failure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reelId, errorDetail: errDetail }),
      }).catch(() => {});
    }

    // Cancel active view timer immediately — failed videos never count as views
    if (viewTimerRef.current) {
      clearTimeout(viewTimerRef.current);
      viewTimerRef.current = null;
    }

    consecutiveFailuresRef.current++;
    console.warn(`[ReelsStream Auto-Recovery] Playback error at index ${index} (${reelId}): ${errDetail}. Consecutive failures: ${consecutiveFailuresRef.current}`);

    // If it's a simulated reel and we haven't reached max retries, try to fetch a fresh URL from Pexels API
    if (item.type === 'reel' && item.data.isSimulation && reelId) {
      const retryCount = retriedUrls[reelId] || 0;

      if (retryCount < 2) {
        setRetriedUrls(prev => ({ ...prev, [reelId]: retryCount + 1 }));
        console.log(`[ReelsStream] Attempting to recover simulated reel ${reelId} (retry ${retryCount + 1}/2)...`);
        
        const category = item.data.category || 'nature';
        const freshUrl = await getFreshPexelsVideoUrl(category);

        if (freshUrl) {
          console.log(`[ReelsStream] Successfully retrieved fresh Pexels URL: ${freshUrl}`);
          setReels(prev => prev.map(r => r.id === reelId ? { ...r, video: freshUrl } : r));
          return;
        }
      }
    }

    // Safety guard: if 3 consecutive reels fail, pause auto-skip to prevent infinite skipping
    if (consecutiveFailuresRef.current >= 3) {
      console.warn(`[ReelsStream] 3 consecutive playback failures. Pausing auto-skip and showing recovery UI.`);
      setFeedRecoveryMode(true);
      return;
    }

    // Auto-advance smoothly to the next eligible reel (Phase 3)
    const targetIdx = index + 1;
    if (targetIdx < itemsToRender.length) {
      const activeScrollRef = isDesktop ? desktopScrollRef : mobileScrollRef;
      scrollToReel(activeScrollRef, targetIdx);
    } else {
      loadMoreReels();
    }
  }, [isDesktop, desktopActiveIndex, mobileActiveIndex, itemsToRender, retriedUrls, scrollToReel, loadMoreReels]);

  const handleNewPost = (post: any, postData?: any) => {
    if (post && post.mediaUrls) {
      const firstTolee = post.tolees?.[0]?.tolee;
      const authorId = post.author?.id || post.authorId || (session?.user as any)?.id;
      const authorUsername = post.author?.username || (session?.user as any)?.username || session?.user?.name || 'User';
      const authorAvatar = getValidAvatarUrl(post.author?.avatar || session?.user?.image);

      setReels((prev) => [{
        id: post.id,
        authorId: authorId,
        authorIsPrivate: post.author?.isPrivate || false,
        visibility: post.visibility || 'public',
        video: post.mediaUrls.split(',')[0],
        author: authorUsername,
        authorAvatar: authorAvatar,
        toleeName: firstTolee?.name || postData?.toleeName || null,
        toleeSlug: firstTolee?.slug || postData?.toleeSlug || null,
        toleeId: firstTolee?.id || null,
        role: firstTolee?.ownerId === authorId ? 'Admin' : 'Member',
        caption: post.caption || '',
        likes: 0,
        comments: 0,
        views: 0,
        shares: '0',
        reposts: 0,
        audio: post.audio || 'Original Audio',
        isVerified: post.author?.isVerified || false,
        likedByMe: false,
        savedByMe: false,
        repostedByMe: false,
        resharedByUser: null,
        isFollowing: false,
        followStatus: null
      }, ...prev]);

      if (authorId) {
        setFollowStates((prev) => ({
          ...prev,
          [authorId]: 'approved'
        }));
      }
    }
  };

  const handleLike = async (id: string, index: number) => {
    setReels((prev) => {
      const next = [...prev];
      const r = { ...next[index] };
      const wasLiked = r.likedByMe;
      let count = parseInt(String(r.likes).replace(/k/i, '000').replace(/m/i, '000000')) || 0;
      r.likedByMe = !wasLiked;
      r.likes = wasLiked ? Math.max(0, count - 1) : count + 1;
      next[index] = r;
      return next;
    });
    const result = await toggleLike(id.toString());
    if (!result.success) {
      // Revert
      setReels((prev) => {
        const next = [...prev];
        const r = { ...next[index] };
        r.likedByMe = !r.likedByMe;
        next[index] = r;
        return next;
      });
    }
  };

  const openCommentsModal = async (id: string) => {
    setActiveCommentReel(id);
    setIsModalLoading(true);
    const res = await getComments(id);
    if (res.success) setModalComments(res.comments ?? []);
    setIsModalLoading(false);
  };

  const openRepostsModal = async (postId: string) => {
    setActiveRepostReel(postId);
    setIsRepostModalLoading(true);
    const res = await getReposts(postId);
    if (res.success) setModalReposts(res.reposts ?? []);
    setIsRepostModalLoading(false);
  };

  const handleCommentSubmit = async (e?: React.FormEvent, parentId?: string) => {
    if (e) e.preventDefault();
    if (!commentText.trim() || !activeCommentReel) return;
    const text = commentText;
    setCommentText('');
    const index = reels.findIndex((r) => r.id === activeCommentReel);
    if (index !== -1) {
      setReels((prev) => {
        const next = [...prev];
        const r = { ...next[index] };
        r.comments = (parseInt(String(r.comments).replace(/k/i, '000')) || 0) + 1;
        next[index] = r;
        return next;
      });
    }
    const tempId = 'temp-' + Date.now();
    setModalComments((prev) => [{
      id: tempId,
      content: text,
      parentId: parentId || null,
      author: { name: session?.user?.name || 'You', username: (session?.user as any)?.username || 'me', avatar: session?.user?.image },
      createdAt: new Date().toISOString(),
    }, ...prev]);
    const result = await addComment(activeCommentReel, text, parentId);
    if (!result.success) {
      if (index !== -1) {
        setReels((prev) => {
          const next = [...prev];
          const r = { ...next[index] };
          r.comments = Math.max(0, (parseInt(String(r.comments).replace(/k/i, '000')) || 1) - 1);
          next[index] = r;
          return next;
        });
      }
      setModalComments((prev) => prev.filter((c) => c.id !== tempId));
    } else {
      setModalComments((prev) => prev.map((c) => (c.id === tempId ? result.comment : c)));
    }
  };

  const handleSave = async (id: string, index: number) => {
    setReels((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], savedByMe: !next[index].savedByMe };
      return next;
    });
    const result = await toggleSavePost(id.toString());
    if (!result.success) {
      setReels((prev) => {
        const next = [...prev];
        next[index] = { ...next[index], savedByMe: !next[index].savedByMe };
        return next;
      });
    }
  };

  const handleRepost = async (id: string, index: number) => {
    setReels((prev) => {
      const next = [...prev];
      const r = { ...next[index] };
      const wasReposted = r.repostedByMe;
      const count = parseInt(String(r.reposts || '0')) || 0;
      r.repostedByMe = !wasReposted;
      r.reposts = wasReposted ? Math.max(0, count - 1) : count + 1;
      next[index] = r;
      return next;
    });
    const result = await toggleRepost(id.toString());
    if (!result.success) {
      setReels((prev) => {
        const next = [...prev];
        const r = { ...next[index] };
        r.repostedByMe = !r.repostedByMe;
        next[index] = r;
        return next;
      });
    }
  };

  const handleShare = (reel: any) => {
    setSelectedReelForShare(reel);
    setShareModalOpen(true);
  };

  const handleBoost = (reelId: string) => {
    setQuickBoostType('reel');
    setQuickBoostTargetId(reelId);
    setIsQuickBoostOpen(true);
  };

  /* ── Shared action prop builder ── */
  const makeActions = (reel: any, index: number) => ({
    onLike: () => handleLike(reel.id, index),
    onComment: () => openCommentsModal(reel.id),
    onReshare: () => { setSelectedPostIdForReshare(reel.id); setReshareModalOpen(true); },
    onRepostsModal: () => { if ((reel.reposts || 0) > 0) openRepostsModal(reel.id); },
    onShare: () => handleShare(reel),
    onSave: () => handleSave(reel.id, index),
    onOptions: () => setActiveOptionsReel(reel),
    onBoost: () => handleBoost(reel.id),
  });

  /* ══════════════════════════════════════════════════════════════════ */
  return (
    <>
      {/* ────────────────────────────────────────────────────────────────
          MOBILE: full-screen fixed immersive (hidden on lg+)
         ──────────────────────────────────────────────────────────────── */}
      {(!mounted || !isDesktop) && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black text-white overflow-hidden flex justify-center">

        {/* Mobile top bar: authentic Instagram-style floating header */}
        <div className="absolute top-0 left-0 right-0 z-50 flex items-center justify-between px-4 pt-3 pb-6 pointer-events-auto bg-gradient-to-b from-black/80 via-black/30 to-transparent">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (window.history.length > 1) {
                  router.back();
                } else {
                  router.push('/feed');
                }
              }}
              className="flex items-center justify-center w-8 h-8 rounded-full bg-black/30 hover:bg-black/50 text-white backdrop-blur-md border border-white/10 active:scale-95 transition-all"
              aria-label="Back"
            >
              <ChevronLeft className="w-5 h-5 text-white" strokeWidth={2.5} />
            </button>
            <div className="flex items-center gap-3">
              <button 
                onClick={handleReelsUploadClick}
                className="flex items-center gap-1.5 text-white drop-shadow-md font-bold text-lg active:scale-95 transition-transform focus:outline-none"
              >
                <span>Reels</span>
                <ChevronDown className="w-4 h-4 stroke-[3] text-white" />
              </button>
              <span className="text-sm font-semibold text-white/70 tracking-wide drop-shadow-sm select-none">
                Friends
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => handleSetIsMuted((m) => !m)}
              className="flex items-center justify-center w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white backdrop-blur-md border border-white/20 active:scale-95 transition-all"
              aria-label="Toggle sound"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-white" /> : <Volume2 className="w-4 h-4 text-white" />}
            </button>
            <button
              id="reels-upload-mobile"
              onClick={handleReelsUploadClick}
              className="flex items-center justify-center w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white backdrop-blur-md border border-white/20 active:scale-95 transition-all cursor-pointer"
              aria-label="Create Reel"
            >
              <Camera className="w-4.5 h-4.5 text-white" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {itemsToRender.length === 0 ? (
          <EmptyState onUpload={handleReelsUploadClick} />
        ) : (
          /* Mobile scroll container */
          <div
            ref={mobileScrollRef}
            className="w-full sm:max-w-[450px] h-[100dvh] overflow-y-auto overscroll-y-contain snap-y snap-mandatory hide-scrollbar"
            style={{ WebkitOverflowScrolling: 'touch', scrollBehavior: 'auto' }}
          >
            {itemsToRender.map((item, index) => {
              // High performance sliding window virtualization:
              // Render active, previous, and rolling 5 upcoming slides (Phase 4).
              // Faraway slides maintain exact snap height via lightweight placeholder.
              const isWithinWindow = index >= mobileActiveIndex - 1 && index <= mobileActiveIndex + 5;
              if (!isWithinWindow) {
                return (
                  <div
                    key={`placeholder-${item.type}-${item.data?.id || index}`}
                    data-index={index}
                    className="reel-container w-full h-[100dvh] snap-start snap-always relative flex items-center justify-center overflow-hidden bg-black"
                    style={{ scrollSnapStop: 'always', scrollSnapAlign: 'start' }}
                  >
                    {item.data?.video && getPosterUrl(item.data.video) ? (
                      <img
                        src={getPosterUrl(item.data.video)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover pointer-events-none"
                      />
                    ) : null}
                  </div>
                );
              }

              if (item.type === 'ad') {
                // Find preceding reel details to attribute revenue correctly
                let precedingReelId: string | undefined = undefined;
                let precedingToleeId: string | undefined = undefined;
                for (let i = index - 1; i >= 0; i--) {
                  if (itemsToRender[i].type === 'reel') {
                    precedingReelId = itemsToRender[i].data.id;
                    precedingToleeId = itemsToRender[i].data.toleeId;
                    break;
                  }
                }

                const preloadParams = getPreloadParams(index);
                return (
                  <AdReelSlide
                    key={`ad-${item.data.id}-${index}`}
                    ad={item.data}
                    index={index}
                    isActive={!isAnyModalOpen && !isDesktop && index === mobileActiveIndex}
                    desktop={false}
                    onAdClick={handleAdClick}
                    contentId={precedingReelId}
                    toleeId={precedingToleeId}
                    onPlaybackFailed={handlePlaybackFailed}
                    shouldLoad={preloadParams.shouldLoad}
                    preload={preloadParams.preload}
                  />
                );
              }
              const reel = item.data;
              const originalIndex = reels.findIndex(r => r.id === reel.id);
              const preloadParams = getPreloadParams(index);
              return (
                <ReelSlide
                  key={`reel-${reel.id}-${index}`}
                  reel={reel}
                  index={index}
                  isActive={!isAnyModalOpen && !isDesktop && index === mobileActiveIndex}
                  isMuted={isMuted}
                  session={session}
                  desktop={false}
                  onMuteToggle={() => handleSetIsMuted((m) => !m)}
                  followStatus={followStates[reel.authorId]}
                  onFollow={() => handleFollowAuthor(reel.authorId, reel.author, reel.id)}
                  onPlaybackFailed={handlePlaybackFailed}
                  onPlaybackSuccess={handlePlaybackSuccess}
                  shouldLoad={preloadParams.shouldLoad}
                  preload={preloadParams.preload}
                  {...makeActions(reel, originalIndex)}
                />
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* ────────────────────────────────────────────────────────────────
          DESKTOP: inline layout — sidebar stays visible (hidden on < lg)
         ──────────────────────────────────────────────────────────────── */}
      {mounted && isDesktop && (
        <div className="hidden lg:flex flex-col h-[100dvh] bg-black overflow-hidden relative">

        {/* Desktop top bar */}
        <div className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between px-6 py-4 bg-gradient-to-b from-black/80 to-transparent pointer-events-none">
          <div className="flex items-center gap-3 pointer-events-auto">
            <button
              onClick={() => router.back()}
              className="flex items-center justify-center w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-sm border border-white/20 text-white transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5 text-white" strokeWidth={2.5} />
            </button>
            <h1 className="text-2xl font-black text-white tracking-tight select-none">Reels</h1>
          </div>
          <div className="flex items-center gap-3 pointer-events-auto">
            {session?.user && (
              <button
                id="reels-upload-desktop"
                onClick={handleReelsUploadClick}
                className="flex items-center gap-2 px-4 py-2 rounded-full bg-white text-black hover:bg-gray-100 font-bold text-sm transition-all shadow-lg hover:scale-105 active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                Create Reel
              </button>
            )}
            <button
              onClick={() => handleSetIsMuted((m) => !m)}
              className="flex items-center justify-center w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-sm border border-white/20 text-white transition-all"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {itemsToRender.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <EmptyState onUpload={handleReelsUploadClick} />
          </div>
        ) : (
          <div
            className="flex items-center justify-center h-full gap-6 px-4"
            onWheel={(e) => {
              const container = desktopScrollRef.current;
              if (!container || isAnyModalOpen) return;
              if (!container.contains(e.target as Node)) {
                container.scrollTop += e.deltaY;
              }
            }}
          >

            {/* Prev / Next arrows */}
            <div className="flex flex-col gap-3 shrink-0">
              <button
                onClick={() => scrollToReel(desktopScrollRef, desktopActiveIndex - 1)}
                disabled={desktopActiveIndex === 0}
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 flex items-center justify-center text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed hover:scale-105"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                onClick={() => scrollToReel(desktopScrollRef, desktopActiveIndex + 1)}
                disabled={desktopActiveIndex >= itemsToRender.length - 1}
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 flex items-center justify-center text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed hover:scale-105"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>

            {/* 9:16 Centered reel player */}
            <div
              ref={desktopScrollRef}
              className="relative flex-shrink-0 overflow-y-auto overscroll-y-contain snap-y snap-mandatory hide-scrollbar rounded-2xl shadow-2xl shadow-black/60"
              style={{ width: 'min(420px, 42vw)', height: 'min(820px, calc(100dvh - 36px))', scrollBehavior: 'auto' }}
            >
              {itemsToRender.map((item, index) => {
                const isWithinWindow = index >= desktopActiveIndex - 1 && index <= desktopActiveIndex + 5;
                if (!isWithinWindow) {
                  return (
                    <div
                      key={`placeholder-desktop-${item.type}-${item.data?.id || index}`}
                      data-index={index}
                      className="reel-container w-full h-full snap-start snap-always relative flex items-center justify-center overflow-hidden bg-black"
                      style={{ scrollSnapStop: 'always', scrollSnapAlign: 'start' }}
                    >
                      {item.data?.video && getPosterUrl(item.data.video) ? (
                        <img
                          src={getPosterUrl(item.data.video)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      ) : null}
                    </div>
                  );
                }

                if (item.type === 'ad') {
                  // Find preceding reel details to attribute revenue correctly
                  let precedingReelId: string | undefined = undefined;
                  let precedingToleeId: string | undefined = undefined;
                  for (let i = index - 1; i >= 0; i--) {
                    if (itemsToRender[i].type === 'reel') {
                      precedingReelId = itemsToRender[i].data.id;
                      precedingToleeId = itemsToRender[i].data.toleeId;
                      break;
                    }
                  }

                const preloadParams = getPreloadParams(index);
                return (
                  <AdReelSlide
                    key={`ad-${item.data.id}-${index}`}
                    ad={item.data}
                    index={index}
                    isActive={!isAnyModalOpen && isDesktop && index === desktopActiveIndex}
                    desktop={true}
                    onAdClick={handleAdClick}
                    contentId={precedingReelId}
                    toleeId={precedingToleeId}
                    onPlaybackFailed={handlePlaybackFailed}
                    shouldLoad={preloadParams.shouldLoad}
                    preload={preloadParams.preload}
                  />
                );
              }
              const reel = item.data;
              const originalIndex = reels.findIndex(r => r.id === reel.id);
              const preloadParams = getPreloadParams(index);
              return (
                <ReelSlide
                  key={`reel-${reel.id}-${index}`}
                  reel={reel}
                  index={index}
                  isActive={!isAnyModalOpen && isDesktop && index === desktopActiveIndex}
                  isMuted={isMuted}
                  session={session}
                  desktop={true}
                  onMuteToggle={() => handleSetIsMuted((m) => !m)}
                  followStatus={followStates[reel.authorId]}
                  onFollow={() => handleFollowAuthor(reel.authorId, reel.author, reel.id)}
                  onPlaybackFailed={handlePlaybackFailed}
                  onPlaybackSuccess={handlePlaybackSuccess}
                  shouldLoad={preloadParams.shouldLoad}
                  preload={preloadParams.preload}
                  {...makeActions(reel, originalIndex)}
                />
              );
            })}
            </div>

            {/* Desktop right-side action bar */}
            {itemsToRender[desktopActiveIndex] && itemsToRender[desktopActiveIndex].type === 'reel' && (
              <DesktopActionBar
                reel={itemsToRender[desktopActiveIndex].data}
                {...makeActions(
                  itemsToRender[desktopActiveIndex].data,
                  reels.findIndex(r => r.id === itemsToRender[desktopActiveIndex].data.id)
                )}
              />
            )}

            {/* Desktop Side Panel for Comments & Description */}
            {isDesktop && activeCommentReel && reels.find(r => r.id === activeCommentReel) && (
              <ReelsSidePanel
                reel={reels.find(r => r.id === activeCommentReel)}
                onClose={() => { setActiveCommentReel(null); setModalComments([]); }}
                comments={modalComments}
                isLoading={isModalLoading}
                commentText={commentText}
                setCommentText={setCommentText}
                onSubmit={handleCommentSubmit}
                session={session}
                followStatus={followStates[reels.find(r => r.id === activeCommentReel)?.authorId]}
                onFollow={() => {
                  const authorId = reels.find(r => r.id === activeCommentReel)?.authorId;
                  const authorName = reels.find(r => r.id === activeCommentReel)?.author;
                  if (authorId) handleFollowAuthor(authorId, authorName, activeCommentReel);
                }}
              />
            )}
          </div>
        )}
      </div>
      )}

      {/* ══════════════ SHARED MODALS ══════════════ */}
      <CommentsModal
        open={!!activeCommentReel && !isDesktop}
        onClose={() => { setActiveCommentReel(null); setModalComments([]); }}
        comments={modalComments}
        isLoading={isModalLoading}
        commentText={commentText}
        setCommentText={setCommentText}
        onSubmit={handleCommentSubmit}
        session={session}
        reel={reels.find(r => r.id === activeCommentReel)}
        followStatus={activeCommentReel ? followStates[reels.find(r => r.id === activeCommentReel)?.authorId] : null}
        onFollow={() => {
          const authorId = reels.find(r => r.id === activeCommentReel)?.authorId;
          const authorName = reels.find(r => r.id === activeCommentReel)?.author;
          if (authorId) handleFollowAuthor(authorId, authorName, activeCommentReel || undefined);
        }}
      />

      <OptionsModal
        open={!!activeOptionsReel}
        onClose={() => setActiveOptionsReel(null)}
        reel={activeOptionsReel}
        session={session}
        setReels={setReels}
        hiddenReelIds={hiddenReelIds}
        setHiddenReelIds={setHiddenReelIds}
        isMuted={isMuted}
        setIsMuted={handleSetIsMuted}
        handleShare={handleShare}
      />

      {/* Reposts list modal */}
      <Dialog open={!!activeRepostReel} onOpenChange={(o) => { if (!o) { setActiveRepostReel(null); setModalReposts([]); } }}>
        <DialogContent className="sm:max-w-[420px] bg-[#262626] border-gray-800 text-white p-0 gap-0 overflow-hidden shadow-2xl rounded-3xl">
          <DialogHeader className="p-4 border-b border-gray-800/50 bg-[#1e1e1e]/50">
            <DialogTitle className="text-center font-bold text-lg flex items-center justify-center gap-2">
              <Repeat className="w-5 h-5 text-green-400" /> People who re-shared
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto p-4 space-y-5">
            {isRepostModalLoading ? (
              <div className="space-y-4 py-2">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Skeleton className="w-11 h-11 rounded-full bg-zinc-800" />
                      <div className="space-y-2">
                        <Skeleton className="h-4 w-28 rounded bg-zinc-800" />
                        <Skeleton className="h-3 w-16 rounded bg-zinc-800" />
                      </div>
                    </div>
                    <Skeleton className="h-8 w-24 rounded-full bg-zinc-800" />
                  </div>
                ))}
              </div>
            ) : modalReposts.length > 0 ? (
              modalReposts.map((user: any, idx: number) => (
                <div key={idx} className="flex items-center justify-between group">
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <Avatar className="w-11 h-11 border border-gray-700"><AvatarImage src={getValidAvatarUrl(user.avatar)} /><AvatarFallback>{user.name?.[0] || 'U'}</AvatarFallback></Avatar>
                      <div className="absolute -bottom-1 -right-1 bg-[#1a1a1a] rounded-full p-[2px]"><div className="bg-green-500 rounded-full p-0.5"><Repeat className="w-2.5 h-2.5 text-white stroke-[2.5]" /></div></div>
                    </div>
                    <div className="flex flex-col">
                      <span className="font-bold text-[15px] text-white">{user.name || user.username}</span>
                      {user.username && <span className="text-xs text-gray-400">@{user.username}</span>}
                      <span className="text-[10px] text-gray-500">{user.repostedAt ? new Date(user.repostedAt).toLocaleDateString() : 'ReShared'}</span>
                    </div>
                  </div>
                  {user.username ? (
                    <Link href={`/u/${user.username}`} onClick={() => setActiveRepostReel(null)}>
                      <Button variant="outline" size="sm" className="h-8 rounded-full border-white/20 hover:bg-white/10 hover:text-white font-bold text-xs px-4 bg-transparent text-gray-300">View Profile</Button>
                    </Link>
                  ) : (
                    <Button variant="outline" size="sm" disabled className="h-8 rounded-full border-gray-800 text-gray-600 font-bold text-xs px-4 bg-transparent">Anonymous</Button>
                  )}
                </div>
              ))
            ) : (
              <div className="text-center py-16 flex flex-col items-center gap-4">
                <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center"><Repeat className="w-8 h-8 text-gray-600" /></div>
                <p className="font-bold text-gray-400">No reshares yet</p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ReShareModal
        isOpen={reshareModalOpen}
        onClose={() => setReshareModalOpen(false)}
        postId={selectedPostIdForReshare || ''}
        onSuccess={(id: string) => {
          setReels((curr) => curr.map((r) => r.id === id ? { ...r, reposts: (r.reposts || 0) + 1, repostedByMe: true } : r));
        }}
      />

      {selectedReelForShare && (
        <ShareModal
          isOpen={shareModalOpen}
          onClose={() => { setShareModalOpen(false); setSelectedReelForShare(null); }}
          postId={selectedReelForShare.id}
          shareUrl={getContentPermanentUrl({ id: selectedReelForShare.id, postType: 'reel' })}
          previewText={selectedReelForShare.caption || 'Check out this reel on Tolee!'}
          postMediaUrl={selectedReelForShare.video}
          postMediaType="video"
          postAuthor={selectedReelForShare.author}
          postAuthorAvatar={selectedReelForShare.authorAvatar}
          postCaption={selectedReelForShare.caption}
          onShareSuccess={(count: number) => {
            setReels((curr) => curr.map((r) => r.id === selectedReelForShare.id ? { ...r, shares: count.toString() } : r));
          }}
        />
      )}

      {/* Hidden File Input for Native Gallery Media Picker (Photos & Videos) */}
      <input
        ref={reelsFileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={handleReelsFileSelect}
      />

      {/* Instagram-Style "Create Reel" Choice Sheet */}
      {isCreateChoiceOpen && (
        <div
          className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setIsCreateChoiceOpen(false)}
        >
          <div
            className="w-full sm:max-w-sm bg-zinc-900 border border-zinc-800 rounded-t-2xl sm:rounded-2xl p-5 text-white shadow-2xl animate-in slide-in-from-bottom-5 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sheet Handle */}
            <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-4" />

            <h3 className="text-center font-bold text-base text-zinc-100 mb-4">Create Reel</h3>

            <div className="space-y-3">
              {/* Option A: Camera */}
              <button
                type="button"
                onClick={() => {
                  setIsCreateChoiceOpen(false);
                  setIsCameraModalOpen(true);
                }}
                className="w-full flex items-center gap-4 p-3.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 active:scale-[0.98] transition-all text-left border border-zinc-700/50"
              >
                <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-rose-500 to-amber-500 flex items-center justify-center flex-shrink-0 shadow-md">
                  <Camera className="w-5 h-5 text-white" />
                </div>
                <div className="flex-1">
                  <div className="font-semibold text-sm text-zinc-100">Camera</div>
                  <div className="text-xs text-zinc-400">Record a new video or snap photo</div>
                </div>
              </button>

              {/* Option B: Photos & Videos (Native Device Gallery) */}
              <button
                type="button"
                onClick={() => {
                  setIsCreateChoiceOpen(false);
                  triggerGalleryPicker();
                }}
                className="w-full flex items-center gap-4 p-3.5 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 active:scale-[0.98] transition-all text-left border border-zinc-700/50"
              >
                <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-teal-500 to-emerald-500 flex items-center justify-center flex-shrink-0 shadow-md">
                  <ImageIcon className="w-5 h-5 text-white" />
                </div>
                <div className="flex-1">
                  <div className="font-semibold text-sm text-zinc-100">Photos & Videos</div>
                  <div className="text-xs text-zinc-400">Choose from phone media gallery</div>
                </div>
              </button>
            </div>

            {/* Cancel */}
            <button
              type="button"
              onClick={() => setIsCreateChoiceOpen(false)}
              className="w-full mt-4 py-3 rounded-xl bg-zinc-800/50 hover:bg-zinc-800 text-zinc-300 font-medium text-sm transition-all active:scale-[0.98]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Instagram-Style Live Camera Modal on Mobile */}
      {isCameraModalOpen && (
        <InstagramReelsCameraModal
          isOpen={isCameraModalOpen}
          onClose={() => setIsCameraModalOpen(false)}
          onMediaCaptured={handleCameraMediaCaptured}
          onOpenGallery={triggerGalleryPicker}
        />
      )}

      {/* Instagram-Style Reels Post Composer Modal */}
      {isUnifiedModalOpen && (
        <UnifiedCreatePostModal
          isOpen={isUnifiedModalOpen}
          onClose={() => {
            setIsUnifiedModalOpen(false);
            setReelsPreloadedMedia([]);
          }}
          onPost={handleNewPost}
          initialMode="reel"
          initialMedia={reelsPreloadedMedia}
          initialStep={2}
        />
      )}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   ReelSlide — memoized so it only re-renders when its own props change.
   This is critical: prevents ALL slides from re-rendering when only
   activeReelIndex changes, which was causing play/pause race conditions.
   ═══════════════════════════════════════════════════════════════════════ */
const ReelSlide = memo(function ReelSlide({
  reel, index, isActive, isMuted, session, desktop,
  onMuteToggle, onLike, onComment, onReshare,
  onRepostsModal, onShare, onSave, onOptions, onBoost,
  followStatus, onFollow,
  onPlaybackFailed,
  onPlaybackSuccess,
  shouldLoad,
  preload = 'auto',
}: {
  reel: any; index: number; isActive: boolean; isMuted: boolean;
  session: any; desktop: boolean;
  onMuteToggle: () => void; onLike: () => void; onComment: () => void;
  onReshare: () => void; onRepostsModal: () => void; onShare: () => void;
  onSave: () => void; onOptions: () => void; onBoost: () => void;
  followStatus?: 'approved' | 'pending' | null;
  onFollow?: () => void;
  onPlaybackFailed?: (index: number, errDetail: string) => void;
  onPlaybackSuccess?: (reelId: string) => void;
  shouldLoad: boolean;
  preload?: 'auto' | 'metadata' | 'none';
}) {
  const [isReady, setIsReady] = useState(false);
  const [isError, setIsError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const readinessTimerRef = useRef<NodeJS.Timeout | null>(null);

  const clearReadinessTimer = useCallback(() => {
    if (readinessTimerRef.current) {
      clearTimeout(readinessTimerRef.current);
      readinessTimerRef.current = null;
    }
  }, []);

  const handleReady = useCallback(() => {
    clearReadinessTimer();
    setIsReady(true);
    setIsError(false);
    if (isActive && onPlaybackSuccess) {
      onPlaybackSuccess(reel.id);
    }
  }, [clearReadinessTimer, isActive, onPlaybackSuccess, reel.id]);

  const handleVideoError = useCallback((e: any) => {
    clearReadinessTimer();
    setIsError(true);
    console.error(`[Reel Play Error] Index: ${index}, ID: ${reel.id}, URL: ${reel.video}, Error:`, e);
    if (onPlaybackFailed && isActive) {
      onPlaybackFailed(index, `Video playback failed for URL: ${reel.video}`);
    }
  }, [clearReadinessTimer, index, reel.id, reel.video, onPlaybackFailed, isActive]);

  useEffect(() => {
    if (reel.isUnavailable) return;
    if (isActive) {
      setIsError(false);
      setRetryKey(0);

      // Controlled playback-readiness timeout (Phase 2B & 3)
      clearReadinessTimer();
      readinessTimerRef.current = setTimeout(() => {
        if (!isReady) {
          console.warn(`[ReelsStream] Playback readiness timeout at index ${index} (${reel.id})`);
          handleVideoError(new Error('Playback readiness timeout'));
        }
      }, 7500);
    } else {
      clearReadinessTimer();
    }
    return () => clearReadinessTimer();
  }, [isActive, clearReadinessTimer, handleVideoError, index, isReady, reel.id, reel.isUnavailable]);

  if (reel.isUnavailable) {
    return (
      <div
        data-index={index}
        className="reel-container w-full h-full snap-start snap-always relative flex flex-col items-center justify-center overflow-hidden bg-black text-center p-6 select-none"
        style={{ scrollSnapStop: 'always' }}
      >
        <div className="max-w-xs bg-zinc-900/60 backdrop-blur-md p-6 rounded-2xl border border-zinc-800 text-white shadow-xl">
          <AlertCircle className="w-12 h-12 mx-auto text-zinc-500 mb-4" />
          <h3 className="text-sm font-black mb-2">Video Unavailable</h3>
          <p className="text-xs text-zinc-400 leading-relaxed font-semibold">
            This video is no longer available. It may have been deleted, set to private, or expired.
          </p>
        </div>
      </div>
    );
  }

  const isOwner = session?.user && (
    (session.user as any).id === reel.authorId || 
    (session.user as any).username === reel.author || 
    session.user.name === reel.author
  );

  const youtubeId = extractYouTubeVideoId(reel.video) || 
                    extractYouTubeVideoId(reel.youtubeId) || 
                    extractYouTubeVideoId(reel.sourceUrl) || 
                    extractYouTubeVideoId(reel.mediaUrls);
  const isYouTube = Boolean(youtubeId);
  const isImageReel = reel.mediaTypes === 'image' || (!isVideoUrl(reel.video) && /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif|svg)(\?.*)?$/i.test(reel.video || ''));

  return (
    <div
      data-index={index}
      className={`reel-container w-full ${desktop ? 'h-full' : 'h-[100dvh]'} snap-start snap-always relative flex items-center justify-center overflow-hidden bg-black`}
      style={{ scrollSnapStop: 'always', scrollSnapAlign: 'start' }}
    >
      {/* ── Video Playback: YouTube Player vs Image Reel vs Native Tolee Video ── */}
      {isYouTube && youtubeId ? (
        <YouTubeReelPlayer
          videoId={youtubeId}
          title={reel.caption || 'YouTube Video'}
          isActive={isActive}
          isMuted={isMuted}
          desktop={desktop}
          posterUrl={reel.poster || getPosterUrl(reel.video)}
        />
      ) : isImageReel ? (
        <img
          src={reel.video}
          alt={reel.caption || 'Reel'}
          className="w-full h-full object-cover"
        />
      ) : (
        <>
          <HLSVideo
            key={`hls-${reel.id || reel.video}-${retryKey}`}
            src={reel.video}
            className="w-full h-full object-cover"
            poster={reel.poster || getPosterUrl(reel.video)}
            isActive={isActive}
            shouldLoad={shouldLoad}
            preload={preload}
            contentId={reel.id}
            contentType="reel"
            trafficSource="reels"
            isVisible={isActive}
            loop
            muted={!isActive || isMuted}
            playsInline
            onCanPlay={handleReady}
            onPlaying={handleReady}
            onLoadedData={handleReady}
            onTimeUpdate={() => { if (!isReady) setIsReady(true); }}
            onError={handleVideoError}
            onLoadStart={() => {
              setIsError(false);
            }}
          />

          {/* ── Thumbnail Overlay (shown before first frame is ready) ── */}
          {!isReady && !isError && (reel.poster || getPosterUrl(reel.video)) && (
            <img
              src={reel.poster || getPosterUrl(reel.video)}
              alt="Thumbnail"
              loading="eager"
              className="absolute inset-0 w-full h-full object-cover z-0 filter blur-[1px] scale-102 pointer-events-none"
            />
          )}

          {/* ── Reel Loading Skeleton Shimmer ── */}
          {isActive && !isReady && !isError && (
            <div className="absolute inset-0 bg-zinc-950/20 backdrop-blur-xs flex flex-col justify-end p-6 pb-24 space-y-4 animate-pulse pointer-events-none z-10">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-white/20" />
                <div className="w-24 h-4 bg-white/20 rounded-md" />
              </div>
              <div className="w-2/3 h-4 bg-white/10 rounded-md" />
              <div className="w-1/2 h-3.5 bg-white/10 rounded-md" />
            </div>
          )}

          {/* ── Error Placeholder with Poster & Retry (Section 23) ── */}
          {isError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/80 text-center p-6 z-10 space-y-4">
              {getPosterUrl(reel.video) && (
                <img
                  src={getPosterUrl(reel.video)}
                  alt="Thumbnail"
                  className="absolute inset-0 w-full h-full object-cover z-0 opacity-40 filter blur-[2px]"
                />
              )}
              <div className="relative z-10 flex flex-col items-center space-y-3 bg-black/70 p-5 rounded-2xl border border-white/10 backdrop-blur-md">
                <div className="p-3 bg-red-500/20 rounded-full border border-red-500/30">
                  <AlertCircle className="w-8 h-8 text-red-400" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-sm text-zinc-200">Loading next Reel...</h4>
                  <p className="text-xs text-zinc-400 max-w-[200px]">Skipping unavailable video</p>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Gradient overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent pointer-events-none" />

      {/* Mobile volume button */}
      {!desktop && (
        <div className="absolute top-16 right-4 z-10">
          <button onClick={onMuteToggle} className="text-white bg-black/30 hover:bg-black/50 p-2 rounded-full backdrop-blur-md transition-colors">
            {isMuted ? <VolumeX className="w-6 h-6" /> : <Volume2 className="w-6 h-6" />}
          </button>
        </div>
      )}

      {/* Mobile right action bar */}
      {!desktop && (
        <div className="absolute right-3 bottom-[calc(2rem+env(safe-area-inset-bottom))] flex flex-col items-center gap-3.5 z-10 pointer-events-auto">
          <MobileActionBar reel={reel} session={session} onLike={onLike} onComment={onComment} onReshare={onReshare} onRepostsModal={onRepostsModal} onShare={onShare} onSave={onSave} onOptions={onOptions} onBoost={onBoost} />
        </div>
      )}

      {/* Bottom info */}
      <div className={`absolute z-10 pointer-events-auto flex flex-col gap-2 ${desktop ? 'bottom-4 left-3 right-3' : 'bottom-[calc(2rem+env(safe-area-inset-bottom))] left-4 right-16'}`}>
        <div className="flex items-center gap-2">
          <Link href={`/u/${reel.author}`}>
            <div className={`relative rounded-full ${reel.hasActiveStory ? 'p-[2px] bg-gradient-to-tr from-yellow-400 via-red-500 to-fuchsia-600' : ''}`}>
              <Avatar className="w-8 h-8 border-2 border-black cursor-pointer">
                <AvatarImage src={getValidAvatarUrl(reel.authorAvatar)} />
                <AvatarFallback>{reel.author?.[0]}</AvatarFallback>
              </Avatar>
            </div>
          </Link>
          <div className="flex flex-col">
            <div className="flex items-center gap-1 flex-wrap">
              <Link href={`/u/${reel.author}`}>
                <span className="font-semibold text-[14px] text-white cursor-pointer hover:underline drop-shadow">{reel.author}</span>
              </Link>
              {reel.isVerified && <ShieldCheck className="w-4 h-4 text-blue-400 fill-white" />}
              {!isOwner && onFollow && (
                <button 
                  onClick={(e) => { e.stopPropagation(); onFollow(); }}
                  className={`h-6 px-3 bg-transparent border rounded-lg font-semibold text-xs ml-1 transition-all duration-300 active:scale-95 ${
                    followStatus === 'approved' 
                      ? 'border-white/25 text-gray-300 hover:bg-white/10' 
                      : followStatus === 'pending'
                        ? 'border-amber-400 text-amber-400 hover:bg-amber-400/10'
                        : 'border-white text-white hover:bg-white/20'
                  }`}
                >
                  {followStatus === 'approved' ? 'Following' : followStatus === 'pending' ? 'Requested' : 'Follow'}
                </button>
              )}
            </div>
            {reel.toleeName && reel.toleeSlug && (
              <Link href={`/t/${reel.toleeSlug}`} className="text-[11px] text-gray-300 hover:text-white hover:underline mt-0.5 w-fit" onClick={(e) => e.stopPropagation()}>
                from <span className="font-semibold text-white">{reel.toleeName}</span>
              </Link>
            )}
          </div>
        </div>

        {/* Tolee Viral Control — User-Controlled Content Distribution */}
        <ViralControlButtons
          postId={reel.id}
          initialStats={{
            viral_count: reel.viralCount,
            get_it_down_count: reel.getItDownCount,
            total_vote_count: (reel.viralCount || 0) + (reel.getItDownCount || 0),
            viral_percentage: reel.viralPercentage,
            get_it_down_percentage: reel.getItDownPercentage,
            current_user_vote: reel.currentUserVote,
          }}
          variant="reel"
        />
        {(() => {
          if (!reel.caption) return null;
          const cleanCap = decodeHtmlEntities(reel.caption);
          const lines = cleanCap.split('\n');
          const maxLines = 2;
          const isLongCaption = lines.length > maxLines || cleanCap.length > 120;
          
          if (isLongCaption) {
            let displayCaption = lines.slice(0, maxLines).join('\n');
            if (displayCaption.length > 110) {
              displayCaption = displayCaption.substring(0, 110).trim();
            }
            return (
              <p className="text-[13px] text-white drop-shadow leading-snug whitespace-pre-wrap">
                {displayCaption}...
                <button
                  onClick={(e) => { e.stopPropagation(); onComment(); }}
                  className="font-extrabold text-white ml-1.5 opacity-90 hover:opacity-100 hover:underline focus:outline-none cursor-pointer"
                >
                  more
                </button>
              </p>
            );
          }
          return (
            <p className="text-[13px] text-white drop-shadow leading-snug whitespace-pre-wrap">{cleanCap}</p>
          );
        })()}
        <Link
          href={reel.songId ? `/songs/audio/${reel.songId}` : `/songs`}
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-1.5 text-[12px] text-white/90 drop-shadow hover:underline hover:text-[#2dd4bf] transition-colors cursor-pointer w-fit"
        >
          <Music className="w-3 h-3 text-[#2dd4bf] animate-pulse" />
          <span>{reel.audio}</span>
        </Link>
      </div>
    </div>
  );
});

/* ═══════════════════════════════════════════════════════════════════════
   AdReelSlide — renders active sponsored ads interleaved in Reels stream
   ═══════════════════════════════════════════════════════════════════════ */
const AdReelSlide = memo(function AdReelSlide({
  ad,
  index,
  isActive,
  desktop,
  onAdClick,
  contentId,
  toleeId,
  onPlaybackFailed,
  shouldLoad,
  preload = 'auto',
}: {
  ad: any;
  index: number;
  isActive: boolean;
  desktop: boolean;
  onAdClick: (e: React.MouseEvent, ad: any) => void;
  contentId?: string;
  toleeId?: string;
  onPlaybackFailed?: (index: number, errDetail: string) => void;
  shouldLoad: boolean;
  preload?: 'auto' | 'metadata' | 'none';
}) {
  const [isReady, setIsReady] = useState(false);
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    if (isActive) {
      setIsError(false);
    }
  }, [isActive]);

  const handleVideoError = (e: any) => {
    setIsError(true);
    console.error(`[Ad Reel Play Error] Index: ${index}, Ad ID: ${ad.id}, URL: ${displayMedia}, Error:`, e);
    if (onPlaybackFailed && isActive) {
      onPlaybackFailed(index, `Ad video playback failed for URL: ${displayMedia}`);
    }
  };

  const advertiserName = ad.adSet?.campaign?.user?.name || 'Tolee Sponsor';
  const advertiserAvatar = getValidAvatarUrl(ad.adSet?.campaign?.user?.avatar || ad.adSet?.campaign?.user?.image);
  const mediaList = parseMediaUrls(ad.mediaUrls);
  const displayMedia = mediaList[0] || ad.video || ad.imageUrl || ad.image || null;
  const isVideo = displayMedia ? isVideoUrl(displayMedia) : false;

  return (
    <div
      data-index={index}
      className={`reel-container w-full ${desktop ? 'h-full' : 'h-[100dvh]'} snap-start snap-always relative flex items-center justify-center overflow-hidden bg-[#0d0d0f]`}
      style={{ scrollSnapStop: 'always', scrollSnapAlign: 'start' }}
    >
      {/* ── Impression Tracker ── */}
      <AdTracker adId={ad.id} type="impression" contentId={contentId} toleeId={toleeId} placementType="normal_feed" />

      {/* ── Ad Media ── */}
      {displayMedia && (
        <AdTracker adId={ad.id} type="click" contentId={contentId} toleeId={toleeId} placementType="normal_feed" className="w-full h-full cursor-pointer absolute inset-0 z-0">
          <div onClick={(e) => onAdClick(e, ad)} className="w-full h-full block">
            {isVideo ? (
              <>
                <HLSVideo
                  src={displayMedia}
                  className="w-full h-full object-cover"
                  poster={getPosterUrl(displayMedia)}
                  isActive={isActive}
                  shouldLoad={shouldLoad}
                  preload={preload}
                  loop
                  muted
                  playsInline
                  onCanPlay={() => setIsReady(true)}
                  onPlaying={() => setIsReady(true)}
                  onLoadedData={() => setIsReady(true)}
                  onTimeUpdate={() => { if (!isReady) setIsReady(true); }}
                  onError={handleVideoError}
                  onLoadStart={() => {
                    setIsError(false);
                  }}
                />

                {/* Thumbnail Overlay (shown before first frame is ready) */}
                {!isReady && !isError && getPosterUrl(displayMedia) && (
                  <img
                    src={getPosterUrl(displayMedia)}
                    alt="Ad Thumbnail"
                    className="absolute inset-0 w-full h-full object-cover z-0 filter blur-[2px] scale-105"
                  />
                )}

                {/* ── Ad Reel Loading Skeleton Shimmer ── */}
                {isActive && !isReady && !isError && (
                  <div className="absolute inset-0 bg-zinc-950/20 backdrop-blur-xs flex flex-col justify-end p-6 pb-24 space-y-4 animate-pulse pointer-events-none z-10">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-white/20" />
                      <div className="w-24 h-4 bg-white/20 rounded-md" />
                    </div>
                    <div className="w-2/3 h-4 bg-white/10 rounded-md" />
                    <div className="w-1/2 h-3.5 bg-white/10 rounded-md" />
                  </div>
                )}

                {/* Fallback to brand/ad visual on video failure instead of error block */}
                {isError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 p-6 z-10 text-center">
                    {ad.imageUrl || ad.image ? (
                      <img
                        src={ad.imageUrl || ad.image}
                        alt={ad.headline || 'Sponsored Ad'}
                        className="w-full h-full object-cover opacity-80"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-3 p-6 rounded-2xl bg-zinc-900/90 border border-zinc-800 max-w-xs backdrop-blur-md">
                        <div className="w-12 h-12 rounded-full bg-gradient-to-r from-emerald-500 to-indigo-500 flex items-center justify-center text-white font-bold text-lg">
                          {advertiserName?.[0] || 'T'}
                        </div>
                        <h4 className="font-bold text-base text-white">{ad.headline || advertiserName}</h4>
                        <p className="text-xs text-zinc-400 line-clamp-2">{ad.description || 'Sponsored content on Tolee'}</p>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <img
                src={displayMedia}
                alt={ad.headline || 'Sponsored Ad'}
                className="w-full h-full object-cover animate-[fadeIn_0.5s_ease-out]"
              />
            )}
          </div>
        </AdTracker>
      )}

      {/* Premium Glassmorphic Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/75 pointer-events-none z-10" />

      {/* Premium Sponsored Badge (Top Center) */}
      <div className="absolute top-16 left-4 right-4 z-20 flex justify-between items-center pointer-events-none">
        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/40 border border-indigo-500/30 backdrop-blur-md">
          <Rocket className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
          <span className="text-[10px] font-extrabold text-indigo-300 uppercase tracking-widest">
            Sponsored Ad
          </span>
        </div>
        <div className="px-2.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[9px] font-bold text-emerald-400 backdrop-blur-sm">
          Verified Brand
        </div>
      </div>

      {/* Mobile-only action sidebar on the right */}
      {!desktop && (
        <div className="absolute right-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] flex flex-col items-center gap-4 z-20 pointer-events-auto">
          {/* Heart/Engagement buttons placeholders for ads to match alignment, but styled as sponsored */}
          <div className="flex flex-col items-center gap-1 opacity-70">
            <Heart className="w-7 h-7 text-white fill-transparent drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)]" />
            <span className="text-xs font-bold text-white drop-shadow mt-0.5">Ad</span>
          </div>
          <div className="flex flex-col items-center gap-1 opacity-70">
            <MessageCircle className="w-7 h-7 text-white fill-transparent drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)]" />
            <span className="text-xs font-bold text-white drop-shadow mt-0.5">Promo</span>
          </div>
          <AdTracker adId={ad.id} type="lead" contentId={contentId} toleeId={toleeId} placementType="normal_feed">
            <div onClick={(e) => onAdClick(e, ad)} className="cursor-pointer">
              <button className="w-9 h-9 rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-500 flex items-center justify-center shadow-lg border border-white/20 animate-bounce hover:scale-105 active:scale-95 transition-transform">
                <Rocket className="w-4 h-4 text-white" />
              </button>
            </div>
          </AdTracker>
          <span className="text-[9px] font-extrabold text-emerald-400 drop-shadow mt-0.5 tracking-tighter uppercase">Visit</span>
        </div>
      )}

      {/* Brand & Ad Info Bottom Overlay */}
      <div className={`absolute z-20 pointer-events-auto flex flex-col gap-3 ${desktop ? 'bottom-4 left-3 right-3' : 'bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 right-16'}`}>
        {/* Brand Info */}
        <div className="flex items-center gap-2.5">
          <Avatar className="w-9 h-9 border border-indigo-400/30 shadow-md">
            {advertiserAvatar ? (
              <AvatarImage src={advertiserAvatar} alt={advertiserName} />
            ) : null}
            <AvatarFallback className="bg-gradient-to-tr from-indigo-500 to-emerald-500 text-white font-black text-xs">
              {advertiserName[0]?.toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col">
            <span className="font-bold text-[14px] text-white drop-shadow">{advertiserName}</span>
            <span className="text-[10px] text-emerald-400 font-extrabold tracking-wider uppercase drop-shadow flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block" />
              Direct Brand Partner
            </span>
          </div>
        </div>

        {/* Text descriptions */}
        <div className="space-y-1.5">
          {ad.headline && (
            <h4 className="text-[15px] font-black text-white leading-snug tracking-tight drop-shadow">
              {ad.headline}
            </h4>
          )}
          {ad.primaryText && (
            <p className="text-[13px] text-gray-200 line-clamp-2 leading-relaxed drop-shadow">
              {ad.primaryText}
            </p>
          )}
          {ad.description && (
            <p className="text-[11px] text-gray-400 line-clamp-1 leading-normal drop-shadow">
              {ad.description}
            </p>
          )}
        </div>

        {/* High-visibility Call-To-Action Button */}
        <AdTracker adId={ad.id} type="lead" contentId={contentId} toleeId={toleeId} placementType="normal_feed" className="w-full mt-1">
          <div onClick={(e) => onAdClick(e, ad)} className="block w-full cursor-pointer">
            <button className="w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 hover:from-emerald-600 hover:via-teal-600 hover:to-indigo-700 text-white font-extrabold text-xs py-3 px-4 rounded-xl shadow-lg border border-white/10 hover:shadow-xl transition-all duration-300 flex items-center justify-center gap-2 group/btn active:scale-[0.98]">
              <Rocket className="w-3.5 h-3.5 animate-pulse text-white group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5 transition-transform" />
              <span>
                {ad.ctaButton === 'send_message' ? 'Send Message' : ad.ctaButton === 'shop_now' ? 'Shop Now' : ad.ctaButton === 'sign_up' ? 'Sign Up' : 'Learn More'}
              </span>
            </button>
          </div>
        </AdTracker>
      </div>
    </div>
  );
});

/* ═══════════════════════════════════════════════════════════════════════
   Mobile Action Bar
   ═══════════════════════════════════════════════════════════════════════ */
function MobileActionBar({ reel, session, onLike, onComment, onReshare, onRepostsModal, onShare, onSave, onOptions, onBoost }: any) {
  const sz = 'w-7 h-7';
  const sh = 'drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)]';
  const isOwner = session?.user && (
    (session.user as any).id === reel.authorId || 
    (session.user as any).username === reel.author || 
    session.user.name === reel.author
  );

  return (
    <>
      {isOwner && (
        <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={(e) => { e.stopPropagation(); onBoost(); }}>
          <div className="w-8 h-8 rounded-full bg-gradient-to-r from-blue-500 to-emerald-500 flex items-center justify-center shadow-lg border border-white/20 hover:from-blue-600 hover:to-emerald-600 animate-pulse">
            <Rocket className="w-4 h-4 text-white" />
          </div>
          <span className={`text-[10px] font-bold text-emerald-400 ${sh} mt-0.5 uppercase tracking-tighter`}>Boost</span>
        </div>
      )}
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={(e) => { e.stopPropagation(); onLike(); }}>
        <Heart className={`${sz} ${sh} transition-all ${reel.likedByMe ? 'fill-red-500 text-red-500' : 'text-white fill-transparent group-hover:text-gray-200'}`} />
        <span className={`text-xs font-bold text-white ${sh} mt-0.5`}>{reel.likes}</span>
      </div>
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={(e) => { e.stopPropagation(); onComment(); }}>
        <MessageCircle className={`${sz} text-white fill-transparent ${sh} group-hover:text-gray-200`} />
        <span className={`text-xs font-bold text-white ${sh} mt-0.5`}>{reel.comments}</span>
      </div>
      <div className="flex flex-col items-center gap-1 group transition-all hover:scale-110 active:scale-90">
        <button onClick={(e) => { e.stopPropagation(); onReshare(); }} className="focus:outline-none">
          <Repeat className={`${sz} ${sh} transition-all hover:rotate-180 ${reel.repostedByMe ? 'text-green-500' : 'text-white group-hover:text-gray-200'}`} />
        </button>
        <span className={`text-xs font-bold text-white ${sh} mt-0.5 ${(reel.reposts || 0) > 0 ? 'cursor-pointer hover:underline' : ''}`} onClick={(e) => { e.stopPropagation(); onRepostsModal(); }}>{reel.reposts || '0'}</span>
      </div>
      <div className="flex flex-col items-center gap-1 pointer-events-none">
        <Eye className={`${sz} text-white ${sh}`} />
        <span className={`text-xs font-bold text-white ${sh} mt-0.5`}>{formatViewCount(reel.views || 0)}</span>
      </div>
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={(e) => { e.stopPropagation(); onShare(); }}>
        <Send className={`${sz} text-white fill-transparent ${sh} group-hover:text-gray-200`} />
        <span className={`text-xs font-bold text-white ${sh} mt-0.5`}>{reel.shares}</span>
      </div>
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={(e) => { e.stopPropagation(); onSave(); }}>
        <Bookmark className={`${sz} ${sh} transition-all ${reel.savedByMe ? 'fill-white text-white' : 'text-white fill-transparent group-hover:text-gray-200'}`} />
        <span className={`text-[10px] font-bold text-white ${sh} mt-0.5 uppercase tracking-tighter`}>{reel.savedByMe ? 'Saved' : 'Save'}</span>
      </div>
      <div className="cursor-pointer transition-all hover:scale-110 active:scale-90" onClick={(e) => { e.stopPropagation(); onOptions(); }}>
        <MoreVertical className="w-6 h-6 text-white drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)]" />
      </div>
      <div className="mt-0.5 w-8 h-8 rounded-full bg-black/60 border-2 border-white/80 overflow-hidden animate-[spin_8s_linear_infinite] shadow-lg">
        <img src={reel.authorAvatar || '/default-user-avatar.svg'} alt="audio" className="w-full h-full object-cover rounded-full" />
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   Desktop Action Bar (right side, outside video)
   ═══════════════════════════════════════════════════════════════════════ */
function DesktopActionBar({ reel, session, onLike, onComment, onReshare, onRepostsModal, onShare, onSave, onOptions, onBoost }: any) {
  const sz = 'w-7 h-7';
  const isOwner = session?.user && (
    (session.user as any).id === reel.authorId || 
    (session.user as any).username === reel.author || 
    session.user.name === reel.author
  );

  return (
    <div className="flex flex-col items-center gap-5 shrink-0">
      {isOwner && (
        <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={onBoost}>
          <div className="w-8 h-8 rounded-full bg-gradient-to-r from-blue-500 to-emerald-500 flex items-center justify-center shadow-lg border border-white/20 hover:from-blue-600 hover:to-emerald-600 animate-pulse">
            <Rocket className="w-4 h-4 text-white" />
          </div>
          <span className="text-[10px] font-bold text-emerald-400 mt-0.5 uppercase tracking-tight">Boost</span>
        </div>
      )}
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={onLike}>
        <Heart className={`${sz} transition-all ${reel.likedByMe ? 'fill-red-500 text-red-500' : 'text-white fill-transparent group-hover:text-red-400'}`} />
        <span className="text-xs font-bold text-gray-200">{reel.likes}</span>
      </div>
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={onComment}>
        <MessageCircle className={`${sz} text-white fill-transparent group-hover:text-primary transition-colors`} />
        <span className="text-xs font-bold text-gray-200">{reel.comments}</span>
      </div>
      <div className="flex flex-col items-center gap-1 group transition-all hover:scale-110 active:scale-90">
        <button onClick={onReshare} className="focus:outline-none">
          <Repeat className={`${sz} transition-all hover:rotate-180 ${reel.repostedByMe ? 'text-green-400' : 'text-white group-hover:text-green-400'}`} />
        </button>
        <span className={`text-xs font-bold text-gray-200 ${(reel.reposts || 0) > 0 ? 'cursor-pointer hover:underline' : ''}`} onClick={onRepostsModal}>{reel.reposts || '0'}</span>
      </div>
      <div className="flex flex-col items-center gap-1 pointer-events-none">
        <Eye className={`${sz} text-white/70`} />
        <span className="text-xs font-bold text-gray-400">{formatViewCount(reel.views || 0)}</span>
      </div>
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={onShare}>
        <Send className={`${sz} text-white fill-transparent group-hover:text-primary transition-colors`} />
        <span className="text-xs font-bold text-gray-200">{reel.shares}</span>
      </div>
      <div className="flex flex-col items-center gap-1 cursor-pointer group transition-all hover:scale-110 active:scale-90" onClick={onSave}>
        <Bookmark className={`${sz} transition-all ${reel.savedByMe ? 'fill-white text-white' : 'text-white fill-transparent group-hover:text-yellow-300'}`} />
        <span className="text-[10px] font-bold text-gray-300 mt-0.5 uppercase tracking-tight">{reel.savedByMe ? 'Saved' : 'Save'}</span>
      </div>
      <div className="cursor-pointer transition-all hover:scale-110 active:scale-90" onClick={onOptions}>
        <MoreVertical className="w-6 h-6 text-white hover:text-gray-300 transition-colors" />
      </div>
      <div className="w-9 h-9 rounded-full bg-black/40 border-2 border-white/60 overflow-hidden animate-[spin_8s_linear_infinite] shadow-lg mt-1">
        <img src={reel.authorAvatar || '/default-user-avatar.svg'} alt="audio" className="w-full h-full object-cover" />
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   Empty State
   ═══════════════════════════════════════════════════════════════════════ */
function EmptyState({ onUpload }: { onUpload: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center h-full text-center gap-4">
      <p className="text-gray-400 text-lg">No reels found. Be the first to upload one!</p>
      <Button
        onClick={onUpload}
        variant="outline"
        className="text-black bg-white hover:bg-gray-200 font-bold rounded-full border-none cursor-pointer"
      >
        Upload Media
      </Button>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   ReelsDetailsContent (Shared Details & Comments Component)
   ═══════════════════════════════════════════════════════════════════════ */
interface ReelsDetailsContentProps {
  reel: any;
  comments: any[];
  isLoading: boolean;
  commentText: string;
  setCommentText: React.Dispatch<React.SetStateAction<string>>;
  onSubmit: (e?: React.FormEvent, parentId?: string) => Promise<void>;
  session: any;
  followStatus: 'approved' | 'pending' | null;
  onFollow: () => void;
}

function ReelsDetailsContent({
  reel,
  comments,
  isLoading,
  commentText,
  setCommentText,
  onSubmit,
  session,
  followStatus,
  onFollow
}: ReelsDetailsContentProps) {
  const [replyingTo, setReplyingTo] = useState<{ commentId: string; authorName: string } | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Record<string, boolean>>({});
  const composerInputRef = useRef<HTMLInputElement>(null);
  const searchParams = useSearchParams();
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);

  useEffect(() => {
    if (comments.length === 0) return;
    const commentId = searchParams?.get('commentId');
    const replyId = searchParams?.get('replyId');
    if (commentId) {
      const targetId = replyId || commentId;
      const targetExists = comments.some((c: any) => 
        c.id === targetId || (comments.some((child: any) => child.parentId === c.id && child.id === targetId))
      );

      if (targetExists) {
        if (replyId) {
          setExpandedReplies(prev => ({ ...prev, [commentId]: true }));
        }

        setTimeout(() => {
          const el = document.getElementById(`comment-${targetId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setHighlightedCommentId(targetId);

            const targetComment = comments.find((c: any) => c.id === targetId) || 
                                  comments.find((c: any) => c.parentId === commentId && c.id === targetId);
            const authorName = targetComment?.author?.username || targetComment?.author?.name || 'User';

            setReplyingTo({
              commentId: commentId,
              authorName
            });
            setTimeout(() => {
              composerInputRef.current?.focus();
            }, 300);

            setTimeout(() => {
              setHighlightedCommentId(null);
            }, 3000);
          }
        }, 500);
      } else {
        alert("This comment is no longer available.");
      }
    }
  }, [comments, searchParams]);

  const [likedComments, setLikedComments] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const saved = localStorage.getItem('tolee_liked_comments');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const handleLikeComment = (commentId: string) => {
    setLikedComments(prev => {
      const updated = { ...prev, [commentId]: !prev[commentId] };
      try {
        localStorage.setItem('tolee_liked_comments', JSON.stringify(updated));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
  };

  const getCommentLikeCount = (comment: any) => {
    let baseLikes = 0;
    if (comment.id && !comment.id.startsWith('temp-') && !comment.id.startsWith('sim-')) {
      const charSum = comment.id.split('').reduce((acc: number, char: string) => acc + char.charCodeAt(0), 0);
      baseLikes = charSum % 12;
    }
    return likedComments[comment.id] ? baseLikes + 1 : baseLikes;
  };

  const getRepliesForComment = (commentId: string) => {
    return comments.filter((c: any) => c.parentId === commentId);
  };

  const toggleReplies = (commentId: string) => {
    setExpandedReplies(prev => ({
      ...prev,
      [commentId]: !prev[commentId]
    }));
  };

  const getFormattedTime = (dateStr: string) => {
    try {
      const diff = Date.now() - new Date(dateStr).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return 'now';
      if (mins < 60) return `${mins}m`;
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return `${hrs}h`;
      const days = Math.floor(hrs / 24);
      if (days < 7) return `${days}d`;
      const weeks = Math.floor(days / 7);
      return `${weeks}w`;
    } catch (e) {
      return '1d';
    }
  };

  const getFormattedDate = (dateStr: string) => {
    try {
      const date = new Date(dateStr);
      return date.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) {
      return 'Recently';
    }
  };

  const formatCaption = (text: string) => {
    if (!text) return '';
    const parts = text.split(/(\s+)/);
    return parts.map((part, i) => {
      if (part.startsWith('#')) {
        return (
          <span key={i} className="text-blue-400 font-medium hover:underline cursor-pointer">
            {part}
          </span>
        );
      }
      if (part.startsWith('@')) {
        const username = part.slice(1).replace(/[^\w]/g, '');
        return (
          <Link key={i} href={`/u/${username}`} className="text-blue-400 font-medium hover:underline">
            {part}
          </Link>
        );
      }
      return part;
    });
  };

  const handleComposerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    await onSubmit(e, replyingTo?.commentId);
    setReplyingTo(null);
  };

  const rootComments = comments.filter((c: any) => !c.parentId);

  const renderCommentItem = (comment: any, isReply = false) => {
    const isLiked = likedComments[comment.id];
    const likeCount = getCommentLikeCount(comment);
    const replies = !isReply ? getRepliesForComment(comment.id) : [];
    const isExpanded = expandedReplies[comment.id];

    return (
      <div 
        key={comment.id} 
        id={`comment-${comment.id}`}
        className={`flex flex-col ${isReply ? 'ml-10 mt-3' : 'mt-4'} transition-all duration-500 rounded-xl p-2 ${
          highlightedCommentId === comment.id 
            ? 'bg-yellow-950/30 border border-yellow-900/30 scale-102 shadow-sm animate-pulse' 
            : ''
        }`}
      >
        <div className="flex gap-3 items-start">
          <Avatar className={`${isReply ? 'w-7 h-7' : 'w-8 h-8'} shrink-0 border border-gray-700`}>
            <AvatarImage src={getValidAvatarUrl(comment.author?.avatar)} />
            <AvatarFallback>{comment.author?.username?.[0] || comment.author?.name?.[0] || 'U'}</AvatarFallback>
          </Avatar>
          <div className="flex-1 flex flex-col min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-[13px] text-gray-200 truncate hover:underline cursor-pointer">
                {comment.author?.username || comment.author?.name || 'User'}
              </span>
              <span className="text-[11px] text-gray-500 shrink-0">
                {comment.createdAt ? getFormattedTime(comment.createdAt) : 'Just now'}
              </span>
            </div>
            <span className="text-[13.5px] text-gray-100 leading-snug mt-0.5 break-words">
              {formatCaption(comment.content)}
            </span>
            <div className="flex items-center gap-4 text-[11px] text-gray-500 font-semibold mt-1.5">
              <button 
                onClick={() => {
                  setReplyingTo({ commentId: comment.id, authorName: comment.author?.username || comment.author?.name || 'User' });
                  composerInputRef.current?.focus();
                }} 
                className="hover:text-gray-300"
              >
                Reply
              </button>
            </div>
          </div>
          <button 
            onClick={() => handleLikeComment(comment.id)} 
            className="flex flex-col items-center gap-0.5 justify-center shrink-0 min-w-[24px] pt-1"
          >
            <Heart className={`w-3.5 h-3.5 transition-all ${isLiked ? 'fill-red-500 text-red-500' : 'text-gray-500 hover:text-gray-300'}`} />
            {likeCount > 0 && <span className="text-[10px] text-gray-500 font-medium">{likeCount}</span>}
          </button>
        </div>

        {!isReply && replies.length > 0 && (
          <div className="flex flex-col">
            <button 
              onClick={() => toggleReplies(comment.id)}
              className="flex items-center gap-1.5 text-[12px] font-bold text-gray-400 hover:text-white pl-11 py-2 text-left w-fit"
            >
              <span className="w-6 h-[1px] bg-gray-700 inline-block mr-1"></span>
              {isExpanded ? 'Hide replies' : `View ${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}`}
            </button>
            {isExpanded && (
              <div className="space-y-1">
                {replies.map((reply: any) => renderCommentItem(reply, true))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const isOwner = session?.user && (
    (session.user as any).id === reel.authorId || 
    (session.user as any).username === reel.author || 
    session.user.name === reel.author
  );

  return (
    <div className="flex flex-col h-full bg-[#262626] text-white overflow-hidden">
      {/* Scrollable Main Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Reel Author & Description */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Avatar className="w-10 h-10 border border-gray-700">
                <AvatarImage src={getValidAvatarUrl(reel.authorAvatar)} />
                <AvatarFallback>{reel.author?.[0]}</AvatarFallback>
              </Avatar>
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-[14px] text-white hover:underline cursor-pointer">{reel.author}</span>
                  {reel.isVerified && <ShieldCheck className="w-4 h-4 text-blue-400 fill-white" />}
                </div>
                <Link
                  href={reel.songId ? `/songs/audio/${reel.songId}` : `/songs`}
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center gap-1.5 text-[12px] text-gray-400 mt-0.5 hover:underline hover:text-[#2dd4bf] transition-colors"
                >
                  <Music className="w-3.5 h-3.5 text-[#2dd4bf]" />
                  <span>{reel.audio}</span>
                </Link>
              </div>
            </div>
            {!isOwner && onFollow && (
              <button 
                onClick={(e) => { e.stopPropagation(); onFollow(); }}
                className={`h-7 px-4 rounded-lg font-bold text-xs transition-all duration-300 active:scale-95 border ${
                  followStatus === 'approved' 
                    ? 'border-gray-600 text-gray-300 hover:bg-white/5' 
                    : followStatus === 'pending'
                      ? 'border-amber-400/55 text-amber-400 hover:bg-amber-400/5'
                      : 'bg-white text-black border-transparent hover:bg-gray-200'
                }`}
              >
                {followStatus === 'approved' ? 'Following' : followStatus === 'pending' ? 'Requested' : 'Follow'}
              </button>
            )}
          </div>

          {/* Description details */}
          <div className="space-y-2 mt-1">
            <p className="text-[14px] text-gray-100 leading-relaxed whitespace-pre-wrap break-words">
              {formatCaption(reel.caption)}
            </p>
            {reel.location && (
              <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-gray-300">
                <MapPin className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>📍 {reel.location}{reel.subLocation ? ` · ${reel.subLocation}` : ''}</span>
              </div>
            )}
            <div className="text-[11.5px] text-gray-500 font-semibold mt-1">
              {getFormattedDate(reel.createdAt)}
            </div>
          </div>
        </div>

        {/* Divider */}
        <div className="border-b border-gray-800/80 my-3" />

        {/* Comments section header */}
        <h3 className="font-bold text-[14px] text-gray-300 tracking-tight">Comments</h3>

        {/* Comments List */}
        <div className="space-y-4">
          {isLoading ? (
            <div className="space-y-4 py-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="flex gap-3">
                  <Skeleton className="w-8 h-8 rounded-full shrink-0 bg-zinc-800" />
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center gap-2"><Skeleton className="h-3 w-20 rounded bg-zinc-800" /><Skeleton className="h-2.5 w-12 rounded bg-zinc-800" /></div>
                    <Skeleton className="h-3.5 w-11/12 rounded bg-zinc-800" />
                  </div>
                </div>
              ))}
            </div>
          ) : rootComments.length > 0 ? (
            rootComments.map((comment: any) => renderCommentItem(comment))
          ) : (
            <div className="text-center py-16 flex flex-col items-center gap-3">
              <MessageCircle className="w-10 h-10 text-gray-600" />
              <h4 className="font-bold text-[15px] text-gray-300">No comments yet</h4>
              <p className="text-xs text-gray-500">Start the conversation by posting a comment.</p>
            </div>
          )}
        </div>
      </div>

      {/* Composer Section at Bottom */}
      <div className="p-3 border-t border-gray-800/80 bg-[#262626] shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {/* Replying Status banner */}
        {replyingTo && (
          <div className="flex items-center justify-between px-2 py-1 bg-white/5 border border-white/5 rounded-md mb-2 text-xs text-gray-400">
            <span>Replying to <span className="font-bold text-gray-200">@{replyingTo.authorName}</span></span>
            <button onClick={() => setReplyingTo(null)} className="hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Emoji Shortcuts */}
        <div className="flex justify-between mb-3 px-1">
          {['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂'].map((emoji) => (
            <button 
              key={emoji} 
              type="button" 
              className="text-2xl hover:scale-125 transition-transform duration-150" 
              onClick={() => setCommentText((p) => p + emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>

        {/* Comment input form */}
        <div className="flex items-center gap-2.5">
          <Avatar className="w-8 h-8 shrink-0">
            <AvatarImage src={session?.user?.image || '/default-user-avatar.svg'} />
            <AvatarFallback>ME</AvatarFallback>
          </Avatar>
          <form onSubmit={handleComposerSubmit} className="flex-1 relative flex items-center border border-gray-700/80 rounded-full px-4 h-10 bg-black/10 focus-within:border-gray-600 transition-all duration-200">
            <input 
              ref={composerInputRef}
              value={commentText} 
              onChange={(e) => setCommentText(e.target.value)} 
              placeholder={replyingTo ? `Reply to @${replyingTo.authorName}...` : "What do you think of this?"} 
              className="w-full bg-transparent border-none focus:outline-none focus:ring-0 px-0 text-[13.5px] placeholder:text-gray-500 text-white h-full" 
              autoComplete="off" 
            />
            <div className="flex items-center gap-2 ml-2 shrink-0">
              <button 
                type="button" 
                className="text-gray-400 hover:text-white transition-colors p-1"
                onClick={() => setCommentText((p) => p + ' 👾')}
              >
                <Smile className="w-4 h-4" />
              </button>
              {commentText.trim().length > 0 ? (
                <button type="submit" className="text-primary font-bold text-[13.5px] hover:text-primary/80 transition-colors">Post</button>
              ) : (
                <button 
                  type="button" 
                  className="text-gray-400 hover:text-white transition-colors text-[11px] font-bold border border-gray-700 px-1.5 py-0.5 rounded"
                  onClick={() => alert("GIF selection is not available, but you can post emojis & text!")}
                >
                  GIF
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   ReelsSidePanel (Desktop Comments Side Panel)
   ═══════════════════════════════════════════════════════════════════════ */
function ReelsSidePanel({ reel, onClose, comments, isLoading, commentText, setCommentText, onSubmit, session, followStatus, onFollow }: any) {
  if (!reel) return null;
  return (
    <div 
      className="w-[360px] max-w-[360px] h-full bg-[#262626] border border-gray-800 text-white flex flex-col overflow-hidden shadow-2xl relative rounded-2xl"
      style={{ height: 'min(676px, calc(100vh - 80px))' }}
    >
      {/* Side Panel Header */}
      <div className="p-4 border-b border-gray-800/80 bg-[#1e1e1e]/60 flex items-center justify-between shrink-0">
        <h2 className="font-bold text-[15px]">Comments</h2>
        <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors p-1 rounded-full hover:bg-white/5">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-hidden">
        <ReelsDetailsContent
          reel={reel}
          comments={comments}
          isLoading={isLoading}
          commentText={commentText}
          setCommentText={setCommentText}
          onSubmit={onSubmit}
          session={session}
          followStatus={followStatus}
          onFollow={onFollow}
        />
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   CommentsModal (Mobile Details & Comments Bottom Sheet)
   ═══════════════════════════════════════════════════════════════════════ */
function CommentsModal({ open, onClose, comments, isLoading, commentText, setCommentText, onSubmit, session, reel, followStatus, onFollow }: any) {
  if (!reel) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-[450px] w-full h-[75vh] sm:h-[600px] mt-auto sm:mt-0 mb-0 rounded-t-3xl sm:rounded-3xl bg-[#262626] border-gray-800 text-white p-0 flex flex-col overflow-hidden shadow-2xl">
        <DialogHeader className="p-4 border-b border-gray-800/85 shrink-0 flex justify-between items-center relative">
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-9 h-1 bg-gray-600 rounded-full sm:hidden" />
          <DialogTitle className="text-center font-bold text-[15px] pt-1 sm:pt-0 mx-auto">Comments</DialogTitle>
          <button onClick={onClose} className="absolute right-4 top-3 text-gray-400 hover:text-white transition-colors p-1 rounded-full hover:bg-white/5 sm:hidden">
            <X className="w-4 h-4" />
          </button>
        </DialogHeader>
        <div className="flex-1 overflow-hidden">
          <ReelsDetailsContent
            reel={reel}
            comments={comments}
            isLoading={isLoading}
            commentText={commentText}
            setCommentText={setCommentText}
            onSubmit={onSubmit}
            session={session}
            followStatus={followStatus}
            onFollow={onFollow}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   Options Modal
   ═══════════════════════════════════════════════════════════════════════ */
function OptionsModal({ open, onClose, reel, session, setReels, hiddenReelIds, setHiddenReelIds, isMuted, setIsMuted, handleShare }: any) {
  if (!reel) return null;
  const isOwner = session?.user && ((session.user as any).id === reel.authorId || (session.user as any).username === reel.author);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-[400px] w-full mt-auto sm:mt-0 mb-0 rounded-t-3xl sm:rounded-3xl bg-[#262626] border-gray-800 text-white p-0 flex flex-col overflow-hidden shadow-2xl">
        <div className="flex flex-col text-center divide-y divide-gray-700/50">
          {isOwner ? (
            <>
              <div className="px-4 py-2.5 text-xs font-bold text-gray-500 uppercase tracking-wider bg-white/[0.02]">Reel Controls (Owner)</div>
              <button onClick={async () => { const nc = window.prompt('Edit caption:', reel.caption); if (nc !== null) { const res = await editPostCaption(reel.id, nc); if (res.success) setReels((r: any[]) => r.map((x) => x.id === reel.id ? { ...x, caption: nc } : x)); } onClose(); }} className="py-4 text-white font-semibold hover:bg-white/5 w-full outline-none text-[15px]">Edit Reel</button>
              {['hidden_from_others', 'hidden_from_public', 'only_me'].map((v) => (
                <button key={v} onClick={async () => { const res = await updatePostVisibility(reel.id, v); if (res.success) setReels((r: any[]) => r.map((x) => x.id === reel.id ? { ...x, visibility: v } : x)); onClose(); }} className={`py-4 font-semibold hover:bg-white/5 w-full outline-none text-[15px] ${reel.visibility === v ? 'text-green-500 font-bold' : 'text-white'}`}>
                  {v === 'hidden_from_others' ? 'Hide from Others' : v === 'hidden_from_public' ? 'Hide from Public' : 'Only Me'} {reel.visibility === v ? '✓' : ''}
                </button>
              ))}
              {reel.visibility !== 'public' && <button onClick={async () => { const res = await updatePostVisibility(reel.id, 'public'); if (res.success) setReels((r: any[]) => r.map((x) => x.id === reel.id ? { ...x, visibility: 'public' } : x)); onClose(); }} className="py-4 text-white font-semibold hover:bg-white/5 w-full outline-none text-[15px]">Make Public</button>}
              <button onClick={async () => { if (window.confirm('Delete this reel permanently?')) { const res = await deletePostPermanently(reel.id); if (res.success) setReels((r: any[]) => r.filter((x: any) => x.id !== reel.id)); } onClose(); }} className="py-4 text-red-500 font-bold hover:bg-white/5 w-full outline-none text-[15px]">Delete Permanently</button>
              <button onClick={async () => { try { await copyContentUrl({ id: reel.id, postType: 'reel' }); alert('Link copied!'); } catch {} onClose(); }} className="py-4 text-white font-semibold hover:bg-white/5 w-full outline-none text-[15px]">Copy Link</button>
            </>
          ) : (
            <>
              <button onClick={() => { setHiddenReelIds((p: string[]) => [...p, reel.id]); alert('Reported.'); onClose(); }} className="py-4 text-red-500 font-bold hover:bg-white/5 w-full outline-none text-[15px]">Report</button>
              <button onClick={async () => { try { await copyContentUrl({ id: reel.id, postType: 'reel' }); alert('Link copied!'); } catch {} onClose(); }} className="py-4 text-white font-semibold hover:bg-white/5 w-full outline-none text-[15px]">Copy Link</button>
              <button onClick={() => { handleShare(reel); onClose(); }} className="py-4 text-white font-semibold hover:bg-white/5 w-full outline-none text-[15px]">Share To...</button>
              <button onClick={() => { setHiddenReelIds((p: string[]) => [...p, reel.id]); alert('Noted.'); onClose(); }} className="py-4 text-white font-semibold hover:bg-white/5 w-full outline-none text-[15px]">Not Interested</button>
            </>
          )}
          <button onClick={() => { setIsMuted((m: boolean) => !m); onClose(); }} className="py-4 text-white font-semibold hover:bg-white/5 w-full outline-none text-[15px]">{isMuted ? 'Unmute Audio' : 'Mute Audio'}</button>
          <button onClick={onClose} className="py-4 text-gray-400 hover:bg-white/5 w-full outline-none text-[15px]">Cancel</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
