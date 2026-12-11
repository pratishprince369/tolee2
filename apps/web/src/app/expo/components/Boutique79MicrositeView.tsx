'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Facebook,
  Instagram,
  Laptop,
  Loader2,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Pencil,
  Percent,
  Phone,
  Search,
  Share2,
  Sparkles,
  Star,
  Store,
  Upload,
  X,
  Youtube,
  Zap,
} from 'lucide-react';
import { StandeeLeadPopup } from './StandeeLeadPopup';
import { CounterScanPayPopup } from './CounterScanPayPopup';
import { OffersScanPopup } from './OffersScanPopup';
import { GalleryLightboxModal } from './GalleryLightboxModal';

interface Boutique79MicrositeViewProps {
  listing: any;
  isOwner?: boolean;
  qrStandeeCode?: string | null;
  qrStandeeId?: string | null;
  isCounterScan?: boolean;
  isOffersScan?: boolean;
  cashfreeActive?: boolean;
}

function normalizeWhatsAppDigits(raw?: string | null): string {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.length === 10) d = `91${d}`;
  else if (d.length === 11 && d.startsWith('0')) d = `91${d.slice(1)}`;
  return d;
}

function SafeImage({
  src,
  alt,
  className,
  fallback,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <>
        {fallback || (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-emerald-50 to-teal-100 text-emerald-700/70 p-4">
            <Laptop className="w-10 h-10 mb-1.5" />
            <span className="text-[11px] font-semibold text-center line-clamp-1">{alt}</span>
          </div>
        )}
      </>
    );
  }
  return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
}

