'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Play,
  KeyRound,
  Store,
  ShieldCheck,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  ArrowRight,
  Lock,
  Copy,
  AlertTriangle,
  Users,
  QrCode,
  Gift,
  BarChart3,
  MessageSquare,
  Send,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ToleeExpoDemoLandingPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [meta, setMeta] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [selectedPkg, setSelectedPkg] = useState<string>('platinum');
  const [salespersonName, setSalespersonName] = useState('');
  const [salespersonId, setSalespersonId] = useState('');
  const [showCredsModal, setShowCredsModal] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/expo/demo', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setMeta(d);
          if (d.activePackage?.slug) setSelectedPkg(d.activePackage.slug);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const handleStartLiveDemo = async (withTour = true) => {
    setStarting(true);
    setStartError(null);
    try {
      const res = await fetch('/api/expo/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'START_DEMO_SESSION',
          packageSlug: selectedPkg,
          salespersonName: salespersonName.trim() || undefined,
          salespersonId: salespersonId.trim() || undefined,
          tour: withTour,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStartError(data.error || 'Unable to start demo session.');
        return;
      }
      router.push(data.redirectUrl || '/expo/dashboard?demo=1&tour=1');
    } catch (err: any) {
      setStartError(err?.message || 'Network error starting live demo.');
    } finally {
      setStarting(false);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 1800);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-black">
        <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
      </div>
    );
  }

  const packages = meta?.packages || [];
  const demoDisabled = meta && meta.isEnabled === false;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-black text-slate-900 dark:text-zinc-100 py-8 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Breadcrumb */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link href="/expo" className="font-bold text-slate-500 hover:text-teal-600">
            ← Back to Tolee Expo
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/expo/packages"
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-800 font-bold hover:bg-white dark:hover:bg-zinc-900"
            >
              Compare Packages
            </Link>
            <Link
              href={`/expo/${meta?.demoListingSlug || 'demo-fashion-store'}`}
              target="_blank"
              className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-bold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Sample Micro-Website
            </Link>
          </div>
        </div>

        {(demoDisabled || searchParams?.get('disabled') === '1') && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Live Demo access is currently paused by Super Admin. You can still browse packages below.</span>
          </div>
        )}

        {/* HERO CARD */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-teal-900 to-emerald-800 text-white p-6 sm:p-10 shadow-xl">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 border border-white/20 text-[11px] font-black uppercase tracking-wider text-amber-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>LIVE RETAILER DEMO EXPERIENCE • SAMPLE BUSINESS DATA</span>
            </div>

            <h1 className="text-2xl sm:text-4xl font-black tracking-tight">
              Experience Tolee Expo Retailer Dashboard
            </h1>

            <p className="text-sm sm:text-base text-teal-100 leading-relaxed">
              Explore how your shop can manage its micro-website, customers, enquiries, QR promotions, WhatsApp campaigns and scratch-card rewards — all from one dashboard.
            </p>

            {/* Salesperson Context + Tier Selection */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
              <div>
                <label className="block text-[10px] uppercase font-bold text-teal-200 mb-1">
                  Package Preview Tier
                </label>
                <select
                  value={selectedPkg}
                  onChange={(e) => setSelectedPkg(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/10 border border-white/25 text-white font-bold focus:outline-none [&>option]:text-slate-900"
                >
                  {packages.map((p: any) => (
                    <option key={p.id} value={p.slug}>
                      {p.name} (₹{Number(p.price).toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase font-bold text-teal-200 mb-1">
                  Salesperson Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Rahul Verma"
                  value={salespersonName}
                  onChange={(e) => setSalespersonName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/10 border border-white/25 text-white placeholder:text-teal-200/70 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase font-bold text-teal-200 mb-1">
                  Salesperson ID / Code (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. EMP-104"
                  value={salespersonId}
                  onChange={(e) => setSalespersonId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/10 border border-white/25 text-white placeholder:text-teal-200/70 focus:outline-none"
                />
              </div>
            </div>

            {startError && (
              <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-300/40 text-xs font-bold text-rose-100">
                {startError}
              </div>
            )}

            {/* Primary Dual CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                type="button"
                disabled={starting || demoDisabled}
                onClick={() => handleStartLiveDemo(true)}
                className="px-6 py-3 h-auto rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm shadow-lg inline-flex items-center gap-2"
              >
                {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-slate-950" />}
                <span>Explore Live Demo</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCredsModal((v) => !v)}
                className="px-5 py-3 h-auto rounded-xl bg-white/10 hover:bg-white/20 border-white/30 text-white font-bold text-xs inline-flex items-center gap-2"
              >
                <KeyRound className="w-4 h-4 text-amber-300" />
                <span>View Demo Login Credentials</span>
              </Button>

              <Link
                href={`/expo/${meta?.demoListingSlug || 'demo-fashion-store'}`}
                target="_blank"
                className="px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Store className="w-4 h-4 text-teal-300" />
                <span>Open Demo Micro-Website</span>
              </Link>
            </div>
          </div>
        </div>

        {/* AUTHORIZED CREDENTIALS PANEL */}
        {showCredsModal && (
          <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-black flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-teal-600" />
                <span>Demo Retailer Login Credentials (Authorized Sales Workflow)</span>
              </h2>
              <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                DEMO TENANT ISOLATED
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 space-y-2">
                <div className="text-[10px] uppercase font-bold text-slate-400">Dedicated Demo Retailer Account</div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-500">Email:</span>{' '}
                    <strong className="font-mono text-slate-900 dark:text-white">{meta?.demoEmail || 'demo.retailer@tolee.in'}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(meta?.demoEmail || 'demo.retailer@tolee.in', 'email')}
                    className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-zinc-700 font-bold text-[10px] inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> {copiedField === 'email' ? 'Copied' : 'Copy'}
                  </button>
                </div>

                {meta?.authorizedCredentials?.password ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div>
                      <span className="text-slate-500">Password:</span>{' '}
                      <strong className="font-mono text-teal-700 dark:text-teal-300">
                        {meta.authorizedCredentials.password}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(meta.authorizedCredentials.password, 'pwd')}
                      className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-zinc-700 font-bold text-[10px] inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> {copiedField === 'pwd' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      For security, the demo password is only visible to authorized Super Admin sessions inside{' '}
                      <Link href="/super-admin/expo" className="underline font-bold">
                        Super Admin → Expo → Demo Management
                      </Link>
                      . Field salespeople can enter immediately without a password using{' '}
                      <strong>Explore Live Demo</strong> above.
                    </span>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 space-y-2.5 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase font-bold text-slate-400">2 Ways Salespeople Can Start Demo</div>
                  <p className="text-slate-600 dark:text-zinc-300">
                    1) Click <strong>Explore Live Demo</strong> for one-click controlled access with guided shopkeeper tour.<br />
                    2) Sign in via Tolee Login with the Demo Retailer Email &amp; Super Admin password.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/auth/signin?callbackUrl=/expo/dashboard"
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold inline-flex items-center gap-1.5"
                  >
                    <span>Login via Sign In</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    type="button"
                    disabled={demoDisabled || starting}
                    onClick={() => handleStartLiveDemo(false)}
                    className="px-4 py-2 rounded-xl bg-teal-600 text-white font-bold"
                  >
                    Open Dashboard Directly
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* WHAT SHOP OWNERS WILL SEE */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-black">Sample Storefront Included: Demo Fashion Store (Mumbai)</h2>
              <p className="text-xs text-slate-500">
                Everything runs in isolated Demo Mode — safe to edit products, simulate shoots, scratch cards &amp; test QR scans with zero production impact.
              </p>
            </div>
            <span className="text-[11px] font-black px-3 py-1 rounded-full bg-teal-100 text-teal-800">
              7 Modules Ready to Demonstrate
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {[
              { icon: Store, title: 'Shop Micro-Website & Catalog', desc: 'Logo, banners, timings, WhatsApp button, 6 sample fashion items, gallery & live demo editing.' },
              { icon: Users, title: 'Customer Management (CRM)', desc: 'Fictional shopper directory with enquiry, QR follow & scratch reward history.' },
              { icon: Send, title: 'Tolee Shoot Preview', desc: 'Simulate targeted in-app broadcasts to opted-in followers (no real messages sent).' },
              { icon: MessageSquare, title: 'WhatsApp Shoot Interface', desc: 'Sample campaign builder & Cloud API/QR connection explainer clearly labeled DEMO MODE.' },
              { icon: QrCode, title: 'QR Code Standee (DEMO-FASHION-QR)', desc: 'Dedicated shop counter QR standee opening the Demo Fashion Store micro-website.' },
              { icon: Gift, title: 'Scratch Card Loyalty Flow', desc: 'Issue sample demo rewards and test interactive scratch reveal marked DEMO REWARD.' },
              { icon: BarChart3, title: 'Business & QR Analytics', desc: '14-day sample charts with Today / 7d / 30d / 90d / Custom filters labeled SAMPLE DATA.' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="p-4 rounded-2xl border border-slate-100 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-800/30 space-y-1.5">
                  <div className="font-black flex items-center gap-2 text-slate-900 dark:text-white">
                    <Icon className="w-4 h-4 text-teal-600" />
                    <span>{item.title}</span>
                  </div>
                  <p className="text-slate-500 dark:text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* PACKAGE COMPARISON PREVIEW */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-black">Tolee Expo Packages (Live Super Admin Pricing)</h2>
              <p className="text-xs text-slate-500">Select any package below to preview its features inside the Live Demo Dashboard.</p>
            </div>
            <Link href="/expo/my-listings/create" className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-black">
              Register New Storefront →
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {packages.map((pkg: any) => {
              const features = Array.isArray(pkg.features) ? pkg.features : [];
              const active = selectedPkg === pkg.slug;
              return (
                <div
                  key={pkg.id}
                  className={`rounded-2xl p-5 border-2 flex flex-col justify-between transition ${
                    active ? 'border-teal-500 bg-teal-50/40 dark:bg-teal-950/20' : 'border-slate-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="space-y-2">
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-400 text-slate-950">
                      {pkg.tier}
                    </span>
                    <h3 className="text-base font-black">{pkg.name}</h3>
                    <div className="text-2xl font-black text-teal-600 dark:text-teal-400">
                      ₹{Number(pkg.price).toLocaleString('en-IN')}/-
                    </div>
                    <div className="text-[11px] text-slate-500">{pkg.durationDays} Days Validity</div>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-zinc-300 pt-2 border-t border-slate-100 dark:border-zinc-800">
                      {features.slice(0, 6).map((f: string, idx: number) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                      {features.length > 6 && (
                        <li className="text-[11px] font-bold text-teal-600">+{features.length - 6} more benefits</li>
                      )}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedPkg(pkg.slug)}
                    className={`mt-4 w-full py-2 rounded-xl text-xs font-black transition ${
                      active ? 'bg-teal-600 text-white' : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {active ? 'Selected for Demo' : 'Preview This Tier'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
