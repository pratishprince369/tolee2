'use client';

import React, { useEffect, useState } from 'react';
import { Package, Save, Plus, CheckCircle2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

const BOOLEAN_KEYS: Array<{ key: string; label: string }> = [
  { key: 'microWebsite', label: 'Micro Website' },
  { key: 'qrStandee', label: 'QR Code Standee' },
  { key: 'customerDashboard', label: 'Customer Dashboard' },
  { key: 'toleeShoot', label: 'Tolee Shoot' },
  { key: 'whatsappShoot', label: 'WhatsApp Shoot' },
  { key: 'whatsappEnquiry', label: 'WhatsApp Enquiry' },
  { key: 'scratchCard', label: 'Scratch Cards' },
  { key: 'aiManager', label: 'Tolee AI Manager' },
  { key: 'monthlyReport', label: 'Monthly Report' },
  { key: 'bioWikimedia', label: 'Bio Wikimedia (Google)' },
  { key: 'chatgptListing', label: 'ChatGPT Business Listing' },
];

const NUMERIC_KEYS: Array<{ key: string; label: string }> = [
  { key: 'sponsoredAdsMonths', label: 'Sponsored Ads (Months)' },
  { key: 'prSitesCount', label: 'PR News Sites' },
  { key: 'youtubeBoostDays', label: 'YouTube Boost (Days)' },
  { key: 'metaBoostDays', label: 'Meta Boost (Days)' },
  { key: 'monthlyToleeShootLimit', label: 'Tolee Shoot / mo' },
  { key: 'monthlyWhatsappLimit', label: 'WhatsApp / mo' },
  { key: 'monthlyScratchCardLimit', label: 'Scratch Cards / mo' },
  { key: 'maxProducts', label: 'Max Products' },
  { key: 'maxGalleryItems', label: 'Max Gallery' },
  { key: 'creativesLimit', label: 'Creatives Quota' },
];

export function ExpoPackageManagerPanel({ onPackagesChanged }: { onPackagesChanged?: () => void }) {
  const [packages, setPackages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [syncActive, setSyncActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newPkg, setNewPkg] = useState({
    name: '',
    tier: 'STANDARD',
    price: 9999,
    renewalPrice: 9999,
    durationDays: 365,
    description: '',
  });

  const loadPackages = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/super-admin/expo/packages');
      const data = await res.json();
      if (data.success) {
        setPackages(data.packages || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPackages();
  }, []);

  const updateLocalField = (id: string, field: string, value: any) => {
    setPackages((prev) => prev.map((p) => (p.id === id ? { ...p, [field]: value } : p)));
  };

  const updateEntitlementField = (id: string, key: string, value: any) => {
    setPackages((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, entitlements: { ...(p.entitlements || {}), [key]: value } }
          : p
      )
    );
  };

  const handleSavePackage = async (pkg: any) => {
    setSavingId(pkg.id);
    setToast(null);
    try {
      const res = await fetch('/api/super-admin/expo/packages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: pkg.id,
          name: pkg.name,
          description: pkg.description,
          tier: pkg.tier,
          price: Number(pkg.price),
          renewalPrice: pkg.renewalPrice === '' || pkg.renewalPrice === null ? null : Number(pkg.renewalPrice),
          durationDays: Number(pkg.durationDays),
          gracePeriodDays: Number(pkg.gracePeriodDays ?? 7),
          expiryMode: pkg.expiryMode,
          defaultPriority: Number(pkg.defaultPriority ?? 50),
          isActive: pkg.isActive,
          features: Array.isArray(pkg.features) ? pkg.features : [],
          entitlements: pkg.entitlements,
          syncActiveAssignments: syncActive,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setToast(`Saved ${pkg.name} (₹${Number(pkg.price).toLocaleString('en-IN')})`);
        loadPackages();
        onPackagesChanged?.();
      } else {
        alert(data.error || 'Failed to save package');
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleCreatePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/super-admin/expo/packages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newPkg),
    });
    const data = await res.json();
    if (data.success) {
      setShowCreate(false);
      setNewPkg({ name: '', tier: 'STANDARD', price: 9999, renewalPrice: 9999, durationDays: 365, description: '' });
      loadPackages();
      onPackagesChanged?.();
    } else {
      alert(data.error || 'Failed to create package');
    }
  };

  if (loading) {
    return (
      <div className="p-8 bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 text-xs text-slate-500">
        Loading packages...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200 dark:border-zinc-800">
        <div>
          <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-teal-600" />
            <span>Dynamic Package Pricing, Validity &amp; Entitlements</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Update Silver, Gold, Platinum, and Diamond pricing, validity, ad months, and feature limits in real time.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={syncActive}
              onChange={(e) => setSyncActive(e.target.checked)}
            />
            <span>Sync entitlement changes to active retailers</span>
          </label>
          <Button
            variant="outline"
            onClick={loadPackages}
            className="text-xs font-bold rounded-xl px-3 py-2"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            Refresh
          </Button>
          <Button
            onClick={() => setShowCreate(true)}
            className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl px-4 py-2"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            New Package
          </Button>
        </div>
      </div>

      {toast && (
        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{toast}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {packages.map((pkg) => (
          <div
            key={pkg.id}
            className={`bg-white dark:bg-zinc-900 rounded-3xl border p-5 space-y-4 shadow-sm ${
              pkg.isActive ? 'border-slate-200 dark:border-zinc-800' : 'border-rose-200 dark:border-rose-900/50 opacity-75'
            }`}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div className="space-y-1 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300">
                    {pkg.tier}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">/{pkg.slug}</span>
                  <span className="text-[10px] text-slate-400">
                    • {pkg._count?.assignments || 0} assignments
                  </span>
                </div>
                <input
                  type="text"
                  value={pkg.name}
                  onChange={(e) => updateLocalField(pkg.id, 'name', e.target.value)}
                  className="text-base font-black bg-transparent border-b border-transparent focus:border-teal-500 outline-none w-full text-slate-900 dark:text-white"
                />
              </div>

              <label className="flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(pkg.isActive)}
                  onChange={(e) => updateLocalField(pkg.id, 'isActive', e.target.checked)}
                />
                <span>{pkg.isActive ? 'Active' : 'Disabled'}</span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Price (₹)</label>
                <input
                  type="number"
                  value={pkg.price}
                  onChange={(e) => updateLocalField(pkg.id, 'price', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-black"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Renewal (₹)</label>
                <input
                  type="number"
                  value={pkg.renewalPrice ?? pkg.price}
                  onChange={(e) => updateLocalField(pkg.id, 'renewalPrice', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Validity (Days)</label>
                <input
                  type="number"
                  value={pkg.durationDays}
                  onChange={(e) => updateLocalField(pkg.id, 'durationDays', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Grace (Days)</label>
                <input
                  type="number"
                  value={pkg.gracePeriodDays ?? 7}
                  onChange={(e) => updateLocalField(pkg.id, 'gracePeriodDays', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">On Expiry</label>
                <select
                  value={pkg.expiryMode || 'READ_ONLY'}
                  onChange={(e) => updateLocalField(pkg.id, 'expiryMode', e.target.value)}
                  className="w-full px-2 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
                >
                  <option value="READ_ONLY">Read-Only</option>
                  <option value="HIDDEN">Hide Site</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[10px] font-black uppercase text-slate-400">Quotas &amp; Durations</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                {NUMERIC_KEYS.map(({ key, label }) => (
                  <div key={key}>
                    <label className="block text-[10px] text-slate-500 mb-0.5 truncate" title={label}>
                      {label}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={pkg.entitlements?.[key] ?? 0}
                      onChange={(e) => updateEntitlementField(pkg.id, key, Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-bold"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[10px] font-black uppercase text-slate-400">Feature Access</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs">
                {BOOLEAN_KEYS.map(({ key, label }) => (
                  <label
                    key={key}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/70 dark:border-zinc-700/60 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(pkg.entitlements?.[key])}
                      onChange={(e) => updateEntitlementField(pkg.id, key, e.target.checked)}
                    />
                    <span className="truncate font-semibold">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-zinc-800">
              <Button
                onClick={() => handleSavePackage(pkg)}
                disabled={savingId === pkg.id}
                className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl px-5 py-2"
              >
                <Save className="w-3.5 h-3.5 mr-1.5" />
                {savingId === pkg.id ? 'Saving...' : 'Save Package Config'}
              </Button>
            </div>
          </div>
        ))}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreatePackage}
            className="bg-white dark:bg-zinc-900 rounded-3xl max-w-md w-full p-6 space-y-4 border border-slate-200 dark:border-zinc-800 shadow-2xl"
          >
            <h3 className="text-base font-black text-slate-900 dark:text-white">Create Expo Package</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Package Name *</label>
                <input
                  type="text"
                  required
                  value={newPkg.name}
                  onChange={(e) => setNewPkg({ ...newPkg, name: e.target.value })}
                  placeholder="e.g. Festive Growth Plan"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Tier</label>
                  <select
                    value={newPkg.tier}
                    onChange={(e) => setNewPkg({ ...newPkg, tier: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                  >
                    <option value="SILVER">SILVER</option>
                    <option value="GOLD">GOLD</option>
                    <option value="PLATINUM">PLATINUM</option>
                    <option value="DIAMOND">DIAMOND</option>
                    <option value="VIP">VIP</option>
                    <option value="STANDARD">STANDARD</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Price (₹)</label>
                  <input
                    type="number"
                    required
                    value={newPkg.price}
                    onChange={(e) => setNewPkg({ ...newPkg, price: Number(e.target.value), renewalPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Validity (Days)</label>
                <input
                  type="number"
                  required
                  value={newPkg.durationDays}
                  onChange={(e) => setNewPkg({ ...newPkg, durationDays: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)} className="text-xs rounded-xl">
                Cancel
              </Button>
              <Button type="submit" className="bg-teal-600 text-white text-xs font-bold rounded-xl">
                Create Package
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
