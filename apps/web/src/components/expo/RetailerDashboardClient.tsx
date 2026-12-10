'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { SHOW_PACKAGES } from '@/lib/expoFlags';
import { RETAIL_HIDE_SIDEBAR_KEY, RETAIL_SIDEBAR_EVENT } from '@/components/MainLayoutWrapper';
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
  Sparkles,
  UserPlus,
  LogOut,
  X,
  CheckCircle2,
  Receipt,
  ClipboardList,
} from 'lucide-react';
import { RetailerWebsiteAndCatalogTab } from './dashboard/RetailerWebsiteAndCatalogTab';
import { RetailerCustomersAndShootsTab } from './dashboard/RetailerCustomersAndShootsTab';
import { RetailerWhatsappCrmTab } from './dashboard/RetailerWhatsappCrmTab';
import { RetailerQrAndScratchTab } from './dashboard/RetailerQrAndScratchTab';
import { RetailerAnalyticsAndPackageTab } from './dashboard/RetailerAnalyticsAndPackageTab';
import { RetailerGstBillingTab } from './dashboard/RetailerGstBillingTab';
import RetailerQuotationTab from './dashboard/RetailerQuotationTab';
import { RetailerAiManagerDrawer } from './dashboard/RetailerAiManagerDrawer';
import { EXPO_GUIDED_TOUR_STEPS, ExpoGuidedDemoTour } from './dashboard/ExpoGuidedDemoTour';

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
  { id: 'whatsapp-crm', label: '9. WhatsApp CRM', icon: MessageSquare, entitlementKey: 'customerDashboard' },
  { id: 'qr-standee', label: '10. QR Code Standee', icon: QrCode, entitlementKey: 'qrStandee' },
  { id: 'scratch-cards', label: '11. Scratch Card Mgmt', icon: Gift, entitlementKey: 'scratchCard' },
  { id: 'gst-billing', label: '12. GST Billing', icon: Receipt },
  { id: 'quotation', label: '13. Quotation', icon: ClipboardList },
  { id: 'enquiries', label: '14. Enquiries & Leads', icon: Inbox },
  { id: 'website-analytics', label: '15. Website Analytics', icon: BarChart3 },
  { id: 'qr-analytics', label: '16. QR Scan Analytics', icon: QrCode, entitlementKey: 'qrStandee' },
  { id: 'campaign-reports', label: '17. Campaign Reports', icon: FileText, entitlementKey: 'monthlyReport' },
  { id: 'package-details', label: '18. Package Details', icon: Package },
  { id: 'package-expiry', label: '19. Package Expiry', icon: Clock },
  { id: 'support', label: '20. Support & Help', icon: LifeBuoy },
];

