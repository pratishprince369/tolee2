'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Check, Copy, ExternalLink, Eye, Link2, Plus, ShieldAlert, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function SalesPortalPage() {
  const { data: session, status } = useSession();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [links, setLinks] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [stats, setStats] = useState({ customerCount: 0, totalSales: 0 });

  const [form, setForm] = useState({
    customerEmail: '',
    businessLink: '',
    durationMonths: 12,
    amount: '',
  });
  const [creating, setCreating] = useState(false);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revealedCreds, setRevealedCreds] = useState<Record<string, { email: string; tempPassword: string }>>({});

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/sales/links');
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success) {
        setError(d?.error || 'Sales access denied.');
      } else {
        setProfile(d.profile);
        setLinks(d.links || []);
        setCustomers(d.customers || []);
        setStats(d.stats || { customerCount: 0, totalSales: 0 });
      }
    } catch {
      setError('Failed to load sales panel.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (status === 'authenticated') loadData();
    else if (status === 'unauthenticated') setLoading(false);
  }, [status]);

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setCreatedUrl(null);
    try {
      const res = await fetch('/api/sales/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_LINK',
          customerEmail: form.customerEmail,
          businessLink: form.businessLink,
          durationMonths: Number(form.durationMonths),
          amount: Number(form.amount),
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success) {
        setError(d?.error || 'Failed to create payment link.');
        return;
      }
      setCreatedUrl(d.paymentUrl);
      setForm({ customerEmail: '', businessLink: '', durationMonths: 12, amount: '' });
      loadData();
    } finally {
      setCreating(false);
    }
  };

  const handleRevealCreds = async (linkId: string) => {
    const res = await fetch('/api/sales/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'REVEAL_CREDS', linkId }),
    });
    const d = await res.json().catch(() => null);
    if (res.ok && d?.success) {
      setRevealedCreds((prev) => ({ ...prev, [linkId]: { email: d.email, tempPassword: d.tempPassword } }));
      loadData();
    } else {
      alert(d?.error || 'Could not reveal credentials.');
    }
  };

  const copyText = (text: string, key: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  if (status === 'unauthenticated') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-black">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border p-8 max-w-md w-full text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-teal-600 mx-auto" />
          <h1 className="text-lg font-black">Tolee Sales Team Login</h1>
          <p className="text-xs text-slate-500">Sign in with the email and password provided by Super Admin.</p>
          <Link href="/auth/signin?callbackUrl=/sales" className="inline-block w-full py-3 rounded-xl bg-teal-600 text-white text-xs font-black">
            Sign In to Sales Panel
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-black py-8 px-4 sm:px-6 text-slate-800 dark:text-zinc-100">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-800">
              Sales Team Portal
            </span>
            <h1 className="text-xl font-black mt-1">
              {profile?.name || session?.user?.name || 'Sales Representative'}
            </h1>
            <p className="text-xs text-slate-500">{profile?.email || session?.user?.email}</p>
          </div>
          <div className="flex gap-4 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800">
              <div className="text-[10px] uppercase font-bold text-slate-400">My Customers</div>
              <div className="text-lg font-black">{stats.customerCount}</div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800">
              <div className="text-[10px] uppercase font-bold text-slate-400">Total Sales</div>
              <div className="text-lg font-black text-emerald-600">₹{stats.totalSales.toLocaleString('en-IN')}</div>
            </div>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
            {error}
          </div>
        )}

        {!loading && profile && (
          <>
            <form onSubmit={handleCreateLink} className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-4">
              <h2 className="text-base font-black flex items-center gap-2">
                <Plus className="w-4 h-4 text-teal-600" />
                Create Customer Payment Link
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold mb-1">Customer Email *</label>
                  <input
                    type="email"
                    required
                    value={form.customerEmail}
                    onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                    placeholder="shop@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Google Business / Website Link (Optional)</label>
                  <input
                    type="url"
                    value={form.businessLink}
                    onChange={(e) => setForm({ ...form, businessLink: e.target.value })}
                    placeholder="https://share.google/... or skip"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Plan Duration *</label>
                  <select
                    value={form.durationMonths}
                    onChange={(e) => setForm({ ...form, durationMonths: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                  >
                    <option value={1}>1 Month</option>
                    <option value={3}>3 Months</option>
                    <option value={6}>6 Months</option>
                    <option value={12}>12 Months</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Negotiated Amount (₹) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    placeholder="e.g. 999"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                  />
                </div>
              </div>
              <Button type="submit" disabled={creating} className="bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-black px-6">
                {creating ? 'Generating...' : 'Generate Payment Link'}
              </Button>

              {createdUrl && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-emerald-900 truncate">{createdUrl}</span>
                  <Button type="button" size="sm" onClick={() => copyText(createdUrl, 'latest')} className="bg-emerald-600 text-white rounded-lg text-[11px] shrink-0">
                    {copiedId === 'latest' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                    {copiedId === 'latest' ? 'Copied' : 'Copy Link'}
                  </Button>
                </div>
              )}
            </form>

            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-3">
              <h2 className="text-base font-black flex items-center gap-2">
                <Link2 className="w-4 h-4 text-teal-600" />
                My Generated Links
              </h2>
              <div className="space-y-2 text-xs">
                {links.length === 0 ? (
                  <p className="text-slate-500">No payment links created yet.</p>
                ) : (
                  links.map((l) => {
                    const url = typeof window !== 'undefined' ? `${window.location.origin}/pay/sales/${l.token}` : `/pay/sales/${l.token}`;
                    const creds = revealedCreds[l.id];
                    return (
                      <div key={l.id} className="p-3.5 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-bold">{l.customerEmail}</span>
                            <span className="ml-2 text-slate-500">₹{l.amount} • {l.durationMonths}m</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              l.status === 'PAID' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                            }`}>
                              {l.status}
                            </span>
                            {l.status !== 'PAID' && (
                              <button type="button" onClick={() => copyText(url, l.id)} className="text-teal-600 font-bold inline-flex items-center gap-1">
                                <Copy className="w-3 h-3" /> {copiedId === l.id ? 'Copied' : 'Copy'}
                              </button>
                            )}
                            {l.status === 'PAID' && l.hasOneTimeCreds && !creds && (
                              <Button type="button" size="sm" onClick={() => handleRevealCreds(l.id)} className="h-7 text-[11px] bg-teal-600 text-white rounded-lg gap-1">
                                <Eye className="w-3 h-3" /> Show Login (Once)
                              </Button>
                            )}
                          </div>
                        </div>
                        {creds && (
                          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-mono text-[11px]">
                            Email: {creds.email} | Temp Password: <strong>{creds.tempPassword}</strong> (Shown once — hand over to customer)
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-6 space-y-3">
              <h2 className="text-base font-black flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-600" />
                My Lifetime Customers ({customers.length})
              </h2>
              <div className="space-y-2 text-xs">
                {customers.length === 0 ? (
                  <p className="text-slate-500">No paid customers yet.</p>
                ) : (
                  customers.map((c) => (
                    <div key={c.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">{c.customerEmail}</div>
                        <div className="text-[11px] text-slate-500">
                          {c.durationMonths}m • Start: {new Date(c.startDate).toLocaleDateString('en-IN')} • Expiry: {new Date(c.expiryDate).toLocaleDateString('en-IN')}
                        </div>
                      </div>
                      <div className="font-black text-emerald-600">₹{Number(c.totalPaid).toLocaleString('en-IN')}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
