'use client';

import React, { useEffect, useState } from 'react';
import { Users, Send, MessageSquare, Plus, ShieldCheck, CheckCircle2, AlertTriangle, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
  const [waBusy, setWaBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [waError, setWaError] = useState<string | null>(null);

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
            <div className="text-[11px] text-slate-500">
              Select specific customers (or leave unchecked to reach all {toleeEligible.length} opted-in Tolee customers):
            </div>
            <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
              {toleeEligible.map((c) => {
                const checked = toleeForm.selectedIds.includes(c.id);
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

  const checkEvolutionQr = async () => {
    setWaBusy(true);
    setStatusMsg(null);
    setWaError(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CHECK_EVOLUTION_QR', listingId: listing.id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setWaError(
          data?.error || `QR generation failed (HTTP ${res.status}). Please wake Render and retry.`
        );
      } else {
        if (data.status === 'CONNECTED') {
          setEvoQr(null);
          const who = [data.profileName, data.phoneNumber].filter(Boolean).join(' • ');
          setStatusMsg(
            isWaConnected
              ? `Connected as ${who || 'Linked WhatsApp'}.`
              : `Your WhatsApp is Connected! You can now send shoots from ${data.phoneNumber || who || 'your linked number'}.`
          );
        } else if (data.qrBase64) {
          setEvoQr(data.qrBase64);
          setStatusMsg('QR Code ready — scan with WhatsApp → Linked Devices → Link a Device.');
        } else {
          setWaError('QR image was not returned by the server. Please try again.');
        }
        loadWhatsapp();
      }
    } catch (err: any) {
      setWaError(err?.message || 'Network error while generating WhatsApp QR code.');
    } finally {
      setWaBusy(false);
    }
  };

  const disconnectWhatsappQr = async () => {
    setWaBusy(true);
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
        setStatusMsg('WhatsApp unlinked. You can generate a new QR code to link another number.');
        loadWhatsapp();
      }
    } catch (err: any) {
      setWaError(err?.message || 'Network error while disconnecting WhatsApp.');
    } finally {
      setWaBusy(false);
    }
  };

  useEffect(() => {
    if (section !== 'whatsapp-shoot' || !evoQr || waConfig?.connectionStatus === 'CONNECTED') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/expo/retailer/whatsapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'CHECK_QR_STATUS', listingId: listing.id }),
        });
        const data = await res.json().catch(() => null);
        if (!data?.success) return;
        if (data.status === 'CONNECTED') {
          setEvoQr(null);
          const who = [data.profileName, data.phoneNumber].filter(Boolean).join(' • ');
          setStatusMsg(
            `Your WhatsApp is Connected! You can now send shoots from ${data.phoneNumber || who || 'your linked number'}.`
          );
          loadWhatsapp();
        } else if (data.status === 'EXPIRED') {
          setEvoQr(null);
          setWaError('QR code expired (or max QR refreshes reached). Click Generate WhatsApp QR Code for a fresh QR.');
        } else if (data.qrBase64) {
          setEvoQr(data.qrBase64);
        }
      } catch {}
    }, 3000);
    return () => clearInterval(timer);
  }, [section, evoQr, waConfig?.connectionStatus]);

  const sendWhatsappCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaBusy(true);
    setStatusMsg(null);
    try {
      const isConnected = waConfig?.connectionStatus === 'CONNECTED';
      const action = isDemo
        ? 'SIMULATE_DEMO_CAMPAIGN'
        : isConnected
          ? 'SEND_CAMPAIGN'
          : 'SEND_DIRECT_CAMPAIGN';
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          listingId: listing.id,
          title: waCampaignForm.title,
          message: waCampaignForm.message,
          extraNumbers: waCampaignForm.extraNumbers,
          customerIds: waCampaignForm.selectedIds,
        }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error || 'Campaign failed');
      else {
        if (Array.isArray(data.directQueue)) {
          setDirectQueue(data.directQueue);
        }
        setStatusMsg(
          data.message || `Campaign finished: ${data.sentCount} Sent, ${data.failedCount} Failed.`
        );
        setWaCampaignForm({ title: '', message: '', extraNumbers: '', selectedIds: [] });
        loadWhatsapp();
      }
    } finally {
      setWaBusy(false);
    }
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
                <Button type="button" onClick={checkEvolutionQr} disabled={waBusy} className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold">
                  {waBusy ? 'Refreshing...' : 'Refresh Status'}
                </Button>
                <Button type="button" variant="outline" onClick={disconnectWhatsappQr} disabled={waBusy} className="border-rose-300 text-rose-700 hover:bg-rose-50 rounded-xl text-xs font-bold">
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
                  <Button type="button" onClick={checkEvolutionQr} disabled={waBusy} className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold">
                    {waBusy ? 'Generating QR...' : 'Generate WhatsApp QR Code'}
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
              onChange={(e) => setWaCampaignForm({ ...waCampaignForm, message: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            />
            {waCampaignForm.message.trim() && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 text-[11px]">
                <span className="font-black uppercase text-emerald-800 dark:text-emerald-300">Live Message Preview:</span>
                <p className="mt-1 whitespace-pre-line text-slate-700 dark:text-zinc-200">
                  {waCampaignForm.message.replace(/\{\{name\}\}/gi, waCustomers[0]?.name || 'Aarav Sharma')}
                </p>
              </div>
            )}
            <Button
              type="submit"
              disabled={waBusy || (waCustomers.length === 0 && !waCampaignForm.extraNumbers.trim())}
              className="bg-emerald-600 text-white font-black rounded-xl text-xs px-5"
            >
              {waBusy
                ? 'Sending...'
                : isDemo
                  ? 'Simulate Demo WhatsApp Preview'
                  : waConfig?.connectionStatus === 'CONNECTED'
                    ? 'Shoot WhatsApp via Connected QR'
                    : `Shoot WhatsApp Messages (${waCampaignForm.selectedIds.length || waCustomers.length} Customers)`}
            </Button>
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

      <div className="space-y-2 text-xs">
        <div className="font-black text-slate-400 uppercase text-[10px]">WhatsApp Campaign History</div>
        {waShoots.map((s) => (
          <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-800/40 flex justify-between items-center">
            <div>
              <strong>{s.title}</strong>
              <span className="ml-2 text-slate-400">{new Date(s.createdAt).toLocaleString('en-IN')}</span>
            </div>
            <span className="font-bold">
              Sent: <span className="text-emerald-600">{s.sentCount}</span> • Failed: <span className="text-rose-600">{s.failedCount}</span> ({s.status})
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