export function RetailerDashboardClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialSec = searchParams?.get('section') || 'overview';
  const preferDemo = searchParams?.get('demo') === '1' || searchParams?.get('demo') === 'true';

  const [activeSection, setActiveSection] = useState(initialSec);
  const [selectedListingId, setSelectedListingId] = useState<string>('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Guided Tour & Sales Lead Capture state
  const [tourOpen, setTourOpen] = useState(searchParams?.get('tour') === '1');
  const [tourStep, setTourStep] = useState(0);
  const [switchingPkg, setSwitchingPkg] = useState(false);
  const [showLeadModal, setShowLeadModal] = useState(false);
  const [retailAiOpen, setRetailAiOpen] = useState(false);
  const [hideMainMenu, setHideMainMenu] = useState(false);
  const [subPayBusy, setSubPayBusy] = useState<'MONTHLY' | 'YEARLY' | null>(null);
  const [subPayError, setSubPayError] = useState<string | null>(null);
  const [subPayOrderId, setSubPayOrderId] = useState<string | null>(searchParams?.get('order_id')?.trim() || null);
  const [renewalModalOpen, setRenewalModalOpen] = useState(false);

  useEffect(() => {
    try {
      setHideMainMenu(window.localStorage.getItem(RETAIL_HIDE_SIDEBAR_KEY) === '1');
    } catch {}
  }, []);

  useEffect(() => {
    if (!subPayOrderId) return;
    const iv = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/cashfree/listing-fee?orderId=${encodeURIComponent(subPayOrderId)}`, {
          cache: 'no-store',
        });
        const d = await res.json().catch(() => null);
        if (d?.success && d?.payment?.status === 'PAID') {
          setSubPayOrderId(null);
          setRenewalModalOpen(false);
          void loadOverview(selectedListingId || undefined);
        }
      } catch {}
    }, 4000);
    return () => window.clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subPayOrderId, selectedListingId]);

  const startSubscriptionCheckout = async (planType: 'MONTHLY' | 'YEARLY') => {
    const lid = selectedListingId || data?.listing?.id;
    if (!lid || subPayBusy) return;
    setSubPayBusy(planType);
    setSubPayError(null);
    try {
      const res = await fetch('/api/cashfree/listing-fee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planType, listingId: lid }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success || !d?.paymentSessionId) {
        setSubPayError(d?.error || 'Could not start payment checkout.');
        return;
      }
      setSubPayOrderId(d.orderId);
      const { load } = await import('@cashfreepayments/cashfree-js');
      const cashfree = await load({ mode: d.cashfreeEnv === 'production' ? 'production' : 'sandbox' });
      if (!cashfree) {
        setSubPayError('Could not load Cashfree checkout.');
        return;
      }
      await cashfree.checkout({ paymentSessionId: d.paymentSessionId, redirectTarget: '_self' });
    } catch {
      setSubPayError('Payment checkout could not be opened. Please try again.');
    } finally {
      setSubPayBusy(null);
    }
  };

  const toggleMainMenu = () => {
    const next = !hideMainMenu;
    setHideMainMenu(next);
    try {
      window.localStorage.setItem(RETAIL_HIDE_SIDEBAR_KEY, next ? '1' : '0');
      window.dispatchEvent(new Event(RETAIL_SIDEBAR_EVENT));
    } catch {}
  };
  const [leadSaving, setLeadSaving] = useState(false);
  const [leadSuccess, setLeadSuccess] = useState<string | null>(null);
  const [leadForm, setLeadForm] = useState({
    shopName: '',
    ownerName: '',
    phone: '',
    email: '',
    city: '',
    interestedPackage: 'gold',
    notes: '',
    consentGiven: false,
  });

  const loadOverview = async (lid?: string) => {
    setLoading(true);
    setOverviewError(null);
    try {
      const qs = new URLSearchParams();
      if (lid) qs.set('listingId', lid);
      if (preferDemo) qs.set('demo', '1');
      const query = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetch(`/api/expo/retailer/overview${query}`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        setData(json);
        if (json.listing?.id) setSelectedListingId(json.listing.id);
      } else {
        setOverviewError(json?.error || 'Could not load Retail Dashboard right now.');
      }
    } catch {
      setOverviewError('Network error while loading Retail Dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const trackDemoAction = (payload: Record<string, any>) => {
    if (!data?.isDemoMode) return;
    fetch('/api/expo/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'TRACK_EVENT', sessionId: data?.demoSessionId, ...payload }),
    }).catch(() => {});
  };

  const selectSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const params = new URLSearchParams(searchParams?.toString() || '');
    params.set('section', sectionId);
    router.replace(`/expo/dashboard?${params.toString()}`, { scroll: false });
    trackDemoAction({ section: sectionId });
  };

  const handleSwitchDemoPackage = async (packageSlug: string) => {
    setSwitchingPkg(true);
    try {
      const res = await fetch('/api/expo/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SWITCH_PACKAGE', packageSlug }),
      });
      const json = await res.json();
      if (json.success) {
        await loadOverview(listing?.id);
      }
    } finally {
      setSwitchingPkg(false);
    }
  };

  const handleExitDemo = async () => {
    await fetch('/api/expo/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'EXIT_DEMO_SESSION' }),
    }).catch(() => {});
    router.push('/expo/demo');
  };

  const handleSaveSalesLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadSaving(true);
    setLeadSuccess(null);
    try {
      const res = await fetch('/api/expo/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CAPTURE_SALES_LEAD', ...leadForm }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error || 'Could not save lead.');
      } else {
        setLeadSuccess('Interested shopkeeper lead recorded cleanly.');
        setLeadForm({
          shopName: '',
          ownerName: '',
          phone: '',
          email: '',
          city: '',
          interestedPackage: 'gold',
          notes: '',
          consentGiven: false,
        });
      }
    } finally {
      setLeadSaving(false);
    }
  };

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
  const isDemoMode = Boolean(data?.isDemoMode || listing?.isDemo);
  const packagesList = data?.packages || [];
  const kpis = data?.kpis || {};

  if (!listing) {
    if (overviewError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-black py-12 px-4">
          <div className="max-w-xl mx-auto bg-white dark:bg-zinc-900 rounded-3xl border border-rose-200 dark:border-rose-900 p-8 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 text-rose-600 mx-auto" />
            <h1 className="text-xl font-black">Unable to Load Retail Dashboard</h1>
            <p className="text-xs text-slate-500 leading-relaxed">{overviewError}</p>
            <button
              type="button"
              onClick={() => void loadOverview(selectedListingId || undefined)}
              className="px-5 py-2.5 rounded-xl bg-teal-600 text-white text-xs font-black"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-black py-12 px-4">
        <div className="max-w-xl mx-auto bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-8 text-center space-y-4">
          <Package className="w-12 h-12 text-teal-600 mx-auto" />
          <h1 className="text-2xl font-black">Retailer Growth Dashboard</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            No business store or Super Admin package assignment is linked to your account yet. Submit a listing, explore our live demo, or ask Super Admin to assign your Tolee Expo package.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link href="/expo/demo" className="px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-black">
              Explore Live Demo
            </Link>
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

  const tourHighlightSection = tourOpen ? EXPO_GUIDED_TOUR_STEPS[tourStep]?.section : null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-black text-slate-800 dark:text-zinc-100 py-5 px-4 sm:px-6 pb-24">
      <div className={`${hideMainMenu ? 'max-w-full' : 'max-w-7xl'} mx-auto space-y-5`}>
        {/* DEMO SALES CONTROL BAR */}
        {isDemoMode && (
          <div className="rounded-3xl bg-gradient-to-r from-amber-500 via-amber-400 to-teal-500 p-[2px] shadow-md">
            <div className="rounded-[22px] bg-slate-950 text-white px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase tracking-wider">
                    DEMO MODE • SAMPLE DATA ONLY
                  </span>
                  <span className="text-xs font-bold text-teal-300">
                    Isolated Sandbox — Safe for live shopkeeper demonstrations
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">
                  Real WhatsApp sends, real customer DBs &amp; production scratch rewards are disabled.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {SHOW_PACKAGES && packagesList.length > 0 && (
                  <select
                    disabled={switchingPkg}
                    value={listing.package?.slug || ''}
                    onChange={(e) => handleSwitchDemoPackage(e.target.value)}
                    aria-label="Preview Package Tier"
                    className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white font-bold"
                  >
                    {packagesList.map((p: any) => (
                      <option key={p.id} value={p.slug}>
                        Preview: {p.name} (₹{Number(p.price).toLocaleString('en-IN')})
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setTourStep(0);
                    setTourOpen(true);
                    selectSection('overview');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Guided Tour</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setLeadSuccess(null);
                    setShowLeadModal(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black inline-flex items-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Record Shop Lead</span>
                </button>

                {SHOW_PACKAGES && (
                  <Link
                    href="/expo/packages"
                    target="_blank"
                    className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black"
                  >
                    Book Real Package
                  </Link>
                )}

                <button
                  type="button"
                  onClick={handleExitDemo}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold inline-flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Exit</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Top Bar */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300">
                {SHOW_PACKAGES
                  ? assign
                    ? `${assign.packageNameSnapshot} (${assign.status})`
                    : 'No Package Assigned'
                  : 'CRM Dashboard Active'}
              </span>
              {isDemoMode && (
                <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  SAMPLE BUSINESS PROFILE
                </span>
              )}
              {entitlementState.daysRemaining !== null && (
                <span className="text-[11px] font-bold text-slate-500">
                  {entitlementState.daysRemaining >= 0
                    ? `${entitlementState.daysRemaining} days left`
                    : `Expired ${Math.abs(entitlementState.daysRemaining)}d ago`}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black mt-1">
              {listing.brandName} — {isDemoMode ? 'Live Demo Retailer Dashboard' : 'Retailer Dashboard'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {!isDemoMode && userListings.length > 1 && (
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
            {ent.aiManager && entitlementState.isActive && !isDemoMode && (
              <Link href="/ai-manager" className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" /> Tolee AI Manager
              </Link>
            )}
            <button
              type="button"
              onClick={toggleMainMenu}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 hover:bg-slate-100 text-slate-700 dark:text-zinc-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{hideMainMenu ? '☰ Show Menu' : '✕ Hide Menu'}</span>
            </button>
            <button
              type="button"
              onClick={() => setRetailAiOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" /> Retail AI Manager
            </button>
            <Link
              href={`/expo/${listing.slug}`}
              target="_blank"
              onClick={() => trackDemoAction({ openedMicrosite: true })}
              className="px-3.5 py-2 rounded-xl bg-slate-900 text-white font-bold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" /> {isDemoMode ? 'Open Sample Micro-Website' : 'Live Micro-Website'}
            </Link>
          </div>
        </div>

        {!isDemoMode && !entitlementState.isFrozen && entitlementState.isTrial && (
          <div className="p-3.5 rounded-2xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
            <span>
              24-Hour Free Trial Active
              {entitlementState.trialEndsAt
                ? ` — Ends ${new Date(entitlementState.trialEndsAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                : ''}
            </span>
            <button
              type="button"
              onClick={() => setRenewalModalOpen(true)}
              className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-black"
            >
              Subscribe (₹999/mo or ₹12,000/yr)
            </button>
          </div>
        )}

        {!isDemoMode && !entitlementState.isFrozen && entitlementState.renewalSoon && (
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Your Retail CRM plan expires in {Math.max(Number(entitlementState.daysRemaining || 0), 0)} day(s). Renew now to avoid account freeze.
            </span>
            <button
              type="button"
              onClick={() => setRenewalModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-black"
            >
              Renew Now (₹999/mo)
            </button>
          </div>
        )}

        {SHOW_PACKAGES && (entitlementState.isExpired || entitlementState.isSuspended || entitlementState.isInGracePeriod) && (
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
          {/* 17-Section Sidebar (responsive horizontal pills on mobile + vertical sidebar on lg) */}
          <aside className="lg:col-span-3 bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-3 h-fit flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
            {(SHOW_PACKAGES ? SECTIONS : SECTIONS.filter((s) => s.id !== 'package-details' && s.id !== 'package-expiry')).map((s) => {
              const Icon = s.icon;
              const locked = isSectionLocked(s.entitlementKey);
              const active = activeSection === s.id;
              const tourFocused = tourHighlightSection === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => selectSection(s.id)}
                  className={`shrink-0 lg:w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition text-left ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  } ${tourFocused ? 'ring-2 ring-amber-400 ring-offset-1 dark:ring-offset-zinc-900' : ''}`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{s.label}</span>
                  </span>
                  {locked && <Lock className="w-3 h-3 opacity-60 shrink-0 ml-1" />}
                </button>
              );
            })}
          </aside>

          {/* Active Panel */}
          <main className={`lg:col-span-9 space-y-5 ${tourHighlightSection === activeSection ? 'ring-2 ring-amber-400 rounded-3xl' : ''}`}>
            {activeSection === 'overview' && (
              <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-black">Business Overview — {listing.brandName}</h2>
                  {isDemoMode && (
                    <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                      SAMPLE DATA (DEMONSTRATION ONLY)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                  {[
                    { label: 'Micro Website Visitors', val: listing.microsite?.viewsCount || 0, color: 'text-slate-900 dark:text-white' },
                    { label: 'Unique Visitors', val: kpis.uniqueVisitors ?? 0, color: 'text-teal-600' },
                    { label: 'Product Views', val: kpis.productViews ?? 0, color: 'text-indigo-600' },
                    { label: 'Total Enquiries', val: listing._count?.enquiries || 0, color: 'text-teal-600' },
                    { label: 'QR Code Scans', val: listing.qrStandee?.totalScans || 0, color: 'text-amber-600' },
                    { label: 'New Followers', val: kpis.newFollowers ?? 0, color: 'text-emerald-600' },
                    { label: 'CRM Customers', val: listing._count?.customers || 0, color: 'text-emerald-600' },
                    { label: 'WhatsApp Campaigns', val: kpis.whatsappCampaigns ?? 0, color: 'text-sky-600' },
                    { label: 'Scratch Cards Issued', val: kpis.scratchCardsIssued ?? 0, color: 'text-amber-600' },
                    { label: 'Scratch Cards Redeemed', val: kpis.scratchCardsRedeemed ?? 0, color: 'text-emerald-600' },
                  ].map((m) => (
                    <div key={m.label} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 space-y-1">
                      <div className="text-[10px] uppercase font-bold text-slate-400">{m.label}</div>
                      <div className={`text-2xl font-black ${m.color}`}>{m.val}</div>
                      {isDemoMode && <div className="text-[9px] font-bold uppercase text-amber-600">Sample Data</div>}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <button onClick={() => selectSection('micro-website')} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 text-left hover:border-teal-500 transition">
                    <div className="font-black">Manage Micro-Website</div>
                    <p className="text-slate-500 mt-1">Edit products, services, gallery &amp; offers</p>
                  </button>
                  <button onClick={() => selectSection('qr-standee')} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 text-left hover:border-teal-500 transition">
                    <div className="font-black">Print QR Standee</div>
                    <p className="text-slate-500 mt-1">Download shop counter QR &amp; track scans</p>
                  </button>
                  <button onClick={() => selectSection('scratch-cards')} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 text-left hover:border-teal-500 transition">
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

            {activeSection === 'whatsapp-crm' && (
              <RetailerWhatsappCrmTab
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
                onNavigateSection={selectSection}
              />
            )}

            {activeSection === 'gst-billing' && (
              <RetailerGstBillingTab
                listing={listing}
                onNavigateSection={selectSection}
              />
            )}

            {activeSection === 'quotation' && (
              <RetailerQuotationTab
                listing={listing}
                onNavigateSection={selectSection}
              />
            )}

            {['website-analytics', 'qr-analytics', 'campaign-reports', 'package-details', 'package-expiry', 'support'].includes(activeSection) && (
              <RetailerAnalyticsAndPackageTab
                section={activeSection}
                listing={listing}
                entitlementState={entitlementState}
                packages={packagesList}
                onSwitchDemoPackage={isDemoMode ? handleSwitchDemoPackage : undefined}
              />
            )}
          </main>
        </div>
      </div>

      {/* Retail AI Manager In-Dashboard Drawer */}
      <RetailerAiManagerDrawer
        open={retailAiOpen}
        onClose={() => setRetailAiOpen(false)}
        listing={listing}
        onDataChanged={() => loadOverview(listing.id)}
        onNavigateSection={(sec) => selectSection(sec)}
      />

      {/* Optional Guided Tour */}
      {isDemoMode && tourOpen && (
        <ExpoGuidedDemoTour
          stepIndex={tourStep}
          onStepChange={setTourStep}
          onSkip={() => setTourOpen(false)}
          onOpenSection={selectSection}
        />
      )}

      {/* Sales Lead Capture Modal (with Shopkeeper Consent) */}
      {showLeadModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black">Record Interested Shopkeeper Lead</h3>
              <button onClick={() => setShowLeadModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Separate sales follow-up record stored safely apart from Demo Fashion Store data. Does not auto-activate a paid account.
            </p>
            {leadSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> {leadSuccess}
              </div>
            )}
            <form onSubmit={handleSaveSalesLead} className="space-y-2.5 text-xs">
              <input
                type="text"
                required
                placeholder="Shop / Business Name *"
                value={leadForm.shopName}
                onChange={(e) => setLeadForm({ ...leadForm, shopName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
              <input
                type="text"
                required
                placeholder="Shop Owner Name *"
                value={leadForm.ownerName}
                onChange={(e) => setLeadForm({ ...leadForm, ownerName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="tel"
                  required
                  placeholder="Mobile Number *"
                  value={leadForm.phone}
                  onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
                <input
                  type="text"
                  required
                  placeholder="City *"
                  value={leadForm.city}
                  onChange={(e) => setLeadForm({ ...leadForm, city: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
              </div>
              <input
                type="email"
                placeholder="Email (optional)"
                value={leadForm.email}
                onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
              <select
                value={leadForm.interestedPackage}
                onChange={(e) => setLeadForm({ ...leadForm, interestedPackage: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
              >
                {packagesList.map((p: any) => (
                  <option key={p.id} value={p.slug}>
                    Interested: {p.name} (₹{Number(p.price).toLocaleString('en-IN')})
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                placeholder="Follow-up notes..."
                value={leadForm.notes}
                onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
              <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-zinc-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={leadForm.consentGiven}
                  onChange={(e) => setLeadForm({ ...leadForm, consentGiven: e.target.checked })}
                  className="mt-0.5"
                />
                <span>Shop owner gave explicit consent for Tolee Expo team to contact regarding onboarding.</span>
              </label>
              <button
                type="submit"
                disabled={leadSaving}
                className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black"
              >
                {leadSaving ? 'Saving...' : 'Save Sales Follow-Up Lead'}
              </button>
            </form>
          </div>
        </div>
      )}
      {((!isDemoMode && entitlementState.isFrozen) || renewalModalOpen) && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    {entitlementState.isFrozen
                      ? 'Your Free Trial / Plan Has Expired'
                      : 'Choose Your Retail CRM Plan'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {entitlementState.isFrozen
                      ? 'Your Retail CRM & dashboard are frozen, but your data and microsite stay safe. Pay to unlock immediately.'
                      : 'Extend your Retail CRM access seamlessly with monthly or yearly billing.'}
                  </p>
                </div>
              </div>
              {!entitlementState.isFrozen && (
                <button
                  type="button"
                  onClick={() => setRenewalModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {subPayError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {subPayError}
              </div>
            )}

            {subPayOrderId && (
              <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>Waiting for Cashfree webhook confirmation ({subPayOrderId})...</span>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={Boolean(subPayBusy)}
                onClick={() => void startSubscriptionCheckout('MONTHLY')}
                className="w-full py-3 px-4 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-black text-sm disabled:opacity-60"
              >
                {subPayBusy === 'MONTHLY'
                  ? 'Opening Cashfree Checkout...'
                  : 'Continue using — Pay ₹999/month'}
              </button>

              <button
                type="button"
                disabled={Boolean(subPayBusy)}
                onClick={() => void startSubscriptionCheckout('YEARLY')}
                className="w-full py-3 px-4 rounded-2xl border-2 border-teal-600 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 font-black text-sm disabled:opacity-60"
              >
                {subPayBusy === 'YEARLY'
                  ? 'Opening Cashfree Checkout...'
                  : 'Go for yearly package ₹12,000/year'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
