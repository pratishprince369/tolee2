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
  const [waCloudForm, setWaCloudForm] = useState({
    phoneNumberId: '',
    wabaId: '',
    accessToken: '',
    apiUrl: 'https://graph.facebook.com',
    apiVersion: 'v20.0',
  });
  const [openwaForm, setOpenwaForm] = useState({ openwaUrl: '', openwaApiKey: '' });
  const [metaTemplates, setMetaTemplates] = useState<Array<{ name: string; status: string; language: string }>>([]);
  const [directQueue, setDirectQueue] = useState<Array<{ id: string; shootId: string; name: string; phone: string; message: string; waMeUrl: string; sent?: boolean }>>([]);
  const [waCampaignForm, setWaCampaignForm] = useState({
    title: '',
    message: '',
    templateName: '',
    languageCode: 'en',
    selectedIds: [] as string[],
  });
  const [evoQr, setEvoQr] = useState<string | null>(null);
  const [waBusy, setWaBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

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

  // WhatsApp Shoot Section
  const saveCloudGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SAVE_CLOUD_CONFIG', listingId: listing.id, ...waCloudForm }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error || 'Verification failed');
      else {
        setStatusMsg('Official Meta WhatsApp Cloud API verified & connected.');
        loadWhatsapp();
      }
    } finally {
      setWaBusy(false);
    }
  };

  const checkEvolutionQr = async () => {
    setWaBusy(true);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CHECK_EVOLUTION_QR', listingId: listing.id }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error);
      else {
        if (data.qrBase64) setEvoQr(data.qrBase64);
        loadWhatsapp();
      }
    } finally {
      setWaBusy(false);
    }
  };

  const connectOpenWaGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CONNECT_OPENWA_GATEWAY', listingId: listing.id, ...openwaForm }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error || 'OpenWA connection failed');
      else {
        setStatusMsg('Self-hosted OpenWA Gateway connected.');
        loadWhatsapp();
      }
    } finally {
      setWaBusy(false);
    }
  };

  const fetchApprovedTemplates = async () => {
    setWaBusy(true);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'FETCH_META_TEMPLATES', listingId: listing.id }),
      });
      const data = await res.json();
      if (!data.success) alert(data.error || 'Could not fetch templates');
      else setMetaTemplates(data.templates || []);
    } finally {
      setWaBusy(false);
    }
  };

  const sendWhatsappCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaBusy(true);
    setStatusMsg(null);
    try {
      const isConnected = waConfig?.connectionStatus === 'CONNECTED';
      const action = isDemo
        ? 'SIMULATE_DEMO_CAMPAIGN'
        : isConnected
          ? 'SEND_TEMPLATE_CAMPAIGN'
          : 'SEND_DIRECT_CAMPAIGN';
      const res = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          listingId: listing.id,
          title: waCampaignForm.title,
          message: waCampaignForm.message,
          templateName: waCampaignForm.templateName,
          languageCode: waCampaignForm.languageCode,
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
        setWaCampaignForm({ title: '', message: '', templateName: '', languageCode: 'en', selectedIds: [] });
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
            <span>WhatsApp Shoot (Cloud API &amp; QR Connection)</span>
          </h2>
          <p className="text-xs text-slate-500">
            Status: <strong>{waConfig?.connectionStatus || 'DISCONNECTED'}</strong> {waConfig?.displayPhone ? `(${waConfig.displayPhone})` : ''} • Monthly Usage: {waUsage.used} / {waUsage.limit}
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

      {isLocked('whatsappShoot') || isExpiredOrSuspended ? (
        <div className="p-4 rounded-2xl bg-slate-100 dark:bg-zinc-800 text-xs font-bold flex items-center gap-2 text-slate-500">
          <Lock className="w-4 h-4" /> WhatsApp Shoot is locked until package activation/renewal.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <form onSubmit={saveCloudGateway} autoComplete="off" className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2.5">
              <div className="font-black text-emerald-700 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Official Meta Cloud API / Botmitra BSP
              </div>
              <select
                value={waCloudForm.apiUrl}
                onChange={(e) =>
                  setWaCloudForm({
                    ...waCloudForm,
                    apiUrl: e.target.value,
                    apiVersion: e.target.value.includes('botmitra') ? 'v19.0' : 'v20.0',
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              >
                <option value="https://graph.facebook.com">Meta Graph API (graph.facebook.com)</option>
                <option value="https://crm.botmitra.com/api/meta">Botmitra BSP (crm.botmitra.com/api/meta)</option>
              </select>
              <input type="text" name="wa_phone_number_id" autoComplete="off" required placeholder="Phone Number ID (numeric)" value={waCloudForm.phoneNumberId} onChange={(e) => setWaCloudForm({ ...waCloudForm, phoneNumberId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
              <input type="text" name="wa_waba_id" autoComplete="off" required placeholder="WhatsApp Business Account (WABA) ID" value={waCloudForm.wabaId} onChange={(e) => setWaCloudForm({ ...waCloudForm, wabaId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
              <input type="password" name="wa_access_token" autoComplete="new-password" required placeholder="Permanent System User Access Token" value={waCloudForm.accessToken} onChange={(e) => setWaCloudForm({ ...waCloudForm, accessToken: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800" />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={waBusy} className="bg-emerald-600 text-white font-bold rounded-xl text-xs">
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Verify &amp; Connect Cloud API
                </Button>
                {waConfig?.connectionStatus === 'CONNECTED' && waConfig?.mode === 'CLOUD_API' && (
                  <Button type="button" variant="outline" onClick={fetchApprovedTemplates} disabled={waBusy} className="rounded-xl text-xs font-bold">
                    Load Approved Templates
                  </Button>
                )}
              </div>
            </form>

            <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2.5">
              <div className="font-black text-amber-700 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Self-Hosted OpenWA / Evolution QR Gateway
              </div>
              <p className="text-[11px] text-slate-500">
                Connect your OpenWA Gateway (from whats-app-shoot Docker) or Evolution API QR server. If neither is configured, you can still use <strong>Direct WhatsApp Shoot</strong> below!
              </p>
              <form onSubmit={connectOpenWaGateway} className="space-y-2">
                <input
                  type="url"
                  placeholder="OpenWA Gateway URL (e.g. https://wa.yourdomain.com)"
                  value={openwaForm.openwaUrl}
                  onChange={(e) => setOpenwaForm({ ...openwaForm, openwaUrl: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="OpenWA API Key (optional)"
                  value={openwaForm.openwaApiKey}
                  onChange={(e) => setOpenwaForm({ ...openwaForm, openwaApiKey: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="outline" disabled={waBusy} className="rounded-xl text-xs font-bold">
                    Connect OpenWA Gateway
                  </Button>
                  <Button type="button" variant="outline" onClick={checkEvolutionQr} disabled={waBusy} className="rounded-xl text-xs font-bold">
                    Connect via QR Scan
                  </Button>
                </div>
              </form>
              {evoQr && <img src={evoQr} alt="WhatsApp QR" className="w-36 h-36 rounded-xl border p-1 bg-white" />}
            </div>
          </div>

          <form onSubmit={sendWhatsappCampaign} className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/40 border border-slate-200 dark:border-zinc-800 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black">Send Campaign to Opted-In Customers ({waCustomers.length} eligible)</div>
              {!isDemo && waConfig?.connectionStatus !== 'CONNECTED' && (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  Direct WhatsApp Shoot Ready (No API Needed)
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input type="text" placeholder="Campaign Name" value={waCampaignForm.title} onChange={(e) => setWaCampaignForm({ ...waCampaignForm, title: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
              {metaTemplates.length > 0 ? (
                <select
                  value={waCampaignForm.templateName}
                  onChange={(e) => {
                    const tpl = metaTemplates.find((t) => t.name === e.target.value);
                    setWaCampaignForm({
                      ...waCampaignForm,
                      templateName: e.target.value,
                      languageCode: tpl?.language || waCampaignForm.languageCode,
                    });
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                >
                  <option value="">-- Select Approved Template --</option>
                  {metaTemplates.map((t) => (
                    <option key={`${t.name}-${t.language}`} value={t.name}>
                      {t.name} ({t.language} • {t.status})
                    </option>
                  ))}
                </select>
              ) : (
                <input type="text" placeholder="Approved Template Name (optional for Cloud API)" value={waCampaignForm.templateName} onChange={(e) => setWaCampaignForm({ ...waCampaignForm, templateName: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
              )}
              <select
                value={waCampaignForm.languageCode}
                onChange={(e) => setWaCampaignForm({ ...waCampaignForm, languageCode: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              >
                <option value="en">Language: English (en)</option>
                <option value="hi">Language: Hindi (hi)</option>
                <option value="mr">Language: Marathi (mr)</option>
              </select>
            </div>
            <textarea rows={3} placeholder="Message text (use {{name}} for customer name)..." value={waCampaignForm.message} onChange={(e) => setWaCampaignForm({ ...waCampaignForm, message: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900" />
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
              disabled={waBusy || waCustomers.length === 0}
              className="bg-emerald-600 text-white font-black rounded-xl text-xs px-5"
            >
              {waBusy
                ? 'Sending...'
                : isDemo
                  ? 'Simulate Demo WhatsApp Preview'
                  : waConfig?.connectionStatus === 'CONNECTED'
                    ? 'Launch WhatsApp Campaign'
                    : `Create Direct WhatsApp Shoot (${waCustomers.length} Customers)`}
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
