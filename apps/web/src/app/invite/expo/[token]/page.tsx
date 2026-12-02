'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { CheckCircle2, ShieldCheck, AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ClaimExpoInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { data: session, status } = useSession();
  const [invite, setInvite] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.token) return;
    fetch(`/api/expo/invite/claim?token=${encodeURIComponent(params.token)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success) setInvite(d.invite);
        else setError(d.error || 'Invitation not found.');
      })
      .catch(() => setError('Unable to verify invitation.'))
      .finally(() => setLoading(false));
  }, [params?.token]);

  const handleClaim = async () => {
    if (!params?.token) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await fetch('/api/expo/invite/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: params.token }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Unable to claim invitation.');
      } else {
        setSuccessMsg('Your Tolee Expo Retailer Package is now active!');
        setTimeout(() => router.push('/expo/dashboard'), 1200);
      }
    } catch (e: any) {
      setError(e?.message || 'Claim failed');
    } finally {
      setClaiming(false);
    }
  };

  if (loading || status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-zinc-950">
        <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-zinc-950 px-4 py-12">
      <div className="max-w-lg w-full bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-8 shadow-xl space-y-6">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-xs font-black uppercase">
          <ShieldCheck className="w-4 h-4" />
          <span>Tolee Expo Retailer Invitation</span>
        </div>

        {invite && (
          <div className="space-y-3">
            <h1 className="text-2xl font-black text-slate-900 dark:text-white">
              Activate {invite.packageName}
            </h1>
            <p className="text-sm text-slate-600 dark:text-zinc-300">
              Assigned for <strong>{invite.businessName}</strong> ({invite.email}).
            </p>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 text-xs space-y-1.5 border border-slate-200 dark:border-zinc-700">
              <div><span className="text-slate-400">Package:</span> <strong>{invite.packageName}</strong></div>
              <div><span className="text-slate-400">Reserved Email:</span> <strong>{invite.email}</strong></div>
              <div><span className="text-slate-400">Status:</span> <strong>{invite.alreadyClaimed ? 'Already Claimed' : invite.isExpired ? 'Expired' : 'Ready to Activate'}</strong></div>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {invite && !invite.isExpired && !invite.alreadyClaimed && (
          <div className="space-y-3">
            {session?.user ? (
              <Button
                onClick={handleClaim}
                disabled={claiming}
                className="w-full py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black text-sm"
              >
                {claiming ? 'Activating...' : 'Activate Package Now'}
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Link
                  href={`/auth/signup?callbackUrl=${encodeURIComponent(`/invite/expo/${params.token}`)}`}
                  className="w-full py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black text-xs text-center"
                >
                  Create Tolee Account
                </Link>
                <Link
                  href={`/auth/signin?callbackUrl=${encodeURIComponent(`/invite/expo/${params.token}`)}`}
                  className="w-full py-3 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 font-bold text-xs text-center hover:bg-slate-50 dark:hover:bg-zinc-800"
                >
                  Already Registered? Sign In
                </Link>
              </div>
            )}
          </div>
        )}

        {invite?.alreadyClaimed && (
          <Link
            href="/expo/dashboard"
            className="block w-full py-3 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black text-xs text-center"
          >
            Go to Retailer Dashboard
          </Link>
        )}
      </div>
    </div>
  );
}
