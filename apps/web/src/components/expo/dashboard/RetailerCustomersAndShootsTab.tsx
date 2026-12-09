'use client';

import React, { useEffect, useState } from 'react';
import { Users, Send, MessageSquare, Plus, ShieldCheck, CheckCircle2, AlertTriangle, Lock, Image as ImageIcon, FileText, X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AntiBlockStats,
  DEFAULT_WARMUP_GREETINGS,
  SHOOT_SPEED_PRESETS,
  ShootSpeedPresetId,
  estimateShootMinutes,
  pickStepDelaySec,
} from '@/lib/whatsappAntiBlock';

export function RetailerCustomersAndShootsTab({
  section,
  listing,
  entitlementState,
}: {
  section: string;
  listing: any;
  entitlementState: any;
}) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [custQuery, setCustQuery] = useState('');
  const [newCust, setNewCust] = useState({ name: '', phone: '', email: '', notes: '' });

  // Tolee Shoot state
  const [toleeShoots, setToleeShoots] = useState<any[]>([]);
  const [toleeEligible, setToleeEligible] = useState<any[]>([]);
  const [toleeUsage, setToleeUsage] = useState({ used: 0, limit: 0 });
  const [toleeForm, setToleeForm] = useState({ title: '', content: '', selectedIds: [] as string[] });
  const [sendingTolee, setSendingTolee] = useState(false);

  // WhatsApp Shoot state
  const [waConfig, setWaConfig] = useState<any>(null);
  const [waShoots, setWaShoots] = useState<any[]>([]);
  const [waCustomers, setWaCustomers] = useState<any[]>([]);
  const [waUsage, setWaUsage] = useState({ used: 0, limit: 0 });
  const [directQueue, setDirectQueue] = useState<Array<{ id: string; shootId: string; name: string; phone: string; message: string; waMeUrl: string; sent?: boolean }>>([]);
  const [waCampaignForm, setWaCampaignForm] = useState({
    title: '',
    message: '',
    extraNumbers: '',
    selectedIds: [] as string[],
  });
  const [evoQr, setEvoQr] = useState<string | null>(null);
  const [qrPolling, setQrPolling] = useState(false);
  const [refreshingWa, setRefreshingWa] = useState(false);
  const [waBusy, setWaBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [waError, setWaError] = useState<string | null>(null);
  const [aiRewriteEnabled, setAiRewriteEnabled] = useState(true);
  const [aiSamples, setAiSamples] = useState<string[]>([]);
  const [aiSamplesBusy, setAiSamplesBusy] = useState(false);
  const [aiSamplesError, setAiSamplesError] = useState<string | null>(null);
  const [waAttachment, setWaAttachment] = useState<{
    url: string;
    type: 'image' | 'document';
    fileName: string;
    size: number;
  } | null>(null);
  const [waUploading, setWaUploading] = useState(false);
  const [waAttachError, setWaAttachError] = useState<string | null>(null);
  const [shootProgress, setShootProgress] = useState<{
    current: number;
    total: number;
    nextDelaySec: number | null;
    items: Array<{ recipient: string; name: string; status: 'SENT' | 'FAILED'; mode: string; greetingSent?: boolean; gapSec?: number; error?: string | null }>;
  } | null>(null);
  const [speedPreset, setSpeedPreset] = useState<ShootSpeedPresetId>('safe');
  const [warmUpGreeting, setWarmUpGreeting] = useState(true);
  const [greetingTemplatesText, setGreetingTemplatesText] = useState(DEFAULT_WARMUP_GREETINGS.join('\n'));
  const [antiBlockStats, setAntiBlockStats] = useState<AntiBlockStats | null>(null);
  const [capPopupOpen, setCapPopupOpen] = useState(false);
  const [capTrimCount, setCapTrimCount] = useState<number | null>(null);
  const [confirmShootOpen, setConfirmShootOpen] = useState(false);
  const [pendingShootOverride, setPendingShootOverride] = useState<{
    selectedIds?: string[];
    extraNumbers?: string;
    recipients: Array<{ key: string; name: string; phone: string }>;
  } | null>(null);

  const loadCustomers = async () => {
    const params = new URLSearchParams({ listingId: listing.id, source: sourceFilter });
    if (custQuery.trim()) params.set('q', custQuery.trim());
    const res = await fetch(`/api/expo/retailer/customers?${params.toString()}`);
    const data = await res.json();
    if (data.success) setCustomers(data.customers || []);
  };

  const loadToleeShoot = async () => {
    const res = await fetch(`/api/expo/retailer/tolee-shoot?listingId=${listing.id}`);
    const data = await res.json();
    if (data.success) {
      setToleeShoots(data.shoots || []);
      setToleeEligible(data.eligibleCustomers || []);
      setToleeUsage({ used: data.usedThisMonth || 0, limit: data.monthlyLimit || 0 });
    }
  };

  const loadWhatsapp = async () => {
    const res = await fetch(`/api/expo/retailer/whatsapp?listingId=${listing.id}`);
    const data = await res.json();
    if (data.success) {
      setWaConfig(data.config);
      if (data.config?.connectionStatus === 'CONNECTED') setEvoQr(null);
      setWaShoots(data.shoots || []);
      setWaCustomers(data.optedInCustomers || []);
      setWaUsage({ used: data.usedThisMonth || 0, limit: data.monthlyLimit || 0 });
      if (data.antiBlockStats) {
        setAntiBlockStats(data.antiBlockStats);
        if (typeof window !== 'undefined') {
          const todayKey = `wa_cap_dismissed_${new Date().toISOString().slice(0, 10)}_${listing.id}`;
          if (!window.localStorage.getItem(todayKey)) {
            setCapTrimCount(null);
            setCapPopupOpen(true);
          }
        }
      }
      if (data.config) {
        setWaCloudForm((prev) => ({
          ...prev,
          phoneNumberId: data.config.phoneNumberId || '',
          wabaId: data.config.wabaId || '',
        }));
      }
    }
  };

  useEffect(() => {
    if (!listing?.id) return;
    if (section === 'customers') loadCustomers();
    if (section === 'tolee-shoot') loadToleeShoot();
    if (section === 'whatsapp-shoot') loadWhatsapp();
  }, [section, listing?.id, sourceFilter]);

  useEffect(() => {
    if (section !== 'whatsapp-shoot' || (!evoQr && !qrPolling) || waConfig?.connectionStatus === 'CONNECTED') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/expo/retailer/whatsapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'CHECK_QR_STATUS', listingId: listing.id }),
        });
        const data = await res.json().catch(() => null);
        if (!data?.success) {
          if (data?.error) {
            setWaError(data.error);
            setQrPolling(false);
          }
          return;
        }
        if (data.status === 'CONNECTED') {
          setEvoQr(null);
          setQrPolling(false);
          const who = [data.profileName, data.phoneNumber].filter(Boolean).join(' • ');
          setStatusMsg(
            `Your WhatsApp is Connected! You can now send shoots from ${data.phoneNumber || who || 'your linked number'}.`
          );
          loadWhatsapp();
        } else if (data.status === 'EXPIRED') {
          setEvoQr(null);
          setQrPolling(false);
          setWaError('QR code expired. Click Generate WhatsApp QR Code for a fresh QR.');
        } else if (data.qrBase64) {
          setEvoQr(data.qrBase64);
          setStatusMsg('QR Code ready — scan with WhatsApp → Linked Devices → Link a Device.');
        }
      } catch {}
    }, 2500);
    return () => clearInterval(timer);
  }, [section, evoQr, qrPolling, waConfig?.connectionStatus]);

  const isDemo = Boolean(listing?.isDemo);
  const isLocked = (feature: string) =>
    entitlementState?.hasAssignment && !entitlementState?.entitlements?.[feature];
  const isExpiredOrSuspended =
    entitlementState?.hasAssignment && !entitlementState?.isActive && !entitlementState?.isInGracePeriod;

  if (section === 'customers') {
    const addCustomer = async (e: React.FormEvent) => {
      e.preventDefault();
      const res = await fetch('/api/expo/retailer/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId: listing.id, ...newCust }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error || 'Failed to add customer');
      else {
        setNewCust({ name: '', phone: '', email: '', notes: '' });
        loadCustomers();
      }
    };

    const toggleConsent = async (cust: any, field: 'toleeShootOptIn' | 'whatsappOptIn') => {
      await fetch('/api/expo/retailer/customers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerId: cust.id, [field]: !cust[field] }),
      });
      loadCustomers();
    };

    return (
      <div className="space-y-4">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-black flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-600" />
                <span>Customer Management Dashboard ({customers.length})</span>
                {isDemo && (
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    Fictional Demo Records
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500">
                {isDemo
                  ? 'Sample CRM with fictional demo customer phone numbers & consent history for demonstration only.'
                  : 'Isolated per-retailer CRM synced from enquiries, QR follows, scratch cards, and manual entry.'}
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Search customer..."
                value={custQuery}
                onChange={(e) => setCustQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadCustomers()}
                className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
              >
                <option value="ALL">All Sources</option>
                <option value="ENQUIRY">Enquiries</option>
                <option value="QR_FOLLOW">QR Follow</option>
                <option value="SCRATCH_CARD">Scratch Cards</option>
                <option value="MANUAL">Manual</option>
              </select>
            </div>
          </div>

          {!isExpiredOrSuspended && (
            <form onSubmit={addCustomer} className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs bg-slate-50 dark:bg-zinc-800/40 p-3 rounded-2xl">
              <input type="text" required placeholder="Customer Name *" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
              <input type="tel" placeholder="Mobile Number" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
              <input type="email" placeholder="Email" value={newCust.email} onChange={(e) => setNewCust({ ...newCust, email: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
              <input type="text" placeholder="Notes" value={newCust.notes} onChange={(e) => setNewCust({ ...newCust, notes: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
              <Button type="submit" className="bg-teal-600 text-white font-bold rounded-xl text-xs">
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Customer
              </Button>
            </form>
          )}

          <div className="divide-y divide-slate-100 dark:divide-zinc-800">
            {customers.map((c) => (
              <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {c.name} <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 font-black uppercase">{c.source}</span>
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    {c.phone || 'Phone private/unprovided'} {c.email ? `• ${c.email}` : ''} • Added {new Date(c.createdAt).toLocaleDateString('en-IN')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleConsent(c, 'toleeShootOptIn')}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${c.toleeShootOptIn ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}
                  >
                    Tolee: {c.toleeShootOptIn ? 'Opted In' : 'Opted Out'}
                  </button>
                  <button
                    onClick={() => toggleConsent(c, 'whatsappOptIn')}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${c.whatsappOptIn ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}
                  >
                    WhatsApp: {c.whatsappOptIn ? 'Opted In' : 'Opted Out'}
                  </button>
                </div>
              </div>
            ))}
            {customers.length === 0 && <p className="py-6 text-center text-xs text-slate-500">No customers recorded yet.</p>}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'tolee-shoot') {
    const sendToleeCampaign = async (e: React.FormEvent) => {
      e.preventDefault();
      setSendingTolee(true);
      setStatusMsg(null);
      try {
        const res = await fetch('/api/expo/retailer/tolee-shoot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            listingId: listing.id,
            title: toleeForm.title,
            content: toleeForm.content,
            customerIds: toleeForm.selectedIds,
          }),
        });
        const data = await res.json();
        if (!data.success) alert(data.error || 'Failed to send Tolee Shoot');
        else {
          setStatusMsg(
            data.message || `Delivered Tolee Shoot to ${data.deliveredCount} opted-in customer(s).`
          );
          setToleeForm({ title: '', content: '', selectedIds: [] });
          loadToleeShoot();
        }
      } finally {
        setSendingTolee(false);
      }
    };

    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-black flex items-center gap-2">
              <Send className="w-4 h-4 text-teal-600" />
              <span>Tolee Shoot (In-App Customer Broadcasts)</span>
            </h2>
            <p className="text-xs text-slate-500">
              Eligible opted-in {isDemo ? 'demo customers' : 'Tolee followers/customers'}: <strong>{toleeEligible.length}</strong> • Monthly Usage: {toleeUsage.used} / {toleeUsage.limit}
            </p>
          </div>
          {isDemo && (
            <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
              DEMO MODE — Simulated Preview Only (No Real Sends)
            </span>
          )}
        </div>

        {statusMsg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-bold">{statusMsg}</div>}
      {waError && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">{waError}</div>}

        {isLocked('toleeShoot') || isExpiredOrSuspended ? (
          <div className="p-4 rounded-2xl bg-slate-100 dark:bg-zinc-800 text-xs font-bold flex items-center gap-2 text-slate-500">
            <Lock className="w-4 h-4" /> Tolee Shoot is unavailable until package is active.
          </div>
        ) : (
          <form onSubmit={sendToleeCampaign} className="space-y-3 text-xs">
            <input type="text" placeholder="Offer / Update Title" value={toleeForm.title} onChange={(e) => setToleeForm({ ...toleeForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
            <textarea required rows={3} placeholder="Write offer message for opted-in Tolee customers..." value={toleeForm.content} onChange={(e) => setToleeForm({ ...toleeForm, content: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Select specific followers/customers (or leave unchecked to reach all {toleeEligible.length} followers &amp; opted-in customers):
              </span>
              {toleeEligible.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setToleeForm((prev) => ({
                      ...prev,
                      selectedIds: prev.selectedIds.length === toleeEligible.length ? [] : toleeEligible.map((c) => c.id),
                    }))
                  }
                  className="font-bold text-teal-700 hover:underline shrink-0 cursor-pointer"
                >
                  {toleeForm.selectedIds.length === toleeEligible.length ? 'Clear' : `Select All (${toleeEligible.length})`}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
              {toleeEligible.map((c) => {
                const checked = toleeForm.selectedIds.includes(c.id);
                const isFollower = c.source === 'MICROSITE_FOLLOW' || c.source === 'QR_FOLLOW';
                return (
                  <label key={c.id} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 cursor-pointer flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setToleeForm((prev) => ({
                          ...prev,
                          selectedIds: checked ? prev.selectedIds.filter((id) => id !== c.id) : [...prev.selectedIds, c.id],
                        }))
                      }
                    />
                    <span>{c.name}</span>
                    {isFollower && (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">
                        Follower
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <Button type="submit" disabled={sendingTolee} className="bg-teal-600 text-white font-black rounded-xl text-xs px-5">
              {sendingTolee ? 'Sending...' : isDemo ? 'Simulate & Preview Tolee Shoot' : 'Send Tolee Shoot'}
            </Button>
          </form>
        )}

        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-zinc-800 text-xs">
          <div className="font-black text-slate-400 uppercase text-[10px]">Recent Campaigns</div>
          {toleeShoots.map((s) => (
            <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/40 flex justify-between items-center">
              <div>
                <strong>{s.title}</strong>
                <p className="text-slate-500 truncate max-w-md">{s.content}</p>
              </div>
              <span className="font-bold text-teal-600">{s.deliveredCount} Delivered</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // WhatsApp Shoot Section (Direct QR Code + Existing Numbers)
  const isWaConnected = waConfig?.connectionStatus === 'CONNECTED';
  const connectedLabel = [waConfig?.profileName, waConfig?.displayPhone].filter(Boolean).join(' • ') || 'Linked WhatsApp';
  const connectedAtLabel = waConfig?.updatedAt ? new Date(waConfig.updatedAt).toLocaleString() : null;

  const refreshWhatsappStatus = async () => {
    setRefreshingWa(true);
    setWaError(null);
    try {
      const res = await fetch(`/api/expo/retailer/whatsapp?listingId=${listing.id}`, {
        signal: AbortSignal.timeout(18000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setWaError(data?.error || `Status check failed (HTTP ${res.status}).`);
      } else {
        setWaConfig(data.config);
        if (data.config?.connectionStatus === 'CONNECTED') {
          setEvoQr(null);
          setQrPolling(false);
          setStatusMsg(`Connected as ${data.config.displayPhone || 'Linked WhatsApp'}.`);
        } else {
          setStatusMsg('WhatsApp is currently disconnected.');
        }
        setWaShoots(data.shoots || []);
        setWaCustomers(data.optedInCustomers || []);
        setWaUsage({ used: data.usedThisMonth || 0, limit: data.monthlyLimit || 0 });
      }
    } catch (err: any) {
      setWaError(
        err?.name === 'AbortError' || err?.name === 'TimeoutError'
          ? 'Status refresh timed out while waking WhatsApp server. Please retry.'
          : err?.message || 'Network error while refreshing status.'
      );
    } finally {
      setRefreshingWa(false);
    }
  };

  const checkEvolutionQr = async () => {
    setRefreshingWa(true);
    setStatusMsg(null);
    setWaError(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CHECK_EVOLUTION_QR', listingId: listing.id }),
        signal: AbortSignal.timeout(22000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setQrPolling(false);
        setWaError(data?.error || `QR generation failed (HTTP ${res.status}). Please retry.`);
      } else {
        if (data.status === 'CONNECTED') {
          setEvoQr(null);
          setQrPolling(false);
          const who = [data.profileName, data.phoneNumber].filter(Boolean).join(' • ');
          setStatusMsg(
            isWaConnected
              ? `Connected as ${who || 'Linked WhatsApp'}.`
              : `Your WhatsApp is Connected! You can now send shoots from ${data.phoneNumber || who || 'your linked number'}.`
          );
        } else if (data.qrBase64) {
          setEvoQr(data.qrBase64);
          setQrPolling(true);
          setStatusMsg('QR Code ready — scan with WhatsApp → Linked Devices → Link a Device.');
        } else if (data.status === 'CONNECTING') {
          setQrPolling(true);
          setStatusMsg('Initializing WhatsApp QR code — waiting for gateway...');
        } else {
          setQrPolling(false);
          setWaError(data?.error || 'QR image was not returned by the server. Please try again.');
        }
        loadWhatsapp();
      }
    } catch (err: any) {
      setQrPolling(false);
      setWaError(
        err?.name === 'AbortError' || err?.name === 'TimeoutError'
          ? 'WhatsApp gateway is waking up on Render. Please click Generate WhatsApp QR Code again in a few seconds.'
          : err?.message || 'Network error while generating WhatsApp QR code.'
      );
    } finally {
      setRefreshingWa(false);
    }
  };

  const disconnectWhatsappQr = async () => {
    setRefreshingWa(true);
    setStatusMsg(null);
    setWaError(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'DISCONNECT_QR', listingId: listing.id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setWaError(data?.error || 'Failed to disconnect WhatsApp.');
      } else {
        setEvoQr(null);
        setQrPolling(false);
        setStatusMsg('WhatsApp unlinked. You can generate a new QR code to link another number.');
        loadWhatsapp();
      }
    } catch (err: any) {
      setWaError(err?.message || 'Network error while disconnecting WhatsApp.');
    } finally {
      setRefreshingWa(false);
    }
  };

  const fetchAiSamples = async () => {
    if (!waCampaignForm.message.trim()) return;
    setAiSamplesBusy(true);
    setAiSamplesError(null);
    setWaError(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PREVIEW_REWRITES',
          listingId: listing.id,
          message: waCampaignForm.message,
          sampleName: waCustomers[0]?.name || 'Aarav',
        }),
      });
      const data = await res.json().catch(() => null);
      const samples = Array.isArray(data?.samples) ? data.samples : [];
      if (res.ok && data?.success && samples.length > 0) {
        setAiSamples(samples);
      } else {
        setAiSamples([]);
        setAiSamplesError(`AI preview failed: ${data?.error || `No variations returned (HTTP ${res.status})`}`);
      }
    } catch (err: any) {
      setAiSamples([]);
      setAiSamplesError(`AI preview failed: ${err?.message || 'Network error while generating samples.'}`);
    } finally {
      setAiSamplesBusy(false);
    }
  };

  const runWhatsappCampaign = async (overrideSelectedIds?: string[], overrideExtraNumbers?: string) => {
    setWaBusy(true);
    setStatusMsg(null);
    setWaError(null);
    const activeIds = overrideSelectedIds ?? waCampaignForm.selectedIds;
    const activeExtra = overrideExtraNumbers ?? waCampaignForm.extraNumbers;
    try {
      const isConnected = waConfig?.connectionStatus === 'CONNECTED';
      if (!isDemo && isConnected) {
        const initRes = await fetch('/api/expo/retailer/whatsapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'INIT_CAMPAIGN',
            listingId: listing.id,
            title: waCampaignForm.title,
            message: waCampaignForm.message,
            extraNumbers: activeExtra,
            customerIds: activeIds,
            attachment: waAttachment || undefined,
          }),
        });
        const initData = await initRes.json().catch(() => null);
        if (!initRes.ok || !initData?.success) {
          if (initData?.antiBlockStats) setAntiBlockStats(initData.antiBlockStats);
          setWaError(initData?.error || 'Failed to start campaign.');
          return;
        }

        const recipients: Array<{ id: string; recipient: string; recipientName: string | null }> = initData.recipients || [];
        const usedVariants: string[] = [];
        const usedGreetings: string[] = [];
        const greetingPool = greetingTemplatesText.split('\n').map((l) => l.trim()).filter(Boolean);
        let sentCount = 0;
        let failedCount = 0;
        let stoppedError: string | null = null;

        setShootProgress({ current: 0, total: recipients.length, nextDelaySec: null, items: [] });

        for (let idx = 0; idx < recipients.length; idx++) {
          const item = recipients[idx];
          const hasNext = idx < recipients.length - 1;
          const { baseDelay, batchPause } = pickStepDelaySec(speedPreset, idx);
          const nextDelaySec = hasNext ? baseDelay + batchPause : 0;

          setShootProgress((prev) =>
            prev ? { ...prev, current: idx + 1, nextDelaySec: null } : prev
          );

          const stepRes = await fetch('/api/expo/retailer/whatsapp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'SEND_CAMPAIGN_STEP',
              listingId: listing.id,
              shootId: initData.shootId,
              messageId: item.id,
              aiRewrite: aiRewriteEnabled,
              usedVariants,
              warmUpGreeting,
              greetingTemplates: greetingPool,
              usedGreetings,
              delaySec: nextDelaySec,
              variationSeed: idx,
              attachment: waAttachment || undefined,
            }),
          });
          const stepData = await stepRes.json().catch(() => null);

          if (!stepRes.ok || !stepData?.success) {
            failedCount++;
            const errTxt = stepData?.error || `HTTP ${stepRes.status}`;
            setShootProgress((prev) =>
              prev
                ? {
                    ...prev,
                    items: [...prev.items, { recipient: item.recipient, name: item.recipientName || 'Customer', status: 'FAILED', mode: 'original', greetingSent: false, gapSec: nextDelaySec, error: errTxt }],
                  }
                : prev
            );
            continue;
          }

          if (stepData.variantText && stepData.rewriteMode === 'ai-rewritten') {
            usedVariants.push(stepData.variantText);
          }
          if (stepData.greetingVariant) {
            usedGreetings.push(stepData.greetingVariant);
          }
          if (stepData.delivered) sentCount++;
          else failedCount++;

          setShootProgress((prev) =>
            prev
              ? {
                  ...prev,
                  items: [
                    ...prev.items,
                    {
                      recipient: item.recipient,
                      name: item.recipientName || 'Customer',
                      status: stepData.delivered ? 'SENT' : 'FAILED',
                      mode: stepData.rewriteMode || 'original',
                      greetingSent: Boolean(stepData.greetingSent),
                      gapSec: nextDelaySec,
                      error: stepData.error,
                    },
                  ],
                }
              : prev
          );

          if (stepData.fatalStop) {
            stoppedError = stepData.error || 'WhatsApp gateway reported a block, rate-limit, or auth error.';
            setWaError(`Campaign stopped automatically: ${stoppedError}`);
            break;
          }

          if (hasNext) {
            for (let rem = nextDelaySec; rem > 0; rem--) {
              setShootProgress((prev) => (prev ? { ...prev, nextDelaySec: rem } : prev));
              await new Promise((r) => setTimeout(r, 1000));
            }
          }
        }

        await fetch('/api/expo/retailer/whatsapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'FINALIZE_CAMPAIGN',
            listingId: listing.id,
            shootId: initData.shootId,
            stoppedReason: stoppedError,
          }),
        }).catch(() => {});

        setStatusMsg(`Campaign finished: ${sentCount} Sent, ${failedCount} Failed.`);
        setWaCampaignForm({ title: '', message: '', extraNumbers: '', selectedIds: [] });
        setWaAttachment(null);
        setAiSamples([]);
        loadWhatsapp();
        return;
      }

      const action = isDemo ? 'SIMULATE_DEMO_CAMPAIGN' : 'SEND_DIRECT_CAMPAIGN';
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          listingId: listing.id,
          title: waCampaignForm.title,
          message: waCampaignForm.message,
          extraNumbers: activeExtra,
          customerIds: activeIds,
          attachment: waAttachment || undefined,
        }),
      });
      const data = await res.json();
      if (!data.success) setWaError(data.error || 'Campaign failed');
      else {
        if (Array.isArray(data.directQueue)) {
          setDirectQueue(data.directQueue);
        }
        setStatusMsg(
          data.message || `Campaign finished: ${data.sentCount} Sent, ${data.failedCount} Failed.`
        );
        setWaCampaignForm({ title: '', message: '', extraNumbers: '', selectedIds: [] });
        setWaAttachment(null);
        loadWhatsapp();
      }
    } finally {
      setWaBusy(false);
    }
  };

  const buildResolvedRecipients = (selectedIds: string[], extraNumbers: string) => {
    const map = new Map<string, { key: string; name: string; phone: string }>();
    const selectedSet = new Set(selectedIds);
    for (const c of waCustomers) {
      if (!selectedSet.has(c.id)) continue;
      const digitsAll = String(c.phone || '').replace(/\D/g, '');
      const key = digitsAll.slice(-10);
      if (digitsAll.length >= 10 && digitsAll.length <= 15 && key.length === 10 && !map.has(key)) {
        map.set(key, { key, name: c.name || 'Customer', phone: c.phone || '' });
      }
    }
    const invalidTokens: string[] = [];
    const validExtraTokens: string[] = [];
    for (const token of extraNumbers.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) {
      const digitsAll = token.replace(/\D/g, '');
      const key = digitsAll.slice(-10);
      if (digitsAll.length >= 10 && digitsAll.length <= 15 && key.length === 10) {
        validExtraTokens.push(token);
        if (!map.has(key)) {
          map.set(key, { key, name: 'Manual Number', phone: token });
        }
      } else {
        invalidTokens.push(token);
      }
    }
    return {
      recipients: Array.from(map.values()).slice(0, 150),
      invalidTokens,
      validExtraNumbers: validExtraTokens.join(', '),
    };
  };

  const resolvedPreview = buildResolvedRecipients(waCampaignForm.selectedIds, waCampaignForm.extraNumbers);

  const sendWhatsappCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaError(null);
    if (resolvedPreview.invalidTokens.length > 0) {
      setWaError(
        `Invalid phone number(s): ${resolvedPreview.invalidTokens.join(', ')}. Please enter valid 10-digit mobile numbers.`
      );
      return;
    }
    if (resolvedPreview.recipients.length === 0) {
      setWaError('Please select at least 1 customer or enter a valid 10-digit mobile number.');
      return;
    }

    const targetCount = resolvedPreview.recipients.length;
    if (!isDemo && waConfig?.connectionStatus === 'CONNECTED' && antiBlockStats && targetCount > antiBlockStats.remainingToday) {
      setCapTrimCount(antiBlockStats.remainingToday);
      setCapPopupOpen(true);
      return;
    }

    setPendingShootOverride({
      selectedIds: waCampaignForm.selectedIds,
      extraNumbers: resolvedPreview.validExtraNumbers,
      recipients: resolvedPreview.recipients,
    });
    setConfirmShootOpen(true);
  };

  const markDirectSent = async (item: { id: string; shootId: string }) => {
    setDirectQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, sent: true } : q)));
    await fetch('/api/expo/retailer/whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'MARK_DIRECT_SENT',
        listingId: listing.id,
        shootId: item.shootId,
        messageId: item.id,
      }),
    }).catch(() => {});
    loadWhatsapp();
  };

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-black flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-emerald-600" />
            <span>WhatsApp Shoot (Direct QR Connection)</span>
          </h2>
          <p className="text-xs text-slate-500">
            Status: <strong>{waConfig?.connectionStatus || 'DISCONNECTED'}</strong>{' '}
            {waConfig?.connectionStatus === 'CONNECTED' && (waConfig?.displayPhone || waConfig?.profileName)
              ? `• Connected as ${[waConfig?.profileName, waConfig?.displayPhone].filter(Boolean).join(' • ')}`
              : ''}{' '}
            • Monthly Usage: {waUsage.used} / {waUsage.limit}
          </p>
        </div>
        {isDemo && (
          <span className="text-[10px] font-black uppercase px-3 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
            DEMO MODE — Messages are not actually sent.
          </span>
        )}
      </div>

      {isDemo && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
          <div className="font-black">DEMO MODE — Messages are not actually sent.</div>
          <p className="text-[11px]">
            In a purchased retailer account, you connect your own verified Meta Cloud API Phone Number ID or Evolution QR session below. No real WhatsApp number is connected in Demo Mode; campaigns create an isolated preview history only.
          </p>
        </div>
      )}

      {statusMsg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-bold">{statusMsg}</div>}
      {waError && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">{waError}</div>}

      {isLocked('whatsappShoot') || isExpiredOrSuspended ? (
        <div className="p-4 rounded-2xl bg-slate-100 dark:bg-zinc-800 text-xs font-bold flex items-center gap-2 text-slate-500">
          <Lock className="w-4 h-4" /> WhatsApp Shoot is locked until package activation/renewal.
        </div>
      ) : (
        <>
          {/* Direct QR Connection Card (No API keys or tokens required) */}
          {isWaConnected ? (
            <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-500 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-600 text-white shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <div className="text-base font-black text-emerald-800 dark:text-emerald-300">
                    Your WhatsApp is Connected!
                  </div>
                  <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    Connected as {connectedLabel}
                  </div>
                  {connectedAtLabel && (
                    <div className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80">
                      Connected since {connectedAtLabel}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" onClick={refreshWhatsappStatus} disabled={refreshingWa} className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold">
                  {refreshingWa ? 'Refreshing...' : 'Refresh Status'}
                </Button>
                <Button type="button" variant="outline" onClick={disconnectWhatsappQr} disabled={refreshingWa} className="border-rose-300 text-rose-700 hover:bg-rose-50 rounded-xl text-xs font-bold">
                  Disconnect / Unlink
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="space-y-1.5 max-w-xl">
                <div className="font-black text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> Scan WhatsApp QR Code (No API Setup Needed)
                </div>
                <p className="text-[11px] text-slate-500">
                  Open WhatsApp on your phone → <strong>Linked Devices</strong> → <strong>Link a Device</strong> → scan the QR code to send bulk WhatsApp shoots directly from your shop number to all existing customers &amp; enquiry leads.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <Button type="button" onClick={checkEvolutionQr} disabled={refreshingWa} className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold">
                    {refreshingWa ? 'Generating QR...' : qrPolling && !evoQr ? 'Waiting for QR...' : 'Generate WhatsApp QR Code'}
                  </Button>
                  <Button type="button" variant="outline" onClick={refreshWhatsappStatus} disabled={refreshingWa} className="rounded-xl text-xs font-bold">
                    {refreshingWa ? 'Refreshing...' : 'Refresh Status'}
                  </Button>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800">
                    Not Paired (Direct Shoot Still Works)
                  </span>
                </div>
              </div>
              {evoQr && (
                <div className="p-3 rounded-2xl bg-white border-2 border-emerald-500 shadow-sm text-center">
                  <img src={evoQr} alt="WhatsApp QR Code" className="w-44 h-44 rounded-xl mx-auto" />
                  <div className="text-[11px] font-bold text-emerald-700 mt-1.5">Scan with WhatsApp → Linked Devices</div>
                </div>
              )}
            </div>
          )}

          <form onSubmit={sendWhatsappCampaign} className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/40 border border-slate-200 dark:border-zinc-800 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black">
                Select Existing Customers / Leads ({waCampaignForm.selectedIds.length > 0 ? `${waCampaignForm.selectedIds.length} selected` : `All ${waCustomers.length} numbers`})
              </div>
              <div className="flex items-center gap-2">
                {waCustomers.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setWaCampaignForm({ ...waCampaignForm, selectedIds: waCustomers.map((c) => c.id) })}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Select All ({waCustomers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaCampaignForm({ ...waCampaignForm, selectedIds: [] })}
                      className="text-[11px] font-bold text-slate-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>

            {waCustomers.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto p-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700">
                {waCustomers.map((c) => {
                  const checked = waCampaignForm.selectedIds.includes(c.id);
                  return (
                    <label key={c.id} className="flex items-center gap-2 text-[11px] cursor-pointer p-1 rounded hover:bg-slate-50 dark:hover:bg-zinc-800">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...waCampaignForm.selectedIds, c.id]
                            : waCampaignForm.selectedIds.filter((id) => id !== c.id);
                          setWaCampaignForm({ ...waCampaignForm, selectedIds: next });
                        }}
                      />
                      <span className="truncate font-semibold">{c.name}</span>
                      <span className="text-slate-400 shrink-0">{c.phone}</span>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Campaign Name (e.g. Weekend Offer)"
                value={waCampaignForm.title}
                onChange={(e) => setWaCampaignForm({ ...waCampaignForm, title: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              />
              <input
                type="text"
                placeholder="Extra mobile numbers (comma separated, optional)"
                value={waCampaignForm.extraNumbers}
                onChange={(e) => setWaCampaignForm({ ...waCampaignForm, extraNumbers: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              />
            </div>
            <textarea
              rows={3}
              required
              placeholder="Message text (use {{name}} for customer name)..."
              value={waCampaignForm.message}
              onChange={(e) => {
                setWaCampaignForm({ ...waCampaignForm, message: e.target.value });
                if (aiSamples.length > 0) setAiSamples([]);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            />

            {/* Attach Image / PDF / Document */}
            <div className="p-3 rounded-2xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-800/40 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-zinc-200">
                  Attach Media (Optional — Image / PDF / Document)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-100 text-xs font-bold cursor-pointer">
                    {waUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" /> : <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />}
                    <span>Attach Image</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
                      disabled={waUploading || waBusy}
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setWaAttachError(null);
                        if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type) && !/\.(jpg|jpeg|png|webp|gif)$/i.test(file.name)) {
                          setWaAttachError('Unsupported image format. Please choose JPG, PNG, WebP, or GIF.');
                          return;
                        }
                        if (file.size > 10 * 1024 * 1024) {
                          setWaAttachError('Image size exceeds the 10MB limit.');
                          return;
                        }
                        setWaUploading(true);
                        try {
                          const fd = new FormData();
                          fd.append('file', file);
                          const res = await fetch('/api/upload', { method: 'POST', body: fd });
                          const d = await res.json().catch(() => null);
                          if (!res.ok || !d?.success || !d?.url) {
                            setWaAttachError(d?.error || 'Failed to upload image.');
                            return;
                          }
                          setWaAttachment({ url: d.url, type: 'image', fileName: file.name, size: file.size });
                        } finally {
                          setWaUploading(false);
                        }
                      }}
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-100 text-xs font-bold cursor-pointer">
                    {waUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" /> : <FileText className="w-3.5 h-3.5 text-blue-600" />}
                    <span>Attach PDF / Document</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      disabled={waUploading || waBusy}
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setWaAttachError(null);
                        if (!/\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|csv)$/i.test(file.name)) {
                          setWaAttachError('Unsupported document format. Allowed: PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV.');
                          return;
                        }
                        if (file.size > 15 * 1024 * 1024) {
                          setWaAttachError('Document size exceeds the 15MB limit.');
                          return;
                        }
                        setWaUploading(true);
                        try {
                          const fd = new FormData();
                          fd.append('file', file);
                          const res = await fetch('/api/upload', { method: 'POST', body: fd });
                          const d = await res.json().catch(() => null);
                          if (!res.ok || !d?.success || !d?.url) {
                            setWaAttachError(d?.error || 'Failed to upload document.');
                            return;
                          }
                          setWaAttachment({ url: d.url, type: 'document', fileName: file.name, size: file.size });
                        } finally {
                          setWaUploading(false);
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              {waAttachError && (
                <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                  {waAttachError}
                </div>
              )}

              {waAttachment && (
                <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-900">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {waAttachment.type === 'image' ? (
                      <img src={waAttachment.url} alt={waAttachment.fileName} className="w-12 h-12 rounded-lg object-cover border shrink-0" />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{waAttachment.fileName}</div>
                      <div className="text-[11px] text-slate-500">
                        {waAttachment.type === 'image' ? 'Image' : 'Document'} • {(waAttachment.size / 1024).toFixed(1)} KB
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWaAttachment(null)}
                    aria-label="Remove attachment"
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {waAttachment && waConfig?.connectionStatus !== 'CONNECTED' && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                  Note: Direct Shoot (`wa.me`) includes your uploaded file as a clickable link in the message. Connect WhatsApp QR above to send the Image/PDF/Document directly as an attachment.
                </p>
              )}
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Note: Your attached file (Image / Video / PDF) will be delivered on WhatsApp, but to save storage it will be automatically deleted from Tolee after the shoot completes — please keep your own copy.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiRewriteEnabled}
                    onChange={(e) => setAiRewriteEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <span className="font-black text-slate-800 dark:text-zinc-100">
                    AI Rewrite Each Message (Recommended)
                  </span>
                </label>
                {aiRewriteEnabled && waCampaignForm.message.trim() && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={fetchAiSamples}
                    disabled={aiSamplesBusy || waBusy}
                    className="h-7 px-3 text-[11px] font-bold rounded-lg border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                  >
                    {aiSamplesBusy ? 'Generating samples...' : aiSamples.length > 0 ? 'Regenerate samples' : 'Preview 3 AI Samples'}
                  </Button>
                )}
              </div>
              {aiRewriteEnabled ? (
                <p className="text-[11px] text-slate-500">
                  Each customer gets a fresh version of your message, so WhatsApp is less likely to block your number.
                </p>
              ) : (
                <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                  ⚠ Same message to all numbers increases block risk.
                </p>
              )}
              {aiRewriteEnabled && aiSamplesError && (
                <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                  {aiSamplesError}
                </div>
              )}
              {aiRewriteEnabled && aiSamples.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-zinc-800">
                  <div className="text-[10px] font-black uppercase text-emerald-700">AI Sample Variations:</div>
                  {aiSamples.map((sample, sIdx) => (
                    <div key={sIdx} className="p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 text-[11px] whitespace-pre-line">
                      <span className="font-bold text-emerald-700 mr-1.5">#{sIdx + 1}:</span>
                      {sample}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {waCampaignForm.message.trim() && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 text-[11px]">
                <span className="font-black uppercase text-emerald-800 dark:text-emerald-300">Live Message Preview:</span>
                <p className="mt-1 whitespace-pre-line text-slate-700 dark:text-zinc-200">
                  {waCampaignForm.message.replace(/\{\{name\}\}/gi, waCustomers[0]?.name || 'Aarav Sharma')}
                </p>
              </div>
            )}
            <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-xs text-slate-800 dark:text-zinc-100">Anti-Block Speed &amp; Warm-Up</span>
                {antiBlockStats && (
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                    antiBlockStats.remainingToday <= 0
                      ? 'bg-rose-100 text-rose-700'
                      : antiBlockStats.sentToday >= antiBlockStats.dailyCap * 0.8
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}>
                    Today: {antiBlockStats.sentToday} / {antiBlockStats.dailyCap} (Left: {antiBlockStats.remainingToday} • Kal: {antiBlockStats.tomorrowCap})
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(['safe', 'normal'] as ShootSpeedPresetId[]).map((pid) => {
                  const p = SHOOT_SPEED_PRESETS[pid];
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => setSpeedPreset(pid)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        speedPreset === pid
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-zinc-700'
                      }`}
                    >
                      <div className="text-xs font-black text-slate-900 dark:text-white">{p.label}</div>
                      <div className="text-[10px] text-slate-500">{p.description}</div>
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={warmUpGreeting}
                  onChange={(e) => setWarmUpGreeting(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 rounded"
                />
                <span className="text-xs font-bold text-slate-800 dark:text-zinc-100">
                  Warm-Up Greeting First (Default ON — sends varied hello before main offer)
                </span>
              </label>

              {warmUpGreeting && (
                <textarea
                  rows={2}
                  value={greetingTemplatesText}
                  onChange={(e) => setGreetingTemplatesText(e.target.value)}
                  placeholder="One greeting template per line (use {{name}})"
                  className="w-full px-3 py-2 text-[11px] rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
              )}

              <div className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                {(() => {
                  const cnt = resolvedPreview.recipients.length;
                  const est = estimateShootMinutes({ count: cnt, presetId: speedPreset, warmUpGreeting });
                  return `Estimated total time for ${cnt} selected recipient(s): ~${est.minMinutes}–${est.maxMinutes} min`;
                })()}
              </div>
              {resolvedPreview.invalidTokens.length > 0 && (
                <p className="text-[11px] font-semibold text-red-600">
                  Invalid manual entry ignored: {resolvedPreview.invalidTokens.join(', ')} (need 10-digit mobile numbers).
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Button
                type="submit"
                disabled={waBusy || resolvedPreview.recipients.length === 0 || resolvedPreview.invalidTokens.length > 0}
                className="bg-emerald-600 text-white font-black rounded-xl text-xs px-5"
              >
                {waBusy
                  ? 'Sending...'
                  : isDemo
                    ? 'Simulate Demo WhatsApp Preview'
                    : waConfig?.connectionStatus === 'CONNECTED'
                      ? `Review & Shoot (${resolvedPreview.recipients.length} Selected)`
                      : `Review & Shoot (${resolvedPreview.recipients.length} Selected)`}
              </Button>
              <p className="text-[11px] text-slate-500">
                Anti-block active: {SHOOT_SPEED_PRESETS[speedPreset].description}.
              </p>
            </div>
            {shootProgress && (
              <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-800 space-y-2">
                <div className="font-black text-emerald-700 dark:text-emerald-400">
                  {waBusy
                    ? `Sending ${shootProgress.current} of ${shootProgress.total}${shootProgress.nextDelaySec ? `… next in ~${shootProgress.nextDelaySec}s` : '…'}`
                    : `Completed ${shootProgress.items.length} of ${shootProgress.total}`}
                </div>
                {shootProgress.items.length > 0 && (
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {shootProgress.items.map((it, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100 dark:border-zinc-800 last:border-0">
                        <span className="truncate font-semibold">{it.name} (+{it.recipient})</span>
                        <span className="shrink-0 flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px]">{it.mode}</span>
                          <span className={`font-bold ${it.status === 'SENT' ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {it.status}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>

          {directQueue.length > 0 && (
            <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2 text-xs">
              <div className="font-black text-emerald-800 dark:text-emerald-300">
                Direct WhatsApp Shoot Queue — Click Send for each customer
              </div>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {directQueue.map((item) => (
                  <div key={item.id} className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold truncate">{item.name} (+{item.phone})</div>
                      <div className="text-[11px] text-slate-500 truncate">{item.message}</div>
                    </div>
                    <a
                      href={item.waMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => markDirectSent(item)}
                      className={`px-3 py-1.5 rounded-lg font-bold text-[11px] shrink-0 ${
                        item.sent ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {item.sent ? 'Sent ✓' : 'Send on WhatsApp'}
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {confirmShootOpen && pendingShootOverride && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100">
                  Confirm WhatsApp Shoot Recipients ({pendingShootOverride.recipients.length})
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Sirf niche diye gaye {pendingShootOverride.recipients.length} number(s) par hi message jayega.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmShootOpen(false);
                  setPendingShootOverride(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Close confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-2xl bg-slate-50 dark:bg-zinc-800/50">
              {pendingShootOverride.recipients.map((r, i) => (
                <div key={r.key} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-zinc-100 truncate">
                    {i + 1}. {r.name}
                  </span>
                  <span className="text-slate-500 font-mono shrink-0">{r.phone}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setConfirmShootOpen(false);
                  setPendingShootOverride(null);
                }}
                className="flex-1 rounded-xl text-xs font-bold"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const chosen = pendingShootOverride;
                  setConfirmShootOpen(false);
                  setPendingShootOverride(null);
                  void runWhatsappCampaign(chosen.selectedIds, chosen.extraNumbers);
                }}
                className="flex-1 rounded-xl bg-emerald-600 text-white text-xs font-black"
              >
                Confirm &amp; Start Shoot ({pendingShootOverride.recipients.length})
              </Button>
            </div>
          </div>
        </div>
      )}

      {capPopupOpen && antiBlockStats && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                WhatsApp Daily Safety Limit (Day {antiBlockStats.pairedDays})
              </h3>
              <button
                type="button"
                onClick={() => setCapPopupOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="Close popup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-700 dark:text-zinc-200 leading-relaxed">
              Aaj aap <strong>{antiBlockStats.dailyCap}</strong> numbers par bhej sakte ho. Kal se har din 30 numbers badh jayenge (kal {antiBlockStats.tomorrowCap}, parso {antiBlockStats.dayAfterCap}...). Ye limit aapke WhatsApp number ko block hone se bachane ke liye hai — message dheere-dheere, insaan ki tarah bheje jate hain.
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-zinc-800/60 p-3 rounded-2xl">
              <div><span className="text-slate-400 text-[10px] uppercase font-bold">Today&apos;s Limit</span><p className="font-black">{antiBlockStats.dailyCap}</p></div>
              <div><span className="text-slate-400 text-[10px] uppercase font-bold">Sent Today</span><p className="font-black">{antiBlockStats.sentToday}</p></div>
              <div><span className="text-slate-400 text-[10px] uppercase font-bold">Remaining Today</span><p className="font-black text-emerald-600">{antiBlockStats.remainingToday}</p></div>
              <div><span className="text-slate-400 text-[10px] uppercase font-bold">Tomorrow&apos;s Limit</span><p className="font-black">{antiBlockStats.tomorrowCap}</p></div>
            </div>
            {capTrimCount !== null ? (
              <div className="space-y-2">
                <p className="text-xs font-bold text-amber-700">
                  Selected numbers exceed today&apos;s remaining limit ({capTrimCount}).
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setCapTrimCount(null);
                      setCapPopupOpen(false);
                    }}
                    className="flex-1 rounded-xl text-xs font-bold"
                  >
                    Cancel
                  </Button>
                  {capTrimCount > 0 && (
                    <Button
                      type="button"
                      onClick={() => {
                        const trimmedIds = waCampaignForm.selectedIds.slice(0, capTrimCount);
                        const remExtra = Math.max(0, capTrimCount - trimmedIds.length);
                        const trimmedExtra = resolvedPreview.validExtraNumbers
                          .split(/[\n,;]+/)
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .slice(0, remExtra)
                          .join(', ');
                        const trimmedResolved = buildResolvedRecipients(trimmedIds, trimmedExtra);
                        setCapTrimCount(null);
                        setCapPopupOpen(false);
                        setPendingShootOverride({
                          selectedIds: trimmedIds,
                          extraNumbers: trimmedResolved.validExtraNumbers,
                          recipients: trimmedResolved.recipients,
                        });
                        setConfirmShootOpen(true);
                      }}
                      className="flex-1 rounded-xl bg-emerald-600 text-white text-xs font-black"
                    >
                      Review {capTrimCount} only
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') {
                    window.localStorage.setItem(`wa_cap_dismissed_${new Date().toISOString().slice(0, 10)}_${listing.id}`, '1');
                  }
                  setCapPopupOpen(false);
                }}
                className="w-full rounded-xl bg-emerald-600 text-white text-xs font-black"
              >
                Samajh gaya (Dismiss for today)
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="space-y-2 text-xs">
        <div className="font-black text-slate-400 uppercase text-[10px]">WhatsApp Campaign History</div>
        {waShoots.map((s) => (
          <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/40 space-y-2">
            <div className="flex justify-between items-center">
              <div>
                <strong>{s.title}</strong>
                <span className="ml-2 text-slate-400">{new Date(s.createdAt).toLocaleString('en-IN')}</span>
                {s.mediaType === 'DELETED' && (
                  <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-zinc-700 text-slate-600 dark:text-zinc-300 text-[10px] font-semibold">
                    Attachment deleted after shoot
                  </span>
                )}
              </div>
              <span className="font-bold">
                Sent: <span className="text-emerald-600">{s.sentCount}</span> • Failed: <span className="text-rose-600">{s.failedCount}</span> ({s.status})
              </span>
            </div>
            {Array.isArray(s.messages) && s.messages.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-zinc-700 max-h-40 overflow-y-auto">
                {s.messages.map((m: any) => {
                  const metaParts = String(m.customVar || '').split('|');
                  const versionLabel = metaParts[0] || 'original';
                  const delayLabel = metaParts.find((p: string) => p.startsWith('delay='))?.replace('delay=', '') || '0s';
                  return (
                    <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-zinc-300">
                      <span className="truncate max-w-xs">
                        <strong>{m.recipientName || m.recipient}</strong> ({m.recipient})
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[10px]">
                          {versionLabel} • delay {delayLabel}
                        </span>
                        <span className={`font-bold ${m.status === 'SENT' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {m.status}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
