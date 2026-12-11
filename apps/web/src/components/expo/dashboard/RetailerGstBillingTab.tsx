'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Receipt,
  UserPlus,
  Plus,
  Trash2,
  Download,
  Send,
  Settings,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileJson,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { INDIAN_STATES, calculateGstInvoice, gstinChecksumOk, isValidUpiId } from '@/lib/gstBillingEngine';
import { useLanguage } from '@/components/LanguageProvider';

interface Props {
  listing: any;
  onNavigateSection: (sec: string) => void;
}

interface DraftItem {
  productId?: string;
  name: string;
  hsnSac: string;
  quantity: number;
  unit: string;
  rate: number;
  discount: number;
  taxPercent: number;
  offerOpen?: boolean;
  offerType?: 'FREE' | 'PERCENT_OFF' | 'FLAT_OFF' | '';
  offerValue?: number;
  offerLabel?: string;
}

export function RetailerGstBillingTab({ listing, onNavigateSection }: Props) {
  const { t } = useLanguage();
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [month, setMonth] = useState(defaultMonth);
  const [loading, setLoading] = useState(true);
  const [shop, setShop] = useState<any>(null);
  const [leads, setLeads] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [gstr1, setGstr1] = useState<any>(null);
  const [gstr3b, setGstr3b] = useState<any>(null);
  const [whatsapp, setWhatsapp] = useState<{ connected: boolean; phoneNumber: string | null }>({
    connected: false,
    phoneNumber: null,
  });

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Settings panel
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [gstModeInput, setGstModeInput] = useState<'GST_ENABLED' | 'WITHOUT_GST'>('GST_ENABLED');
  const [gstinInput, setGstinInput] = useState('');
  const [upiInput, setUpiInput] = useState('');
  const [stateInput, setStateInput] = useState('');
  const [termsInput, setTermsInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Customer search + manual add
  const [leadSearch, setLeadSearch] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualGstin, setManualGstin] = useState('');
  const [manualState, setManualState] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  // Selected customer for billing
  const [selectedEnquiryId, setSelectedEnquiryId] = useState<string | null>(null);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custGstin, setCustGstin] = useState('');
  const [custState, setCustState] = useState('');

  // Invoice items
  const [items, setItems] = useState<DraftItem[]>([
    { name: '', hsnSac: '', quantity: 1, unit: 'PCS', rate: 0, discount: 0, taxPercent: 18 },
  ]);
  const [creatingBill, setCreatingBill] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    custName?: string;
    custPhone?: string;
    itemIdx?: number;
    itemField?: 'name' | 'quantity' | 'rate';
    itemMsg?: string;
  }>({});

  const focusGstField = (id: string) => {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  };

  // History & WhatsApp send
  const [billSearch, setBillSearch] = useState('');
  const [sendingBillId, setSendingBillId] = useState<string | null>(null);
  const [resendConfirmId, setResendConfirmId] = useState<string | null>(null);

  const loadBillingData = async (silent = false) => {
    if (!listing?.id) return;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(
        `/api/expo/retailer/gst-billing?listingId=${encodeURIComponent(listing.id)}&month=${encodeURIComponent(month)}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setShop(data.shop);
        setLeads(data.leads || []);
        setProducts(data.products || []);
        setInvoices(data.invoices || []);
        setGstr1(data.gstr1 || null);
        setGstr3b(data.gstr3b || null);
        setWhatsapp(data.whatsapp || { connected: false, phoneNumber: null });
        if (!silent && data.shop) {
          setGstModeInput(data.shop.gstMode === 'WITHOUT_GST' ? 'WITHOUT_GST' : 'GST_ENABLED');
          setGstinInput(data.shop.gstin || '');
          setUpiInput(data.shop.upiId || '');
          setStateInput(data.shop.state || '');
          setTermsInput(data.shop.gstInvoiceTerms || '');
          if (!custState) setCustState(data.shop.state || '');
        }
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadBillingData(false);
  }, [listing?.id, month]);

  // Live poll Leads & WhatsApp status every 5s without reloading page
  useEffect(() => {
    if (!listing?.id) return;
    const timer = setInterval(() => {
      loadBillingData(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [listing?.id, month]);

  const isWithoutGst = (shop?.gstMode || 'GST_ENABLED') === 'WITHOUT_GST';

  const liveCalc = useMemo(() => {
    if (!shop) return null;
    return calculateGstInvoice({
      sellerGstin: shop.gstin || '',
      sellerState: shop.state || 'Maharashtra',
      customerGstin: isWithoutGst ? null : custGstin,
      customerState: custState || shop.state || 'Maharashtra',
      items,
      withoutGst: isWithoutGst,
    });
  }, [shop, custGstin, custState, items, isWithoutGst]);

  const selectLeadForBilling = (enq: any) => {
    setSelectedEnquiryId(enq.id);
    setCustName(enq.customerName || '');
    setCustPhone(enq.mobileNumber || '');
    const notes = String(enq.internalNotes || '');
    const gstMatch = notes.match(/GSTIN:([A-Z0-9]{15})/i);
    const stateMatch = notes.match(/STATE:([^|]+)/i);
    setCustGstin(gstMatch ? gstMatch[1].toUpperCase() : '');
    setCustState(stateMatch ? stateMatch[1].trim() : shop?.state || '');
    setErrorMsg(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSavingSettings(true);
    try {
      const res = await fetch('/api/expo/retailer/gst-billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SAVE_GST_SETTINGS',
          listingId: listing.id,
          gstMode: gstModeInput,
          gstin: gstinInput,
          upiId: upiInput,
          state: stateInput,
          gstInvoiceTerms: termsInput,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Could not save GST settings.');
        return;
      }
      setSettingsOpen(false);
      setStatusMsg('GST settings saved.');
      await loadBillingData(true);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddManualCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavingManual(true);
    try {
      const res = await fetch('/api/expo/retailer/gst-billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_MANUAL_CUSTOMER',
          listingId: listing.id,
          customerName: manualName,
          mobileNumber: manualPhone,
          customerGstin: manualGstin || undefined,
          customerState: manualState || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Could not add customer.');
        return;
      }
      setManualOpen(false);
      setManualName('');
      setManualPhone('');
      setManualGstin('');
      setManualState('');
      selectLeadForBilling(data.lead);
      setStatusMsg(`Customer "${data.lead.customerName}" added to Leads & selected for billing.`);
      await loadBillingData(true);
    } finally {
      setSavingManual(false);
    }
  };

  const handlePickProduct = (idx: number, productId: string) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    setItems((prev) =>
      prev.map((it, i) =>
        i === idx ? { ...it, productId: prod.id, name: prod.name, rate: Number(prod.price) || 0 } : it
      )
    );
  };

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setFieldErrors({});

    if (!custName.trim()) {
      const msg = 'Please enter Customer Name.';
      setFieldErrors({ custName: msg });
      setErrorMsg(msg);
      focusGstField('gst-cust-name');
      return;
    }

    let phoneDigits = custPhone.replace(/[^\d]/g, '');
    if (phoneDigits.length === 12 && phoneDigits.startsWith('91')) phoneDigits = phoneDigits.slice(2);
    else if (phoneDigits.length === 11 && phoneDigits.startsWith('0')) phoneDigits = phoneDigits.slice(1);
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      const msg = 'Please enter a valid 10-digit Customer Mobile number.';
      setFieldErrors({ custPhone: msg });
      setErrorMsg(msg);
      focusGstField('gst-cust-phone');
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!String(it.name || '').trim()) {
        const msg = `Please enter Item Name for row ${i + 1}.`;
        setFieldErrors({ itemIdx: i, itemField: 'name', itemMsg: msg });
        setErrorMsg(msg);
        focusGstField(`gst-item-name-${i}`);
        return;
      }
      if (!(Number(it.quantity) > 0)) {
        const msg = `Please enter a valid Quantity (> 0) for row ${i + 1}.`;
        setFieldErrors({ itemIdx: i, itemField: 'quantity', itemMsg: msg });
        setErrorMsg(msg);
        focusGstField(`gst-item-qty-${i}`);
        return;
      }
      if (!Number.isFinite(Number(it.rate)) || Number(it.rate) < 0) {
        const msg = `Please enter a valid Rate for row ${i + 1}.`;
        setFieldErrors({ itemIdx: i, itemField: 'rate', itemMsg: msg });
        setErrorMsg(msg);
        focusGstField(`gst-item-rate-${i}`);
        return;
      }
    }

    if (!isWithoutGst && (!shop?.gstin || !gstinChecksumOk(shop.gstin))) {
      setSettingsOpen(true);
      setErrorMsg(t('gst.missingGstin'));
      return;
    }
    setCreatingBill(true);
    try {
      const res = await fetch('/api/expo/retailer/gst-billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_INVOICE',
          listingId: listing.id,
          enquiryId: selectedEnquiryId,
          customerName: custName,
          customerPhone: custPhone,
          customerGstin: custGstin || undefined,
          customerState: custState || shop.state,
          items,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        if (data?.missingGstin) setSettingsOpen(true);
        setErrorMsg(data?.error || 'Could not create GST invoice.');
        return;
      }
      setStatusMsg(`GST Bill ${data.invoice.invoiceNumber} created (₹${data.invoice.grandTotal.toFixed(2)}).`);
      setItems([{ name: '', hsnSac: '', quantity: 1, unit: 'PCS', rate: 0, discount: 0, taxPercent: 18 }]);
      await loadBillingData(true);
    } finally {
      setCreatingBill(false);
    }
  };

  const handleSendWhatsAppBill = async (invoiceId: string, confirmResend = false) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSendingBillId(invoiceId);
    try {
      const res = await fetch('/api/expo/retailer/gst-billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SEND_WHATSAPP_BILL',
          listingId: listing.id,
          invoiceId,
          confirmResend,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 409 && data?.needsConfirm) {
        setResendConfirmId(invoiceId);
        return;
      }
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'WhatsApp PDF send failed.');
        await loadBillingData(true);
        return;
      }
      setResendConfirmId(null);
      setStatusMsg(`Bill PDF sent on WhatsApp ✓ (Message ID: ${data.messageId})`);
      await loadBillingData(true);
    } finally {
      setSendingBillId(null);
    }
  };

  const handleMarkPaid = async (invoiceId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSendingBillId(invoiceId);
    try {
      const res = await fetch('/api/expo/retailer/gst-billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'MARK_INVOICE_PAID',
          listingId: listing.id,
          invoiceId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Could not mark invoice as Paid.');
        return;
      }
      setStatusMsg(`Marked ${data.invoice?.invoiceNumber || 'bill'} as Paid ✓`);
      await loadBillingData(true);
    } finally {
      setSendingBillId(null);
    }
  };

  const handleDownloadGstr1 = () => {
    if (!gstr1) {
      setSettingsOpen(true);
      setErrorMsg(t('gst.missingGstinShort'));
      return;
    }
    const blob = new Blob([JSON.stringify(gstr1, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GSTR1_${shop.gstin}_${month}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredLeads = leads.filter((l) => {
    const q = leadSearch.trim().toLowerCase();
    if (!q) return true;
    return String(l.customerName || '').toLowerCase().includes(q) || String(l.mobileNumber || '').includes(q);
  });

  const filteredInvoices = invoices.filter((inv) => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(inv.invoiceNumber || '').toLowerCase().includes(q) ||
      String(inv.customerName || '').toLowerCase().includes(q) ||
      String(inv.customerPhone || '').includes(q)
    );
  });

  return (
    <div className="space-y-5 text-xs">
      {/* Header + GSTIN status */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black flex items-center gap-2">
              <Receipt className="w-4 h-4 text-teal-600" />
              <span>GST Billing &amp; GSTR-1</span>
            </h2>
            <p className="text-[11px] text-slate-500">
              Live Leads (Standee QR scan) → GST Invoice PDF → Instant WhatsApp PDF Send.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => loadBillingData(false)} className="h-8 px-3 rounded-xl text-[11px] font-bold gap-1">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            <Button type="button" variant="outline" onClick={() => setSettingsOpen((v) => !v)} className="h-8 px-3 rounded-xl text-[11px] font-bold gap-1">
              <Settings className="w-3.5 h-3.5" /> GST Settings
            </Button>
          </div>
        </div>

        {!isWithoutGst && !shop?.gstin && !loading && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              {t('gst.missingGstinBanner')}
            </span>
            <Button type="button" onClick={() => setSettingsOpen(true)} className="h-7 px-3 rounded-lg bg-amber-600 text-white font-black text-[11px]">
              Add GSTIN
            </Button>
          </div>
        )}

        {!loading && shop && !shop.upiId?.trim() && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              Add your UPI ID in your business profile to enable Pay Now on bills.
            </span>
            <Button type="button" onClick={() => setSettingsOpen(true)} className="h-7 px-3 rounded-lg bg-amber-600 text-white font-black text-[11px]">
              Add UPI ID
            </Button>
          </div>
        )}

        {!loading && shop?.upiId?.trim() && !isValidUpiId(shop.upiId) && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              Saved UPI ID ({shop.upiId}) is not a valid UPI ID (example: shop@okicici). Pay Now will be omitted until fixed.
            </span>
            <Button type="button" onClick={() => setSettingsOpen(true)} className="h-7 px-3 rounded-lg bg-amber-600 text-white font-black text-[11px]">
              Fix UPI ID
            </Button>
          </div>
        )}

        {statusMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {errorMsg}
          </div>
        )}

        {/* GST Settings Form */}
        {settingsOpen && (
          <form onSubmit={handleSaveSettings} className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-700 space-y-3">
            <div className="font-black text-sm">Shop GST &amp; UPI Settings</div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1 sm:col-span-2">
                <label className="font-bold">Billing Mode</label>
                <select
                  value={gstModeInput}
                  onChange={(e) => setGstModeInput(e.target.value === 'WITHOUT_GST' ? 'WITHOUT_GST' : 'GST_ENABLED')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                >
                  <option value="GST_ENABLED">With GST (GSTIN + CGST/SGST)</option>
                  <option value="WITHOUT_GST">Without GST (No GSTIN / 0% Tax)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">Shop GSTIN {gstModeInput === 'WITHOUT_GST' ? '(Optional)' : '*'}</label>
                <input
                  type="text"
                  required={gstModeInput !== 'WITHOUT_GST'}
                  maxLength={15}
                  placeholder="27ABCDE1234F1Z5"
                  value={gstinInput}
                  onChange={(e) => setGstinInput(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold">Shop State *</label>
                <select
                  value={stateInput}
                  onChange={(e) => setStateInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                >
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">Shop UPI ID (for Invoice QR)</label>
                <input
                  type="text"
                  placeholder="shopname@upi"
                  value={upiInput}
                  onChange={(e) => setUpiInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold">Invoice Terms</label>
                <input
                  type="text"
                  placeholder="Goods once sold will not be returned."
                  value={termsInput}
                  onChange={(e) => setTermsInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={savingSettings} className="bg-teal-600 text-white font-black rounded-xl text-xs px-4">
                {savingSettings ? 'Saving...' : 'Save GST Settings'}
              </Button>
              <Button type="button" variant="outline" onClick={() => setSettingsOpen(false)} className="rounded-xl text-xs font-bold">
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>

      {/* New GST Invoice (full width) */}
      <div>
        <form noValidate onSubmit={handleCreateBill} className="w-full bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-4 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-black text-base">{isWithoutGst ? 'New Invoice (Without GST)' : 'New GST Invoice'}</div>
            {isWithoutGst && (
              <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 text-[11px] font-bold">
                GST Not Applicable (0% Tax)
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="gst-cust-name" className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">Customer Name *</label>
              <input
                id="gst-cust-name"
                type="text"
                placeholder="Customer Name *"
                value={custName}
                onChange={(e) => {
                  setCustName(e.target.value);
                  if (fieldErrors.custName) setFieldErrors((p) => ({ ...p, custName: undefined }));
                }}
                className={`w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border bg-slate-50 dark:bg-zinc-800 ${
                  fieldErrors.custName ? 'border-rose-500 ring-2 ring-rose-200' : 'border-slate-200 dark:border-zinc-700'
                }`}
              />
              {fieldErrors.custName && <p className="text-[11px] font-semibold text-rose-600 mt-1">{fieldErrors.custName}</p>}
            </div>
            <div>
              <label htmlFor="gst-cust-phone" className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">Customer Mobile *</label>
              <input
                id="gst-cust-phone"
                type="tel"
                placeholder="10-digit Mobile *"
                value={custPhone}
                onChange={(e) => {
                  setCustPhone(e.target.value);
                  if (fieldErrors.custPhone) setFieldErrors((p) => ({ ...p, custPhone: undefined }));
                }}
                className={`w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border bg-slate-50 dark:bg-zinc-800 ${
                  fieldErrors.custPhone ? 'border-rose-500 ring-2 ring-rose-200' : 'border-slate-200 dark:border-zinc-700'
                }`}
              />
              {fieldErrors.custPhone && <p className="text-[11px] font-semibold text-rose-600 mt-1">{fieldErrors.custPhone}</p>}
            </div>
            {!isWithoutGst && (
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">Customer GSTIN (optional)</label>
                <input type="text" maxLength={15} placeholder="Customer GSTIN (for B2B)" value={custGstin} onChange={(e) => setCustGstin(e.target.value.toUpperCase())} className="w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-mono" />
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">Place of Supply (State){isWithoutGst ? ' (optional)' : ''}</label>
              <select value={custState} onChange={(e) => setCustState(e.target.value)} className="w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800">
                {INDIAN_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">Line Items</span>
              <Button
                type="button"
                variant="outline"
                onClick={() => setItems((prev) => [...prev, { name: '', hsnSac: '', quantity: 1, unit: 'PCS', rate: 0, discount: 0, taxPercent: 18 }])}
                className="h-9 px-3.5 rounded-xl text-xs font-bold gap-1.5"
              >
                <Plus className="w-4 h-4" /> Add Item
              </Button>
            </div>

            {items.map((it, idx) => (
              <div key={idx} className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-700 space-y-3">
                {products.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400 mb-1">Quick Pick from Products &amp; Services (optional)</label>
                    <select
                      value={it.productId || ''}
                      onChange={(e) => handlePickProduct(idx, e.target.value)}
                      className="w-full h-10 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm"
                    >
                      <option value="">-- Pick from Products &amp; Services (optional) --</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} (₹{p.price})</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-2 lg:col-span-4">
                    <label htmlFor={`gst-item-name-${idx}`} className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">Item Name *</label>
                    <input
                      id={`gst-item-name-${idx}`}
                      type="text"
                      placeholder="Enter product or service name *"
                      value={it.name}
                      onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                      className={`w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border bg-white dark:bg-zinc-900 ${
                        fieldErrors.itemIdx === idx && fieldErrors.itemField === 'name'
                          ? 'border-rose-500 ring-2 ring-rose-200'
                          : 'border-slate-200 dark:border-zinc-700'
                      }`}
                    />
                    {fieldErrors.itemIdx === idx && fieldErrors.itemField === 'name' && (
                      <p className="text-[11px] font-semibold text-rose-600 mt-1">{fieldErrors.itemMsg}</p>
                    )}
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">HSN / SAC{isWithoutGst ? ' (optional)' : ''}</label>
                    <input
                      type="text"
                      placeholder="e.g. 8471"
                      value={it.hsnSac}
                      onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, hsnSac: e.target.value } : x)))}
                      className="w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label htmlFor={`gst-item-qty-${idx}`} className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">Qty *</label>
                    <input
                      id={`gst-item-qty-${idx}`}
                      type="number"
                      min="0.01"
                      step="any"
                      placeholder="Qty"
                      value={it.quantity}
                      onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) } : x)))}
                      className="w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label htmlFor={`gst-item-rate-${idx}`} className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">Rate (₹) *</label>
                    <input
                      id={`gst-item-rate-${idx}`}
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Rate (₹)"
                      value={it.offerType === 'FREE' ? 0 : it.rate}
                      disabled={it.offerType === 'FREE'}
                      onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, rate: Number(e.target.value) } : x)))}
                      className="w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 disabled:bg-slate-100 dark:disabled:bg-zinc-800 disabled:text-slate-400"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="block text-xs font-bold text-slate-600 dark:text-zinc-300 mb-1">{isWithoutGst ? 'Tax' : 'GST %'}</label>
                    <div className="flex items-center gap-2">
                      {isWithoutGst ? (
                        <div className="w-full h-11 px-3.5 py-2.5 text-xs font-bold text-slate-500 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 flex items-center">
                          0% (No GST)
                        </div>
                      ) : (
                        <select
                          value={it.taxPercent}
                          onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, taxPercent: Number(e.target.value) } : x)))}
                          className="w-full h-11 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                        >
                          {[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}
                        </select>
                      )}
                      {items.length > 1 && (
                        <button type="button" aria-label="Remove item" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} className="h-11 w-11 shrink-0 flex items-center justify-center rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div className="pt-1">
                  {!it.offerOpen ? (
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, offerOpen: true, offerType: x.offerType || 'FREE' } : x))
                        )
                      }
                      className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Offer (FREE / % Off / ₹ Off)
                    </button>
                  ) : (
                    <div className="p-3 rounded-xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200/80 dark:border-teal-800/60 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-teal-800 dark:text-teal-300">Item Offer / Discount</span>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? { ...x, offerOpen: false, offerType: '', offerValue: 0, offerLabel: '' }
                                  : x
                              )
                            )
                          }
                          className="text-[11px] font-bold text-rose-600 hover:underline"
                        >
                          Remove Offer
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={it.offerType || ''}
                          onChange={(e) => {
                            const nextType = e.target.value as 'FREE' | 'PERCENT_OFF' | 'FLAT_OFF' | '';
                            setItems((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      offerType: nextType,
                                      rate: nextType === 'FREE' ? 0 : x.rate,
                                      offerValue: nextType === 'FREE' ? 0 : x.offerValue,
                                    }
                                  : x
                              )
                            );
                          }}
                          className="h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                        >
                          <option value="FREE">FREE Item / Service (₹0)</option>
                          <option value="PERCENT_OFF">Discount %</option>
                          <option value="FLAT_OFF">Flat Discount (₹)</option>
                        </select>
                        {it.offerType && it.offerType !== 'FREE' && (
                          <input
                            type="number"
                            min="0"
                            max={it.offerType === 'PERCENT_OFF' ? 100 : undefined}
                            step="any"
                            placeholder={it.offerType === 'PERCENT_OFF' ? 'Discount % (e.g. 10)' : 'Flat ₹ Off (e.g. 100)'}
                            value={it.offerValue ?? ''}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, offerValue: Number(e.target.value) } : x))
                              )
                            }
                            className="h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                          />
                        )}
                        <input
                          type="text"
                          placeholder="Offer note (e.g. Makeup ke saath Hairstyle FREE)"
                          value={it.offerLabel || ''}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, offerLabel: e.target.value } : x))
                            )
                          }
                          className={`h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 ${
                            it.offerType === 'FREE' ? 'sm:col-span-2' : ''
                          }`}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {liveCalc?.items[idx] && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-zinc-400 pt-1">
                    <span>
                      {isWithoutGst
                        ? `Qty × Rate: ₹${liveCalc.items[idx].taxableValue.toFixed(2)} (No GST)`
                        : `Base: ₹${liveCalc.items[idx].taxableValue.toFixed(2)} | CGST ${(liveCalc.items[idx].taxPercent / 2).toFixed(2)}%: ₹${liveCalc.items[idx].cgstAmount.toFixed(2)} | SGST ${(liveCalc.items[idx].taxPercent / 2).toFixed(2)}%: ₹${liveCalc.items[idx].sgstAmount.toFixed(2)}`}
                      {liveCalc.items[idx].discount > 0 && ` | Discount: -₹${liveCalc.items[idx].discount.toFixed(2)}`}
                    </span>
                    <strong className="text-slate-900 dark:text-white">
                      {liveCalc.items[idx].offerType === 'FREE' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">FREE (₹0.00)</span>
                      ) : (
                        `Line Total: ₹${liveCalc.items[idx].lineTotal.toFixed(2)}`
                      )}
                    </strong>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="p-3.5 rounded-2xl bg-teal-50/70 dark:bg-teal-950/20 border border-teal-200 space-y-1 text-[11px]">
            {(liveCalc?.totalDiscount ?? 0) > 0 && (
              <>
                <div className="flex justify-between">
                  <span>Subtotal (Gross):</span>
                  <strong>₹{(liveCalc?.subtotal ?? 0).toFixed(2)}</strong>
                </div>
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>(-) Offer / Discount:</span>
                  <strong>-₹{(liveCalc?.totalDiscount ?? 0).toFixed(2)}</strong>
                </div>
              </>
            )}
            <div className="flex justify-between">
              <span>{isWithoutGst ? 'Base Amount:' : 'Base Amount / Taxable Value:'}</span>
              <strong>₹{(liveCalc?.taxableAmount ?? 0).toFixed(2)}</strong>
            </div>
            {!isWithoutGst && (
              <>
                <div className="flex justify-between">
                  <span>(+) CGST: 9.00%:</span>
                  <strong>₹{(liveCalc?.cgstTotal ?? 0).toFixed(2)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>(+) SGST: 9.00%:</span>
                  <strong>₹{(liveCalc?.sgstTotal ?? 0).toFixed(2)}</strong>
                </div>
              </>
            )}
            <div className="flex justify-between pt-1 border-t border-teal-200/70">
              <span>Total:</span>
              <strong>₹{(((liveCalc?.taxableAmount ?? 0) + (liveCalc?.cgstTotal ?? 0) + (liveCalc?.sgstTotal ?? 0))).toFixed(2)}</strong>
            </div>
            <div className="flex justify-between text-sm font-black pt-1 border-t border-teal-200">
              <span>Grand Total:</span>
              <span>₹{(liveCalc?.grandTotal ?? 0).toFixed(2)}</span>
            </div>
            <div className="text-[10px] text-slate-600">{liveCalc?.amountInWords || 'Zero Rupees Only'}</div>
          </div>

          <Button type="submit" disabled={creatingBill} className="w-full sm:w-auto bg-teal-600 hover:bg-teal-500 text-white font-black rounded-xl text-xs px-5">
            {creatingBill ? (isWithoutGst ? 'Generating Bill...' : 'Generating GST Bill...') : (isWithoutGst ? 'Generate Bill' : 'Generate GST Bill')}
          </Button>
        </form>
      </div>

      {/* Bill History + WhatsApp PDF Send */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-black text-sm">Bill History ({invoices.length})</div>
          <input
            type="text"
            placeholder="Search bill no or customer..."
            value={billSearch}
            onChange={(e) => setBillSearch(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 w-full sm:w-64"
          />
        </div>

        {!whatsapp.connected && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[11px]">{t('gst.connectWhatsappPrompt')}</span>
            <Button type="button" onClick={() => onNavigateSection('whatsapp-shoot')} className="h-7 px-3 rounded-lg bg-emerald-600 text-white font-black text-[11px]">
              Go to §8 WhatsApp Connect
            </Button>
          </div>
        )}

        <div className="space-y-2.5">
          {filteredInvoices.map((inv) => (
            <div key={inv.id} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/40 border border-slate-200 dark:border-zinc-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-black text-sm">
                    {inv.invoiceNumber} • ₹{Number(inv.grandTotal).toFixed(2)}
                    {Number(inv.totalDiscount) > 0 && (
                      <span className="ml-2 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                        Discount -₹{Number(inv.totalDiscount).toFixed(2)}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {inv.customerName} ({inv.customerPhone}) • {new Date(inv.invoiceDate).toLocaleDateString('en-IN')}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/expo/gst-invoices/${inv.id}/pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-xl border border-slate-300 bg-white dark:bg-zinc-900 font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> PDF
                  </a>
                  {inv.whatsappStatus === 'PAID' ? (
                    <span className="h-8 px-3 rounded-xl bg-emerald-100 text-emerald-800 font-black text-[11px] inline-flex items-center gap-1">
                      Paid ✓ ({new Date(inv.updatedAt || inv.whatsappSentAt || inv.invoiceDate).toLocaleDateString('en-IN')})
                    </span>
                  ) : (
                    <>
                      <Button
                        type="button"
                        disabled={!whatsapp.connected || sendingBillId === inv.id}
                        onClick={() => handleSendWhatsAppBill(inv.id, false)}
                        className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] gap-1"
                      >
                        <Send className="w-3 h-3" />
                        {sendingBillId === inv.id ? t('gst.sendingPdf') : inv.whatsappStatus === 'SENT' ? t('gst.resendOnWhatsapp') : t('gst.sendBillWhatsapp')}
                      </Button>
                      {inv.whatsappStatus === 'SENT' && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={sendingBillId === inv.id}
                          onClick={() => handleMarkPaid(inv.id)}
                          className="h-8 px-3 rounded-xl border-teal-300 text-teal-800 hover:bg-teal-50 font-black text-[11px]"
                        >
                          Mark as Paid
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {(inv.whatsappStatus === 'SENT' || (inv.whatsappStatus === 'PAID' && inv.whatsappSentAt)) && (
                <div className="text-[11px] font-bold text-emerald-700">
                  {t('gst.sentViaWhatsapp')} ({inv.whatsappSentAt ? new Date(inv.whatsappSentAt).toLocaleString('en-IN') : ''}) • ID: {inv.whatsappMessageId}
                </div>
              )}
              {inv.whatsappStatus === 'FAILED' && (
                <div className="text-[11px] font-bold text-rose-600">
                  WhatsApp Failed: {inv.whatsappError || 'Delivery error'}
                </div>
              )}

              {resendConfirmId === inv.id && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-amber-900">{t('gst.duplicateBillConfirm')}</span>
                  <div className="flex gap-2">
                    <Button type="button" onClick={() => handleSendWhatsAppBill(inv.id, true)} className="h-7 px-3 rounded-lg bg-emerald-600 text-white font-black text-[11px]">
                      {t('gst.yesResend')}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setResendConfirmId(null)} className="h-7 px-3 rounded-lg text-[11px] font-bold">
                      {t('common.cancel')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {filteredInvoices.length === 0 && <p className="text-slate-500 py-4 text-center">No GST invoices created yet.</p>}
        </div>
      </div>

      {/* GSTR-1 Export & GSTR-3B Summary */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-black text-sm">GSTR-1 JSON Export &amp; GSTR-3B Summary</div>
            <p className="text-[11px] text-slate-500">GST portal upload format (B2B, B2CL, B2CS, HSN B2B/B2C, Documents Issued).</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
            />
            <Button type="button" onClick={handleDownloadGstr1} className="h-8 px-4 rounded-xl bg-teal-600 text-white font-black text-[11px] gap-1.5">
              <FileJson className="w-3.5 h-3.5" /> Download GSTR-1 JSON
            </Button>
          </div>
        </div>

        {gstr3b && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-slate-500">Invoices</div><div className="font-black text-sm">{gstr3b.invoiceCount}</div></div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-slate-500">Taxable Value</div><div className="font-black text-sm">₹{Number(gstr3b.table3_1_a_taxableValue).toFixed(2)}</div></div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-slate-500">Total GST</div><div className="font-black text-sm">₹{Number(gstr3b.totalTax).toFixed(2)}</div></div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800/50"><div className="text-slate-500">Grand Sales</div><div className="font-black text-sm">₹{Number(gstr3b.grandTotal).toFixed(2)}</div></div>
          </div>
        )}
      </div>
    </div>
  );
}
