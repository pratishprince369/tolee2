'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { calculateQuotation, DEFAULT_QUOTATION_TERMS } from '@/lib/quotationEngine';

interface Props {
  listing: { id: string; brandName: string };
  onNavigateSection?: (sectionId: string) => void;
}

interface QuotationItemRow {
  name: string;
  description: string;
  quantity: number;
  unit: string;
  rate: number;
}

interface SavedQuotation {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  sellerName: string;
  sellerAddress?: string | null;
  sellerPhone?: string | null;
  sellerEmail?: string | null;
  sellerWebsite?: string | null;
  sellerGstin?: string | null;
  sellerLogoUrl?: string | null;
  billToName: string;
  billToAddress?: string | null;
  billToPhone: string;
  shipToName?: string | null;
  shipToPhone?: string | null;
  subtotal: number;
  grandTotal: number;
  amountInWords: string;
  pleaseNote?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  bankIfsc?: string | null;
  proprietorName?: string | null;
  pdfToken: string;
  whatsappStatus: string;
  whatsappSentAt?: string | null;
  whatsappError?: string | null;
  items: Array<{
    id: string;
    sortOrder: number;
    name: string;
    description?: string | null;
    quantity: number;
    unit: string;
    rate: number;
    amount: number;
  }>;
}

interface CustomerOption {
  id: string;
  name: string;
  phone: string;
}

interface ProductOption {
  id: string;
  name: string;
  price: number;
  description?: string | null;
  category?: string | null;
}

const emptyRow = (): QuotationItemRow => ({
  name: '',
  description: '',
  quantity: 1,
  unit: 'Pcs',
  rate: 0,
});

