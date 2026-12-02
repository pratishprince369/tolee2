'use client';

import { useEffect, useRef } from 'react';
import { recordView } from '@/actions/post';

function getOrCreateFingerprint(): string {
  try {
    let fp = localStorage.getItem('device_fingerprint');
    if (!fp) {
      fp = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2);
      localStorage.setItem('device_fingerprint', fp);
    }
    return fp;
  } catch {
    return 'anonymous';
  }
}

export function ViewTracker({
  contentId,
  contentType,
  sessionId,
}: {
  contentId: string;
  contentType: 'post' | 'reel' | 'news' | 'video';
  sessionId?: string;
}) {
  const renderedRef = useRef(false);
  const seenRef = useRef(false);
  const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (seenRef.current || !containerRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const fp = getOrCreateFingerprint();

            // Stage 2: Rendered on screen (does NOT mark content as viewed/seen yet)
            if (!renderedRef.current) {
              renderedRef.current = true;
              fetch('/api/impressions/batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  fingerprint: fp,
                  events: [{ contentId, contentType, stage: 'rendered', sessionId }],
                }),
              }).catch(() => {});
            }

            // Stage 3: Genuinely viewed — requires continuous >= 1200ms viewport visibility
            if (!seenRef.current && !dwellTimerRef.current) {
              dwellTimerRef.current = setTimeout(() => {
                dwellTimerRef.current = null;
                if (seenRef.current) return;
                seenRef.current = true;

                const viewType = contentType === 'reel' ? 'reel' : 'post';
                recordView(contentId, viewType, fp).catch(() => {});
                observer.disconnect();
              }, 1200);
            }
          } else if (dwellTimerRef.current) {
            // User scrolled past quickly without genuine dwell: do not mark seen
            clearTimeout(dwellTimerRef.current);
            dwellTimerRef.current = null;
          }
        }
      },
      { threshold: 0.45 }
    );

    observer.observe(containerRef.current);

    return () => {
      if (dwellTimerRef.current) {
        clearTimeout(dwellTimerRef.current);
        dwellTimerRef.current = null;
      }
      observer.disconnect();
    };
  }, [contentId, contentType, sessionId]);

  return <div ref={containerRef} className="absolute w-1 h-1 pointer-events-none opacity-0" aria-hidden="true" />;
}
