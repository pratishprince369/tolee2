import React from 'react';
import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { ensureDefaultExpoPackages, normalizeEntitlements } from '@/lib/expoEntitlements';
import { EXPO_CONTACT } from '../data/listings';
import { CheckCircle2, Play, PlusCircle, PhoneCall, Sparkles } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function ExpoPackagesPage() {
  await ensureDefaultExpoPackages();
  const packages = await prisma.expoPackage.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
  });

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-black text-slate-900 dark:text-zinc-100 py-8 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link href="/expo" className="font-bold text-slate-500 hover:text-teal-600">
            ← Back to Tolee Expo
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/expo/demo"
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black inline-flex items-center gap-1.5 shadow-sm"
            >
              <Play className="w-3.5 h-3.5 fill-slate-950" />
              <span>LIVE DEMO — Explore Retailer Dashboard</span>
            </Link>
            <Link
              href="/expo/my-listings/create"
              className="px-4 py-2 rounded-xl bg-teal-600 text-white font-black inline-flex items-center gap-1.5"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Book Package</span>
            </Link>
          </div>
        </div>

        {/* Hero Pitch + Demo CTA */}
        <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-teal-900 to-teal-700 text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-xl">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-amber-300 text-[11px] font-black uppercase">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Tolee Expo B2C Retailer Plans</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black">
              Choose the Right Growth Plan for Your Store
            </h1>
            <p className="text-xs sm:text-sm text-teal-100">
              All packages include 1-year validity, your branded Micro-Website on Tolee, CRM Customer Dashboard, QR Standee, Tolee Shoot, WhatsApp Shoot, Scratch Cards &amp; AI Manager. Want to see how it works first?
            </p>
          </div>

          <Link
            href="/expo/demo"
            className="shrink-0 px-5 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center justify-center gap-2 shadow-lg transition"
          >
            <Play className="w-4 h-4 fill-slate-950" />
            <span>LIVE DEMO — Explore Retailer Dashboard</span>
          </Link>
        </div>

        {/* Package Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {packages.map((pkg) => {
            const features = Array.isArray(pkg.features) ? (pkg.features as string[]) : [];
            const ent = normalizeEntitlements(pkg.entitlements);
            return (
              <div
                key={pkg.id}
                className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 flex flex-col justify-between shadow-sm"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950">
                      {pkg.tier}
                    </span>
                    <span className="text-[11px] font-bold text-slate-400">{pkg.durationDays} Days</span>
                  </div>
                  <h2 className="text-xl font-black">{pkg.name}</h2>
                  <div className="text-3xl font-black text-teal-600 dark:text-teal-400">
                    ₹{Number(pkg.price).toLocaleString('en-IN')}/-
                  </div>
                  {pkg.description && <p className="text-xs text-slate-500">{pkg.description}</p>}

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 text-[11px] font-bold space-y-1">
                    <div>Sponsored Ads: {ent.sponsoredAdsMonths} Months Free</div>
                    <div>PR News Sites: {ent.prSitesCount} Sites</div>
                    <div>YouTube &amp; Meta Boost: {ent.youtubeBoostDays}d YT / {ent.metaBoostDays}d Meta</div>
                  </div>

                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-zinc-300 pt-2 border-t border-slate-100 dark:border-zinc-800">
                    {features.map((f, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-5 space-y-2">
                  <Link
                    href="/expo/my-listings/create"
                    className="block w-full text-center py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black text-xs"
                  >
                    Select &amp; Book Package
                  </Link>
                  <Link
                    href="/expo/demo"
                    className="block w-full text-center py-2 rounded-xl border border-slate-200 dark:border-zinc-700 font-bold text-xs hover:bg-slate-50 dark:hover:bg-zinc-800"
                  >
                    Try in Live Demo →
                  </Link>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom Sales & Demo Callout */}
        <div className="rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-black">Want a Guided Walkthrough Before Buying?</h3>
            <p className="text-xs text-slate-500">Launch the Demo Fashion Store dashboard or speak directly with Tolee Expo Sales ({EXPO_CONTACT.displayPhone}).</p>
          </div>
          <div className="flex flex-wrap gap-2.5 text-xs">
            <Link href="/expo/demo" className="px-4 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-black">
              Explore Live Demo
            </Link>
            <a
              href={`https://wa.me/${EXPO_CONTACT.phone}?text=Hello%20Tolee%20Team,%20I%20saw%20the%20Expo%20packages%20and%20would%20like%20to%20book%20one.`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl bg-slate-900 text-white font-bold inline-flex items-center gap-1.5"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>Contact Sales</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
