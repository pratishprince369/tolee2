'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  RotateCcw,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  Power,
  ExternalLink,
  Save,
  Loader2,
  ShieldCheck,
  Activity,
  Users,
  Store,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export function ExpoDemoManagementPanel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [showPwd, setShowPwd] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [bizForm, setBizForm] = useState({
    brandName: '',
    shortDescription: '',
    city: '',
    state: '',
    offerLabel: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/super-admin/expo/demo', { cache: 'no-store' });
      const json = await res.json();
      if (json.success) {
        setData(json);
        if (json.listing) {
          setBizForm({
            brandName: json.listing.brandName || '',
            shortDescription: json.listing.shortDescription || '',
            city: json.listing.city || '',
            state: json.listing.state || '',
            offerLabel: json.listing.offerLabel || '',
          });
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const runAction = async (action: string, extra: Record<string, any> = {}, confirmMsg?: string) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setBusy(action);
    setNotice(null);
    try {
      const res = await fetch('/api/super-admin/expo/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error || 'Operation failed');
      } else {
        setNotice(json.message || `Action ${action} completed.`);
        if (action === 'RESET_PASSWORD') setShowPwd(true);
        await load();
      }
    } finally {
      setBusy(null);
    }
  };

  const copyText = (val: string, label: string) => {
    navigator.clipboard.writeText(val).catch(() => {});
    setCopied(label);
    setTimeout(() => setCopied(null), 1800);
  };

  if (loading && !data) {
    return (
      <div className="p-10 flex items-center justify-center bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800">
        <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
      </div>
    );
  }

  const cfg = data?.config || {};
  const listing = data?.listing;
  const packages = data?.packages || [];
  const sessions = data?.sessions || [];
  const salesLeads = data?.salesLeads || [];
  const loginAct = data?.loginActivity;

  return (
    <div className="space-y-6 text-xs">
      {notice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 font-bold">
          {notice}
        </div>
      )}

      {/* TOP CONTROLS: CREDENTIALS, ACCESS & RESET */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-black flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-600" />
              <span>Demo Retailer Credentials &amp; Security</span>
            </h2>
            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${cfg.isEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
              {cfg.isEnabled ? 'DEMO ENABLED' : 'DEMO PAUSED'}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-400">Demo Account Email</div>
                <div className="font-mono font-bold text-sm">{cfg.demoEmail || 'demo.retailer@tolee.in'}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(cfg.demoEmail || '', 'email')}
                className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-zinc-700 font-bold inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> {copied === 'email' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-zinc-700">
              <div>
                <div className="text-[10px] uppercase font-bold text-slate-400">Generated Demo Password</div>
                <div className="font-mono font-bold text-sm text-teal-700 dark:text-teal-300">
                  {cfg.demoPassword ? (showPwd ? cfg.demoPassword : '••••••••••••') : 'Click Reset Demo Password'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-zinc-700 font-bold inline-flex items-center gap-1"
                >
                  {showPwd ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>{showPwd ? 'Hide' : 'Show'}</span>
                </button>
                {cfg.demoPassword && (
                  <button
                    type="button"
                    onClick={() => copyText(cfg.demoPassword, 'pwd')}
                    className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-zinc-700 font-bold inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> {copied === 'pwd' ? 'Copied' : 'Copy'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => runAction('RESET_PASSWORD', {}, 'Generate a new password for the demo retailer account?')}
              className="rounded-xl bg-slate-900 text-white font-bold text-xs"
            >
              <KeyRound className="w-3.5 h-3.5 mr-1.5" />
              {busy === 'RESET_PASSWORD' ? 'Resetting...' : 'Reset Demo Password'}
            </Button>

            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => runAction('TOGGLE_ENABLED', { isEnabled: !cfg.isEnabled })}
              variant="outline"
              className="rounded-xl font-bold text-xs"
            >
              <Power className="w-3.5 h-3.5 mr-1.5" />
              {cfg.isEnabled ? 'Disable Demo Access' : 'Enable Demo Access'}
            </Button>

            <Button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                runAction(
                  'RESET_DEMO_DATA',
                  {},
                  'Reset Demo Fashion Store back to original sample products, customers, enquiries, QR scans & scratch cards? Production accounts are never touched.'
                )
              }
              className="rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              {busy === 'RESET_DEMO_DATA' ? 'Resetting Demo...' : 'Reset Demo Data'}
            </Button>
          </div>

          <div className="text-[11px] text-slate-500 space-y-0.5 pt-1">
            <div>Last Demo Reset: <strong>{cfg.lastResetAt ? new Date(cfg.lastResetAt).toLocaleString('en-IN') : 'Never'}</strong></div>
            <div>Last Credential Login: <strong>{loginAct?.lastLoginAt ? `${new Date(loginAct.lastLoginAt).toLocaleString('en-IN')} (${loginAct.lastLoginIp || 'N/A'})` : 'No credential login yet'}</strong></div>
          </div>
        </div>

        {/* SAMPLE BUSINESS DETAILS + PACKAGE TIER */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black flex items-center gap-2">
              <Store className="w-4 h-4 text-teal-600" />
              <span>Demo Package Display &amp; Sample Store</span>
            </h2>
            <div className="flex items-center gap-2">
              <Link href="/expo/demo" target="_blank" className="text-teal-600 font-bold inline-flex items-center gap-1 hover:underline">
                Demo Landing <ExternalLink className="w-3 h-3" />
              </Link>
              {listing && (
                <>
                  <Link href={`/expo/${listing.slug}`} target="_blank" className="text-teal-600 font-bold inline-flex items-center gap-1 hover:underline">
                    Microsite <ExternalLink className="w-3 h-3" />
                  </Link>
                  <Link href={`/expo/my-listings/${listing.id}/builder`} target="_blank" className="text-indigo-600 font-bold inline-flex items-center gap-1 hover:underline">
                    Edit Products <ExternalLink className="w-3 h-3" />
                  </Link>
                </>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
              Default Demo Package Display
            </label>
            <select
              value={listing?.package?.slug || ''}
              onChange={(e) => runAction('SET_PACKAGE', { packageSlug: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
            >
              {packages.map((p: any) => (
                <option key={p.id} value={p.slug}>
                  {p.name} — ₹{Number(p.price).toLocaleString('en-IN')}
                </option>
              ))}
            </select>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction('UPDATE_SAMPLE_BUSINESS', bizForm);
            }}
            className="space-y-2.5"
          >
            <input
              type="text"
              placeholder="Sample Store Brand Name"
              value={bizForm.brandName}
              onChange={(e) => setBizForm({ ...bizForm, brandName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="City"
                value={bizForm.city}
                onChange={(e) => setBizForm({ ...bizForm, city: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
              <input
                type="text"
                placeholder="Offer Headline"
                value={bizForm.offerLabel}
                onChange={(e) => setBizForm({ ...bizForm, offerLabel: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
            </div>
            <textarea
              rows={2}
              placeholder="Sample business description"
              value={bizForm.shortDescription}
              onChange={(e) => setBizForm({ ...bizForm, shortDescription: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
            />
            <Button type="submit" disabled={busy !== null} className="bg-teal-600 text-white font-bold rounded-xl text-xs">
              <Save className="w-3.5 h-3.5 mr-1.5" /> Save Sample Store Details
            </Button>
          </form>

          {listing && (
            <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800 text-center">
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/50">
                <div className="text-[10px] text-slate-400">Products</div>
                <div className="font-black text-sm">{listing.microsite?._count?.products || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/50">
                <div className="text-[10px] text-slate-400">Customers</div>
                <div className="font-black text-sm">{listing._count?.customers || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/50">
                <div className="text-[10px] text-slate-400">Enquiries</div>
                <div className="font-black text-sm">{listing._count?.enquiries || 0}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-zinc-800/50">
                <div className="text-[10px] text-slate-400">Scratch</div>
                <div className="font-black text-sm">{listing._count?.scratchCards || 0}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SALES DEMO SESSION TELEMETRY & CAPTURED LEADS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-3">
          <h3 className="text-sm font-black flex items-center gap-2">
            <Activity className="w-4 h-4 text-teal-600" />
            <span>Sales Demo Sessions ({sessions.length})</span>
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-72 overflow-y-auto">
            {sessions.map((s: any) => (
              <div key={s.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <strong>
                    {s.salespersonName || 'Field Sales'} {s.salespersonId ? `(${s.salespersonId})` : ''}
                  </strong>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 dark:bg-zinc-800">
                    {s.packageViewed || 'demo'} • {s.status}
                  </span>
                </div>
                <div className="text-slate-500">
                  Started: {new Date(s.startedAt).toLocaleString('en-IN')} • Sections: {(s.sectionsVisited || []).join(', ') || 'overview'} • Microsite: {s.openedMicrosite ? 'Opened' : 'No'}
                </div>
              </div>
            ))}
            {sessions.length === 0 && <p className="text-slate-400 py-4 text-center">No sales demo sessions recorded yet.</p>}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-3">
          <h3 className="text-sm font-black flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            <span>Interested Shopkeeper Leads ({salesLeads.length})</span>
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-72 overflow-y-auto">
            {salesLeads.map((l: any) => (
              <div key={l.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <strong>{l.shopName} — {l.ownerName}</strong>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 uppercase">
                    {l.interestedPackage || 'expo'}
                  </span>
                </div>
                <div className="text-slate-500">
                  {l.phone} • {l.city} {l.salespersonId ? `• Salesperson: ${l.salespersonId}` : ''}
                </div>
                {l.notes && <div className="text-slate-400 italic">{l.notes}</div>}
              </div>
            ))}
            {salesLeads.length === 0 && <p className="text-slate-400 py-4 text-center">No shopkeeper leads captured from demos yet.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
