'use client';

import React, { useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Store, ShieldCheck, CheckCircle2, ArrowRight, AlertCircle, Sparkles, Loader2 } from 'lucide-react';

function AuthorizeForm() {
  const searchParams = useSearchParams();

  const appName = searchParams?.get('app_name') || 'Bhunel Dropshipper';
  const userId = searchParams?.get('user_id') || '';
  const returnUrl = searchParams?.get('return_url') || '';
  const callbackUrl = searchParams?.get('callback_url') || '';
  const scope = searchParams?.get('scope') || 'read_write';

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleApprove = async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/wc-auth/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          app_name: appName,
          user_id: userId,
          return_url: returnUrl,
          callback_url: callbackUrl,
          scope
        })
      });

      const data = await res.json();

      if (data.success && data.redirectUrl) {
        setSuccess(true);
        setTimeout(() => {
          window.location.href = data.redirectUrl;
        }, 1200);
      } else {
        setError(data.error || 'Failed to authorize connection');
        setLoading(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Network error during authorization');
      setLoading(false);
    }
  };

  const handleDeny = () => {
    if (returnUrl) {
      window.location.href = returnUrl.includes('?') ? `${returnUrl}&denied=1` : `${returnUrl}?denied=1`;
    } else {
      window.history.back();
    }
  };

  return (
    <div className="w-full max-w-lg bg-slate-900/90 border border-teal-500/30 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl text-white">
      {/* Header Branding */}
      <div className="flex items-center justify-between pb-6 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-500 flex items-center justify-center shadow-lg shadow-teal-500/20 font-bold text-slate-950 text-xl tracking-tight">
            T
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">Tolee Marketplace</h1>
            <p className="text-xs text-teal-400">Store Integration Bridge</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-teal-500/10 text-teal-300 border border-teal-500/20">
          <ShieldCheck className="w-3.5 h-3.5" /> Verified
        </span>
      </div>

      {/* Integration Pitch */}
      <div className="mt-6 text-center">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-teal-500/10 border border-teal-500/30 text-teal-400 mb-3 shadow-inner">
          <Store className="w-7 h-7" />
        </div>
        <h2 className="text-lg sm:text-xl font-semibold text-white">
          Connect <span className="text-teal-400">{appName}</span> to Tolee
        </h2>
        <p className="text-sm text-slate-300 mt-1 max-w-sm mx-auto">
          Authorize {appName} to synchronize dropshipping products and orders directly with your Tolee Store.
        </p>
      </div>

      {/* Permissions list */}
      <div className="mt-6 bg-slate-800/60 rounded-xl p-4 border border-slate-700/60 space-y-3">
        <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-teal-400" /> Permissions requested ({scope}):
        </div>
        <div className="flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-200">
            <span className="font-semibold text-white">Push and sync products:</span> Allow {appName} to automatically list catalog products onto your Tolee Marketplace.
          </div>
        </div>
        <div className="flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-200">
            <span className="font-semibold text-white">Fulfill customer orders:</span> Transmit order details directly to {appName} for dropshipping delivery and tracking.
          </div>
        </div>
      </div>

      {/* Status Messages */}
      {error && (
        <div className="mt-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center gap-2.5 text-red-300 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="mt-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2.5 text-emerald-300 text-xs animate-pulse">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>Connected successfully! Redirecting back to {appName}...</span>
        </div>
      )}

      {/* Actions */}
      <div className="mt-8 flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={handleDeny}
          disabled={loading || success}
          className="flex-1 py-3 px-4 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 hover:text-white text-sm font-medium transition duration-150 text-center disabled:opacity-50"
        >
          Deny
        </button>
        <button
          type="button"
          onClick={handleApprove}
          disabled={loading || success}
          className="flex-1 py-3 px-4 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold shadow-lg shadow-teal-500/20 hover:shadow-teal-500/30 transition duration-150 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <span className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Connecting Store...
            </span>
          ) : (
            <>
              <span>Approve & Connect</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>

      <p className="text-center text-[11px] text-slate-400 mt-4">
        By clicking Approve, you permit secure REST API exchange between Tolee and {appName}.
      </p>
    </div>
  );
}

export default function WooCommerceAuthorizePage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 flex items-center justify-center p-4">
      <Suspense fallback={
        <div className="w-full max-w-lg bg-slate-900/90 border border-teal-500/30 rounded-2xl p-8 text-center text-white">
          <Loader2 className="w-8 h-8 animate-spin text-teal-400 mx-auto mb-3" />
          <p className="text-sm text-slate-300">Loading Tolee Store Integration...</p>
        </div>
      }>
        <AuthorizeForm />
      </Suspense>
    </div>
  );
}
