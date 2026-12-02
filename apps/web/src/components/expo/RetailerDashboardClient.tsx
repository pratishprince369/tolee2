'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  LayoutDashboard,
  Globe,
  ShoppingBag,
  Image as ImageIcon,
  Tag,
  Users,
  Send,
  MessageSquare,
  QrCode,
  Gift,
  Inbox,
  BarChart3,
  FileText,
  Package,
  Clock,
  LifeBuoy,
  AlertTriangle,
  Lock,
  ExternalLink,
  Loader2,
  Bot,
} from 'lucide-react';
import { RetailerWebsiteAndCatalogTab } from './dashboard/RetailerWebsiteAndCatalogTab';
import { RetailerCustomersAndShootsTab } from './dashboard/RetailerCustomersAndShootsTab';
import { RetailerQrAndScratchTab } from './dashboard/RetailerQrAndScratchTab';
import { RetailerAnalyticsAndPackageTab } from './dashboard/RetailerAnalyticsAndPackageTab';

const SECTIONS: Array<{
  id: string;
  label: string;
  icon: any;
  entitlementKey?: string;
}> = [
  { id: 'overview', label: '1. Business Overview', icon: LayoutDashboard },
  { id: 'micro-website', label: '2. My Micro Website', icon: Globe, entitlementKey: 'microWebsite' },
  { id: 'products-services', label: '3. Products & Services', icon: ShoppingBag, entitlementKey: 'microWebsite' },
  { id: 'gallery', label: '4. Gallery', icon: ImageIcon, entitlementKey: 'microWebsite' },
  { id: 'offers', label: '5. Offers & Promotions', icon: Tag, entitlementKey: 'microWebsite' },
  { id: 'customers', label: '6. Customer Management', icon: Users, entitlementKey: 'customerDashboard' },
  { id: 'tolee-shoot', label: '7. Tolee Shoot', icon: Send, entitlementKey: 'toleeShoot' },
  { id: 'whatsapp-shoot', label: '8. WhatsApp Shoot', icon: MessageSquare, entitlementKey: 'whatsappShoot' },
  { id: 'qr-standee', label: '9. QR Code Standee', icon: QrCode, entitlementKey: 'qrStandee' },
  { id: 'scratch-cards', label: '10. Scratch Card Mgmt', icon: Gift, entitlementKey: 'scratchCard' },
  { id: 'enquiries', label: '11. Enquiries & Leads', icon: Inbox },
  { id: 'website-analytics', label: '12. Website Analytics', icon: BarChart3 },
  { id: 'qr-analytics', label: '13. QR Scan Analytics', icon: QrCode, entitlementKey: 'qrStandee' },
  { id: 'campaign-reports', label: '14. Campaign Reports', icon: FileText, entitlementKey: 'monthlyReport' },
  { id: 'package-details', label: '15. Package Details', icon: Package },
  { id: 'package-expiry', label: '16. Package Expiry', icon: Clock },
  { id: 'support', label: '17. Support & Help', icon: LifeBuoy },
];

