'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, QrCode, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildUpiPayLink } from '@/lib/gstBillingEngine';

interface CounterScanPayPopupProps {
  listingId: string;
  brandName: string;
  upiId?: string | null;
  cashfreeActive?: boolean;
}

function normalizeIndian10(raw: string): string | null {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function CounterScanPayPopup({ listingId, brandName, upiId, cashfreeActive = false }: CounterScanPayPopupProps) {
  const [open, setOpen] = useState(true);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<'form' | 'no-upi' | 'desktop-pay' | 'mobile-pay' | 'cashfree-pay'>('form');
  const [copied, setCopied] = useState(false);
  const [cfData, setCfData] = useState<{
    orderId: string;
    amount: number;
    qrCodeBase64?: string | null;
    upiIntent?: string | null;
    paidConfirmed?: boolean;
  } | null>(null);

  useEffect(() => {
    if (step !== 'cashfree-pay' || !cfData?.orderId || cfData.paidConfirmed) return;
    const iv = setInterval(async () => {
      try {
        const res = await fetch(`/api/cashfree/order-status?orderId=${encodeURIComponent(cfData.orderId)}`);
        const d = await res.json().catch(() => null);
        if (d?.success && d?.order?.status === 'PAID') {
          setCfData((prev) => (prev ? { ...prev, paidConfirmed: true } : prev));
        }
      } catch {}
    }, 3000);
    return () => clearInterval(iv);
  }, [step, cfData?.orderId, cfData?.paidConfirmed]);

  if (!open) return null;

  const upiLink = buildUpiPayLink({
    sellerUpiId: upiId,
    sellerName: brandName,
    grandTotal: null,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }

    const digits10 = normalizeIndian10(phone);
    if (!digits10) {
      setError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/expo/enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId,
          customerName: trimmedName,
          mobileNumber: digits10,
          source: 'Counter QR scan',
          message: 'Counter QR scan payment visit',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Could not save your details. Please try again.');
        return;
      }

      if (cashfreeActive) {
        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount < 1) {
          setError('Please enter a valid bill amount (at least ₹1).');
          return;
        }
        const isMobile =
          typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        const cfRes = await fetch('/api/cashfree/counter-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            listingId,
            customerName: trimmedName,
            customerPhone: digits10,
            amount: numericAmount,
            enquiryId: data.enquiryId || null,
            channel: isMobile ? 'link' : 'qrcode',
          }),
        });
        const cfJson = await cfRes.json().catch(() => null);
        if (cfRes.ok && cfJson?.success) {
          const intentUrl = cfJson.upiLinks?.gpay || cfJson.upiLinks?.default || cfJson.upiLinks?.bhim || null;
          setCfData({
            orderId: cfJson.orderId,
            amount: cfJson.amount,
            qrCodeBase64: cfJson.qrCodeBase64 || null,
            upiIntent: intentUrl,
            paidConfirmed: false,
          });
          setStep('cashfree-pay');
          if (isMobile && intentUrl) {
            window.location.href = intentUrl;
          }
          return;
        }
      }

      if (!upiLink) {
        setStep('no-upi');
        return;
      }

      const isMobile =
        typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (isMobile) {
        setStep('mobile-pay');
        window.location.href = upiLink;
      } else {
        setStep('desktop-pay');
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyUpi = () => {
    if (!upiId || !navigator?.clipboard) return;
    navigator.clipboard.writeText(String(upiId).trim());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm p-4 flex items-center justify-center">
      <div className="bg-white dark:bg-zinc-900 w-full max-w-sm rounded-3xl border border-slate-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4 relative">
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close popup"
          className="absolute top-3.5 right-3.5 p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>

        {step === 'form' && (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="pr-6">
              <div className="text-[11px] font-black uppercase tracking-wider text-emerald-600">Tolee Counter Pay</div>
              <h3 className="text-base font-black text-slate-900 dark:text-white mt-0.5">Pay at {brandName}</h3>
              <p className="text-xs text-slate-500 mt-1">
                Enter your name and 10-digit mobile number to proceed to UPI payment.
              </p>
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {error}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Name *</label>
              <input
                type="text"
                required
                placeholder="Your full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Mobile Number *</label>
              <input
                type="tel"
                inputMode="numeric"
                required
                maxLength={13}
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm"
              />
            </div>

            {cashfreeActive && (
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">Bill Amount (₹) *</label>
                <input
                  type="number"
                  inputMode="decimal"
                  required
                  min={1}
                  step="0.01"
                  placeholder="Enter amount e.g. 100"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm"
                />
              </div>
            )}

            <Button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm"
            >
              {submitting ? 'Saving...' : 'Proceed to Pay'}
            </Button>
          </form>
        )}

        {step === 'no-upi' && (
          <div className="space-y-3 text-center py-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <div className="font-black text-sm text-slate-900 dark:text-white">Details Saved</div>
            <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
              Shop UPI is not set — please pay at the counter
            </p>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} className="w-full h-10 rounded-xl text-xs font-bold">
              Close
            </Button>
          </div>
        )}

        {step === 'desktop-pay' && (
          <div className="space-y-3 text-center py-1">
            <Smartphone className="w-8 h-8 text-emerald-600 mx-auto" />
            <div className="font-black text-sm text-slate-900 dark:text-white">Pay {brandName} via UPI</div>
            <p className="text-xs text-slate-600 dark:text-zinc-300">
              Please scan with your phone to pay, or enter this UPI ID in GPay / PhonePe / Paytm:
            </p>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-between gap-2">
              <span className="font-mono font-black text-xs text-slate-900 dark:text-white truncate">{upiId}</span>
              <Button type="button" size="sm" variant="outline" onClick={handleCopyUpi} className="h-8 px-2.5 rounded-lg text-[11px] font-bold gap-1 shrink-0">
                <Copy className="w-3 h-3" /> {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} className="w-full h-10 rounded-xl text-xs font-bold">
              Done
            </Button>
          </div>
        )}

        {step === 'cashfree-pay' && cfData && (
          <div className="space-y-3 text-center py-1">
            {cfData.paidConfirmed ? (
              <>
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <div className="font-black text-base text-emerald-700">Payment Confirmed ✓</div>
                <p className="text-xs text-slate-600 dark:text-zinc-300">
                  ₹{cfData.amount.toFixed(2)} received for {brandName} (Order: {cfData.orderId}).
                </p>
                <Button type="button" onClick={() => setOpen(false)} className="w-full h-10 rounded-xl bg-emerald-600 text-white text-xs font-bold">
                  Done
                </Button>
              </>
            ) : (
              <>
                <QrCode className="w-7 h-7 text-emerald-600 mx-auto" />
                <div className="font-black text-sm text-slate-900 dark:text-white">
                  Pay ₹{cfData.amount.toFixed(2)} to {brandName}
                </div>
                <div className="text-[11px] font-mono text-slate-500">Order: {cfData.orderId}</div>
                {cfData.qrCodeBase64 ? (
                  <div className="bg-white p-3 rounded-2xl border border-slate-200 inline-block">
                    <img
                      src={cfData.qrCodeBase64.startsWith('data:') ? cfData.qrCodeBase64 : `data:image/png;base64,${cfData.qrCodeBase64}`}
                      alt="Cashfree Dynamic UPI QR"
                      className="w-44 h-44 mx-auto"
                    />
                  </div>
                ) : null}
                {cfData.upiIntent ? (
                  <a
                    href={cfData.upiIntent}
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm inline-flex items-center justify-center"
                  >
                    Open UPI App (₹{cfData.amount.toFixed(2)})
                  </a>
                ) : null}
                <p className="text-[11px] text-slate-500">
                  Amount is locked. Waiting for Cashfree payment confirmation...
                </p>
              </>
            )}
          </div>
        )}

        {step === 'mobile-pay' && upiLink && (
          <div className="space-y-3 text-center py-1">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
            <div className="font-black text-sm text-slate-900 dark:text-white">Opening UPI App...</div>
            <p className="text-xs text-slate-500">
              Enter the bill amount in your UPI app and complete payment to <strong>{upiId}</strong>.
            </p>
            <a
              href={upiLink}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm inline-flex items-center justify-center"
            >
              Open UPI App
            </a>
            <Button type="button" size="sm" variant="outline" onClick={handleCopyUpi} className="w-full h-9 rounded-xl text-xs font-bold gap-1">
              <Copy className="w-3.5 h-3.5" /> {copied ? 'UPI ID Copied' : `Copy UPI ID (${upiId})`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
