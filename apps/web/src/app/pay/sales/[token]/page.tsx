'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { CheckCircle2, CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function SalesPaymentCheckoutPage() {
  const params = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const token = params?.token || '';
  const returnedOrderId = searchParams?.get('order_id') || '';

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<any>(null);
  const [isConfigured, setIsConfigured] = useState(false);

  const loadLink = async () => {
    if (!token) return;
    try {
      const res = await fetch(`/api/sales/checkout?token=${encodeURIComponent(token)}`);
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success) {
        setError(d?.error || 'Payment link not found.');
      } else {
        setLink(d.link);
        setIsConfigured(Boolean(d.isConfigured));
      }
    } catch {
      setError('Failed to load payment details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLink();
  }, [token]);

  useEffect(() => {
    if (!returnedOrderId || link?.status === 'PAID') return;
    const iv = setInterval(loadLink, 5000);
    return () => clearInterval(iv);
  }, [returnedOrderId, link?.status]);

  const handlePay = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/sales/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d?.success || !d?.paymentSessionId) {
        setError(d?.error || 'Could not start payment checkout.');
        return;
      }
      const { load } = await import('@cashfreepayments/cashfree-js');
      const cashfree = await load({ mode: d.cashfreeEnv === 'production' ? 'production' : 'sandbox' });
      if (!cashfree) {
        setError('Could not load payment checkout.');
        return;
      }
      await cashfree.checkout({ paymentSessionId: d.paymentSessionId, redirectTarget: '_self' });
    } catch {
      setError('Could not start payment checkout. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-black text-slate-900 dark:text-zinc-100">
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 max-w-md w-full p-6 sm:p-8 shadow-lg space-y-5">
        {loading ? (
          <div className="text-center py-8 text-xs font-bold text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading payment details...
          </div>
        ) : error && !link ? (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold text-center">
            {error}
          </div>
        ) : link?.status === 'PAID' ? (
          <div className="text-center space-y-3 py-2">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            <h1 className="text-xl font-black text-emerald-700">Payment Confirmed ✓</h1>
            <p className="text-xs text-slate-600 dark:text-zinc-300">
              Your Tolee CRM &amp; Micro-Website ({link.durationMonths} months) for <strong>{link.customerEmail}</strong> is active!
            </p>
            <p className="text-[11px] text-slate-500">
              Check your email or ask your Tolee representative ({link.salesPersonName}) for your login details.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-2xl bg-teal-50 text-teal-600">
                <CreditCard className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-black">Tolee CRM Activation</h1>
                <p className="text-xs text-slate-500">Assisted by {link.salesPersonName}</p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Account Email</span>
                <strong>{link.customerEmail}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Plan Validity</span>
                <strong>{link.durationMonths} Month(s)</strong>
              </div>
              <div className="flex justify-between text-sm pt-2 border-t border-slate-200 dark:border-zinc-700">
                <span className="font-bold">Total Payable</span>
                <strong className="text-teal-600">₹{Number(link.amount).toLocaleString('en-IN')}</strong>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {error}
              </div>
            )}

            {returnedOrderId && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold text-center">
                Verifying payment confirmation with Cashfree...
              </div>
            )}

            {link.status === 'EXPIRED' ? (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold text-center">
                This payment link has expired. Please request a fresh link from your Tolee representative.
              </div>
            ) : !isConfigured ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold text-center">
                Payment gateway is currently unavailable.
              </div>
            ) : (
              <Button
                type="button"
                disabled={busy}
                onClick={handlePay}
                className="w-full h-12 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-black text-sm"
              >
                {busy ? 'Opening Cashfree Checkout...' : `Pay ₹${Number(link.amount).toLocaleString('en-IN')} Securely`}
              </Button>
            )}

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
              Secured by Cashfree Payments
            </div>
          </>
        )}
      </div>
    </div>
  );
}
