'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface LightboxImageItem {
  id?: string;
  url: string;
  title?: string | null;
}

interface GalleryLightboxModalProps {
  images: LightboxImageItem[];
  initialIndex: number | null;
  onClose: () => void;
}

export function GalleryLightboxModal({ images, initialIndex, onClose }: GalleryLightboxModalProps) {
  const isOpen = initialIndex !== null && images.length > 0;
  const [index, setIndex] = useState<number>(initialIndex ?? 0);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (initialIndex !== null && images.length > 0) {
      setIndex(Math.max(0, Math.min(initialIndex, images.length - 1)));
    }
  }, [initialIndex, images.length]);

  const goPrev = useCallback(() => {
    if (images.length <= 1) return;
    setIndex((prev) => (prev - 1 + images.length) % images.length);
  }, [images.length]);

  const goNext = useCallback(() => {
    if (images.length <= 1) return;
    setIndex((prev) => (prev + 1) % images.length);
  }, [images.length]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose, goPrev, goNext]);

  if (!isOpen) return null;

  const current = images[index] || images[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gallery photo preview"
      onClick={onClose}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
        const delta = touchStartX.current - endX;
        touchStartX.current = null;
        if (Math.abs(delta) >= 40) {
          if (delta > 0) goNext();
          else goPrev();
        }
      }}
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 select-none"
    >
      {/* Top Bar: Counter + Close */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="fixed top-4 left-4 right-4 z-10 flex items-center justify-between pointer-events-none"
      >
        <span className="px-3 py-1 rounded-full bg-black/60 text-white text-xs font-bold tracking-wide pointer-events-auto">
          {index + 1} / {images.length}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close gallery preview"
          className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white transition pointer-events-auto"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Prev Button */}
      {images.length > 1 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            goPrev();
          }}
          aria-label="Previous photo"
          className="fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white transition"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
      )}

      {/* Main Image Container */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-[94vw] max-h-[85vh] flex flex-col items-center justify-center"
      >
        <img
          src={current.url}
          alt={current.title || `Gallery photo ${index + 1}`}
          loading="lazy"
          className="max-w-[94vw] max-h-[82vh] w-auto h-auto object-contain rounded-xl shadow-2xl"
        />
        {current.title && (
          <p className="mt-2.5 text-center text-xs sm:text-sm font-medium text-white/90 max-w-xl px-3">
            {current.title}
          </p>
        )}
      </div>

      {/* Next Button */}
      {images.length > 1 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            goNext();
          }}
          aria-label="Next photo"
          className="fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white transition"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      )}
    </div>
  );
}