export function RetailerDashboardClient() {
  const searchParams = useSearchParams();
  const initialSec = searchParams?.get('section') || 'overview';
  const [activeSection, setActiveSection] = useState(initialSec);
  const [selectedListingId, setSelectedListingId] = useState<string>('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const loadOverview = async (lid?: string) => {
    setLoading(true);
    try {
      const qs = lid ? `?listingId=${encodeURIComponent(lid)}` : '';
      const res = await fetch(`/api/expo/retailer/overview${qs}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success) {
        setData(json);
        if (json.listing?.id) setSelectedListingId(json.listing.id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  if (loading && !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-black">
        <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
      </div>
    );
  }

  const listing = data?.listing;
  const userListings = data?.userListings || [];
  const entitlementState = data?.entitlementState || {};
  const ent = entitlementState?.entitlements || {};
  const assign = entitlementState?.assignment;

  if (!listing) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-black py-12 px-4">
        <div className="max-w-xl mx-auto bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-8 text-center space-y-4">
          <Package className="w-12 h-12 text-teal-600 mx-auto" />
          <h1 className="text-2xl font-black">Retailer Growth Dashboard</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            No business store or Super Admin package assignment is linked to your account yet. Submit a listing or ask Super Admin to assign your Tolee Expo package to your registered email.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link href="/expo/my-listings/create" className="px-5 py-2.5 rounded-xl bg-teal-600 text-white text-xs font-black">
              Create Expo Storefront
            </Link>
            <Link href="/expo" className="px-5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold">
              Browse Tolee Expo
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isSectionLocked = (key?: string) => {
    if (!key) return false;
    if (!entitlementState?.hasAssignment) return false;
    return !ent[key];
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-black text-slate-800 dark:text-zinc-100 py-6 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Bar */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300">
                {assign ? `${assign.packageNameSnapshot} (${assign.status})` : 'No Package Assigned'}
              </span>
              {entitlementState.daysRemaining !== null && (
                <span className="text-[11px] font-bold text-slate-500">
                  {entitlementState.daysRemaining >= 0
                    ? `${entitlementState.daysRemaining} days left`
                    : `Expired ${Math.abs(entitlementState.daysRemaining)}d ago`}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black mt-1">{listing.brandName} — Retailer Dashboard</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {userListings.length > 1 && (
              <select
                value={selectedListingId}
                onChange={(e) => loadOverview(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
              >
                {userListings.map((ul: any) => (
                  <option key={ul.id} value={ul.id}>{ul.brandName}</option>
                ))}
              </select>
            )}
            {ent.aiManager && entitlementState.isActive && (
              <Link href="/ai-manager" className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" /> Tolee AI Manager
              </Link>
            )}
            <Link href={`/expo/${listing.slug}`} target="_blank" className="px-3.5 py-2 rounded-xl bg-slate-900 text-white font-bold inline-flex items-center gap-1.5">
              <ExternalLink className="w-3.5 h-3.5" /> Live Micro-Website
            </Link>
          </div>
        </div>

        {(entitlementState.isExpired || entitlementState.isSuspended || entitlementState.isInGracePeriod) && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {entitlementState.isSuspended
                ? `Package suspended${assign?.suspensionReason ? `: ${assign.suspensionReason}` : ''}. Historical data is preserved.`
                : entitlementState.isInGracePeriod
                  ? 'Your package has entered the grace window. Renew soon — customer CRM & reports stay preserved.'
                  : 'Your package has expired. Historical records & reports remain accessible; bulk marketing & new campaigns are paused until renewal.'}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* 17-Section Sidebar */}
          <aside className="lg:col-span-3 bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-3 h-fit space-y-1">
            {SECTIONS.map((s) => {
              const Icon = s.icon;
              const locked = isSectionLocked(s.entitlementKey);
              const active = activeSection === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => setActiveSection(s.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition text-left ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{s.label}</span>
                  </span>
                  {locked && <Lock className="w-3 h-3 opacity-60 shrink-0" />}
                </button>
              );
            })}
          </aside>

          {/* Active Panel */}
          <main className="lg:col-span-9 space-y-5">
            {activeSection === 'overview' && (
              <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
                <h2 className="text-lg font-black">Business Overview — {listing.brandName}</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Microsite Views</div>
                    <div className="text-2xl font-black mt-1">{listing.microsite?.viewsCount || 0}</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Total Enquiries</div>
                    <div className="text-2xl font-black mt-1 text-teal-600">{listing._count?.enquiries || 0}</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                    <div className="text-[10px] uppercase font-bold text-slate-400">CRM Customers</div>
                    <div className="text-2xl font-black mt-1 text-emerald-600">{listing._count?.customers || 0}</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                    <div className="text-[10px] uppercase font-bold text-slate-400">QR Standee Scans</div>
                    <div className="text-2xl font-black mt-1 text-amber-600">{listing.qrStandee?.totalScans || 0}</div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <button onClick={() => setActiveSection('micro-website')} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 text-left hover:border-teal-500 transition">
                    <div className="font-black">Manage Micro-Website</div>
                    <p className="text-slate-500 mt-1">Edit products, services, gallery &amp; offers</p>
                  </button>
                  <button onClick={() => setActiveSection('qr-standee')} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 text-left hover:border-teal-500 transition">
                    <div className="font-black">Print QR Standee</div>
                    <p className="text-slate-500 mt-1">Download shop counter QR &amp; track scans</p>
                  </button>
                  <button onClick={() => setActiveSection('scratch-cards')} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 text-left hover:border-teal-500 transition">
                    <div className="font-black">Issue Scratch Card</div>
                    <p className="text-slate-500 mt-1">Send customer purchase rewards by mobile</p>
                  </button>
                </div>
              </div>
            )}

            {['micro-website', 'products-services', 'gallery', 'offers'].includes(activeSection) && (
              <RetailerWebsiteAndCatalogTab
                section={activeSection}
                listing={listing}
                entitlementState={entitlementState}
                onReload={() => loadOverview(listing.id)}
              />
            )}

            {['customers', 'tolee-shoot', 'whatsapp-shoot'].includes(activeSection) && (
              <RetailerCustomersAndShootsTab
                section={activeSection}
                listing={listing}
                entitlementState={entitlementState}
              />
            )}

            {['qr-standee', 'scratch-cards', 'enquiries'].includes(activeSection) && (
              <RetailerQrAndScratchTab
                section={activeSection}
                listing={listing}
                entitlementState={entitlementState}
                onReload={() => loadOverview(listing.id)}
              />
            )}

            {['website-analytics', 'qr-analytics', 'campaign-reports', 'package-details', 'package-expiry', 'support'].includes(activeSection) && (
              <RetailerAnalyticsAndPackageTab
                section={activeSection}
                listing={listing}
                entitlementState={entitlementState}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
