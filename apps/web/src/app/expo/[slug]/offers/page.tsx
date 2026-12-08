import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Metadata } from 'next';
import { ArrowLeft, Calendar, MessageCircle, Percent, Phone, Sparkles, Tag } from 'lucide-react';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: { slug: string };
}

function normalizeWhatsAppDigits(raw?: string | null): string {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.length === 10) d = `91${d}`;
  else if (d.length === 11 && d.startsWith('0')) d = `91${d.slice(1)}`;
  return d;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const listing = await prisma.expoListing.findUnique({
    where: { slug: params.slug },
    select: { brandName: true, offerLabel: true, offerDescription: true, status: true },
  });
  if (!listing || listing.status !== 'APPROVED') {
    return { title: 'Offers Not Found | Tolee' };
  }
  return {
    title: `Offers & Deals | ${listing.brandName}`,
    description: listing.offerDescription || listing.offerLabel || `Current offers at ${listing.brandName}`,
  };
}

export default async function ExpoOffersPage({ params }: PageProps) {
  const listing = await prisma.expoListing.findUnique({
    where: { slug: params.slug },
    include: {
      microsite: {
        include: {
          sections: {
            where: { sectionType: 'offer', isVisible: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      },
    },
  });

  if (!listing || listing.status !== 'APPROVED' || (listing.microsite && !listing.microsite.isActive)) {
    notFound();
  }

  const offers: Array<{
    id: string;
    title: string;
    discountBadge?: string | null;
    description?: string | null;
    imageUrl?: string | null;
    originalPrice?: number | null;
    expoPrice?: number | null;
    validity?: string | null;
  }> = [];

  if (listing.offerLabel) {
    offers.push({
      id: 'primary-offer',
      title: listing.offerLabel,
      discountBadge: listing.discountPct > 0 ? `${listing.discountPct}% OFF` : 'SPECIAL OFFER',
      description: listing.offerDescription || null,
      imageUrl: listing.thumbnailUrl || listing.coverUrl || null,
      originalPrice: listing.originalPrice > 0 ? listing.originalPrice : null,
      expoPrice: listing.expoPrice > 0 ? listing.expoPrice : null,
      validity: listing.offerValidity
        ? new Date(listing.offerValidity).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : null,
    });
  }

  for (const s of listing.microsite?.sections || []) {
    const meta = (s.metadata || {}) as { discountText?: string; imageUrl?: string; validity?: string };
    offers.push({
      id: s.id,
      title: s.title,
      discountBadge: meta.discountText || null,
      description: s.content || null,
      imageUrl: meta.imageUrl || listing.thumbnailUrl || listing.coverUrl || null,
      validity: meta.validity || null,
    });
  }

  const phoneRaw = listing.contactNumber || listing.whatsappNumber || '';
  const waDigits = normalizeWhatsAppDigits(listing.whatsappNumber || listing.contactNumber);
  const telHref = phoneRaw ? `tel:${phoneRaw.replace(/\s+/g, '')}` : `#`;
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello ${listing.brandName}, I saw your offers page on Tolee!`)}`
    : `#`;

  return (
    <div className="min-h-screen pt-20 flex flex-col bg-gray-50 text-gray-900 font-sans overflow-x-hidden">
      {/* Fixed Shop Header */}
      <header className="fixed top-0 left-0 right-0 z-40 bg-white/95 backdrop-blur border-b border-gray-100 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between gap-2">
          <Link href={`/expo/${listing.slug}`} className="flex items-center gap-2.5 min-w-0">
            {listing.logoUrl && (
              <img
                src={listing.logoUrl}
                alt={listing.brandName}
                className="w-11 h-11 rounded-full object-contain border border-emerald-100 bg-white p-1 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="text-base sm:text-xl font-bold bg-gradient-to-r from-emerald-600 to-teal-600 bg-clip-text text-transparent truncate">
                {listing.brandName}
              </div>
              <div className="text-[11px] text-gray-500 font-medium truncate">Current Store Offers</div>
            </div>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              href={`/expo/${listing.slug}`}
              className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-semibold border border-gray-200 text-gray-700 hover:bg-gray-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Back to Store</span>
              <span className="sm:hidden">Store</span>
            </Link>
            {phoneRaw && (
              <a
                href={telHref}
                className="inline-flex items-center gap-1.5 rounded-full px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call</span>
              </a>
            )}
            {waDigits && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold border border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Banner */}
      <section className="bg-gradient-to-r from-purple-700 via-emerald-700 to-teal-600 text-white py-8 sm:py-12 px-4">
        <div className="max-w-6xl mx-auto text-center space-y-2">
          <div className="inline-flex items-center gap-1.5 bg-white/20 backdrop-blur-sm rounded-full px-3.5 py-1 text-xs font-semibold uppercase tracking-wide">
            <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
            <span>Exclusive Deals</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-bold">{listing.brandName} — Offers</h1>
          <p className="text-xs sm:text-sm text-white/90 max-w-2xl mx-auto">
            Latest in-store promotions and special pricing available directly at {listing.brandName}.
          </p>
        </div>
      </section>

      {/* Offers Grid */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8 sm:py-12">
        {offers.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-200 p-8 sm:p-12 text-center space-y-4 max-w-xl mx-auto shadow-sm">
            <Tag className="w-10 h-10 text-gray-400 mx-auto" />
            <h2 className="text-lg font-bold text-gray-900">No Active Offers Right Now</h2>
            <p className="text-sm text-gray-500">
              Check back soon or contact {listing.brandName} directly for today&apos;s best prices.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link
                href={`/expo/${listing.slug}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 text-white px-5 py-2.5 text-sm font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                Visit Storefront
              </Link>
              {waDigits && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600 text-emerald-700 px-5 py-2.5 text-sm font-semibold"
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat on WhatsApp
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {offers.map((offer) => (
              <div
                key={offer.id}
                className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden flex flex-col"
              >
                {offer.imageUrl && (
                  <div className="relative h-48 sm:h-52 w-full bg-gray-100 overflow-hidden">
                    <img src={offer.imageUrl} alt={offer.title} className="w-full h-full object-cover" />
                    {offer.discountBadge && (
                      <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-bold px-3 py-1 shadow">
                        <Percent className="w-3 h-3" />
                        {offer.discountBadge}
                      </span>
                    )}
                  </div>
                )}

                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    {!offer.imageUrl && offer.discountBadge && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold px-3 py-1">
                        {offer.discountBadge}
                      </span>
                    )}
                    <h2 className="text-lg font-bold text-gray-900">{offer.title}</h2>
                    {offer.description && <p className="text-sm text-gray-600 leading-relaxed">{offer.description}</p>}

                    {(offer.expoPrice || offer.originalPrice) && (
                      <div className="flex items-baseline gap-2 pt-1">
                        {offer.expoPrice && (
                          <span className="text-xl font-bold text-emerald-600">
                            ₹{offer.expoPrice.toLocaleString('en-IN')}
                          </span>
                        )}
                        {offer.originalPrice && offer.originalPrice > (offer.expoPrice || 0) && (
                          <span className="text-sm text-gray-400 line-through">
                            ₹{offer.originalPrice.toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                    )}

                    {offer.validity && (
                      <div className="inline-flex items-center gap-1.5 text-xs text-gray-500 pt-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Valid until {offer.validity}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-gray-100 flex gap-2">
                    {phoneRaw && (
                      <a
                        href={telHref}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-bold"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Call
                      </a>
                    )}
                    {waDigits && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600 text-emerald-700 hover:bg-emerald-50 py-2.5 text-xs font-bold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-gray-900 text-white py-4 px-4 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-center sm:text-left">
          <span className="text-emerald-400 font-semibold">{listing.brandName}</span>
          <span className="text-gray-400">
            © {new Date().getFullYear()} {listing.brandName} • Powered by Tolee
          </span>
        </div>
      </footer>
    </div>
  );
}
