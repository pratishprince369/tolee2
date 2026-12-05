'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Radio, Users, Send, AlertTriangle, X, Search, ChevronDown, ChevronUp } from 'lucide-react';

interface ShootRow {
  id: string;
  userId: string;
  userName: string;
  userPhone: string;
  type: 'Normal' | 'Retail';
  shopName: string | null;
  title: string;
  messagePreview: string;
  templateMessage: string;
  totalMessages: number;
  sentCount: number;
  failedCount: number;
  remainingCount: number;
  status: string;
  startedAt: string;
  completedAt: string | null;
}

function statusBadge(status: string) {
  if (status === 'RUNNING') return { label: 'Running', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' };
  if (status === 'COMPLETED') return { label: 'Completed', cls: 'bg-blue-100 text-blue-800 border-blue-300' };
  if (status === 'CANCELLED') return { label: 'Stopped', cls: 'bg-amber-100 text-amber-800 border-amber-300' };
  return { label: status === 'FAILED' ? 'Failed' : status, cls: 'bg-rose-100 text-rose-800 border-rose-300' };
}

export default function SuperAdminWhatsAppShootsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState({
    totalUsers: 0,
    todayUsers: 0,
    liveRightNow: 0,
    totalShoots: 0,
    todayShoots: 0,
    totalSent: 0,
    totalFailed: 0,
  });
  const [liveShoots, setLiveShoots] = useState<ShootRow[]>([]);
  const [shoots, setShoots] = useState<ShootRow[]>([]);

  // Filters
  const [dateFilter, setDateFilter] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'normal' | 'retail'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'RUNNING' | 'COMPLETED' | 'CANCELLED' | 'FAILED'>('all');
  const [search, setSearch] = useState('');

  // User drill-down
  const [drillUser, setDrillUser] = useState<{ userId: string; userName: string; userPhone: string } | null>(null);
  const [drillShoots, setDrillShoots] = useState<ShootRow[]>([]);
  const [drillLoading, setDrillLoading] = useState(false);
  const [expandedShootId, setExpandedShootId] = useState<string | null>(null);
  const [shootMessages, setShootMessages] = useState<Record<string, any[]>>({});

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams({
        date: dateFilter,
        type: typeFilter,
        status: statusFilter,
      });
      if (search.trim()) qs.set('q', search.trim());
      const res = await fetch(`/api/super-admin/whatsapp-shoots?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Unauthorized or failed to load WhatsApp Shoots.');
        return;
      }
      setError(null);
      setSummary(data.summary);
      setLiveShoots(data.liveShoots || []);
      setShoots(data.shoots || []);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dateFilter, typeFilter, statusFilter, search]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Auto-refresh every 5 seconds for LIVE progress
  useEffect(() => {
    const timer = setInterval(() => {
      loadData(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [loadData]);

  const openUserDrillDown = async (row: ShootRow) => {
    setDrillUser({ userId: row.userId, userName: row.userName, userPhone: row.userPhone });
    setExpandedShootId(null);
    setDrillLoading(true);
    try {
      const res = await fetch(`/api/super-admin/whatsapp-shoots?userId=${encodeURIComponent(row.userId)}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setDrillShoots(data.shoots || []);
      }
    } finally {
      setDrillLoading(false);
    }
  };

  const toggleShootMessages = async (shootId: string) => {
    if (expandedShootId === shootId) {
      setExpandedShootId(null);
      return;
    }
    setExpandedShootId(shootId);
    if (!shootMessages[shootId]) {
      const res = await fetch(`/api/super-admin/whatsapp-shoots?shootId=${encodeURIComponent(shootId)}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.shoot?.messages) {
        setShootMessages((prev) => ({ ...prev, [shootId]: data.shoot.messages }));
      }
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">WhatsApp Shoot Monitoring</h1>
          <p className="text-slate-500">Live view of all Normal &amp; Retail WhatsApp Shoots (auto-refreshes every 5s).</p>
        </div>
        <button
          type="button"
          onClick={() => loadData(false)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 font-bold inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          <div className="text-slate-500 font-bold flex items-center gap-1.5"><Users className="w-3.5 h-3.5 text-teal-600" /> Total Users (Shot)</div>
          <div className="text-2xl font-black mt-1">{summary.totalUsers}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Today: {summary.todayUsers}</div>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800">
          <div className="text-emerald-800 dark:text-emerald-300 font-bold flex items-center gap-1.5"><Radio className="w-3.5 h-3.5 animate-pulse" /> LIVE Right Now</div>
          <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-1">{summary.liveRightNow}</div>
          <div className="text-[11px] text-emerald-700/80 mt-0.5">Active RUNNING shoots</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          <div className="text-slate-500 font-bold flex items-center gap-1.5"><Send className="w-3.5 h-3.5 text-indigo-600" /> Total Shoots</div>
          <div className="text-2xl font-black mt-1">{summary.totalShoots}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">All time</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          <div className="text-slate-500 font-bold">Today&apos;s Shoots</div>
          <div className="text-2xl font-black mt-1">{summary.todayShoots}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Started today</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 col-span-2 lg:col-span-1">
          <div className="text-slate-500 font-bold">Messages Sent / Failed</div>
          <div className="text-lg font-black mt-1">
            <span className="text-emerald-600">{summary.totalSent}</span>
            <span className="text-slate-400 mx-1.5">/</span>
            <span className="text-rose-600">{summary.totalFailed}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Real Evolution receipts</div>
        </div>
      </div>

      {/* LIVE Shoots Section */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-zinc-900 border-2 border-emerald-300 dark:border-emerald-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <Radio className="w-4 h-4 animate-pulse" />
            <span>LIVE Shoots ({liveShoots.length})</span>
          </h2>
          <span className="text-[11px] text-slate-500">Auto-updating every 5s</span>
        </div>

        {liveShoots.length === 0 ? (
          <p className="text-slate-500 py-3">No WhatsApp shoots running right now.</p>
        ) : (
          <div className="space-y-3">
            {liveShoots.map((s) => {
              const processed = s.sentCount + s.failedCount;
              const pct = s.totalMessages > 0 ? Math.min(100, Math.round((processed / s.totalMessages) * 100)) : 0;
              return (
                <div key={s.id} className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => openUserDrillDown(s)} className="font-black text-sm text-slate-900 dark:text-white hover:underline cursor-pointer">
                        {s.userName} ({s.userPhone})
                      </button>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${s.type === 'Retail' ? 'bg-teal-600 text-white' : 'bg-indigo-600 text-white'}`}>
                        {s.type}
                      </span>
                      {s.shopName && <span className="font-bold text-teal-800 dark:text-teal-300">• {s.shopName}</span>}
                    </div>
                    <span className="text-[11px] text-slate-500">Started {new Date(s.startedAt).toLocaleTimeString('en-IN')}</span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span>Sending {processed} of {s.totalMessages}</span>
                    <span>{pct}% • Sent {s.sentCount} • Failed {s.failedCount} • Remaining {s.remainingCount}</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-emerald-200/70 overflow-hidden">
                    <div className="h-full bg-emerald-600 transition-all duration-300" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Filters & Search */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search user name, phone, or shop..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
            />
          </div>
          <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value as any)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold">
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="all">All time</option>
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold">
            <option value="all">Type: All</option>
            <option value="normal">Normal</option>
            <option value="retail">Retail</option>
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold">
            <option value="all">Status: All</option>
            <option value="RUNNING">Running</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Stopped</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        {/* All Shoots Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-zinc-800 text-[11px] text-slate-500">
                <th className="py-2.5 pr-3">User</th>
                <th className="py-2.5 pr-3">Type</th>
                <th className="py-2.5 pr-3">Shop</th>
                <th className="py-2.5 pr-3">Started</th>
                <th className="py-2.5 pr-3">Recip.</th>
                <th className="py-2.5 pr-3">Sent</th>
                <th className="py-2.5 pr-3">Failed</th>
                <th className="py-2.5 pr-3">Rem.</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5">Message Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
              {shoots.map((s) => {
                const badge = statusBadge(s.status);
                return (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                    <td className="py-2.5 pr-3">
                      <button type="button" onClick={() => openUserDrillDown(s)} className="text-left hover:underline cursor-pointer">
                        <div className="font-bold text-slate-900 dark:text-white">{s.userName}</div>
                        <div className="text-[10px] text-slate-500">{s.userPhone}</div>
                      </button>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${s.type === 'Retail' ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800'}`}>
                        {s.type}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-semibold">{s.shopName || '-'}</td>
                    <td className="py-2.5 pr-3 text-[11px] text-slate-500 whitespace-nowrap">{new Date(s.startedAt).toLocaleString('en-IN')}</td>
                    <td className="py-2.5 pr-3 font-bold">{s.totalMessages}</td>
                    <td className="py-2.5 pr-3 font-bold text-emerald-600">{s.sentCount}</td>
                    <td className="py-2.5 pr-3 font-bold text-rose-600">{s.failedCount}</td>
                    <td className="py-2.5 pr-3">{s.remainingCount}</td>
                    <td className="py-2.5 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>{badge.label}</span>
                    </td>
                    <td className="py-2.5 max-w-[220px] truncate text-slate-600 dark:text-slate-300" title={s.templateMessage}>
                      {s.messagePreview}
                    </td>
                  </tr>
                );
              })}
              {shoots.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500">No shoots match the selected filters.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Drill-Down Modal */}
      {drillUser && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl max-w-3xl w-full max-h-[85vh] flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <div className="font-black text-base">{drillUser.userName} — Shoot History</div>
                <div className="text-[11px] text-slate-500">{drillUser.userPhone}</div>
              </div>
              <button type="button" onClick={() => setDrillUser(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              {drillLoading ? (
                <p className="text-slate-500 py-6 text-center">Loading user shoot history...</p>
              ) : drillShoots.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">No shoots found.</p>
              ) : (
                drillShoots.map((sh) => {
                  const badge = statusBadge(sh.status);
                  const isOpen = expandedShootId === sh.id;
                  const msgs = shootMessages[sh.id] || [];
                  return (
                    <div key={sh.id} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/40 border border-slate-200 dark:border-zinc-700 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-black">{sh.title} {sh.shopName ? `(${sh.shopName})` : ''}</div>
                          <div className="text-[11px] text-slate-500">{new Date(sh.startedAt).toLocaleString('en-IN')}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold">Sent <span className="text-emerald-600">{sh.sentCount}</span> • Failed <span className="text-rose-600">{sh.failedCount}</span></span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>{badge.label}</span>
                          <button
                            type="button"
                            onClick={() => toggleShootMessages(sh.id)}
                            className="px-2 py-1 rounded-lg border bg-white dark:bg-zinc-900 font-bold inline-flex items-center gap-1"
                          >
                            Recipients {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-zinc-900 p-2 rounded-xl border border-slate-200/70">
                        {sh.templateMessage}
                      </div>
                      {isOpen && (
                        <div className="space-y-1 max-h-48 overflow-y-auto pt-1 border-t border-slate-200 dark:border-zinc-700">
                          {msgs.map((m) => (
                            <div key={m.id} className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-200/50 last:border-0">
                              <span>{m.recipientName || 'Friend'} (+{m.recipient})</span>
                              <span className={`font-bold ${m.status === 'SENT' ? 'text-emerald-600' : m.status === 'CANCELLED' ? 'text-amber-600' : 'text-rose-600'}`}>
                                {m.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
