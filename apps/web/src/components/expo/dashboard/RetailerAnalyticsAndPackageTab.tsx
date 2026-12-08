'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3, QrCode, FileText, Package, Clock, LifeBuoy, ExternalLink, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SHOW_PACKAGES } from '@/lib/expoFlags';

export function RetailerAnalyticsAndPackageTab({
  section,
  listing,
  entitlementState,
  packages = [],
  onSwitchDemoPackage,
}: {
  section: string;
  listing: any;
  entitlementState: any;
  packages?: any[];
  onSwitchDemoPackage?: (packageSlug: string) => void;
}) {
  const isDemo = Boolean(listing?.isDemo);
  const [range, setRange] = useState('30d');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [analytics, setAnalytics] = useState<any>(null);

  const loadAnalytics = async () => {
    const params = new URLSearchParams({ listingId: listing.id, range });
    if (range === 'custom' && fromDate) params.set('from', fromDate);
    if (range === 'custom' && toDate) params.set('to', toDate);
    const res = await fetch(`/api/expo/retailer/analytics?${params.toString()}`);
    const data = await res.json();
    if (data.success) setAnalytics(data);
  };

  useEffect(() => {
    if (!listing?.id) return;
    if (['website-analytics', 'qr-analytics', 'campaign-reports'].includes(section)) {
      loadAnalytics();
    }
  }, [section, listing?.id, range]);

  const filterBar = (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {[
        { id: 'today', label: 'Today' },
        { id: '7d', label: 'Last 7 Days' },
        { id: '30d', label: 'Last 30 Days' },
        { id: '90d', label: 'Last 90 Days' },
        { id: 'custom', label: 'Custom' },
      ].map((r) => (
        <button
          key={r.id}
          onClick={() => setRange(r.id)}
          className={`px-3 py-1 rounded-xl font-bold ${range === r.id ? 'bg-teal-600 text-white' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600'}`}
        >
          {r.label}
        </button>
      ))}
      {range === 'custom' && (
        <>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-2 py-1 rounded-lg border text-xs" />
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-2 py-1 rounded-lg border text-xs" />
          <Button variant="outline" onClick={loadAnalytics} className="text-xs rounded-xl py-1 px-3">Apply</Button>
        </>
      )}
    </div>
  );

  if (section === 'website-analytics') {
    const wa = analytics?.websiteAnalytics || {};
    const cust = analytics?.customerAnalytics || {};
    const ca = analytics?.campaignAnalytics || {};
    const daily = analytics?.dailySeries || [];
    const maxVisits = Math.max(1, ...daily.map((d: any) => d.visitors || 0));
    const totalScratchActivity = Object.values(ca.scratchSummary || {}).reduce((sum: number, n: any) => sum + Number(n || 0), 0);

    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-black flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-teal-600" />
              <span>Micro Website &amp; Business Analytics</span>
            </h2>
            {isDemo && (
              <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                SAMPLE DATA (DEMO)
              </span>
            )}
          </div>
          {filterBar}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          {[
            { label: 'Total Page Views (Period)', value: wa.totalPageViews ?? 0 },
            { label: 'Unique Visitors', value: wa.uniqueVisitors ?? 0 },
            { label: 'Product Views', value: wa.productViews ?? 0 },
            { label: 'Enquiries Submitted', value: wa.enquirySubmissions ?? 0 },
            { label: 'QR Attributed Visits', value: wa.qrAttributedVisits ?? 0 },
            { label: 'Customer Acquisition', value: cust.newCustomers ?? 0 },
            { label: 'Scratch Card Activity', value: totalScratchActivity },
            { label: 'WhatsApp Clicks', value: wa.whatsappClicks ?? 0 },
          ].map((m) => (
            <div key={m.label} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
              <div className="text-[10px] text-slate-400 uppercase font-bold">{m.label}</div>
              <div className="text-xl font-black mt-1">{m.value}</div>
              {isDemo && <div className="text-[9px] font-bold uppercase text-amber-600 mt-0.5">Sample Data</div>}
            </div>
          ))}
        </div>

        {/* Daily Activity Bar Chart */}
        {daily.length > 0 && (
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/40 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-black uppercase text-slate-400">
              <span>Daily Website Visitors &amp; QR Trend</span>
              {isDemo && <span className="text-amber-600">Demonstration Series</span>}
            </div>
            <div className="flex items-end gap-1.5 h-28 pt-2">
              {daily.map((d: any) => {
                const hPct = Math.max(12, Math.round(((d.visitors || 0) / maxVisits) * 100));
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-1 group" title={`${d.date}: ${d.visitors} visitors, ${d.productViews} product views, ${d.qrScans} QR scans`}>
                    <div className="w-full flex items-end justify-center h-20">
                      <div
                        style={{ height: `${hPct}%` }}
                        className="w-full max-w-[26px] rounded-t-lg bg-teal-600 group-hover:bg-amber-400 transition-colors"
                      />
                    </div>
                    <span className="text-[9px] font-bold text-slate-400">{d.date.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="text-xs space-y-1.5">
          <div className="font-black text-slate-400 uppercase text-[10px]">Traffic Sources</div>
          {(wa.trafficSources || []).map((t: any) => (
            <div key={t.source} className="flex justify-between p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/40">
              <span>{t.source}</span>
              <strong>{t.count}</strong>
            </div>
          ))}
          {(wa.trafficSources || []).length === 0 && <p className="text-slate-500">No session source records for this range yet.</p>}
        </div>
      </div>
    );
  }

  if (section === 'qr-analytics') {
    const qa = analytics?.qrAnalytics || {};
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-black flex items-center gap-2">
              <QrCode className="w-4 h-4 text-teal-600" />
              <span>QR Standee Scan &amp; Follow Attribution Analytics</span>
            </h2>
            {isDemo && (
              <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                SAMPLE DATA (DEMO)
              </span>
            )}
          </div>
          {filterBar}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          {[
            { label: 'Lifetime Total Scans', value: qa.lifetimeTotalScans ?? 0 },
            { label: 'Lifetime Unique Visitors', value: qa.lifetimeUniqueScans ?? 0 },
            { label: 'Repeat Scans', value: qa.lifetimeRepeatScans ?? 0 },
            { label: 'QR Scans (Selected Range)', value: qa.periodTotalScans ?? 0 },
            { label: 'QR Attributed Follows', value: qa.attributedFollows ?? 0 },
            { label: 'QR Attributed Enquiries', value: qa.attributedEnquiries ?? 0 },
          ].map((m) => (
            <div key={m.label} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
              <div className="text-[10px] text-slate-400 uppercase font-bold">{m.label}</div>
              <div className="text-xl font-black mt-1">{m.value}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'campaign-reports') {
    const ca = analytics?.campaignAnalytics || {};
    const wa = analytics?.websiteAnalytics || {};
    const cust = analytics?.customerAnalytics || {};
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-black flex items-center gap-2">
            <FileText className="w-4 h-4 text-teal-600" />
            <span>Campaign &amp; Monthly Performance Report</span>
          </h2>
          <div className="flex items-center gap-2">
            {filterBar}
            <Button variant="outline" onClick={() => window.print()} className="text-xs rounded-xl font-bold">
              <Printer className="w-3.5 h-3.5 mr-1" /> Print Report
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-[10px] text-slate-400 font-bold uppercase">New Customers</div><div className="text-xl font-black">{cust.newCustomers ?? 0}</div></div>
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-[10px] text-slate-400 font-bold uppercase">New Enquiries</div><div className="text-xl font-black">{cust.newEnquiries ?? 0}</div></div>
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-[10px] text-slate-400 font-bold uppercase">New Tolee Followers</div><div className="text-xl font-black">{cust.newFollowers ?? 0}</div></div>
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-[10px] text-slate-400 font-bold uppercase">Microsite Views</div><div className="text-xl font-black">{wa.totalPageViews ?? 0}</div></div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2">
            <div className="font-black">Tolee Shoot Campaigns ({(ca.toleeShoots || []).length})</div>
            {(ca.toleeShoots || []).map((t: any) => (
              <div key={t.id} className="flex justify-between py-1 border-b border-slate-100 dark:border-zinc-800">
                <span>{t.title}</span>
                <strong>{t.deliveredCount} delivered • {t.clickCount} clicks</strong>
              </div>
            ))}
          </div>
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2">
            <div className="font-black">WhatsApp Shoot Campaigns ({(ca.whatsappShoots || []).length})</div>
            {(ca.whatsappShoots || []).map((w: any) => (
              <div key={w.id} className="flex justify-between py-1 border-b border-slate-100 dark:border-zinc-800">
                <span>{w.title}</span>
                <strong>{w.sentCount}/{w.totalMessages} sent</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'package-details' || section === 'package-expiry') {
    if (!SHOW_PACKAGES) {
      return (
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-3 text-xs">
          <h2 className="text-base font-black flex items-center gap-2">
            <Package className="w-4 h-4 text-teal-600" />
            <span>CRM Dashboard &amp; Store Status</span>
          </h2>
          <p className="text-slate-500 leading-relaxed">
            Your Retailer CRM Dashboard, Micro-Website, QR Standee, GST Billing, Quotation, and WhatsApp tools are active.
          </p>
        </div>
      );
    }
  }

  if (section === 'package-details') {
    const a = entitlementState?.assignment;
    const ent = entitlementState?.entitlements || {};
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-black flex items-center gap-2">
            <Package className="w-4 h-4 text-teal-600" />
            <span>Assigned Package Details &amp; Tolee Expo Plan Comparison</span>
          </h2>
          {isDemo && (
            <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
              LIVE DB PRICING • DEMO PREVIEW
            </span>
          )}
        </div>
        {a ? (
          <>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div><span className="text-[10px] text-slate-400 uppercase font-bold">Package</span><p className="font-black text-sm">{a.packageNameSnapshot}</p></div>
              <div><span className="text-[10px] text-slate-400 uppercase font-bold">Status</span><p className="font-black text-teal-600">{a.status}</p></div>
              <div><span className="text-[10px] text-slate-400 uppercase font-bold">Sponsored Ads</span><p className="font-bold">{ent.sponsoredAdsMonths} Months</p></div>
              <div><span className="text-[10px] text-slate-400 uppercase font-bold">PR / YT / Meta</span><p className="font-bold">{ent.prSitesCount} Sites • {ent.youtubeBoostDays}d YT • {ent.metaBoostDays}d Meta</p></div>
            </div>

            {packages.length > 0 && (
              <div className="space-y-3">
                <div className="font-black uppercase text-[10px] text-slate-400">
                  Compare All Tolee Expo Packages (Silver / Gold / Platinum / Diamond)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {packages.map((p: any) => {
                    const pEnt = p.entitlements || {};
                    const isCurrent = listing?.packageId === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`p-4 rounded-2xl border space-y-2 flex flex-col justify-between ${
                          isCurrent ? 'border-teal-500 bg-teal-50/40 dark:bg-teal-950/20' : 'border-slate-200 dark:border-zinc-800'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-400 text-slate-950">
                              {p.tier}
                            </span>
                            {isCurrent && (
                              <span className="text-[10px] font-black text-teal-600">Current</span>
                            )}
                          </div>
                          <div className="font-black text-sm">{p.name}</div>
                          <div className="text-lg font-black text-teal-600">
                            ₹{Number(p.price).toLocaleString('en-IN')}/-
                          </div>
                          <div className="space-y-0.5 text-[11px] text-slate-600 dark:text-zinc-300">
                            <div>Ads: {pEnt.sponsoredAdsMonths || 0} Mo Free</div>
                            <div>PR News: {pEnt.prSitesCount || 0} Sites</div>
                            <div>YT/Meta Boost: {pEnt.youtubeBoostDays || 0}d / {pEnt.metaBoostDays || 0}d</div>
                            <div>
                              Google Wikimedia:{' '}
                              <span className={pEnt.bioWikimedia ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>
                                {pEnt.bioWikimedia ? 'Included' : 'Upgrade Benefit'}
                              </span>
                            </div>
                            <div>
                              ChatGPT Listing:{' '}
                              <span className={pEnt.chatgptListing ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>
                                {pEnt.chatgptListing ? 'Included' : 'Upgrade Benefit'}
                              </span>
                            </div>
                          </div>
                        </div>
                        {isDemo && onSwitchDemoPackage && !isCurrent && (
                          <button
                            type="button"
                            onClick={() => onSwitchDemoPackage(p.slug)}
                            className="w-full py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-[11px]"
                          >
                            Preview {p.tier} in Demo
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="font-black uppercase text-[10px] text-slate-400">External Services Fulfilment Status</div>
              {(a.externalServices || []).map((task: any) => (
                <div key={task.id} className="p-3 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-1">
                  <div className="flex justify-between font-bold">
                    <span>{task.serviceType.replace(/_/g, ' ')}</span>
                    <span className="text-teal-600">{task.status} ({task.completedCount}/{task.quotaTarget})</span>
                  </div>
                  {Array.isArray(task.proofUrls) && task.proofUrls.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {task.proofUrls.map((u: string, i: number) => (
                        <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-600 underline">
                          <ExternalLink className="w-3 h-3" /> Proof #{i + 1}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-slate-500">No active Super Admin package assigned yet.</p>
        )}
      </div>
    );
  }

  if (section === 'package-expiry') {
    const a = entitlementState?.assignment;
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4 text-xs">
        <h2 className="text-base font-black flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-500" />
          <span>Package Validity &amp; Expiry Policy</span>
        </h2>
        {a ? (
          <div className="space-y-3">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 space-y-1.5">
              <div>Activation Date: <strong>{a.activationDate ? new Date(a.activationDate).toLocaleDateString('en-IN') : 'N/A'}</strong></div>
              <div>Expiry Date: <strong>{a.expiryDate ? new Date(a.expiryDate).toLocaleDateString('en-IN') : 'N/A'}</strong></div>
              <div>Days Remaining: <strong>{entitlementState.daysRemaining ?? 'N/A'}</strong></div>
              <div>Grace Period Until: <strong>{a.graceUntil ? new Date(a.graceUntil).toLocaleDateString('en-IN') : 'N/A'}</strong></div>
            </div>
            <p className="text-slate-500 leading-relaxed">
              When your package expires, your historical customer database, enquiries, and performance reports remain safely preserved. Micro-website stays in read-only mode (as configured by Super Admin) while bulk Tolee Shoot, WhatsApp Shoot, Scratch Card issuance, and Sponsored Ads lock until renewal.
            </p>
          </div>
        ) : (
          <p className="text-slate-500">No assigned package found.</p>
        )}
      </div>
    );
  }

  // Support & Help
  return (
    <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4 text-xs">
      <h2 className="text-base font-black flex items-center gap-2">
        <LifeBuoy className="w-4 h-4 text-teal-600" />
        <span>Retailer Support &amp; Help</span>
      </h2>
      <p className="text-slate-500">
        Need help managing your store, micro-website, or verifying Meta WhatsApp Cloud API credentials?
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/ai-manager" className="px-4 py-2 rounded-xl bg-teal-600 text-white font-bold">
          Open Tolee AI Manager
        </Link>
        <Link href="/contact" className="px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 font-bold">
          Contact Tolee Support Team
        </Link>
      </div>
    </div>
  );
}
