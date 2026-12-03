'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Zap,
  Search,
  RefreshCw,
  ShoppingBag,
  CheckCircle2,
  AlertTriangle,
  Wallet,
  ArrowLeft,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SmmPublicService {
  id: string;
  serviceId: number;
  name: string;
  category: string;
  type: string;
  ratePer1000: number;
  min: number;
  max: number;
  refill: boolean;
  cancel: boolean;
  description?: string | null;
  speed?: string;
}

interface SmmUserOrder {
  id: string;
  refOrderId: number | null;
  serviceId: number;
  serviceName: string;
  category: string;
  link: string;
  quantity: number;
  amountPaid: number;
  status: string;
  startCount: number | null;
  remains: number | null;
  refillAllowed: boolean;
  lastRefillId: string | null;
  lastRefillStatus: string | null;
  createdAt: string;
}

export default function SmmPanelClient() {
  const [tab, setTab] = useState<'order' | 'orders'>('order');
  const [services, setServices] = useState<SmmPublicService[]>([]);
  const [orders, setOrders] = useState<SmmUserOrder[]>([]);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [link, setLink] = useState('');
  const [quantity, setQuantity] = useState<string>('1000');

  const [placing, setPlacing] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderSuccess, setOrderSuccess] = useState<string | null>(null);
  const [checkingOrderId, setCheckingOrderId] = useState<string | null>(null);

  const loadServices = async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch(`/api/smm/services${forceRefresh ? '?refresh=1' : ''}`);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const list: SmmPublicService[] = data.services || [];
        setServices(list);
        setLastSyncedAt(data.lastSyncedAt || null);
        setSyncWarning(data.syncWarning || null);
        if (data.walletBalance !== null && data.walletBalance !== undefined) {
          setWalletBalance(Number(data.walletBalance));
        }
        if (list.length > 0 && !selectedServiceId) {
          setSelectedServiceId(list[0].serviceId);
          setQuantity(String(Math.max(list[0].min, Math.min(1000, list[0].max))));
        }
      } else {
        setSyncWarning(data?.error || 'Could not load services.');
      }
    } catch {
      setSyncWarning('Network error while loading services.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadOrders = async () => {
    try {
      const res = await fetch('/api/smm/orders');
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setOrders(data.orders || []);
        if (data.walletBalance !== undefined) setWalletBalance(Number(data.walletBalance));
      }
    } catch {}
  };

  useEffect(() => {
    loadServices(false);
    loadOrders();
  }, []);

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(services.map((s) => s.category).filter(Boolean)))],
    [services]
  );

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((s) => {
      if (selectedCategory !== 'ALL' && s.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        String(s.serviceId).includes(q)
      );
    });
  }, [services, selectedCategory, searchQuery]);

  const activeService = useMemo(
    () => services.find((s) => s.serviceId === selectedServiceId) || filteredServices[0] || null,
    [services, filteredServices, selectedServiceId]
  );

  const qtyNum = Math.floor(Number(quantity) || 0);
  const totalPrice = activeService ? Number(((activeService.ratePer1000 / 1000) * qtyNum).toFixed(2)) : 0;
  const isLowBalance = walletBalance !== null && totalPrice > 0 && walletBalance < totalPrice;

  const handleSelectService = (svc: SmmPublicService) => {
    setSelectedServiceId(svc.serviceId);
    setQuantity(String(Math.max(svc.min, Math.min(1000, svc.max))));
    setOrderError(null);
    setOrderSuccess(null);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeService) return;
    setOrderError(null);
    setOrderSuccess(null);

    if (qtyNum < activeService.min || qtyNum > activeService.max) {
      setOrderError(`Quantity must be between ${activeService.min} and ${activeService.max}.`);
      return;
    }
    if (!link.trim() || link.trim().length < 4) {
      setOrderError('Please enter a valid target link or @username.');
      return;
    }

    setPlacing(true);
    try {
      const res = await fetch('/api/smm/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'PLACE_ORDER',
          serviceId: activeService.serviceId,
          link: link.trim(),
          quantity: qtyNum,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setOrderError(data?.error || `Order failed (HTTP ${res.status})`);
      } else {
        setOrderSuccess(`Order placed successfully! Order ID: ${data.order?.id}`);
        if (data.walletBalance !== undefined) setWalletBalance(Number(data.walletBalance));
        setLink('');
        loadOrders();
        setTab('orders');
      }
    } catch (err: any) {
      setOrderError(err?.message || 'Network error while placing order.');
    } finally {
      setPlacing(false);
    }
  };

  const handleCheckOrderStatus = async (orderId: string) => {
    setCheckingOrderId(orderId);
    try {
      const res = await fetch('/api/smm/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CHECK_STATUS', orderId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.order) {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      }
    } finally {
      setCheckingOrderId(null);
    }
  };

  const handleRefillOrder = async (orderId: string) => {
    setCheckingOrderId(orderId);
    try {
      const res = await fetch('/api/smm/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REFILL', orderId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.order) {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      }
    } finally {
      setCheckingOrderId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#070b13] text-[#e2e8f0] pt-20 pb-24 px-4 sm:px-6 lg:px-10">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#141e33]">
          <div className="flex items-center gap-4">
            <Link
              href="/world"
              className="p-2.5 rounded-xl bg-[#0d1526] border border-[#1b2b48] text-gray-400 hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="w-12 h-12 rounded-2xl bg-emerald-950/70 border border-emerald-500/40 flex items-center justify-center">
              <Zap className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-white">Tolee SMM Panel</h1>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-700/50">
                  NEW
                </span>
              </div>
              <p className="text-xs text-gray-400">
                Grow Instagram, YouTube, Facebook &amp; TikTok — followers, likes, views and more, at the best price.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {walletBalance !== null && (
              <div className="px-3.5 py-2 rounded-xl bg-[#0d1526] border border-[#1b2b48] flex items-center gap-2 text-xs">
                <Wallet className="w-4 h-4 text-emerald-400" />
                <span className="text-gray-400">Tolee Wallet:</span>
                <strong className="text-white">₹{walletBalance.toFixed(2)}</strong>
              </div>
            )}
            <Button
              type="button"
              onClick={() => loadServices(true)}
              disabled={refreshing}
              className="bg-[#0d1526] border border-[#1b2b48] hover:border-cyan-500/50 text-gray-200 rounded-xl text-xs font-bold gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Syncing...' : 'Refresh Prices'}</span>
            </Button>
          </div>
        </div>

        {/* Sync status + Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('order')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                tab === 'order'
                  ? 'bg-cyan-500 text-black'
                  : 'bg-[#0d1628] border border-[#16253f] text-gray-400 hover:text-white'
              }`}
            >
              New Order &amp; Services
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('orders');
                loadOrders();
              }}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                tab === 'orders'
                  ? 'bg-cyan-500 text-black'
                  : 'bg-[#0d1628] border border-[#16253f] text-gray-400 hover:text-white'
              }`}
            >
              My Orders ({orders.length})
            </button>
          </div>

          {lastSyncedAt && (
            <span className="text-[11px] text-gray-500">
              Prices updated: {new Date(lastSyncedAt).toLocaleString('en-IN')}
            </span>
          )}
        </div>

        {syncWarning && services.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-700/50 text-amber-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Showing last synced services ({syncWarning}).</span>
          </div>
        )}
        {services.length === 0 && !loading && (
          <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-700/50 text-amber-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              No services synced yet — click <strong>Refresh Prices</strong>.
              {syncWarning ? ` (${syncWarning})` : ''}
            </span>
          </div>
        )}

        {tab === 'order' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Order Form */}
            <div className="lg:col-span-5">
              <form
                onSubmit={handlePlaceOrder}
                className="p-5 rounded-2xl bg-[#0b1220] border border-[#182842] space-y-4 sticky top-24"
              >
                <div className="flex items-center gap-2 text-sm font-black text-white">
                  <ShoppingBag className="w-4 h-4 text-cyan-400" />
                  <span>Place New Order</span>
                </div>

                {orderError && (
                  <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-700/50 text-rose-200 text-xs font-semibold space-y-1.5">
                    <div>{orderError}</div>
                    {isLowBalance && (
                      <Link
                        href="/tolee-credit"
                        className="inline-flex items-center gap-1 text-emerald-300 underline font-bold"
                      >
                        Add Balance to Tolee Wallet <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                  </div>
                )}

                {orderSuccess && (
                  <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-700/50 text-emerald-200 text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{orderSuccess}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-gray-400 uppercase">Selected Service</label>
                  <select
                    value={activeService?.serviceId || ''}
                    onChange={(e) => {
                      const found = services.find((s) => s.serviceId === Number(e.target.value));
                      if (found) handleSelectService(found);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#070b13] border border-[#1b2b48] text-xs text-white"
                  >
                    {filteredServices.map((s) => (
                      <option key={s.serviceId} value={s.serviceId}>
                        #{s.serviceId} — {s.name} (₹{s.ratePer1000.toFixed(2)}/1k)
                      </option>
                    ))}
                  </select>
                </div>

                {activeService && (
                  <div className="p-3 rounded-xl bg-[#070b13] border border-[#142036] text-[11px] text-gray-300 space-y-1">
                    <div className="font-bold text-cyan-300">{activeService.category}</div>
                    <div className="flex flex-wrap gap-3 text-gray-400">
                      <span>Min: {activeService.min}</span>
                      <span>Max: {activeService.max}</span>
                      <span>Speed: {activeService.speed}</span>
                      {activeService.refill && <span className="text-emerald-400 font-bold">Refill Enabled</span>}
                    </div>
                    {activeService.description && <p className="text-gray-400 pt-1">{activeService.description}</p>}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-gray-400 uppercase">Link or Username</label>
                  <input
                    type="text"
                    required
                    placeholder="https://instagram.com/p/xyz or @username"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#070b13] border border-[#1b2b48] text-xs text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-gray-400 uppercase">Quantity</label>
                  <input
                    type="number"
                    required
                    min={activeService?.min || 1}
                    max={activeService?.max || 1000000}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#070b13] border border-[#1b2b48] text-xs text-white"
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-[#0d1628] border border-[#1b2b48] flex items-center justify-between">
                  <span className="text-xs text-gray-400 font-semibold">Total Charge</span>
                  <span className="text-lg font-black text-emerald-400">₹{totalPrice.toFixed(2)}</span>
                </div>

                {isLowBalance ? (
                  <Link
                    href="/tolee-credit"
                    className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs flex items-center justify-center gap-2"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>Add Balance (Need ₹{totalPrice.toFixed(2)})</span>
                  </Link>
                ) : (
                  <Button
                    type="submit"
                    disabled={placing || !activeService}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-black text-xs"
                  >
                    {placing ? 'Placing Order...' : `Confirm & Pay ₹${totalPrice.toFixed(2)}`}
                  </Button>
                )}
              </form>
            </div>

            {/* Right: Services Catalogue */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search Instagram, YouTube, Followers, Likes..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0b1220] border border-[#182842] text-xs text-white"
                  />
                </div>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#0b1220] border border-[#182842] text-xs text-white max-w-xs"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {loading ? (
                <div className="p-12 text-center text-xs text-gray-400 bg-[#0b1220] border border-[#182842] rounded-2xl">
                  Loading SMM services...
                </div>
              ) : filteredServices.length === 0 ? (
                <div className="p-12 text-center text-xs text-gray-400 bg-[#0b1220] border border-[#182842] rounded-2xl">
                  No services found. Click Refresh Prices or adjust your filter.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[700px] overflow-y-auto pr-1">
                  {filteredServices.slice(0, 120).map((svc) => {
                    const isSelected = activeService?.serviceId === svc.serviceId;
                    return (
                      <div
                        key={svc.serviceId}
                        onClick={() => handleSelectService(svc)}
                        className={`p-4 rounded-2xl border cursor-pointer transition-all flex flex-wrap items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-[#0e1b30] border-cyan-500'
                            : 'bg-[#0b1220] border-[#182842] hover:border-cyan-500/40'
                        }`}
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#142036] text-cyan-300">
                              #{svc.serviceId}
                            </span>
                            <span className="text-[11px] text-gray-400 truncate">{svc.category}</span>
                          </div>
                          <div className="text-xs font-bold text-white">{svc.name}</div>
                          <div className="text-[11px] text-gray-400 flex flex-wrap gap-3">
                            <span>Min: {svc.min}</span>
                            <span>Max: {svc.max}</span>
                            <span>{svc.speed}</span>
                            {svc.refill && <span className="text-emerald-400">Refill</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-black text-emerald-400">₹{svc.ratePer1000.toFixed(2)}</div>
                          <div className="text-[10px] text-gray-500">per 1,000</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* My Orders */
          <div className="space-y-3">
            {orders.length === 0 ? (
              <div className="p-12 text-center text-xs text-gray-400 bg-[#0b1220] border border-[#182842] rounded-2xl">
                You haven&apos;t placed any SMM orders yet.
              </div>
            ) : (
              orders.map((o) => {
                const delivered = o.remains != null ? Math.max(0, o.quantity - o.remains) : 0;
                return (
                  <div
                    key={o.id}
                    className="p-4 rounded-2xl bg-[#0b1220] border border-[#182842] flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-white">{o.serviceName}</strong>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-[#142036] text-cyan-300">
                          Order #{o.id.slice(-8)} {o.refOrderId ? `• Ref #${o.refOrderId}` : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-400 truncate">
                        Link: {o.link} • Qty: {o.quantity} • Paid: ₹{o.amountPaid.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-emerald-400 font-semibold">
                        Progress: {delivered} / {o.quantity} delivered
                        {o.startCount != null ? ` (Start count: ${o.startCount})` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-[#142036] text-cyan-300">
                        {o.status}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        disabled={checkingOrderId === o.id}
                        onClick={() => handleCheckOrderStatus(o.id)}
                        className="bg-[#0d1526] border border-[#1b2b48] text-xs font-bold h-8"
                      >
                        <RefreshCw className={`w-3 h-3 mr-1 ${checkingOrderId === o.id ? 'animate-spin' : ''}`} />
                        Status
                      </Button>
                      {o.refillAllowed && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={checkingOrderId === o.id}
                          onClick={() => handleRefillOrder(o.id)}
                          className="bg-emerald-950/60 border border-emerald-700/50 text-emerald-300 text-xs font-bold h-8"
                        >
                          <RotateCcw className="w-3 h-3 mr-1" />
                          Refill
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
