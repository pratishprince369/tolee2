'use client';

import React, { useEffect, useState } from 'react';

export default function SuperAdminSmmPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [mspBalance, setMspBalance] = useState<{ balance: number; currency: string } | null>(null);
  const [mspError, setMspError] = useState<string | null>(null);
  const [servicesCount, setServicesCount] = useState(0);
  const [categories, setCategories] = useState<string[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [summary, setSummary] = useState({ orderCount: 0, totalMspCost: 0, totalRevenue: 0, totalProfit: 0 });

  const [defaultPercent, setDefaultPercent] = useState('30');
  const [categoryMargins, setCategoryMargins] = useState<Record<string, { type: 'percent' | 'fixed'; value: number }>>({});
  const [serviceMargins, setServiceMargins] = useState<Record<string, { type: 'percent' | 'fixed'; value: number }>>({});

  const [newCat, setNewCat] = useState('');
  const [newCatType, setNewCatType] = useState<'percent' | 'fixed'>('percent');
  const [newCatVal, setNewCatVal] = useState('');

  const [newSvcId, setNewSvcId] = useState('');
  const [newSvcType, setNewSvcType] = useState<'percent' | 'fixed'>('percent');
  const [newSvcVal, setNewSvcVal] = useState('');
  const [csvText, setCsvText] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/super-admin/smm');
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setMspBalance(data.mspBalance);
        setMspError(data.mspError);
        setServicesCount(data.servicesCount || 0);
        setCategories(data.categories || []);
        setOrders(data.orders || []);
        setSummary(data.profitSummary || { orderCount: 0, totalMspCost: 0, totalRevenue: 0, totalProfit: 0 });
        setDefaultPercent(String(data.marginConfig?.defaultPercent ?? 30));
        setCategoryMargins(data.marginConfig?.categoryMargins || {});
        setServiceMargins(data.marginConfig?.serviceMargins || {});
      } else {
        setErr(data?.error || 'Failed to load SMM admin panel');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const saveMargins = async (
    nextCat = categoryMargins,
    nextSvc = serviceMargins,
    nextDefault = Number(defaultPercent || 30)
  ) => {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/super-admin/smm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPDATE_MARGINS',
          defaultPercent: nextDefault,
          categoryMargins: nextCat,
          serviceMargins: nextSvc,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setMsg('Margins saved — all Tolee SMM prices updated immediately.');
      } else {
        setErr(data?.error || 'Failed to save margins.');
      }
    } finally {
      setBusy(false);
    }
  };

  const syncServices = async () => {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/super-admin/smm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SYNC_SERVICES' }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setMsg(`Synced ${data.syncedCount} services from MSP Panel API.`);
        loadData();
      } else {
        setErr(data?.error || 'Service sync failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const importCsv = async () => {
    if (!csvText.trim()) return;
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/super-admin/smm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'IMPORT_CSV', csvText }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setMsg(`Imported ${data.syncedCount} services from CSV.`);
        setCsvText('');
        loadData();
      } else {
        setErr(data?.error || 'CSV import failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: 24, maxWidth: 1200, margin: '0 auto', color: '#e4e4e7' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: '#fff' }}>Tolee SMM Panel — Margins &amp; Profit Log</h1>
          <p style={{ fontSize: 13, color: '#a1a1aa' }}>Active catalog: {servicesCount} services • MSP API v2</p>
        </div>
        <button
          onClick={syncServices}
          disabled={busy}
          style={{ padding: '10px 16px', borderRadius: 10, background: '#16a34a', color: '#fff', fontWeight: 700, border: 'none', cursor: 'pointer' }}
        >
          {busy ? 'Working...' : 'Sync Services from MSP API'}
        </button>
      </div>

      {msg && <div style={{ padding: 12, borderRadius: 10, background: '#052e16', border: '1px solid #16a34a', color: '#86efac', marginBottom: 16, fontSize: 13 }}>{msg}</div>}
      {err && <div style={{ padding: 12, borderRadius: 10, background: '#450a0a', border: '1px solid #dc2626', color: '#fca5a5', marginBottom: 16, fontSize: 13 }}>{err}</div>}
      {mspError && <div style={{ padding: 12, borderRadius: 10, background: '#422006', border: '1px solid #ca8a04', color: '#fde047', marginBottom: 16, fontSize: 13 }}>MSP Gateway Warning: {mspError}</div>}

      {/* Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, marginBottom: 24 }}>
        <div style={{ padding: 16, borderRadius: 14, background: '#18181b', border: '1px solid #27272a' }}>
          <div style={{ fontSize: 12, color: '#a1a1aa' }}>MSP Prepaid Balance</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: mspBalance && mspBalance.balance <= 10 ? '#f87171' : '#22c55e', marginTop: 4 }}>
            {mspBalance ? `${mspBalance.currency} ${mspBalance.balance.toFixed(2)}` : 'Unavailable'}
          </div>
        </div>
        <div style={{ padding: 16, borderRadius: 14, background: '#18181b', border: '1px solid #27272a' }}>
          <div style={{ fontSize: 12, color: '#a1a1aa' }}>Total Charged (Tolee)</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#fff', marginTop: 4 }}>₹{summary.totalRevenue.toFixed(2)}</div>
        </div>
        <div style={{ padding: 16, borderRadius: 14, background: '#18181b', border: '1px solid #27272a' }}>
          <div style={{ fontSize: 12, color: '#a1a1aa' }}>Total MSP Cost</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#fbbf24', marginTop: 4 }}>₹{summary.totalMspCost.toFixed(2)}</div>
        </div>
        <div style={{ padding: 16, borderRadius: 14, background: '#18181b', border: '1px solid #27272a' }}>
          <div style={{ fontSize: 12, color: '#a1a1aa' }}>Total Margin Profit ({summary.orderCount} orders)</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#34d399', marginTop: 4 }}>₹{summary.totalProfit.toFixed(2)}</div>
        </div>
      </div>

      {/* Margin Controls */}
      <div style={{ padding: 18, borderRadius: 14, background: '#18181b', border: '1px solid #27272a', marginBottom: 24 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Margin Controls</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 13 }}>Default Markup (%):</label>
          <input
            type="number"
            value={defaultPercent}
            onChange={(e) => setDefaultPercent(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff', width: 90 }}
          />
          <button
            onClick={() => saveMargins()}
            disabled={busy}
            style={{ padding: '8px 14px', borderRadius: 8, background: '#2563eb', color: '#fff', fontWeight: 700, border: 'none', cursor: 'pointer' }}
          >
            Save Default Margin
          </button>
        </div>

        {/* Category override */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <select
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff' }}
          >
            <option value="">Select Category Override...</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={newCatType} onChange={(e) => setNewCatType(e.target.value as any)} style={{ padding: '6px 10px', borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff' }}>
            <option value="percent">% Markup</option>
            <option value="fixed">Fixed ₹ / 1000</option>
          </select>
          <input type="number" placeholder="Value" value={newCatVal} onChange={(e) => setNewCatVal(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff', width: 90 }} />
          <button
            onClick={() => {
              if (!newCat || !newCatVal) return;
              const next = { ...categoryMargins, [newCat]: { type: newCatType, value: Number(newCatVal) } };
              setCategoryMargins(next);
              saveMargins(next, serviceMargins);
            }}
            style={{ padding: '6px 12px', borderRadius: 8, background: '#27272a', color: '#fff', border: '1px solid #3f3f46', cursor: 'pointer' }}
          >
            Apply Category Override
          </button>
        </div>

        {/* Service override */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input type="number" placeholder="MSP Service ID" value={newSvcId} onChange={(e) => setNewSvcId(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff', width: 140 }} />
          <select value={newSvcType} onChange={(e) => setNewSvcType(e.target.value as any)} style={{ padding: '6px 10px', borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff' }}>
            <option value="percent">% Markup</option>
            <option value="fixed">Fixed ₹ / 1000</option>
          </select>
          <input type="number" placeholder="Value" value={newSvcVal} onChange={(e) => setNewSvcVal(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff', width: 90 }} />
          <button
            onClick={() => {
              if (!newSvcId || !newSvcVal) return;
              const next = { ...serviceMargins, [String(newSvcId)]: { type: newSvcType, value: Number(newSvcVal) } };
              setServiceMargins(next);
              saveMargins(categoryMargins, next);
            }}
            style={{ padding: '6px 12px', borderRadius: 8, background: '#27272a', color: '#fff', border: '1px solid #3f3f46', cursor: 'pointer' }}
          >
            Apply Service Override
          </button>
        </div>
      </div>

      {/* Profit Log Table */}
      <div style={{ padding: 18, borderRadius: 14, background: '#18181b', border: '1px solid #27272a', marginBottom: 24, overflowX: 'auto' }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Per-Order Profit Log</h2>
        {loading ? (
          <p style={{ fontSize: 13, color: '#a1a1aa' }}>Loading...</p>
        ) : orders.length === 0 ? (
          <p style={{ fontSize: 13, color: '#a1a1aa' }}>No SMM orders yet.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #27272a', color: '#a1a1aa' }}>
                <th style={{ padding: 8 }}>Date</th>
                <th style={{ padding: 8 }}>MSP #</th>
                <th style={{ padding: 8 }}>Service</th>
                <th style={{ padding: 8 }}>Qty</th>
                <th style={{ padding: 8 }}>MSP Cost</th>
                <th style={{ padding: 8 }}>Tolee Price</th>
                <th style={{ padding: 8 }}>Margin</th>
                <th style={{ padding: 8 }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} style={{ borderBottom: '1px solid #27272a' }}>
                  <td style={{ padding: 8 }}>{new Date(o.createdAt).toLocaleDateString('en-IN')}</td>
                  <td style={{ padding: 8 }}>{o.mspOrderId || '-'}</td>
                  <td style={{ padding: 8 }}>{o.serviceName}</td>
                  <td style={{ padding: 8 }}>{o.quantity}</td>
                  <td style={{ padding: 8 }}>₹{Number(o.mspCost).toFixed(2)}</td>
                  <td style={{ padding: 8 }}>₹{Number(o.toleePrice).toFixed(2)}</td>
                  <td style={{ padding: 8, color: '#34d399', fontWeight: 700 }}>
                    ₹{Number(o.marginAmount).toFixed(2)} ({Number(o.marginPercent).toFixed(1)}%)
                  </td>
                  <td style={{ padding: 8 }}>{o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* CSV File Upload + Paste Fallback */}
      <div style={{ padding: 18, borderRadius: 14, background: '#18181b', border: '1px solid #27272a' }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>CSV Price List Import (File Upload or Paste)</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = await file.text();
              setCsvText(text);
            }}
            style={{ fontSize: 12, color: '#e4e4e7' }}
          />
          <button
            onClick={importCsv}
            disabled={busy || !csvText.trim()}
            style={{ padding: '8px 14px', borderRadius: 8, background: '#16a34a', color: '#fff', fontWeight: 700, border: 'none', cursor: 'pointer', fontSize: 12 }}
          >
            {busy ? 'Importing...' : 'Upload CSV file'}
          </button>
        </div>
        <textarea
          rows={3}
          placeholder="Or paste MSP Reseller Kit CSV rows here..."
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          style={{ width: '100%', padding: 10, borderRadius: 8, background: '#09090b', border: '1px solid #3f3f46', color: '#fff', fontSize: 12, marginBottom: 8 }}
        />
        <button
          onClick={importCsv}
          disabled={busy || !csvText.trim()}
          style={{ padding: '8px 14px', borderRadius: 8, background: '#27272a', color: '#fff', border: '1px solid #3f3f46', cursor: 'pointer', fontSize: 12 }}
        >
          Import CSV Services
        </button>
      </div>
    </div>
  );
}