export function Boutique79MicrositeView({
  listing,
  isOwner = false,
  qrStandeeCode = null,
  qrStandeeId = null,
  isCounterScan = false,
  isOffersScan = false,
  cashfreeActive = false,
}: Boutique79MicrositeViewProps) {
  const router = useRouter();
  const [effectiveCounterScan, setEffectiveCounterScan] = useState(isCounterScan);
  const [effectiveOffersScan, setEffectiveOffersScan] = useState(isOffersScan);
  const [displayBrandName, setDisplayBrandName] = useState<string>(listing.brandName || '');
  const [displayLogoUrl, setDisplayLogoUrl] = useState<string | null>(listing.logoUrl || listing.thumbnailUrl || null);
  const [headerEditOpen, setHeaderEditOpen] = useState(false);
  const [editNameDraft, setEditNameDraft] = useState<string>(listing.brandName || '');
  const [editLogoDraft, setEditLogoDraft] = useState<string>(listing.logoUrl || listing.thumbnailUrl || '');
  const [headerUploading, setHeaderUploading] = useState(false);
  const [headerSaving, setHeaderSaving] = useState(false);
  const [headerEditError, setHeaderEditError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayBrandName(listing.brandName || '');
    setDisplayLogoUrl(listing.logoUrl || listing.thumbnailUrl || null);
  }, [listing.brandName, listing.logoUrl, listing.thumbnailUrl]);

  const handleHeaderLogoUpload = async (file: File) => {
    setHeaderUploading(true);
    setHeaderEditError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        setHeaderEditError(data?.error || 'Could not upload logo image.');
        return;
      }
      setEditLogoDraft(String(data.url));
    } catch {
      setHeaderEditError('Upload failed. Please try again.');
    } finally {
      setHeaderUploading(false);
    }
  };

  const handleSaveHeader = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = editNameDraft.trim();
    if (!cleanName) {
      setHeaderEditError('Business name cannot be empty.');
      return;
    }
    setHeaderSaving(true);
    setHeaderEditError(null);
    try {
      const res = await fetch(`/api/expo/listings/${listing.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandName: cleanName,
          logoUrl: editLogoDraft.trim() || null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setHeaderEditError(data?.error || 'Could not update header details.');
        return;
      }
      setDisplayBrandName(cleanName);
      setDisplayLogoUrl(editLogoDraft.trim() || null);
      setHeaderEditOpen(false);
      router.refresh();
    } catch {
      setHeaderEditError('Network error while saving.');
    } finally {
      setHeaderSaving(false);
    }
  };
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('scan') === '1') setEffectiveCounterScan(true);
    if (sp.get('offers') === '1') setEffectiveOffersScan(true);
  }, []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [visibleCount, setVisibleCount] = useState(9);
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroTouchStartX, setHeroTouchStartX] = useState<number | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const microsite = listing.microsite || {};
  const products: any[] = microsite.products || [];
  const gallery: any[] = microsite.gallery || [];
  const sections: any[] = microsite.sections || [];
  const socialLinks = microsite.socialLinks || {};

  const heroCreatives = useMemo(() => {
    const items: Array<{ url: string; alt: string }> = [];
    const seen = new Set<string>();
    const push = (url?: string | null, alt?: string | null) => {
      const clean = String(url || '').trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      items.push({ url: clean, alt: String(alt || listing.brandName) });
    };

    sections
      .filter((s) => s.sectionType === 'hero_slide' && s.isVisible !== false)
      .forEach((s) => push((s.metadata as any)?.imageUrl || s.content, s.title));
    push(listing.coverUrl, listing.brandName);
    gallery
      .filter((g) => g.mediaUrl && (!g.mediaType || g.mediaType === 'image'))
      .forEach((g) => push(g.mediaUrl, g.title || listing.brandName));
    push(listing.thumbnailUrl, listing.brandName);

    return items;
  }, [sections, listing.coverUrl, listing.thumbnailUrl, listing.brandName, gallery]);

  useEffect(() => {
    if (heroIndex >= heroCreatives.length) setHeroIndex(0);
  }, [heroCreatives.length, heroIndex]);

  useEffect(() => {
    if (heroCreatives.length <= 1 || heroPaused) return;
    const id = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroCreatives.length);
    }, 3500);
    return () => window.clearInterval(id);
  }, [heroCreatives.length, heroPaused]);

  const goHeroPrev = () => {
    if (heroCreatives.length <= 1) return;
    setHeroIndex((prev) => (prev - 1 + heroCreatives.length) % heroCreatives.length);
  };
  const goHeroNext = () => {
    if (heroCreatives.length <= 1) return;
    setHeroIndex((prev) => (prev + 1) % heroCreatives.length);
  };

  // Parse owner-editable showcase sections from ExpoMicrositeSection
  const stats = useMemo(
    () => sections.filter((s) => s.sectionType === 'stat' && s.isVisible !== false).slice(0, 4),
    [sections]
  );
  const reviews = useMemo(
    () => sections.filter((s) => s.sectionType === 'review' && s.isVisible !== false),
    [sections]
  );
  const aboutBadges = useMemo(
    () => sections.filter((s) => s.sectionType === 'about_badge' && s.isVisible !== false).slice(0, 2),
    [sections]
  );

  const displayOffers = useMemo(() => {
    const customOffers = sections
      .filter((s) => s.sectionType === 'offer' && s.isVisible !== false)
      .map((s) => ({
        id: s.id,
        title: s.title,
        condition: s.content || '',
        discountText: (s.metadata as any)?.discountText || '',
        imageUrl: (s.metadata as any)?.imageUrl || listing.thumbnailUrl || listing.coverUrl || null,
      }));
    if (customOffers.length > 0) return customOffers;
    if (listing.offerLabel) {
      return [
        {
          id: 'listing-offer',
          title: listing.offerLabel,
          condition: listing.offerDescription || '',
          discountText: listing.discountPct > 0 ? `${listing.discountPct}% OFF` : 'SPECIAL OFFER',
          imageUrl: listing.thumbnailUrl || listing.coverUrl || null,
        },
      ];
    }
    return [];
  }, [sections, listing]);

  const phoneRaw = listing.contactNumber || listing.whatsappNumber || '';
  const waRaw = listing.whatsappNumber || listing.contactNumber || '';
  const waDigits = normalizeWhatsAppDigits(waRaw);
  const telHref = phoneRaw ? `tel:${phoneRaw.replace(/\s+/g, '')}` : '#contact';
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello ${listing.brandName}, I visited your micro-site on Tolee Expo.`)}`
    : '#contact';

  const trackMicrositeEvent = (eventType: 'microsite_view' | 'whatsapp_click', details?: Record<string, any>) => {
    fetch('/api/expo/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType,
        listingId: listing.id,
        micrositeId: microsite?.id || null,
        qrStandeeId: qrStandeeId || null,
        utmSource: qrStandeeCode ? 'qr_standee' : undefined,
        path: `/expo/${listing.slug}`,
        details,
      }),
    }).catch(() => {});
  };

  useEffect(() => {
    trackMicrositeEvent('microsite_view', { qrStandeeCode: qrStandeeCode || null });
    if (qrStandeeCode) {
      fetch(`/api/expo/qr/${encodeURIComponent(qrStandeeCode)}/track`, { method: 'POST' }).catch(() => {});
    }
  }, [listing.id, qrStandeeCode]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(String(p.category));
    });
    return ['All', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategory === 'All' || String(p.category || '') === selectedCategory;
      const searchOk =
        !q ||
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [products, selectedCategory, searchQuery]);

  const visibleProducts = filteredProducts.slice(0, visibleCount);
  const storyText = listing.fullDescription || listing.shortDescription || '';
  const fullAddress = [listing.address, listing.city, listing.state].filter(Boolean).join(', ');
  const mapQuery = encodeURIComponent([listing.brandName, fullAddress].filter(Boolean).join(', '));
  const mapEmbedSrc = `https://www.google.com/maps?q=${mapQuery}&output=embed`;

  const aboutImages = useMemo(() => {
    const imgs = [
      listing.coverUrl,
      listing.thumbnailUrl,
      ...gallery.map((g) => g.mediaUrl),
      ...products.map((p) => p.imageUrl),
    ].filter(Boolean);
    return Array.from(new Set(imgs)).slice(0, 4);
  }, [listing, gallery, products]);

  const navItems = [
    { label: 'Home', href: '#home', show: true },
    { label: 'Products', href: '#products', show: products.length > 0 },
    { label: 'Gallery', href: '#gallery', show: gallery.length > 0 },
    { label: 'Reviews', href: '#reviews', show: reviews.length > 0 },
    { label: 'About', href: '#about', show: Boolean(storyText) },
    { label: 'Contact', href: '#contact', show: true },
  ].filter((n) => n.show);

  const handleShare = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (navigator.share) {
      await navigator.share({ title: listing.brandName, url }).catch(() => {});
    } else if (navigator.clipboard && url) {
      await navigator.clipboard.writeText(url).catch(() => {});
    }
  };

  return (
    <div className="min-h-screen pt-20 bg-white text-gray-900 font-sans overflow-x-hidden">
      {/* Keep Counter QR Scan, Offers QR Scan & Standee Lead CRM Popup intact */}
      {effectiveCounterScan ? (
        <CounterScanPayPopup
          listingId={listing.id}
          brandName={listing.brandName}
          upiId={listing.upiId}
          cashfreeActive={cashfreeActive}
        />
      ) : effectiveOffersScan ? (
        <OffersScanPopup
          listingId={listing.id}
          slug={listing.slug}
          brandName={listing.brandName}
        />
      ) : (
        <StandeeLeadPopup
          listingId={listing.id}
          slug={listing.slug}
          brandName={listing.brandName}
          logoUrl={listing.logoUrl || listing.thumbnailUrl}
          qrStandeeCode={qrStandeeCode}
          isOwner={isOwner}
        />
      )}

      {/* NAVBAR (Fixed at top) */}
      <header className="fixed top-0 left-0 right-0 z-40 bg-white/95 backdrop-blur border-b border-gray-100 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link href="#home" className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden border border-emerald-100 bg-white shrink-0 shadow-sm">
                <SafeImage
                  src={displayLogoUrl}
                  alt={displayBrandName}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="text-lg sm:text-2xl font-bold bg-gradient-to-r from-emerald-600 to-teal-600 bg-clip-text text-transparent truncate">
                  {displayBrandName}
                </div>
                {listing.subcategory && (
                  <div className="text-[11px] sm:text-xs text-gray-500 font-medium truncate">{listing.subcategory}</div>
                )}
              </div>
            </Link>
            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  setEditNameDraft(displayBrandName);
                  setEditLogoDraft(displayLogoUrl || '');
                  setHeaderEditError(null);
                  setHeaderEditOpen(true);
                }}
                title="Edit Header Logo & Business Name"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold shrink-0"
              >
                <Pencil className="w-3 h-3" />
                <span className="hidden sm:inline">Edit Header</span>
              </button>
            )}
          </div>

          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="px-3.5 py-2 text-sm font-medium text-gray-700 hover:text-emerald-600 rounded-lg transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShare}
              title="Share"
              className="p-2.5 rounded-full text-gray-600 hover:bg-gray-100 transition-colors"
            >
              <Share2 className="w-4 h-4" />
            </button>
            {phoneRaw && (
              <a
                href={telHref}
                className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
              >
                <Phone className="w-4 h-4" />
                Call
              </a>
            )}
            {waDigits && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackMicrositeEvent('whatsapp_click')}
                className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold border border-emerald-600 text-emerald-700 hover:bg-emerald-50 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp
              </a>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[70] bg-black/50 md:hidden flex justify-end">
          <div className="w-72 max-w-[85vw] bg-white h-full p-5 pb-6 flex flex-col justify-between shadow-2xl overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <span className="font-bold text-emerald-700 truncate">{listing.brandName}</span>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-gray-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-col gap-1">
                {navItems.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="px-3 py-2.5 rounded-lg text-sm font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-700"
                  >
                    {item.label}
                  </a>
                ))}
              </div>
            </div>
            <div className="space-y-2 pt-4 border-t border-gray-100">
              {phoneRaw && (
                <a
                  href={telHref}
                  className="w-full flex items-center justify-center gap-2 rounded-full py-2.5 bg-emerald-600 text-white text-sm font-semibold"
                >
                  <Phone className="w-4 h-4" />
                  Call Now
                </a>
              )}
              {waDigits && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackMicrositeEvent('whatsapp_click')}
                  className="w-full flex items-center justify-center gap-2 rounded-full py-2.5 border border-emerald-600 text-emerald-700 text-sm font-semibold"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 1. HERO FULL-BLEED SLIDER (arkadeairr.com style) */}
      <section id="home" className="w-full overflow-hidden bg-slate-950">
        <div
          className="relative w-full aspect-[16/9] min-h-[210px] max-h-[300px] md:aspect-auto md:max-h-none md:h-[480px] lg:h-[560px] overflow-hidden select-none"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onTouchStart={(e) => {
            setHeroPaused(true);
            setHeroTouchStartX(e.touches[0]?.clientX ?? null);
          }}
          onTouchEnd={(e) => {
            const endX = e.changedTouches[0]?.clientX ?? null;
            if (heroTouchStartX !== null && endX !== null) {
              const dx = endX - heroTouchStartX;
              if (dx > 40) goHeroPrev();
              else if (dx < -40) goHeroNext();
            }
            setHeroTouchStartX(null);
            setHeroPaused(false);
          }}
        >
          {heroCreatives.length > 0 ? (
            <>
              {/* Blurred full-bleed ambient backdrop so edge-to-edge fills cleanly */}
              <img
                src={heroCreatives[heroIndex]?.url}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-45 pointer-events-none"
              />
              {/* Full creative rendered uncropped */}
              <SafeImage
                key={heroCreatives[heroIndex]?.url}
                src={heroCreatives[heroIndex]?.url}
                alt={heroCreatives[heroIndex]?.alt || listing.brandName}
                className="relative z-[1] w-full h-full object-contain transition-opacity duration-500"
              />
            </>
          ) : (
            <SafeImage src={null} alt={listing.brandName} className="w-full h-full object-contain" />
          )}

          {/* Subtle bottom contrast scrim + compact readable shop overlay (desktop/tablet) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-28 md:h-40 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
          <div className="hidden sm:flex absolute inset-x-0 bottom-8 md:bottom-10 z-[3] max-w-7xl mx-auto px-6 items-end justify-between gap-4">
            <div className="text-white space-y-1.5 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 bg-white/20 backdrop-blur-sm rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-wide">
                <Zap className="w-3.5 h-3.5 text-yellow-300 shrink-0" />
                <span>{listing.subcategory || listing.category || 'Official Storefront'}</span>
              </div>
              <h1 className="text-2xl md:text-4xl font-bold leading-tight drop-shadow">{listing.brandName}</h1>
            </div>
            <a
              href="#products"
              className="shrink-0 inline-flex items-center gap-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-6 py-2.5 text-sm shadow-lg transition-colors"
            >
              Explore Collection
            </a>
          </div>

          {heroCreatives.length > 1 && (
            <>
              <button
                type="button"
                onClick={goHeroPrev}
                aria-label="Previous slide"
                className="absolute left-2 md:left-4 top-1/2 -translate-y-1/2 z-[4] w-8 h-8 md:w-11 md:h-11 rounded-full bg-black/55 hover:bg-black/80 text-white shadow-lg flex items-center justify-center transition"
              >
                <ChevronLeft className="w-4 h-4 md:w-5 md:h-5" />
              </button>
              <button
                type="button"
                onClick={goHeroNext}
                aria-label="Next slide"
                className="absolute right-2 md:right-4 top-1/2 -translate-y-1/2 z-[4] w-8 h-8 md:w-11 md:h-11 rounded-full bg-black/55 hover:bg-black/80 text-white shadow-lg flex items-center justify-center transition"
              >
                <ChevronRight className="w-4 h-4 md:w-5 md:h-5" />
              </button>
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[4] flex items-center gap-2">
                {heroCreatives.map((c, idx) => (
                  <button
                    key={c.url}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    aria-label={`Slide ${idx + 1}`}
                    className={`h-[3px] transition-all ${
                      idx === heroIndex ? 'w-10 bg-emerald-400' : 'w-7 bg-white/60 hover:bg-white/90'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Full-width announcement strip directly beneath slider (arkadeairr.com style) */}
        <div className="w-full bg-emerald-700 text-white py-3 px-4 text-center">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4">
            <h1 className="sm:hidden text-base font-bold leading-snug">{listing.brandName}</h1>
            <p className="text-xs sm:text-sm font-medium text-white/95 line-clamp-2">
              {listing.shortDescription || `${listing.brandName} — ${listing.subcategory || 'Official Storefront'}`}
            </p>
            <a
              href="#products"
              className="sm:hidden inline-flex items-center rounded-full bg-white text-emerald-700 font-semibold px-4 py-1.5 text-xs shadow"
            >
              Explore Collection
            </a>
          </div>
        </div>
      </section>

      {/* 2. STATS BAR (Hidden when shop has no real stats configured) */}
      {stats.length > 0 && (
        <section className="py-8 md:py-12 bg-pink-50 px-4">
          <div className="max-w-4xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-6">
            {stats.map((st) => (
              <div
                key={st.id}
                className="rounded-lg border-0 shadow-lg bg-white/80 backdrop-blur p-4 md:p-6 text-center space-y-1.5"
              >
                <Award className="w-6 h-6 md:w-8 md:h-8 text-emerald-500 mx-auto" />
                <div className="text-xl md:text-2xl font-bold text-gray-900">{st.title}</div>
                {st.content && <div className="text-xs md:text-sm text-gray-600">{st.content}</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. COMPLETE COLLECTION (Display Only — NO cart, checkout, size, or buy buttons) */}
      {products.length > 0 && (
        <section id="products" className="py-12 md:py-16 bg-pink-50 px-4">
          <div className="max-w-7xl mx-auto">
            <div className="text-center max-w-3xl mx-auto mb-8 space-y-3">
              <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold text-gray-900">
                OUR COMPLETE COLLECTION
              </h2>
              <p className="text-sm md:text-base text-gray-600">
                Browse our latest products and specifications available at {listing.brandName}
              </p>

              {/* Search & Category Filters */}
              <div className="pt-3 space-y-3">
                <div className="relative max-w-md mx-auto">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search products..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                {categories.length > 1 && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat);
                          setVisibleCount(9);
                        }}
                        className={`px-4 py-1.5 rounded-full text-xs md:text-sm font-semibold transition-colors ${
                          selectedCategory === cat
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-white text-gray-700 hover:bg-emerald-50 border border-gray-200'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 md:gap-7">
              {visibleProducts.map((prod) => (
                <div
                  key={prod.id}
                  className="group rounded-lg bg-white/90 backdrop-blur shadow-lg hover:shadow-2xl transition-all overflow-hidden flex flex-col"
                >
                  <div className="relative h-48 md:h-60 w-full overflow-hidden bg-gray-100">
                    <SafeImage
                      src={prod.imageUrl}
                      alt={prod.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    {prod.category && (
                      <span className="absolute top-3 left-3 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-semibold px-3 py-1 shadow">
                        {prod.category}
                      </span>
                    )}
                  </div>

                  <div className="p-4 md:p-5 flex-1 flex justify-between items-start gap-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-base md:text-lg font-semibold text-gray-900 group-hover:text-emerald-600 transition-colors">
                        {prod.name}
                      </h3>
                      {prod.description && (
                        <p className="text-xs md:text-sm text-gray-600 line-clamp-2">{prod.description}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg md:text-2xl font-bold text-emerald-600">
                        ₹{Number(prod.price || 0).toLocaleString('en-IN')}
                      </div>
                      {prod.originalPrice && Number(prod.originalPrice) > Number(prod.price) && (
                        <div className="text-xs text-gray-400 line-through">
                          ₹{Number(prod.originalPrice).toLocaleString('en-IN')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {filteredProducts.length > visibleCount && (
              <div className="text-center mt-8">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + 9)}
                  className="px-8 py-2.5 rounded-md border border-emerald-600 text-emerald-600 hover:bg-emerald-50 font-semibold text-sm transition-colors"
                >
                  Load More
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 4. CUSTOM / GALLERY SECTION */}
      {gallery.length > 0 && (
        <section id="gallery" className="py-12 md:py-16 bg-gray-50 px-4">
          <div className="max-w-7xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-8 space-y-2">
              <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold text-gray-900">STORE SHOWCASE & GALLERY</h2>
              <p className="text-sm md:text-base text-gray-600">
                Highlights and featured setups from {listing.brandName}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {gallery.map((g, idx) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    trackMicrositeEvent('gallery_view', { galleryId: g.id });
                    setLightboxIndex(idx);
                  }}
                  className="group text-left rounded-lg bg-white shadow-xl overflow-hidden flex flex-col cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <div className="relative h-56 w-full bg-gray-100 overflow-hidden">
                    <SafeImage
                      src={g.mediaUrl}
                      alt={g.title || listing.brandName}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span className="absolute top-3 left-3 rounded-full bg-gradient-to-r from-pink-500 to-orange-500 text-white text-xs font-semibold px-3 py-1">
                      Showcase
                    </span>
                  </div>
                  <div className="p-4 space-y-2">
                    <h3 className="font-bold text-gray-900 line-clamp-1">{g.title || listing.brandName}</h3>
                    {listing.subcategory && <p className="text-xs text-gray-600 line-clamp-2">{listing.subcategory}</p>}
                    <span className="inline-block rounded-full border border-gray-200 text-xs font-medium text-gray-700 px-2.5 py-0.5">
                      {listing.city || 'Store Gallery'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 5. SPECIAL OFFERS (Display Only — No promo-code redemption flow) */}
      {displayOffers.length > 0 && (
        <section className="py-12 md:py-16 bg-gray-50 px-4">
          <div className="max-w-6xl mx-auto space-y-6">
            <div className="text-center space-y-2">
              <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold text-gray-900">SPECIAL OFFERS</h2>
              <p className="text-sm md:text-base text-gray-600">Current in-store promotions and deals</p>
            </div>

            <div className="space-y-6">
              {displayOffers.map((offer) => (
                <div
                  key={offer.id}
                  className="rounded-2xl shadow-xl bg-white overflow-hidden grid grid-cols-1 md:grid-cols-2 items-center"
                >
                  <div className="h-52 md:h-72 w-full bg-gray-100">
                    <SafeImage
                      src={offer.imageUrl}
                      alt={offer.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-6 md:p-10 text-center space-y-3">
                    <div className="w-16 h-16 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white flex items-center justify-center mx-auto shadow-md">
                      <Percent className="w-8 h-8" />
                    </div>
                    {offer.discountText && (
                      <div className="text-2xl md:text-3xl font-bold text-emerald-600">{offer.discountText}</div>
                    )}
                    <h3 className="text-lg md:text-xl font-bold text-gray-900">{offer.title}</h3>
                    {offer.condition && <p className="text-sm text-gray-600 max-w-md mx-auto">{offer.condition}</p>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 6. CUSTOMER REVIEWS (Hidden when shop has no real reviews configured) */}
      {reviews.length > 0 && (
        <section id="reviews" className="py-12 md:py-16 bg-gradient-to-r from-purple-100 to-pink-100 px-4">
          <div className="max-w-7xl mx-auto">
            <div className="text-center mb-8 space-y-2">
              <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold text-gray-900">What Our Customers Say</h2>
              <p className="text-sm md:text-base text-gray-600">Verified customer experiences at {listing.brandName}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {reviews.map((rev) => {
                const meta = (rev.metadata || {}) as { timeAgo?: string; rating?: number; avatarUrl?: string };
                const rating = Math.min(5, Math.max(0, Number(meta.rating) || 0));
                return (
                  <div
                    key={rev.id}
                    className="rounded-lg bg-white/90 backdrop-blur shadow-lg hover:shadow-xl p-5 flex flex-col gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center shrink-0 overflow-hidden">
                        {meta.avatarUrl ? (
                          <img src={meta.avatarUrl} alt={rev.title} className="w-full h-full object-cover" />
                        ) : (
                          String(rev.title || 'C').charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-gray-900 truncate">{rev.title}</div>
                        <div className="flex items-center gap-2">
                          {rating > 0 && (
                            <div className="flex items-center gap-0.5">
                              {Array.from({ length: rating }).map((_, idx) => (
                                <Star key={idx} className="w-3.5 h-3.5 fill-yellow-400 text-yellow-400" />
                              ))}
                            </div>
                          )}
                          {meta.timeAgo && <span className="text-xs text-gray-500">{meta.timeAgo}</span>}
                        </div>
                      </div>
                    </div>
                    {rev.content && <p className="text-sm text-gray-600 leading-relaxed">{rev.content}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 7. ABOUT SECTION */}
      {(storyText || aboutBadges.length > 0) && (
        <section id="about" className="py-12 md:py-16 bg-gradient-to-r from-pink-100 to-orange-100 px-4">
          <div className="max-w-7xl mx-auto">
            <div className="text-center mb-10 space-y-2">
              <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold text-gray-900">About {listing.brandName}</h2>
              {listing.subcategory && <p className="text-sm md:text-base text-gray-600">{listing.subcategory}</p>}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 md:gap-12 items-center">
              <div className="space-y-5">
                <h3 className="text-xl md:text-2xl font-bold text-gray-900">Our Story</h3>
                {storyText && <p className="text-sm md:text-base text-gray-600 leading-relaxed">{storyText}</p>}

                {aboutBadges.length > 0 && (
                  <div className="grid grid-cols-2 gap-4 pt-2">
                    {aboutBadges.map((b) => (
                      <div key={b.id} className="bg-white rounded-lg shadow-md p-4 text-center">
                        <div className="text-xl md:text-2xl font-bold text-pink-600">{b.title}</div>
                        {b.content && <div className="text-xs md:text-sm text-gray-600 mt-0.5">{b.content}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {aboutImages.length > 0 && (
                <div className="grid grid-cols-2 gap-3 md:gap-4">
                  {aboutImages.map((img, i) => (
                    <div
                      key={i}
                      className={`h-36 sm:h-44 rounded-lg shadow-lg overflow-hidden bg-white ${
                        i === 1 ? 'mt-4' : i === 2 ? '-mt-4' : ''
                      }`}
                    >
                      <SafeImage src={img} alt={`${listing.brandName} ${i + 1}`} className="w-full h-full object-cover" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 8. OUTLETS / CONTACT & 9. FOOTER */}
      <footer id="contact" className="relative bg-white">
        {/* Wavy Dark Slate Divider */}
        <div className="w-full overflow-hidden leading-none bg-gradient-to-r from-pink-100 to-orange-100">
          <svg viewBox="0 0 1440 90" className="w-full h-14 md:h-20 block" preserveAspectRatio="none">
            <path
              fill="#1e293b"
              d="M0,45 C240,90 480,0 720,45 C960,90 1200,0 1440,45 L1440,90 L0,90 Z"
            />
          </svg>
        </div>

        <div className="bg-emerald-100 py-12 px-4">
          <div className="max-w-7xl mx-auto space-y-12">
            {/* Outlet / Store Card */}
            <div className="max-w-2xl mx-auto bg-white rounded-lg shadow-lg overflow-hidden border border-emerald-200/60">
              {fullAddress && (
                <div className="h-44 w-full bg-gray-100">
                  <iframe
                    title={`${listing.brandName} Location`}
                    src={mapEmbedSrc}
                    className="w-full h-full border-0"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              )}
              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                      <Store className="w-4 h-4 text-emerald-600 shrink-0" />
                      {listing.brandName}
                    </h3>
                    {fullAddress && (
                      <p className="text-xs md:text-sm text-gray-600 mt-1 flex items-start gap-1.5">
                        <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{fullAddress}</span>
                      </p>
                    )}
                  </div>
                  {listing.googleMapsUrl && (
                    <a
                      href={listing.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      Directions <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs md:text-sm">
                  {phoneRaw && (
                    <a href={telHref} className="inline-flex items-center gap-1.5 text-emerald-700 font-medium hover:underline">
                      <Phone className="w-4 h-4" />
                      {phoneRaw}
                    </a>
                  )}
                  {listing.email && (
                    <a
                      href={`mailto:${listing.email}`}
                      className="inline-flex items-center gap-1.5 text-emerald-700 font-medium hover:underline"
                    >
                      <Mail className="w-4 h-4" />
                      {listing.email}
                    </a>
                  )}
                </div>

                <div className="pt-2 flex gap-3">
                  {phoneRaw && (
                    <a
                      href={telHref}
                      className="flex-1 inline-flex items-center justify-center gap-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-sm font-semibold transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                      Call
                    </a>
                  )}
                  {waDigits && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackMicrositeEvent('whatsapp_click')}
                      className="flex-1 inline-flex items-center justify-center gap-2 rounded-md border border-emerald-600 text-emerald-700 hover:bg-emerald-50 py-2.5 text-sm font-semibold transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      WhatsApp
                    </a>
                  )}
                </div>
              </div>
            </div>

            {/* Footer Columns */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div>
                <h4 className="font-bold text-lg text-gray-900 border-b-2 border-gray-800 pb-1.5 inline-block mb-4">
                  Useful Links
                </h4>
                <ul className="space-y-2 text-sm text-gray-700">
                  {navItems.map((item) => (
                    <li key={item.href}>
                      <a href={item.href} className="hover:text-emerald-700 transition-colors">
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="font-bold text-lg text-gray-900 border-b-2 border-gray-800 pb-1.5 inline-block mb-4">
                  Contact Us
                </h4>
                <div className="space-y-2.5 text-sm text-gray-700">
                  {listing.email && (
                    <a href={`mailto:${listing.email}`} className="flex items-center gap-2 hover:text-emerald-700">
                      <Mail className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span className="break-all">{listing.email}</span>
                    </a>
                  )}
                  {phoneRaw && (
                    <a href={telHref} className="flex items-center gap-2 hover:text-emerald-700">
                      <Phone className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>{phoneRaw}</span>
                    </a>
                  )}
                </div>
              </div>

              <div>
                <h4 className="font-bold text-lg text-gray-900 border-b-2 border-gray-800 pb-1.5 inline-block mb-4">
                  Follow Us
                </h4>
                <div className="flex items-center gap-3">
                  {socialLinks.instagram && (
                    <a
                      href={socialLinks.instagram}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Instagram"
                      className="bg-white rounded-full p-3 shadow-md hover:shadow-lg text-pink-600 transition"
                    >
                      <Instagram className="w-5 h-5" />
                    </a>
                  )}
                  {socialLinks.facebook && (
                    <a
                      href={socialLinks.facebook}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Facebook"
                      className="bg-white rounded-full p-3 shadow-md hover:shadow-lg text-blue-600 transition"
                    >
                      <Facebook className="w-5 h-5" />
                    </a>
                  )}
                  {socialLinks.youtube && (
                    <a
                      href={socialLinks.youtube}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="YouTube"
                      className="bg-white rounded-full p-3 shadow-md hover:shadow-lg text-red-600 transition"
                    >
                      <Youtube className="w-5 h-5" />
                    </a>
                  )}
                  {waDigits && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="WhatsApp"
                      onClick={() => trackMicrositeEvent('whatsapp_click')}
                      className="bg-white rounded-full p-3 shadow-md hover:shadow-lg text-emerald-600 transition"
                    >
                      <MessageCircle className="w-5 h-5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Copyright Bar */}
        <div className="bg-gray-900 text-white pt-4 pb-20 md:pb-4 px-4">
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-2 text-xs text-center md:text-left">
            <span className="text-emerald-400 font-semibold">{listing.brandName}</span>
            <span className="text-gray-400">
              © {new Date().getFullYear()} {listing.brandName} • Powered by Tolee
            </span>
          </div>
        </div>
      </footer>

      {/* Floating WhatsApp FAB (left side so it never collides with Follow karo on right) */}
      {waDigits && (
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat on WhatsApp"
          onClick={() => trackMicrositeEvent('whatsapp_click')}
          className="fixed bottom-4 left-4 z-40 w-12 h-12 flex items-center justify-center rounded-full bg-green-500 hover:bg-green-600 text-white shadow-xl transition-transform hover:scale-105"
        >
          <MessageCircle className="w-6 h-6" />
        </a>
      )}

      <GalleryLightboxModal
        images={gallery
          .filter((g) => g.mediaUrl)
          .map((g) => ({ id: g.id, url: g.mediaUrl, title: g.title || listing.brandName }))}
        initialIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
      />

      {isOwner && headerEditOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-gray-200 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900">Edit Microsite Header</h3>
              <button
                type="button"
                onClick={() => setHeaderEditOpen(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {headerEditError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {headerEditError}
              </div>
            )}

            <form onSubmit={(e) => void handleSaveHeader(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Business Name</label>
                <input
                  type="text"
                  value={editNameDraft}
                  onChange={(e) => setEditNameDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  placeholder="Enter business name"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-gray-700">Header Logo</label>
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-full overflow-hidden border border-gray-200 bg-gray-50 shrink-0">
                    <SafeImage src={editLogoDraft || null} alt="Logo preview" className="w-full h-full object-cover" />
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">
                    {headerUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>{headerUploading ? 'Uploading...' : 'Upload New Logo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={headerUploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleHeaderLogoUpload(f);
                      }}
                    />
                  </label>
                </div>
                <input
                  type="url"
                  value={editLogoDraft}
                  onChange={(e) => setEditLogoDraft(e.target.value)}
                  placeholder="Or paste logo image URL"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 text-xs text-gray-700"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setHeaderEditOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={headerSaving || headerUploading}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {headerSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
