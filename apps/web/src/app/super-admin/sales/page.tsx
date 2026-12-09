'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function SuperAdminSalesPage() {
  const [salesUsers, setSalesUsers] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [grantExisting, setGrantExisting] = useState(false);
  const [keepExistingPassword, setKeepExistingPassword] = useState(true);
  const [existingMatch, setExistingMatch] = useState<{ name?: string; email: string; role?: string } | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', commissionPct: 10 });

  const loadData = async () => {
    setError(null);
    const res = await fetch('/api/super-admin/sales-users');
    const d = await res.json().catch(() => null);
    if (!res.ok || !d?.success) {
      setError(d?.error || 'Super Admin login required.');
    } else {
      setSalesUsers(d.salesUsers || []);
      setCustomers(d.customers || []);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const lookupExistingEmail = async (rawEmail: string) => {
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setExistingMatch(null);
      return;
    }
    const res = await fetch(`/api/super-admin/sales-users?lookupEmail=${encodeURIComponent(email)}`);
    const d = await res.json().catch(() => null);
    if (res.ok && d?.user) {
      setExistingMatch({ name: d.user.name, email: d.user.email, role: d.user.role });
      setForm((prev) => ({
        ...prev,
        name: prev.name || d.user.name || '',
        commissionPct: d.profile?.commissionPct ?? prev.commissionPct,
      }));
    } else {
      setExistingMatch(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grantExisting) {
      const ok = window.confirm(
        `Grant SALES panel access to existing user ${form.email.trim().toLowerCase()}?`
      );
      if (!ok) return;
    }
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/super-admin/sales-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          grantExisting,
          keepExistingPassword: grantExisting ? keepExistingPassword : false,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success) {
        if (d?.userExists && d?.existingUser) {
          setGrantExisting(true);
          setExistingMatch(d.existingUser);
          setForm((prev) => ({ ...prev, name: prev.name || d.existingUser.name || '' }));
        }
        setError(d?.error || 'Failed to create salesperson.');
      } else {
        setForm({ name: '', email: '', password: '', commissionPct: 10 });
        setGrantExisting(false);
        setExistingMatch(null);
        loadData();
      }
    } finally {
      setCreating(false);
    }
  };

  const toggleActive = async (u: any) => {
    await fetch('/api/super-admin/sales-users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, isActive: !u.isActive }),
    });
    loadData();
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-black p-6 text-slate-900 dark:text-zinc-100">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/super-admin" className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-teal-600">
            <ArrowLeft className="w-4 h-4" /> Back to Super Admin
          </Link>
          <span className="inline-flex items-center gap-1 text-xs font-black text-teal-600">
            <ShieldCheck className="w-4 h-4" /> Sales Team Management
          </span>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
            {error}
          </div>
        )}

        <form onSubmit={handleCreate} className="bg-white dark:bg-zinc-900 rounded-3xl border p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black flex items-center gap-2">
              <Plus className="w-4 h-4 text-teal-600" />
              {grantExisting ? 'Give Sales Access to Existing User' : 'Create Sales Person'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setGrantExisting((v) => !v);
                setError(null);
              }}
              className="text-xs font-bold text-teal-600 underline underline-offset-4"
            >
              {grantExisting ? 'Create New User Instead' : 'Give Sales Access to Existing User'}
            </button>
          </div>

          {existingMatch && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
              Existing account found: <strong>{existingMatch.name || existingMatch.email}</strong> (Role: {existingMatch.role || 'USER'}).
              {!grantExisting && ' Switch to "Give Sales Access to Existing User" to grant access without duplicating the account.'}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <input
              type="email"
              required
              placeholder="Email ID"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              onBlur={(e) => lookupExistingEmail(e.target.value)}
              className="px-3 py-2.5 rounded-xl border bg-white dark:bg-zinc-800"
            />
            <input
              type="text"
              required={!grantExisting}
              placeholder="Full Name (e.g. Salim)"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="px-3 py-2.5 rounded-xl border bg-white dark:bg-zinc-800"
            />
            <input
              type="password"
              required={!grantExisting || !keepExistingPassword}
              disabled={grantExisting && keepExistingPassword}
              minLength={6}
              placeholder={grantExisting && keepExistingPassword ? 'Keeping existing password' : 'Password (min 6)'}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="px-3 py-2.5 rounded-xl border bg-white dark:bg-zinc-800 disabled:opacity-50"
            />
            <input
              type="number"
              min={0}
              max={100}
              placeholder="Commission %"
              value={form.commissionPct}
              onChange={(e) => setForm({ ...form, commissionPct: Number(e.target.value) })}
              className="px-3 py-2.5 rounded-xl border bg-white dark:bg-zinc-800"
            />
          </div>

          {grantExisting && (
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={keepExistingPassword}
                onChange={(e) => setKeepExistingPassword(e.target.checked)}
                className="w-4 h-4 accent-teal-600"
              />
              <span>Keep existing user password (uncheck to set/reset a new password)</span>
            </label>
          )}

          <Button type="submit" disabled={creating} className="bg-teal-600 text-white rounded-xl text-xs font-black">
            {creating
              ? 'Saving...'
              : grantExisting
                ? 'Grant Sales Access to Existing User'
                : 'Create Sales User'}
          </Button>
        </form>

        <div className="bg-white dark:bg-zinc-900 rounded-3xl border p-6 space-y-3">
          <h2 className="text-base font-black flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-600" /> All Salespersons ({salesUsers.length})
          </h2>
          <div className="space-y-2 text-xs">
            {salesUsers.map((u) => (
              <div key={u.id} className="p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-black">{u.name} ({u.email})</div>
                  <div className="text-[11px] text-slate-500">
                    Customers: {u.customerCount} • Sales: ₹{Number(u.totalSales).toLocaleString('en-IN')} • Commission ({u.commissionPct}%): ₹{Number(u.commissionEarned).toLocaleString('en-IN')}
                  </div>
                </div>
                <Button type="button" size="sm" variant={u.isActive ? 'outline' : 'default'} onClick={() => toggleActive(u)} className="rounded-xl text-[11px] font-bold">
                  {u.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-3xl border p-6 space-y-3">
          <h2 className="text-base font-black">All Sales Customers ({customers.length})</h2>
          <div className="space-y-2 text-xs">
            {customers.map((c) => (
              <div key={c.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 flex flex-wrap justify-between gap-2">
                <div>
                  <strong>{c.customerEmail}</strong>
                  <span className="ml-2 text-slate-500">
                    {c.durationMonths}m • Exp: {new Date(c.expiryDate).toLocaleDateString('en-IN')}
                  </span>
                </div>
                <div className="font-black text-emerald-600">₹{Number(c.totalPaid).toLocaleString('en-IN')}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
