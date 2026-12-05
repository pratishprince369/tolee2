'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import {
  MessageSquare,
  ShieldCheck,
  CheckCircle2,
  Send,
  History,
  RefreshCw,
  LogOut,
  Sparkles,
  Smartphone,
  AlertTriangle,
  Square,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function WhatsAppDashboardClient() {
  const { status: authStatus } = useSession();
  const [activeTab, setActiveTab] = useState<'shoot' | 'quick' | 'history'>('shoot');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [connection, setConnection] = useState<{
    status: string;
    phoneNumber: string | null;
    profileName: string | null;
    lastConnectedAt: string | null;
  }>({ status: 'DISCONNECTED', phoneNumber: null, profileName: null, lastConnectedAt: null });
  const [stats, setStats] = useState({ totalShoots: 0, totalSent: 0, totalFailed: 0 });
  const [shoots, setShoots] = useState<any[]>([]);

  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Shoot form
  const [title, setTitle] = useState('');
  const [numbers, setNumbers] = useState('');
  const [message, setMessage] = useState('');
  const [aiRewrite, setAiRewrite] = useState(true);
  const [aiSamples, setAiSamples] = useState<string[]>([]);
  const [aiSamplesBusy, setAiSamplesBusy] = useState(false);
  const [aiSamplesError, setAiSamplesError] = useState<string | null>(null);
  const [shootProgress, setShootProgress] = useState<{
    shootId?: string;
    current: number;
    total: number;
    sentCount: number;
    failedCount: number;
    status: 'RUNNING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
    nextDelaySec: number | null;
    items: Array<{ recipient: string; name: string; status: 'SENT' | 'FAILED' | 'CANCELLED'; mode: string; error?: string | null }>;
  } | null>(null);
  const cancelRequestedRef = useRef(false);
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false);
  const [stoppingBusy, setStoppingBusy] = useState(false);

  // Quick 1-to-1 message
  const [quickPhone, setQuickPhone] = useState('');
  const [quickMsg, setQuickMsg] = useState('');

  const isConnected = connection.status === 'CONNECTED' && Boolean(connection.phoneNumber);
  const connectedLabel = [connection.profileName, connection.phoneNumber].filter(Boolean).join(' • ');

  const loadDashboard = async () => {
    try {
      const [res, statusRes] = await Promise.all([
        fetch('/api/whatsapp/dashboard', { cache: 'no-store' }),
        fetch('/api/whatsapp/status', { cache: 'no-store' }),
      ]);
      const data = await res.json().catch(() => null);
      const statusData = await statusRes.json().catch(() => null);
      if (res.ok && data?.success) {
        const liveConn = statusData?.success
          ? {
              status: statusData.status,
              phoneNumber: statusData.phoneNumber,
              profileName: statusData.profileName,
              lastConnectedAt: statusData.connectedAt,
            }
          : data.connection;
        setConnection(liveConn);
        if (liveConn?.status === 'CONNECTED' && liveConn?.phoneNumber) setQrBase64(null);
        setStats(data.stats || { totalShoots: 0, totalSent: 0, totalFailed: 0 });
        const loadedShoots = data.shoots || [];
        setShoots(loadedShoots);

        const runningShoot = loadedShoots.find((s: any) => s.status === 'RUNNING');
        if (runningShoot && !busy) {
          const msgs = Array.isArray(runningShoot.messages) ? runningShoot.messages : [];
          const sentCount = Number(runningShoot.sentCount || 0);
          const failedCount = Number(runningShoot.failedCount || 0);
          const total = Number(runningShoot.totalRecipients || msgs.length || 0);
          const doneItems = msgs
            .filter((m: any) => m.status === 'SENT' || m.status === 'FAILED')
            .map((m: any) => ({
              recipient: m.recipient,
              name: m.recipientName || 'Friend',
              status: m.status as 'SENT' | 'FAILED',
              mode: String(m.customVar || '').split('|')[0] || 'original',
              error: m.errorMessage,
            }));
          setShootProgress({
            shootId: runningShoot.id,
            current: sentCount + failedCount,
            total,
            sentCount,
            failedCount,
            status: 'RUNNING',
            nextDelaySec: null,
            items: doneItems,
          });
        } else if (!busy && shootProgress?.shootId && shootProgress.status === 'RUNNING') {
          const matched = loadedShoots.find((s: any) => s.id === shootProgress.shootId);
          if (matched && matched.status !== 'RUNNING') {
            setShootProgress((prev) =>
              prev
                ? {
                    ...prev,
                    sentCount: Number(matched.sentCount ?? prev.sentCount),
                    failedCount: Number(matched.failedCount ?? prev.failedCount),
                    status: matched.status === 'CANCELLED' ? 'CANCELLED' : matched.status === 'FAILED' ? 'FAILED' : 'COMPLETED',
                    nextDelaySec: null,
                  }
                : prev
            );
          }
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authStatus === 'authenticated') {
      loadDashboard();
    } else if (authStatus === 'unauthenticated') {
      setLoading(false);
    }
  }, [authStatus]);

  useEffect(() => {
    if (!qrBase64 || isConnected) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/whatsapp/dashboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'CHECK_QR_STATUS' }),
        });
        const data = await res.json().catch(() => null);
        if (!data?.success) return;
        if (data.status === 'CONNECTED' && data.phoneNumber) {
          setQrBase64(null);
          setErrorMsg(null);
          setStatusMsg(
            `Your WhatsApp is Connected! You can now send shoots from ${data.phoneNumber}.`
          );
          loadDashboard();
        } else if (data.status === 'EXPIRED') {
          setQrBase64(null);
          setStatusMsg(null);
          setErrorMsg('QR expired — Generate new QR');
        } else if (data.qrBase64) {
          setQrBase64(data.qrBase64);
        }
      } catch {}
    }, 3000);
    return () => clearInterval(timer);
  }, [qrBase64, isConnected]);

  const handleGenerateQr = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/whatsapp/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CHECK_QR' }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `Failed to generate QR (HTTP ${res.status})`);
      } else if (data.status === 'CONNECTED' && data.phoneNumber) {
        setQrBase64(null);
        setStatusMsg(`Connected as ${data.phoneNumber}.`);
        loadDashboard();
      } else if (data.qrBase64) {
        setQrBase64(data.qrBase64);
        setStatusMsg('QR Code ready — scan with WhatsApp → Linked Devices → Link a Device.');
      } else {
        setErrorMsg('QR image was not returned. Please retry.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error while generating QR.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/whatsapp/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'DISCONNECT_QR' }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setQrBase64(null);
        setStatusMsg('WhatsApp disconnected. Scan a new QR anytime to reconnect.');
        loadDashboard();
      } else {
        setErrorMsg(data?.error || 'Failed to disconnect.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewSamples = async () => {
    if (!message.trim()) return;
    setAiSamplesBusy(true);
    setAiSamplesError(null);
    try {
      const res = await fetch('/api/whatsapp/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PREVIEW_REWRITES', message }),
      });
      const data = await res.json().catch(() => null);
      const samples = Array.isArray(data?.samples) ? data.samples : [];
      if (res.ok && data?.success && samples.length > 0) {
        setAiSamples(samples);
      } else {
        setAiSamples([]);
        setAiSamplesError(`AI preview failed: ${data?.error || `HTTP ${res.status}`}`);
      }
    } catch (err: any) {
      setAiSamplesError(`AI preview failed: ${err?.message || 'Network error'}`);
    } finally {
      setAiSamplesBusy(false);
    }
  };

  useEffect(() => {
    if (authStatus !== 'authenticated' || busy || shootProgress?.status !== 'RUNNING') return;
    const timer = setInterval(() => {
      loadDashboard();
    }, 4000);
    return () => clearInterval(timer);
  }, [authStatus, busy, shootProgress?.status]);

  const handleConfirmStop = async () => {
    if (!shootProgress?.shootId || stoppingBusy) return;
    cancelRequestedRef.current = true;
    setStoppingBusy(true);
    try {
      const res = await fetch('/api/whatsapp/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CANCEL_CAMPAIGN', shootId: shootProgress.shootId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        const finalSent = Number(data.shoot?.sentCount ?? shootProgress.sentCount);
        const finalFailed = Number(data.shoot?.failedCount ?? shootProgress.failedCount);
        const notSent = Math.max(0, shootProgress.total - finalSent - finalFailed);
        setShootProgress((prev) =>
          prev
            ? {
                ...prev,
                sentCount: finalSent,
                failedCount: finalFailed,
                status: 'CANCELLED',
                nextDelaySec: null,
              }
            : prev
        );
        setStopConfirmOpen(false);
        setStatusMsg(`Stopped by you. Sent ${finalSent} • Failed ${finalFailed} • Not sent ${notSent}`);
        await loadDashboard();
      } else {
        setErrorMsg(data?.error || 'Could not stop shoot.');
      }
    } finally {
      setStoppingBusy(false);
    }
  };

  const handleStartShoot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected) {
      setErrorMsg('Please connect your WhatsApp via QR code above before launching a shoot.');
      return;
    }
    cancelRequestedRef.current = false;
    setStopConfirmOpen(false);
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const initRes = await fetch('/api/whatsapp/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'INIT_CAMPAIGN', title, numbers, message }),
      });
      const initData = await initRes.json().catch(() => null);
      if (!initRes.ok || !initData?.success) {
        setErrorMsg(initData?.error || 'Could not start WhatsApp Shoot.');
        return;
      }

      const recipients: Array<{ id: string; recipient: string; recipientName: string | null }> = initData.recipients || [];
      const usedVariants: string[] = [];
      let sentCount = 0;
      let failedCount = 0;
      let stoppedError: string | null = null;

      setShootProgress({
        shootId: initData.shootId,
        current: 0,
        total: recipients.length,
        sentCount: 0,
        failedCount: 0,
        status: 'RUNNING',
        nextDelaySec: null,
        items: [],
      });

      for (let idx = 0; idx < recipients.length; idx++) {
        if (cancelRequestedRef.current) break;

        const item = recipients[idx];
        const hasNext = idx < recipients.length - 1;
        const baseDelay = 8 + Math.floor(Math.random() * 13);
        const batchPause = (idx + 1) % 10 === 0 ? 15 : 0;
        const nextDelaySec = hasNext ? baseDelay + batchPause : 0;

        setShootProgress((prev) => (prev ? { ...prev, current: idx + 1, nextDelaySec: null } : prev));

        const stepRes = await fetch('/api/whatsapp/dashboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'SEND_CAMPAIGN_STEP',
            shootId: initData.shootId,
            messageId: item.id,
            aiRewrite,
            usedVariants,
            delaySec: nextDelaySec,
            variationSeed: idx,
          }),
        });
        const stepData = await stepRes.json().catch(() => null);

        if (stepData?.cancelled) {
          cancelRequestedRef.current = true;
          break;
        }

        if (stepData?.variantText && stepData.rewriteMode === 'ai-rewritten') {
          usedVariants.push(stepData.variantText);
        }
        if (stepData?.delivered) sentCount++;
        else failedCount++;

        setShootProgress((prev) =>
          prev
            ? {
                ...prev,
                sentCount,
                failedCount,
                items: [
                  ...prev.items,
                  {
                    recipient: item.recipient,
                    name: item.recipientName || 'Friend',
                    status: stepData?.delivered ? 'SENT' : 'FAILED',
                    mode: stepData?.rewriteMode || 'original',
                    error: stepData?.error,
                  },
                ],
              }
            : prev
        );

        if (stepData?.fatalStop) {
          stoppedError = stepData.error || 'WhatsApp gateway reported a block, rate-limit, or auth error.';
          setErrorMsg(`Campaign stopped automatically: ${stoppedError}`);
          break;
        }

        if (cancelRequestedRef.current) break;

        if (hasNext) {
          for (let rem = nextDelaySec; rem > 0; rem--) {
            if (cancelRequestedRef.current) break;
            setShootProgress((prev) => (prev ? { ...prev, nextDelaySec: rem } : prev));
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
        if (cancelRequestedRef.current) break;
      }

      if (!cancelRequestedRef.current) {
        await fetch('/api/whatsapp/dashboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'FINALIZE_CAMPAIGN', shootId: initData.shootId, stoppedReason: stoppedError }),
        }).catch(() => {});
      }

      const finalStatus = cancelRequestedRef.current
        ? 'CANCELLED'
        : stoppedError
          ? 'FAILED'
          : sentCount > 0
            ? 'COMPLETED'
            : 'FAILED';
      const notSent = Math.max(0, recipients.length - sentCount - failedCount);

      setShootProgress((prev) =>
        prev
          ? {
              ...prev,
              sentCount,
              failedCount,
              status: finalStatus,
              nextDelaySec: null,
            }
          : prev
      );
      setStopConfirmOpen(false);
      setStatusMsg(
        cancelRequestedRef.current
          ? `Stopped by you. Sent ${sentCount} • Failed ${failedCount} • Not sent ${notSent}`
          : `WhatsApp Shoot finished: ${sentCount} Sent, ${failedCount} Failed.`
      );
      setTitle('');
      setNumbers('');
      setMessage('');
      setAiSamples([]);
      loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleQuickSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/whatsapp/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SEND_QUICK_MESSAGE', phone: quickPhone, message: quickMsg }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setStatusMsg(`Message sent to ${quickPhone}!`);
        setQuickPhone('');
        setQuickMsg('');
      } else {
        setErrorMsg(data?.error || 'Failed to send quick message.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (authStatus === 'unauthenticated') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-zinc-950">
        <div className="max-w-md w-full p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-center space-y-4">
          <MessageSquare className="w-10 h-10 text-emerald-600 mx-auto" />
          <h1 className="text-lg font-black">Sign in to access WhatsApp Dashboard</h1>
          <p className="text-xs text-slate-500">Connect your WhatsApp once and send smart AI-rewritten WhatsApp Shoots directly from Tolee.</p>
          <Link href="/login" className="inline-block px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 pt-20 pb-24 px-4 sm:px-6 lg:px-10">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
              <MessageSquare className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">WhatsApp Dashboard</h1>
              <p className="text-xs text-slate-500">
                Link your personal WhatsApp via QR &amp; send AI-rewritten anti-block WhatsApp Shoots.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={loadDashboard}
            disabled={loading}
            className="rounded-xl text-xs font-bold gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        {/* WhatsApp Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <div className="text-[11px] font-bold text-slate-400 uppercase">WhatsApp Status</div>
            <div className={`text-sm font-black mt-1 ${isConnected ? 'text-emerald-600' : 'text-amber-600'}`}>
              {isConnected ? 'CONNECTED' : 'DISCONNECTED'}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <div className="text-[11px] font-bold text-slate-400 uppercase">Linked Number</div>
            <div className="text-sm font-black mt-1 truncate">{connection.phoneNumber || 'Not Linked'}</div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <div className="text-[11px] font-bold text-slate-400 uppercase">Total Shoots</div>
            <div className="text-lg font-black mt-0.5">{stats.totalShoots}</div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <div className="text-[11px] font-bold text-slate-400 uppercase">Messages Sent</div>
            <div className="text-lg font-black mt-0.5 text-emerald-600">
              {stats.totalSent}{' '}
              {stats.totalFailed > 0 && <span className="text-xs text-rose-500">({stats.totalFailed} failed)</span>}
            </div>
          </div>
        </div>

        {statusMsg && <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">{statusMsg}</div>}
        {errorMsg && <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">{errorMsg}</div>}

        {/* Connection / QR Card */}
        {isConnected ? (
          <div className="p-5 rounded-3xl bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-500 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-600 text-white shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <div className="text-base font-black text-emerald-800 dark:text-emerald-300">Your WhatsApp is Connected!</div>
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">Connected as {connectedLabel}</div>
                {connection.lastConnectedAt && (
                  <div className="text-[11px] text-emerald-600/80 mt-0.5">
                    Connected since {new Date(connection.lastConnectedAt).toLocaleString('en-IN')}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={loadDashboard} disabled={busy} className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold">
                Refresh Status
              </Button>
              <Button type="button" variant="outline" onClick={handleDisconnect} disabled={busy} className="border-rose-300 text-rose-700 hover:bg-rose-50 rounded-xl text-xs font-bold gap-1.5">
                <LogOut className="w-3.5 h-3.5" />
                Disconnect / Unlink
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-5 rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2 max-w-xl">
              <div className="text-sm font-black text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> Connect Your WhatsApp (Scan QR Code)
              </div>
              <p className="text-xs text-slate-500">
                Open WhatsApp on your phone → <strong>Linked Devices</strong> → <strong>Link a Device</strong> → scan the QR code to connect your number.
              </p>
              <Button type="button" onClick={handleGenerateQr} disabled={busy} className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold">
                {busy ? 'Generating QR...' : 'Generate WhatsApp QR Code'}
              </Button>
            </div>
            {qrBase64 && (
              <div className="p-3 rounded-2xl bg-white border-2 border-emerald-500 shadow-sm text-center">
                <img src={qrBase64} alt="WhatsApp QR Code" className="w-44 h-44 rounded-xl mx-auto" />
                <div className="text-[11px] font-bold text-emerald-700 mt-1.5">Scan with WhatsApp → Linked Devices</div>
              </div>
            )}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('shoot')}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'shoot' ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-600'
            }`}
          >
            <Send className="w-3.5 h-3.5" /> WhatsApp Shoot (Bulk)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('quick')}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'quick' ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-600'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" /> Quick 1-to-1 Message
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'history' ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-600'
            }`}
          >
            <History className="w-3.5 h-3.5" /> Campaign History ({shoots.length})
          </button>
        </div>

        {/* Tab 1: WhatsApp Shoot */}
        {activeTab === 'shoot' && (
          <form onSubmit={handleStartShoot} className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-4 text-xs">
            <div className="font-black text-sm">WhatsApp Shoot — Send Personalized Messages</div>

            {!isConnected && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Connect your WhatsApp using the QR button above to run automated WhatsApp Shoots.</span>
              </div>
            )}

            <input
              type="text"
              placeholder="Campaign Title (e.g. Weekend Offer / Event Invite)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
            />

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-500">
                Recipient Numbers (comma separated or one per line, optionally &quot;Name, 9876543210&quot;)
              </label>
              <textarea
                rows={3}
                required
                placeholder={'9876543210, 9123456789\nOR\nRahul, 9876543210\nPriya, 9123456789'}
                value={numbers}
                onChange={(e) => setNumbers(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-500">Message Text (use {'{{name}}'} for recipient name)</label>
              <textarea
                rows={3}
                required
                placeholder="Hello {{name}}, check out our special weekend offer..."
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (aiSamples.length > 0) setAiSamples([]);
                  setAiSamplesError(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
              />
            </div>

            {/* AI Rewrite Toggle + Preview */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-200 dark:border-zinc-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiRewrite}
                    onChange={(e) => setAiRewrite(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <span className="font-black flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" /> AI Rewrite Each Message (Recommended)
                  </span>
                </label>
                {aiRewrite && message.trim() && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePreviewSamples}
                    disabled={aiSamplesBusy || busy}
                    className="h-7 px-3 text-[11px] font-bold rounded-lg border-emerald-300 text-emerald-700"
                  >
                    {aiSamplesBusy ? 'Generating samples...' : aiSamples.length > 0 ? 'Regenerate samples' : 'Preview 3 AI Samples'}
                  </Button>
                )}
              </div>
              {aiRewrite ? (
                <p className="text-[11px] text-slate-500">
                  Each recipient gets a fresh variation of your message, reducing WhatsApp block risk.
                </p>
              ) : (
                <p className="text-[11px] font-bold text-amber-700">⚠ Same message to all numbers increases block risk.</p>
              )}
              {aiSamplesError && (
                <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                  {aiSamplesError}
                </div>
              )}
              {aiRewrite && aiSamples.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-zinc-700">
                  {aiSamples.map((s, idx) => (
                    <div key={idx} className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200 text-[11px] whitespace-pre-line">
                      <strong className="text-emerald-700 mr-1.5">#{idx + 1}:</strong>
                      {s}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Button type="submit" disabled={busy || !isConnected} className="bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs px-5">
                {busy ? 'Sending WhatsApp Shoot...' : 'Start WhatsApp Shoot'}
              </Button>
              <p className="text-[11px] text-slate-500">Messages will be sent with a random 8–20s gap between each number.</p>
            </div>

            {shootProgress && (() => {
              const isRunning = busy || shootProgress.status === 'RUNNING';
              const total = shootProgress.total || 0;
              const sent = shootProgress.sentCount;
              const failed = shootProgress.failedCount;
              const processed = sent + failed;
              const remaining = Math.max(0, total - processed);
              const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

              return (
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-emerald-300 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className={`font-black ${shootProgress.status === 'CANCELLED' ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {isRunning
                        ? `Sending ${shootProgress.current} of ${total}${shootProgress.nextDelaySec ? `… next in ~${shootProgress.nextDelaySec}s` : '…'}`
                        : shootProgress.status === 'CANCELLED'
                          ? 'Stopped by you'
                          : `Completed ${processed} of ${total}`}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-black text-slate-700 dark:text-slate-200 tabular-nums">{pct}%</span>
                      {isRunning && shootProgress.shootId && (
                        <Button
                          type="button"
                          onClick={() => setStopConfirmOpen(true)}
                          disabled={stoppingBusy}
                          className="h-7 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black text-[11px] inline-flex items-center gap-1"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          Stop
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-zinc-700 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        shootProgress.status === 'CANCELLED' ? 'bg-amber-500' : 'bg-emerald-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-emerald-700 dark:text-emerald-400">Sent {sent}</span>
                    <span>•</span>
                    <span className="text-rose-600 dark:text-rose-400">Failed {failed}</span>
                    <span>•</span>
                    <span>{shootProgress.status === 'CANCELLED' ? `Not sent ${remaining}` : `Remaining ${remaining}`}</span>
                  </div>

                  {stopConfirmOpen && isRunning && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 space-y-2">
                      <p className="text-[11px] font-bold text-rose-800 dark:text-rose-200">
                        Shoot rok du? Bache hue {remaining} numbers ko message nahi jayega.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          onClick={handleConfirmStop}
                          disabled={stoppingBusy}
                          className="h-7 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black text-[11px]"
                        >
                          {stoppingBusy ? 'Stopping...' : 'Yes, Stop'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setStopConfirmOpen(false)}
                          disabled={stoppingBusy}
                          className="h-7 px-3 rounded-lg text-[11px] font-bold"
                        >
                          No, Continue
                        </Button>
                      </div>
                    </div>
                  )}

                  {shootProgress.items.length > 0 && (
                    <div className="space-y-1 max-h-40 overflow-y-auto pt-1 border-t border-slate-200/70 dark:border-zinc-700">
                      {shootProgress.items.map((it, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-200/60 last:border-0">
                          <span className="truncate">{it.name} (+{it.recipient})</span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border text-[10px]">{it.mode}</span>
                            <span className={`font-bold ${it.status === 'SENT' ? 'text-emerald-600' : 'text-rose-600'}`}>{it.status}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </form>
        )}

        {/* Tab 2: Quick 1-to-1 */}
        {activeTab === 'quick' && (
          <form onSubmit={handleQuickSend} className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-4 text-xs">
            <div className="font-black text-sm">Send Quick 1-to-1 WhatsApp Message</div>
            <input
              type="text"
              required
              placeholder="Mobile Number (e.g. 9876543210)"
              value={quickPhone}
              onChange={(e) => setQuickPhone(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
            />
            <textarea
              rows={3}
              required
              placeholder="Write your WhatsApp message..."
              value={quickMsg}
              onChange={(e) => setQuickMsg(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
            />
            <div className="flex flex-wrap gap-2 items-center">
              <Button type="submit" disabled={busy || !isConnected} className="bg-emerald-600 text-white font-black rounded-xl text-xs px-5">
                {busy ? 'Sending...' : 'Send via Linked WhatsApp'}
              </Button>
              {quickPhone.replace(/\D/g, '').length >= 10 && (
                <a
                  href={`https://wa.me/${quickPhone.replace(/\D/g, '').length === 10 ? `91${quickPhone.replace(/\D/g, '')}` : quickPhone.replace(/\D/g, '')}?text=${encodeURIComponent(quickMsg)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl border border-emerald-300 text-emerald-700 font-bold text-xs"
                >
                  Open in WhatsApp Web (wa.me)
                </a>
              )}
            </div>
          </form>
        )}

        {/* Tab 3: Campaign History */}
        {activeTab === 'history' && (
          <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-3 text-xs">
            <div className="font-black text-sm">WhatsApp Shoot History &amp; Delivery Logs</div>
            {shoots.length === 0 ? (
              <p className="text-slate-500 py-6 text-center">No WhatsApp Shoots sent yet.</p>
            ) : (
              shoots.map((s) => (
                <div key={s.id} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/40 space-y-2">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <div>
                      <strong>{s.title}</strong>
                      <span className="ml-2 text-slate-400">{new Date(s.createdAt).toLocaleString('en-IN')}</span>
                    </div>
                    <span className="font-bold">
                      Sent: <span className="text-emerald-600">{s.sentCount}</span> • Failed:{' '}
                      <span className="text-rose-600">{s.failedCount}</span>{' '}
                      <span
                        className={`ml-1 px-2 py-0.5 rounded-full text-[10px] ${
                          s.status === 'CANCELLED'
                            ? 'bg-amber-100 text-amber-800'
                            : s.status === 'COMPLETED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : s.status === 'RUNNING'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {s.status === 'CANCELLED' ? 'Stopped' : s.status}
                      </span>
                    </span>
                  </div>
                  {Array.isArray(s.messages) && s.messages.length > 0 && (
                    <div className="space-y-1 pt-1.5 border-t border-slate-200 dark:border-zinc-700 max-h-40 overflow-y-auto">
                      {s.messages.map((m: any) => {
                        const parts = String(m.customVar || '').split('|');
                        const mode = parts[0] || 'original';
                        const delay = parts.find((p: string) => p.startsWith('delay='))?.replace('delay=', '') || '0s';
                        return (
                          <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span>
                              <strong>{m.recipientName || m.recipient}</strong> (+{m.recipient})
                            </span>
                            <span className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border text-[10px]">
                                {mode} • delay {delay}
                              </span>
                              <span className={`font-bold ${m.status === 'SENT' ? 'text-emerald-600' : 'text-rose-600'}`}>
                                {m.status}
                              </span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
