'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { QrCode, Gift, Inbox, Download, Plus, CheckCircle2, Lock, MessageSquare, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function RetailerQrAndScratchTab({
  section,
  listing,
  entitlementState,
  onReload,
}: {
  section: string;
  listing: any;
  entitlementState: any;
  onReload: () => void;
}) {
  const [qrData, setQrData] = useState<any>(null);
  const [scratchData, setScratchData] = useState<any>({ campaigns: [], cards: [], summary: {} });
  const [campaignForm, setCampaignForm] = useState({
    name: '',
    rewardType: 'DISCOUNT_PCT',
    rewardValue: '15',
    rewardTitle: 'Flat 15% Off Next Visit',
    totalAvailable: 100,
    maxPerCustomer: 1,
    validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    rulesText: 'Valid on minimum purchase at store counter.',
  });
  const [issueForm, setIssueForm] = useState({ campaignId: '', customerPhone: '', customerName: '' });
  const [issuedResult, setIssuedResult] = useState<{ shareUrl: string; whatsappShareHref: string | null } | null>(null);
  const [redeemCode, setRedeemCode] = useState('');

  const isDemo = Boolean(listing?.isDemo);
  const isLocked = (feature: string) =>
    entitlementState?.hasAssignment && !entitlementState?.entitlements?.[feature];
  const isExpiredOrSuspended =
    entitlementState?.hasAssignment && !entitlementState?.isActive && !entitlementState?.isInGracePeriod;

  const loadQr = async () => {
    const res = await fetch(`/api/expo/retailer/qr-standee?listingId=${listing.id}`);
    const data = await res.json();
    if (data.success) setQrData(data);
  };

  const loadScratch = async () => {
    const res = await fetch(`/api/expo/retailer/scratch-cards?listingId=${listing.id}`);
    const data = await res.json();
    if (data.success) {
      setScratchData(data);
      if (data.campaigns?.length > 0 && !issueForm.campaignId) {
        setIssueForm((prev) => ({ ...prev, campaignId: data.campaigns[0].id }));
      }
    }
  };

  useEffect(() => {
    if (!listing?.id) return;
    if (section === 'qr-standee') loadQr();
    if (section === 'scratch-cards') loadScratch();
  }, [section, listing?.id]);

  if (section === 'qr-standee') {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-black flex items-center gap-2">
            <QrCode className="w-4 h-4 text-teal-600" />
            <span>Branded Tolee QR Code Standee</span>
          </h2>
          {isDemo && (
            <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
              DEMO QR STANDEE • SAMPLE DATA ({qrData?.standee?.standeeCode || 'DEMO-FASHION-QR'})
            </span>
          )}
        </div>

        {isLocked('qrStandee') ? (
          <div className="p-4 rounded-2xl bg-slate-100 text-xs font-bold flex items-center gap-2 text-slate-500">
            <Lock className="w-4 h-4" /> QR Standee is not included in your current package.
          </div>
        ) : qrData ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="p-6 rounded-3xl bg-gradient-to-b from-teal-700 to-slate-900 text-white text-center space-y-3 shadow-xl max-w-xs mx-auto w-full">
              <div className="text-xs font-black uppercase tracking-widest text-amber-300">Tolee Verified Store</div>
              <div className="text-lg font-black">{listing.brandName}</div>
              <div className="bg-white p-3 rounded-2xl inline-block">
                <img src={qrData.qrDataUrl} alt="Store QR Code" className="w-48 h-48" />
              </div>
              <p className="text-[11px] text-teal-100">
                Scan to view offers, follow on Tolee &amp; send instant enquiry
              </p>
              <div className="text-[10px] font-mono text-teal-200/80 break-all">{qrData.standee.targetUrl}</div>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                  <div className="text-[10px] text-slate-400 uppercase font-bold">Total Scans</div>
                  <div className="text-xl font-black">{qrData.standee.totalScans}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                  <div className="text-[10px] text-slate-400 uppercase font-bold">Unique Visitors</div>
                  <div className="text-xl font-black text-teal-600">{qrData.standee.uniqueScans}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                  <div className="text-[10px] text-slate-400 uppercase font-bold">QR Follows</div>
                  <div className="text-xl font-black text-emerald-600">{qrData.standee.attributedFollows}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                  <div className="text-[10px] text-slate-400 uppercase font-bold">QR Enquiries</div>
                  <div className="text-xl font-black text-amber-600">{qrData.standee.attributedEnquiries}</div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">{qrData.methodology}</p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={qrData.qrDataUrl}
                  download={`${listing.slug}-tolee-qr-standee.png`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 text-white font-black text-xs"
                >
                  <Download className="w-3.5 h-3.5" /> Download QR PNG
                </a>
                <Link
                  href={`/expo/${listing.slug}?src=qr&qrId=${encodeURIComponent(qrData.standee.standeeCode)}`}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Test Scan Link
                </Link>
                <Button variant="outline" onClick={() => window.print()} className="rounded-xl text-xs font-bold">
                  Print Standee Card
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Generating standee...</p>
        )}
      </div>
    );
  }

  if (section === 'scratch-cards') {
    const createCampaign = async (e: React.FormEvent) => {
      e.preventDefault();
      const res = await fetch('/api/expo/retailer/scratch-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CREATE_CAMPAIGN', listingId: listing.id, ...campaignForm }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error);
      else {
        setCampaignForm({ ...campaignForm, name: '' });
        loadScratch();
      }
    };

    const issueCard = async (e: React.FormEvent) => {
      e.preventDefault();
      setIssuedResult(null);
      const res = await fetch('/api/expo/retailer/scratch-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ISSUE_CARD', listingId: listing.id, ...issueForm }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error);
      else {
        setIssuedResult({ shareUrl: data.shareUrl, whatsappShareHref: data.whatsappShareHref });
        setIssueForm((prev) => ({ ...prev, customerPhone: '', customerName: '' }));
        loadScratch();
      }
    };

    const handleRedeem = async (e: React.FormEvent) => {
      e.preventDefault();
      const res = await fetch('/api/expo/retailer/scratch-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REDEEM_BY_CODE', listingId: listing.id, claimCode: redeemCode }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error);
      else {
        alert(data.message);
        setRedeemCode('');
        loadScratch();
      }
    };

    return (
      <div className="space-y-5">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black flex items-center gap-2">
              <Gift className="w-4 h-4 text-amber-500" />
              <span>Scratch Card Loyalty &amp; Rewards</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {isDemo && (
                <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                  DEMO REWARD — NOT VALID FOR REAL PURCHASES
                </span>
              )}
              <span className="text-xs font-bold text-slate-500">
                Monthly Issued: {scratchData.usedThisMonth || 0} / {scratchData.monthlyLimit || 250}
              </span>
            </div>
          </div>

          {isDemo && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold">
              DEMO REWARD — NOT VALID FOR REAL PURCHASES. Issue a sample card (e.g. phone 9000010009) and open the scratch card link below to demonstrate the scratch reveal live. Real SMS/WhatsApp messages are disabled.
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            {[
              { label: 'Issued', value: scratchData.summary?.issued || 0 },
              { label: 'Scratched', value: scratchData.summary?.scratched || 0 },
              { label: 'Redeemed', value: scratchData.summary?.redeemed || 0 },
              { label: 'Expired', value: scratchData.summary?.expired || 0 },
              { label: 'Outstanding', value: scratchData.summary?.outstanding || 0 },
            ].map((k) => (
              <div key={k.label} className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
                <div className="text-[10px] uppercase font-bold text-slate-400">{k.label}</div>
                <div className="text-lg font-black">{k.value}</div>
              </div>
            ))}
          </div>

          {isLocked('scratchCard') || isExpiredOrSuspended ? (
            <div className="p-4 rounded-2xl bg-slate-100 text-xs font-bold flex items-center gap-2 text-slate-500">
              <Lock className="w-4 h-4" /> Scratch Card issuance is locked until package activation/renewal.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <form onSubmit={issueCard} className="p-4 rounded-2xl border border-teal-200 dark:border-teal-900/50 bg-teal-50/30 dark:bg-teal-950/10 space-y-2.5">
                <div className="font-black text-teal-700">1. Issue Scratch Card After Purchase</div>
                <select
                  required
                  value={issueForm.campaignId}
                  onChange={(e) => setIssueForm({ ...issueForm, campaignId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                >
                  <option value="">Select Reward Campaign *</option>
                  {(scratchData.campaigns || []).map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.rewardTitle}) — {c.issuedCount}/{c.totalAvailable}
                    </option>
                  ))}
                </select>
                <input type="tel" required placeholder="Customer Mobile Number *" value={issueForm.customerPhone} onChange={(e) => setIssueForm({ ...issueForm, customerPhone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
                <input type="text" placeholder="Customer Name (optional)" value={issueForm.customerName} onChange={(e) => setIssueForm({ ...issueForm, customerName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
                <Button type="submit" className="bg-teal-600 text-white font-black rounded-xl text-xs">
                  Generate &amp; Send Scratch Card
                </Button>
                {issuedResult && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] space-y-1.5">
                    <div className="font-bold text-emerald-800 break-all">Scratch Link: {issuedResult.shareUrl}</div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={issuedResult.shareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-black"
                      >
                        <ExternalLink className="w-3 h-3" /> Open &amp; Scratch Card Preview
                      </a>
                      {!isDemo && issuedResult.whatsappShareHref && (
                        <a href={issuedResult.whatsappShareHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-black text-emerald-700 underline">
                          <MessageSquare className="w-3 h-3" /> Send Link via WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </form>

              <div className="space-y-3">
                <form onSubmit={handleRedeem} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="font-black">2. Verify &amp; Redeem Customer Reward Code</div>
                  <div className="flex gap-2">
                    <input type="text" required placeholder="Enter Code e.g. TL-A1B2C3" value={redeemCode} onChange={(e) => setRedeemCode(e.target.value)} className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 font-mono uppercase" />
                    <Button type="submit" className="bg-emerald-600 text-white font-black rounded-xl text-xs">Redeem</Button>
                  </div>
                </form>

                <form onSubmit={createCampaign} className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="font-black">3. Create New Reward Campaign</div>
                  <input type="text" required placeholder="Campaign Name * (e.g. Diwali Bonanza)" value={campaignForm.name} onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })} className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
                  <div className="grid grid-cols-2 gap-2">
                    <select value={campaignForm.rewardType} onChange={(e) => setCampaignForm({ ...campaignForm, rewardType: e.target.value })} className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900">
                      <option value="DISCOUNT_PCT">Discount %</option>
                      <option value="FIXED_DISCOUNT">Fixed Discount (₹)</option>
                      <option value="GIFT">Free Gift</option>
                      <option value="SPECIAL_OFFER">Special Offer</option>
                    </select>
                    <input type="text" required placeholder="Value (e.g. 15 or Bag)" value={campaignForm.rewardValue} onChange={(e) => setCampaignForm({ ...campaignForm, rewardValue: e.target.value })} className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
                  </div>
                  <input type="text" required placeholder="Reward Title *" value={campaignForm.rewardTitle} onChange={(e) => setCampaignForm({ ...campaignForm, rewardTitle: e.target.value })} className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
                  <div className="grid grid-cols-2 gap-2">
                    <input type="number" placeholder="Total Cards" value={campaignForm.totalAvailable} onChange={(e) => setCampaignForm({ ...campaignForm, totalAvailable: Number(e.target.value) })} className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
                    <input type="date" value={campaignForm.validUntil} onChange={(e) => setCampaignForm({ ...campaignForm, validUntil: e.target.value })} className="px-2 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
                  </div>
                  <Button type="submit" variant="outline" className="w-full rounded-xl text-xs font-bold">
                    <Plus className="w-3.5 h-3.5 mr-1" /> Create Campaign
                  </Button>
                </form>
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-zinc-800 text-xs pt-2">
            {(scratchData.cards || []).slice(0, 20).map((c: any) => (
              <div key={c.id} className="py-2.5 flex flex-wrap justify-between items-center gap-2">
                <div>
                  <strong>{c.customerName}</strong> ({c.customerPhone}) • {c.campaign?.name}
                </div>
                <div className="flex items-center gap-2">
                  {c.cardToken && (
                    <a
                      href={`/scratch/${c.cardToken}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-bold text-teal-600 underline"
                    >
                      Open Card
                    </a>
                  )}
                  <span className="font-mono font-bold text-slate-500">{c.status === 'ISSUED' ? 'Hidden until scratched' : c.claimCode}</span>
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${c.status === 'REDEEMED' ? 'bg-emerald-100 text-emerald-800' : c.status === 'SCRATCHED' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
                    {c.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Enquiries & Leads Section
  const enquiries = listing?.enquiries || [];
  const updateLeadStatus = async (enquiryId: string, status: string) => {
    await fetch(`/api/expo/listings/${listing.id}/enquiries`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enquiryId, status }),
    });
    onReload();
  };

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
      <h2 className="text-base font-black flex items-center gap-2">
        <Inbox className="w-4 h-4 text-teal-600" />
        <span>Enquiries &amp; Leads ({enquiries.length})</span>
      </h2>
      <div className="divide-y divide-slate-100 dark:divide-zinc-800 text-xs">
        {enquiries.map((enq: any) => (
          <div key={enq.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-bold">{enq.customerName} • {enq.mobileNumber}</div>
              <div className="text-slate-500">{enq.productInterest || 'General Enquiry'} — {enq.message}</div>
              <div className="text-[10px] text-slate-400">{new Date(enq.createdAt).toLocaleString('en-IN')}</div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={enq.status}
                onChange={(e) => updateLeadStatus(enq.id, e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
              >
                {['NEW', 'CONTACTED', 'FOLLOW_UP', 'CONVERTED', 'NOT_INTERESTED', 'CLOSED'].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
              <a
                href={`https://wa.me/${String(enq.mobileNumber).replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
              >
                WhatsApp
              </a>
            </div>
          </div>
        ))}
        {enquiries.length === 0 && <p className="py-6 text-center text-slate-500">No enquiries received yet.</p>}
      </div>
    </div>
  );
}