function formatDateDdMmYyyy(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${d.getFullYear()}`;
}

export default function RetailerQuotationTab({ listing, onNavigateSection }: Props) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [viewTab, setViewTab] = useState<'create' | 'list'>('create');
  const [showSettings, setShowSettings] = useState(false);
  const [previewQuotation, setPreviewQuotation] = useState<SavedQuotation | null>(null);

  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [quotations, setQuotations] = useState<SavedQuotation[]>([]);
  const [nextQuotationNumber, setNextQuotationNumber] = useState('QT/1');
  const [waConnected, setWaConnected] = useState(false);

  // Shop Quotation Settings
  const [quotationPrefix, setQuotationPrefix] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [proprietorName, setProprietorName] = useState('');
  const [pleaseNote, setPleaseNote] = useState(DEFAULT_QUOTATION_TERMS);

  // Form State
  const [billToName, setBillToName] = useState('');
  const [billToPhone, setBillToPhone] = useState('');
  const [billToAddress, setBillToAddress] = useState('');
  const [sameAsBillTo, setSameAsBillTo] = useState(true);
  const [shipToName, setShipToName] = useState('');
  const [shipToPhone, setShipToPhone] = useState('');
  const [items, setItems] = useState<QuotationItemRow[]>([emptyRow()]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/expo/retailer/quotations?listingId=${encodeURIComponent(listing.id)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load quotation data');
      }
      setCustomers(data.customers || []);
      setProducts(data.products || []);
      setQuotations(data.quotations || []);
      setNextQuotationNumber(data.nextQuotationNumber || 'QT/1');
      setWaConnected(Boolean(data.waStatus?.connected));

      if (data.listing) {
        setQuotationPrefix(data.listing.quotationPrefix || '');
        setBankName(data.listing.quotationBankName || '');
        setBankAccount(data.listing.quotationBankAccount || '');
        setBankIfsc(data.listing.quotationBankIfsc || '');
        setProprietorName(data.listing.quotationProprietor || '');
        setPleaseNote(data.listing.quotationTerms || DEFAULT_QUOTATION_TERMS);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load quotations');
    } finally {
      setLoading(false);
    }
  }, [listing.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const liveCalc = useMemo(() => calculateQuotation(items), [items]);

  const handleSelectCustomer = (customerId: string) => {
    const found = customers.find((c) => c.id === customerId);
    if (!found) return;
    setBillToName(found.name || '');
    setBillToPhone(found.phone || '');
    if (sameAsBillTo) {
      setShipToName(found.name || '');
      setShipToPhone(found.phone || '');
    }
  };

  const handleSelectProduct = (idx: number, productId: string) => {
    const found = products.find((p) => p.id === productId);
    if (!found) return;
    setItems((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              name: found.name,
              description: found.description || '',
              rate: Number(found.price) || 0,
            }
          : row
      )
    );
  };

  const updateRow = (idx: number, patch: Partial<QuotationItemRow>) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const removeRow = (idx: number) => {
    setItems((prev) => (prev.length <= 1 ? [emptyRow()] : prev.filter((_, i) => i !== idx)));
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/expo/retailer/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SAVE_SETTINGS',
          listingId: listing.id,
          quotationPrefix,
          quotationBankName: bankName,
          quotationBankAccount: bankAccount,
          quotationBankIfsc: bankIfsc,
          quotationProprietor: proprietorName,
          quotationTerms: pleaseNote,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save settings');
      setNotice('Quotation settings saved.');
      setShowSettings(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const focusQuotField = (id: string) => {
    if (typeof document === 'undefined') return;
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  };

  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!billToName.trim()) {
      setError('Please enter Customer / Company Name (Bill To).');
      focusQuotField('quot-bill-to-name');
      return;
    }

    let phoneDigits = billToPhone.replace(/[^\d]/g, '');
    if (phoneDigits.length === 12 && phoneDigits.startsWith('91')) phoneDigits = phoneDigits.slice(2);
    else if (phoneDigits.length === 11 && phoneDigits.startsWith('0')) phoneDigits = phoneDigits.slice(1);
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      setError('Please enter a valid 10-digit Bill To Phone number.');
      focusQuotField('quot-bill-to-phone');
      return;
    }

    for (let i = 0; i < items.length; i++) {
      if (!String(items[i].name || '').trim()) {
        setError(`Please enter Product / Service Name for item ${i + 1}.`);
        focusQuotField(`quot-item-name-${i}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/expo/retailer/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_QUOTATION',
          listingId: listing.id,
          billToName,
          billToPhone,
          billToAddress,
          shipToName: sameAsBillTo ? billToName : shipToName || billToName,
          shipToPhone: sameAsBillTo ? billToPhone : shipToPhone || billToPhone,
          pleaseNote,
          bankName,
          bankAccount,
          bankIfsc,
          proprietorName,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to create quotation');

      const created: SavedQuotation = data.quotation;
      setQuotations((prev) => [created, ...prev]);
      if (data.nextQuotationNumber) setNextQuotationNumber(data.nextQuotationNumber);
      setPreviewQuotation(created);
      setNotice(`Quotation ${created.quotationNumber} created! You can download or send it on WhatsApp now.`);

      // Reset form for next quotation
      setBillToName('');
      setBillToPhone('');
      setBillToAddress('');
      setShipToName('');
      setShipToPhone('');
      setItems([emptyRow()]);
    } catch (err: any) {
      setError(err?.message || 'Could not create quotation');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendWhatsApp = async (quotation: SavedQuotation) => {
    setSendingId(quotation.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/expo/retailer/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SEND_WHATSAPP',
          listingId: listing.id,
          quotationId: quotation.id,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.notConnected) {
          throw new Error('WhatsApp is not connected. Connect your WhatsApp in 8. WhatsApp Shoot first.');
        }
        throw new Error(data.error || 'Failed to send quotation on WhatsApp');
      }
      const updated: SavedQuotation = data.quotation;
      setQuotations((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
      if (previewQuotation?.id === updated.id) setPreviewQuotation(updated);
      setNotice(`Quotation ${updated.quotationNumber} sent to ${updated.billToPhone} on WhatsApp.`);
    } catch (err: any) {
      setError(err?.message || 'WhatsApp send failed');
    } finally {
      setSendingId(null);
    }
  };

  const pdfHref = (q: SavedQuotation) => `/api/expo/quotations/${q.id}/pdf?token=${encodeURIComponent(q.pdfToken)}`;

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 flex items-center justify-center gap-3 text-slate-600">
        <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
        <span className="text-sm font-medium">Loading Quotations...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 overflow-x-hidden">
      {/* Top Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-teal-600" />
              Quotations
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
              Next: {nextQuotationNumber}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Create fixed-format quotations, download PDF, and send directly on WhatsApp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateSection?.('whatsapp-shoot')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 ${
              waConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            {waConnected ? 'WhatsApp Connected' : 'Connect WhatsApp'}
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Settings className="w-3.5 h-3.5" />
            Shop Bank & Terms
          </button>

          <button
            type="button"
            onClick={loadData}
            title="Refresh"
            className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setViewTab('create')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
            viewTab === 'create'
              ? 'bg-teal-600 text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          + Create Quotation
        </button>
        <button
          type="button"
          onClick={() => setViewTab('list')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
            viewTab === 'list'
              ? 'bg-teal-600 text-white shadow-sm'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          Saved Quotations ({quotations.length})
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-500 hover:text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Shop Bank, Proprietor & Terms Settings */}
      {showSettings && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-600" />
              Quotation Header, Banking & Terms Settings
            </h3>
            <button type="button" onClick={() => setShowSettings(false)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Number Prefix (e.g. SD)</label>
              <input
                type="text"
                value={quotationPrefix}
                onChange={(e) => setQuotationPrefix(e.target.value.toUpperCase())}
                placeholder="SD"
                maxLength={6}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Proprietor / Signatory Name</label>
              <input
                type="text"
                value={proprietorName}
                onChange={(e) => setProprietorName(e.target.value)}
                placeholder="Authorized Signatory Name"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Bank Name</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. HDFC Bank"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Account Number</label>
              <input
                type="text"
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                placeholder="Account No."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">IFSC Code</label>
              <input
                type="text"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                placeholder="e.g. HDFC0000123"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Please Note (Default Terms)</label>
            <textarea
              rows={3}
              value={pleaseNote}
              onChange={(e) => setPleaseNote(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleSaveSettings}
              className="px-4 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 flex items-center gap-2"
            >
              {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Quotation Settings
            </button>
          </div>
        </div>
      )}

      {/* Immediate Preview / Send Card */}
      {previewQuotation && (
        <div className="bg-white rounded-2xl border-2 border-blue-200 p-4 sm:p-5 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-blue-600">Quotation Preview</span>
              <h3 className="text-base font-bold text-slate-900">
                {previewQuotation.quotationNumber} — {previewQuotation.billToName}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={pdfHref(previewQuotation)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 rounded-xl border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </a>
              <button
                type="button"
                disabled={sendingId === previewQuotation.id}
                onClick={() => handleSendWhatsApp(previewQuotation)}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5"
              >
                {sendingId === previewQuotation.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {previewQuotation.whatsappStatus === 'SENT' ? 'Re-send on WhatsApp' : 'Send on WhatsApp'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewQuotation(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Fixed Format Visual Summary */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-4 text-xs sm:text-sm bg-slate-50/40">
            <div className="flex flex-col sm:flex-row sm:justify-between gap-2 pb-3 border-b border-slate-300">
              <div>
                <div className="font-bold text-slate-900 text-base">{previewQuotation.sellerName}</div>
                {previewQuotation.sellerAddress && <div className="text-slate-600 text-xs">{previewQuotation.sellerAddress}</div>}
              </div>
              <div className="sm:text-right text-xs text-slate-600 space-y-0.5">
                {previewQuotation.sellerPhone && <div>Ph: {previewQuotation.sellerPhone}</div>}
                {previewQuotation.sellerEmail && <div>{previewQuotation.sellerEmail}</div>}
                {previewQuotation.sellerGstin && <div className="font-semibold text-slate-800">GSTIN : {previewQuotation.sellerGstin}</div>}
              </div>
            </div>

            <div className="text-center font-bold tracking-wide text-slate-900 text-base">QUOTATION</div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="font-bold text-slate-800">Bill To</div>
                <div className="font-semibold text-slate-900">{previewQuotation.billToName}</div>
                {previewQuotation.billToAddress && <div className="text-slate-600">{previewQuotation.billToAddress}</div>}
                <div className="text-slate-700">{previewQuotation.billToPhone}</div>
              </div>
              <div>
                <div className="font-bold text-slate-800">Ship To</div>
                <div className="font-semibold text-slate-900">{previewQuotation.shipToName || previewQuotation.billToName}</div>
                <div className="text-slate-700">{previewQuotation.shipToPhone || previewQuotation.billToPhone}</div>
              </div>
              <div className="sm:text-right">
                <div className="font-bold text-blue-600 text-base">{previewQuotation.quotationNumber}</div>
                <div className="text-slate-700 font-medium">{formatDateDdMmYyyy(previewQuotation.quotationDate)}</div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#3B7DDD] text-white">
                    <th className="py-2 px-2 text-left">Sr No.</th>
                    <th className="py-2 px-2 text-left">Product</th>
                    <th className="py-2 px-2 text-right">Quantity</th>
                    <th className="py-2 px-2 text-right">Rate</th>
                    <th className="py-2 px-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-slate-200">
                  {previewQuotation.items.map((it, i) => (
                    <tr key={it.id}>
                      <td className="py-2 px-2">{i + 1}</td>
                      <td className="py-2 px-2 font-medium text-slate-900">
                        {it.name}
                        {it.description && <div className="text-[11px] text-slate-500 font-normal">{it.description}</div>}
                      </td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">
                        {it.quantity} {it.unit}
                      </td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">₹{it.rate.toLocaleString('en-IN')}</td>
                      <td className="py-2 px-2 text-right font-semibold whitespace-nowrap">₹{it.amount.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="text-xs text-slate-600 whitespace-pre-line">
                <div className="font-bold text-slate-800 mb-1">Please Note :</div>
                {previewQuotation.pleaseNote || DEFAULT_QUOTATION_TERMS}
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between px-2 py-1">
                  <span className="text-slate-700 font-medium">Subtotal</span>
                  <span className="font-semibold text-slate-900">₹{previewQuotation.subtotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between px-3 py-2 bg-[#3B7DDD] text-white font-bold rounded-lg">
                  <span>Grand Total</span>
                  <span>₹{previewQuotation.grandTotal.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            <div className="text-xs font-bold text-slate-900 pt-1">
              Amount In Words : <span className="font-semibold">{previewQuotation.amountInWords}</span>
            </div>
          </div>
        </div>
      )}

      {/* CREATE QUOTATION FORM */}
      {viewTab === 'create' && (
        <form noValidate onSubmit={handleCreateQuotation} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-5">
          {/* Customer Details */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">1. Customer Details (Bill To & Ship To)</h3>
              {customers.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    handleSelectCustomer(e.target.value);
                    e.target.value = '';
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50 text-slate-700 max-w-full sm:w-64"
                >
                  <option value="" disabled>
                    Pick from CRM / Enquiries...
                  </option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="quot-bill-to-name" className="block text-xs font-semibold text-slate-600 mb-1">Bill To Name *</label>
                <input
                  id="quot-bill-to-name"
                  type="text"
                  value={billToName}
                  onChange={(e) => setBillToName(e.target.value)}
                  placeholder="Customer / Company Name"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="quot-bill-to-phone" className="block text-xs font-semibold text-slate-600 mb-1">Bill To Phone (10 digits) *</label>
                <input
                  id="quot-bill-to-phone"
                  type="tel"
                  value={billToPhone}
                  onChange={(e) => setBillToPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Bill To Address</label>
                <input
                  type="text"
                  value={billToAddress}
                  onChange={(e) => setBillToAddress(e.target.value)}
                  placeholder="Optional address"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sameAsBillTo}
                  onChange={(e) => setSameAsBillTo(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600"
                />
                Ship To is same as Bill To
              </label>

              {!sameAsBillTo && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Ship To Name</label>
                    <input
                      type="text"
                      value={shipToName}
                      onChange={(e) => setShipToName(e.target.value)}
                      placeholder="Recipient Name"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Ship To Phone</label>
                    <input
                      type="tel"
                      value={shipToPhone}
                      onChange={(e) => setShipToPhone(e.target.value)}
                      placeholder="Recipient Phone"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Items Section */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">2. Items</h3>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, emptyRow()])}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            </div>

            <div className="space-y-3">
              {items.map((row, idx) => {
                const rowAmt = Math.round((Number(row.quantity) || 0) * (Number(row.rate) || 0) * 100) / 100;
                return (
                  <div key={idx} className="rounded-xl border border-slate-200 p-3 bg-slate-50/50 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-500">Sr No. {idx + 1}</span>
                      <div className="flex items-center gap-2">
                        {products.length > 0 && (
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              handleSelectProduct(idx, e.target.value);
                              e.target.value = '';
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 max-w-[180px]"
                          >
                            <option value="" disabled>
                              Pick from Catalog...
                            </option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} (₹{p.price})
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => removeRow(idx)}
                          title="Remove item"
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-5">
                        <input
                          id={`quot-item-name-${idx}`}
                          type="text"
                          value={row.name}
                          onChange={(e) => updateRow(idx, { name: e.target.value })}
                          placeholder="Product / Service Name *"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2 sm:col-span-5">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          required
                          value={row.quantity}
                          onChange={(e) => updateRow(idx, { quantity: Number(e.target.value) })}
                          placeholder="Qty"
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                        />
                        <input
                          type="text"
                          value={row.unit}
                          onChange={(e) => updateRow(idx, { unit: e.target.value })}
                          placeholder="Pcs"
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                        />
                        <input
                          type="number"
                          min="0"
                          step="any"
                          required
                          value={row.rate}
                          onChange={(e) => updateRow(idx, { rate: Number(e.target.value) })}
                          placeholder="Rate (₹)"
                          className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-center justify-between sm:justify-end px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-900">
                        <span className="sm:hidden text-xs font-normal text-slate-500">Amount:</span>
                        <span>₹{rowAmt.toLocaleString('en-IN')}</span>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={row.description}
                      onChange={(e) => updateRow(idx, { description: e.target.value })}
                      placeholder="Optional specifications / serial / notes"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-600"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Totals + Please Note */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Please Note (Terms)</label>
              <textarea
                rows={3}
                value={pleaseNote}
                onChange={(e) => setPleaseNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2">
              <div className="flex justify-between text-sm text-slate-700">
                <span>Subtotal</span>
                <span className="font-semibold">₹{liveCalc.subtotal.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-white bg-[#3B7DDD] px-3 py-2 rounded-xl">
                <span>Grand Total</span>
                <span>₹{liveCalc.grandTotal.toLocaleString('en-IN')}</span>
              </div>
              <div className="text-xs text-slate-700 pt-1">
                <span className="font-bold">Amount In Words:</span> {liveCalc.amountInWords}
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-bold hover:bg-teal-700 disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              Create Quotation ({nextQuotationNumber})
            </button>
          </div>
        </form>
      )}

      {/* SAVED QUOTATIONS LIST */}
      {viewTab === 'list' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {quotations.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No quotations created yet. Click <strong>+ Create Quotation</strong> to create your first quotation.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {quotations.map((q) => (
                <div
                  key={q.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-blue-600 text-sm">{q.quotationNumber}</span>
                      <span className="text-xs text-slate-500">{formatDateDdMmYyyy(q.quotationDate)}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          q.whatsappStatus === 'SENT'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : q.whatsappStatus === 'FAILED'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {q.whatsappStatus === 'SENT'
                          ? 'WhatsApp Sent'
                          : q.whatsappStatus === 'FAILED'
                          ? 'WhatsApp Failed'
                          : 'Created'}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900">
                      {q.billToName} <span className="text-xs font-normal text-slate-500">• {q.billToPhone}</span>
                    </div>
                    <div className="text-xs text-slate-600">
                      {q.items.length} item{q.items.length === 1 ? '' : 's'} •{' '}
                      <strong className="text-slate-900">₹{q.grandTotal.toLocaleString('en-IN')}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewQuotation(q)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View
                    </button>
                    <a
                      href={pdfHref(q)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF
                    </a>
                    <button
                      type="button"
                      disabled={sendingId === q.id}
                      onClick={() => handleSendWhatsApp(q)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1"
                    >
                      {sendingId === q.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {q.whatsappStatus === 'SENT' ? 'Re-send' : 'WhatsApp'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
