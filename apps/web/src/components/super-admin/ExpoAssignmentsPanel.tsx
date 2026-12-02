'use client';

import React, { useEffect, useState } from 'react';
import {
  UserPlus,
  CreditCard,
  ShieldAlert,
  RotateCcw,
  CalendarPlus,
  History,
  Ban,
  Search,
  CheckCircle2,
  Mail,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export function ExpoAssignmentsPanel({ packages }: { packages: any[] }) {
  const [assignments, setAssignments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [userSuggestions, setUserSuggestions] = useState<any[]>([]);
  const [selectedAuditItem, setSelectedAuditItem] = useState<any>(null);
  const [paymentModalItem, setPaymentModalItem] = useState<any>(null);
  const [changePkgItem, setChangePkgItem] = useState<any>(null);
  const [nextPackageId, setNextPackageId] = useState('');
  const [paymentForm, setPaymentForm] = useState({
    amount: 0,
    paymentMethod: 'CASH',
    referenceNumber: '',
    receiptNumber: '',
    note: '',
  });
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    retailerEmail: '',
    businessName: '',
    businessCategory: 'fashion',
    packageId: '',
    amountPaid: 0,
    paymentMethod: 'CASH',
    referenceNumber: '',
    receiptNumber: '',
    paymentReceivedDate: new Date().toISOString().slice(0, 10),
    activationDate: new Date().toISOString().slice(0, 10),
    expiryDate: '',
    notes: '',
  });

  const loadAssignments = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const res = await fetch(`/api/super-admin/expo/assignments?${params.toString()}`);
      const data = await res.json();
      if (data.success) setAssignments(data.assignments || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssignments();
  }, [statusFilter]);

  useEffect(() => {
    if (packages.length > 0 && !form.packageId) {
      const active = packages.find((p) => p.isActive) || packages[0];
      const exp = new Date(Date.now() + (active.durationDays || 365) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      setForm((prev) => ({
        ...prev,
        packageId: active.id,
        amountPaid: active.price,
        expiryDate: exp,
      }));
    }
  }, [packages]);

  const handlePackageSelect = (pkgId: string) => {
    const pkg = packages.find((p) => p.id === pkgId);
    if (!pkg) return;
    const base = form.activationDate ? new Date(form.activationDate) : new Date();
    const exp = new Date(base.getTime() + (pkg.durationDays || 365) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setForm((prev) => ({
      ...prev,
      packageId: pkgId,
      amountPaid: pkg.price,
      expiryDate: exp,
    }));
  };

  const handleEmailSearch = async (val: string) => {
    setForm((prev) => ({ ...prev, retailerEmail: val }));
    if (val.trim().length < 2) {
      setUserSuggestions([]);
      return;
    }
    const res = await fetch(`/api/super-admin/expo/users?q=${encodeURIComponent(val.trim())}`);
    const data = await res.json();
    if (data.success) setUserSuggestions(data.users || []);
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBannerMsg(null);
    try {
      const res = await fetch('/api/super-admin/expo/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!data.success) {
        alert(data.error || 'Assignment failed');
        return;
      }
      setShowAssignModal(false);
      setBannerMsg(
        data.mode === 'PENDING_INVITE_CREATED'
          ? `Pending invite created for ${form.retailerEmail}. Share invite link: ${data.inviteUrl}`
          : `Package activated immediately for ${form.retailerEmail}!`
      );
      loadAssignments();
    } finally {
      setSubmitting(false);
    }
  };

  const runLifecycleAction = async (assignmentId: string, payload: Record<string, any>) => {
    const res = await fetch(`/api/super-admin/expo/assignments/${assignmentId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!data.success) {
      alert(data.error || 'Action failed');
      return;
    }
    loadAssignments();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200 dark:border-zinc-800">
        <div>
          <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-teal-600" />
            <span>Retailer Package Assignments &amp; Offline Payment Ledger</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Assign Silver/Gold/Platinum/Diamond packages to existing users or unregistered retailer emails with Cash, UPI, or Bank receipt tracking.
          </p>
        </div>

        <Button
          onClick={() => setShowAssignModal(true)}
          className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl px-4 py-2.5"
        >
          <UserPlus className="w-4 h-4 mr-1.5" />
          Assign Package Manually
        </Button>
      </div>

      {bannerMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2 break-all">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{bannerMsg}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          {['ALL', 'ACTIVE', 'PENDING_CLAIM', 'SUSPENDED', 'EXPIRED', 'CANCELLED'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl transition ${
                statusFilter === st
                  ? 'bg-teal-600 text-white'
                  : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-800'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadAssignments()}
              placeholder="Search retailer email or business..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
            />
          </div>
          <Button variant="outline" onClick={loadAssignments} className="text-xs rounded-xl px-3 py-1.5">
            Filter
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800">
          Loading assignments...
        </div>
      ) : assignments.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800">
          No package assignments found. Click &ldquo;Assign Package Manually&rdquo; to activate a retailer.
        </div>
      ) : (
        <div className="space-y-3">
          {assignments.map((a) => {
            const totalPaid = (a.payments || []).reduce((acc: number, p: any) => acc + (p.amount || 0), 0);
            return (
              <div
                key={a.id}
                className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 space-y-3 shadow-sm"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-sm text-slate-900 dark:text-white">{a.businessName}</span>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        {a.packageNameSnapshot}
                      </span>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                          a.status === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : a.status === 'PENDING_CLAIM'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {a.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      <Mail className="w-3 h-3 inline mr-1" />
                      {a.retailerEmail}
                      {a.user ? ` • Account ID: ${a.user.id}` : ' • Unregistered (Pending Email Verification)'}
                      {a.listing?.slug ? ` • /expo/${a.listing.slug}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setPaymentModalItem(a);
                        setPaymentForm({ amount: a.package?.price || 0, paymentMethod: 'CASH', referenceNumber: '', receiptNumber: '', note: '' });
                      }}
                      className="text-[11px] font-bold rounded-xl px-2.5 py-1.5"
                    >
                      <CreditCard className="w-3 h-3 mr-1" />
                      + Payment
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setChangePkgItem(a);
                        setNextPackageId(a.packageId);
                      }}
                      className="text-[11px] font-bold rounded-xl px-2.5 py-1.5"
                    >
                      Change Plan
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => runLifecycleAction(a.id, { action: 'EXTEND_EXPIRY', extraDays: 30, note: 'Extended +30 days by Super Admin' })}
                      className="text-[11px] font-bold rounded-xl px-2.5 py-1.5"
                    >
                      <CalendarPlus className="w-3 h-3 mr-1" />
                      +30d
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => runLifecycleAction(a.id, { action: 'RENEW', note: 'Renewed 1 cycle by Super Admin' })}
                      className="text-[11px] font-bold rounded-xl px-2.5 py-1.5"
                    >
                      <RotateCcw className="w-3 h-3 mr-1" />
                      Renew
                    </Button>
                    {a.status === 'ACTIVE' ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          const reason = prompt('Reason for suspension:') || 'Suspended by Super Admin';
                          runLifecycleAction(a.id, { action: 'SUSPEND', note: reason });
                        }}
                        className="text-[11px] font-bold rounded-xl px-2.5 py-1.5 text-amber-700 border-amber-300"
                      >
                        <ShieldAlert className="w-3 h-3 mr-1" />
                        Suspend
                      </Button>
                    ) : a.status !== 'CANCELLED' ? (
                      <Button
                        variant="outline"
                        onClick={() => runLifecycleAction(a.id, { action: 'REACTIVATE', note: 'Reactivated by Super Admin' })}
                        className="text-[11px] font-bold rounded-xl px-2.5 py-1.5 text-emerald-700 border-emerald-300"
                      >
                        Reactivate
                      </Button>
                    ) : null}
                    {a.status !== 'CANCELLED' && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          if (confirm('Cancel this package assignment? History and payment records remain preserved.')) {
                            runLifecycleAction(a.id, { action: 'CANCEL', note: 'Cancelled by Super Admin' });
                          }
                        }}
                        className="text-[11px] font-bold rounded-xl px-2.5 py-1.5 text-rose-600 border-rose-300"
                      >
                        <Ban className="w-3 h-3 mr-1" />
                        Cancel
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() => setSelectedAuditItem(a)}
                      className="text-[11px] font-bold rounded-xl px-2.5 py-1.5"
                    >
                      <History className="w-3 h-3 mr-1" />
                      Audit
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-zinc-800/40 p-3 rounded-2xl">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold">Total Collected</span>
                    <p className="font-black text-emerald-600">₹{totalPaid.toLocaleString('en-IN')}</p>
                    <span className="text-[10px] text-slate-500">
                      {(a.payments || []).length} payment record(s)
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold">Activation Date</span>
                    <p className="font-bold">
                      {a.activationDate ? new Date(a.activationDate).toLocaleDateString('en-IN') : 'On Email Verification'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold">Expiry Date</span>
                    <p className="font-bold">
                      {a.expiryDate ? new Date(a.expiryDate).toLocaleDateString('en-IN') : 'Pending Activation'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold">Assigned By</span>
                    <p className="font-bold truncate">{a.assignedByEmail}</p>
                    {a.notes && <span className="text-[10px] text-slate-500 truncate block">{a.notes}</span>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showAssignModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleAssignSubmit}
            className="bg-white dark:bg-zinc-900 rounded-3xl max-w-2xl w-full p-6 space-y-4 border border-slate-200 dark:border-zinc-800 shadow-2xl my-8"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white">Assign Retailer Package (Offline / Manual)</h3>
              <button type="button" onClick={() => setShowAssignModal(false)} className="font-bold text-slate-400">✕</button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2 relative">
                <label className="block font-bold mb-1">Retailer Email ID * (Existing user activates now; new email gets Invite)</label>
                <input
                  type="email"
                  required
                  value={form.retailerEmail}
                  onChange={(e) => handleEmailSearch(e.target.value)}
                  placeholder="retailer@example.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
                {userSuggestions.length > 0 && (
                  <div className="mt-1 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 max-h-36 overflow-y-auto divide-y divide-slate-200/60">
                    {userSuggestions.map((u) => (
                      <div
                        key={u.id}
                        onClick={() => {
                          setForm((prev) => ({ ...prev, retailerEmail: u.email, businessName: prev.businessName || u.name }));
                          setUserSuggestions([]);
                        }}
                        className="px-3 py-2 cursor-pointer hover:bg-teal-50 dark:hover:bg-zinc-700"
                      >
                        <strong>{u.name}</strong> — {u.email} (ID: {u.id})
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold mb-1">Business Name *</label>
                <input
                  type="text"
                  required
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  placeholder="e.g. ABC Fashion Store"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Business Category</label>
                <select
                  value={form.businessCategory}
                  onChange={(e) => setForm({ ...form, businessCategory: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                >
                  <option value="fashion">Fashion &amp; Apparel</option>
                  <option value="jewellery">Jewellery</option>
                  <option value="electronics">Electronics &amp; Tech</option>
                  <option value="food">Food &amp; Grocery</option>
                  <option value="wellness">Health &amp; Wellness</option>
                  <option value="services">Local Services</option>
                  <option value="general">General Retail</option>
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">Package *</label>
                <select
                  value={form.packageId}
                  onChange={(e) => handlePackageSelect(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                >
                  {packages.filter((p) => p.isActive).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ₹{Number(p.price).toLocaleString('en-IN')} ({p.durationDays}d)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">Package Amount Collected (₹)</label>
                <input
                  type="number"
                  required
                  value={form.amountPaid}
                  onChange={(e) => setForm({ ...form, amountPaid: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Payment Method</label>
                <select
                  value={form.paymentMethod}
                  onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank Transfer / IMPS / NEFT</option>
                  <option value="OTHER">Other Authorized Method</option>
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">Payment Reference / Receipt No.</label>
                <input
                  type="text"
                  value={form.referenceNumber}
                  onChange={(e) => setForm({ ...form, referenceNumber: e.target.value, receiptNumber: e.target.value })}
                  placeholder="Receipt # / UTR / Cash voucher"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Payment Received Date</label>
                <input
                  type="date"
                  value={form.paymentReceivedDate}
                  onChange={(e) => setForm({ ...form, paymentReceivedDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Activation Date</label>
                <input
                  type="date"
                  value={form.activationDate}
                  onChange={(e) => setForm({ ...form, activationDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">Expiry Date</label>
                <input
                  type="date"
                  value={form.expiryDate}
                  onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-bold mb-1">Package Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Internal remarks, offline payment note, onboarding schedule..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <Button type="button" variant="outline" onClick={() => setShowAssignModal(false)} className="text-xs rounded-xl">
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl px-5">
                {submitting ? 'Assigning...' : 'Activate / Send Invite'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {paymentModalItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-md w-full p-6 space-y-4 border border-slate-200 dark:border-zinc-800">
            <h3 className="text-sm font-black">Record Payment for {paymentModalItem.businessName}</h3>
            <div className="space-y-2.5 text-xs">
              <input
                type="number"
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm({ ...paymentForm, amount: Number(e.target.value) })}
                placeholder="Amount (₹)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
              />
              <select
                value={paymentForm.paymentMethod}
                onChange={(e) => setPaymentForm({ ...paymentForm, paymentMethod: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="OTHER">Other</option>
              </select>
              <input
                type="text"
                value={paymentForm.referenceNumber}
                onChange={(e) => setPaymentForm({ ...paymentForm, referenceNumber: e.target.value, receiptNumber: e.target.value })}
                placeholder="Reference / Receipt number"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
              />
              <input
                type="text"
                value={paymentForm.note}
                onChange={(e) => setPaymentForm({ ...paymentForm, note: e.target.value })}
                placeholder="Notes"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPaymentModalItem(null)} className="text-xs rounded-xl">Close</Button>
              <Button
                onClick={async () => {
                  await runLifecycleAction(paymentModalItem.id, { action: 'ADD_PAYMENT', ...paymentForm });
                  setPaymentModalItem(null);
                }}
                className="bg-teal-600 text-white text-xs font-bold rounded-xl"
              >
                Save Payment
              </Button>
            </div>
          </div>
        </div>
      )}

      {changePkgItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-md w-full p-6 space-y-4 border border-slate-200 dark:border-zinc-800">
            <h3 className="text-sm font-black">Change Package — {changePkgItem.businessName}</h3>
            <select
              value={nextPackageId}
              onChange={(e) => setNextPackageId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
            >
              {packages.map((p) => (
                <option key={p.id} value={p.id}>{p.name} (₹{Number(p.price).toLocaleString('en-IN')})</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setChangePkgItem(null)} className="text-xs rounded-xl">Cancel</Button>
              <Button
                onClick={async () => {
                  await runLifecycleAction(changePkgItem.id, { action: 'CHANGE_PACKAGE', packageId: nextPackageId, note: 'Plan changed by Super Admin' });
                  setChangePkgItem(null);
                }}
                className="bg-teal-600 text-white text-xs font-bold rounded-xl"
              >
                Apply Package Change
              </Button>
            </div>
          </div>
        </div>
      )}

      {selectedAuditItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-xl w-full p-6 space-y-4 border border-slate-200 dark:border-zinc-800 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">Payment &amp; Audit History — {selectedAuditItem.businessName}</h3>
              <button onClick={() => setSelectedAuditItem(null)} className="font-bold text-slate-400">✕</button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="font-black text-slate-500 uppercase text-[10px]">Immutable Payment Records</div>
              {(selectedAuditItem.payments || []).map((p: any) => (
                <div key={p.id} className="p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70">
                  <strong>₹{p.amount}</strong> via {p.paymentMethod} • Ref: {p.referenceNumber || 'N/A'} • {new Date(p.receivedDate).toLocaleDateString('en-IN')} by {p.recordedByEmail}
                </div>
              ))}
              <div className="font-black text-slate-500 uppercase text-[10px] pt-2">Assignment Audit Logs</div>
              {(selectedAuditItem.auditLogs || []).map((log: any) => (
                <div key={log.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200/70">
                  <div className="font-bold">{log.action} • <span className="text-slate-400">{new Date(log.createdAt).toLocaleString('en-IN')}</span></div>
                  <div className="text-slate-500">Actor: {log.actorEmailOrId} {log.note ? `• ${log.note}` : ''}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
