'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, X, Send, Paperclip, Trash2, CheckCircle2, Loader2, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/components/LanguageProvider';

interface Props {
  open: boolean;
  onClose: () => void;
  listing: any;
  onDataChanged: () => void;
  onNavigateSection: (sec: string) => void;
}

export function RetailerAiManagerDrawer({ open, onClose, listing, onDataChanged, onNavigateSection }: Props) {
  const { t } = useLanguage();
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [attachedUrl, setAttachedUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editCardText, setEditCardText] = useState('');
  const [denyingCardId, setDenyingCardId] = useState<string | null>(null);
  const [denyReasonText, setDenyReasonText] = useState('');
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditCards, setAuditCards] = useState<any[]>([]);
  const [triggersOpen, setTriggersOpen] = useState(false);
  const [triggersState, setTriggersState] = useState<{
    enabled: boolean;
    triggers: any[];
    triggerTypes: Array<{ value: string; label: string; kind: string }>;
  }>({ enabled: false, triggers: [], triggerTypes: [] });
  const [newTriggerType, setNewTriggerType] = useState('WEEKDAY_SALES_SUMMARY');
  const [newTriggerTime, setNewTriggerTime] = useState('09:00');
  const [newTriggerTemplate, setNewTriggerTemplate] = useState('');
  const [triggerBusy, setTriggerBusy] = useState(false);
  const [triggerFeedback, setTriggerFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [gmailState, setGmailState] = useState<{
    enabled: boolean;
    connected: boolean;
    email: string | null;
    authUrl: string | null;
  }>({ enabled: false, connected: false, email: null, authUrl: null });
  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadHistory = async () => {
    if (!listing?.id) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/expo/retailer/ai-manager?listingId=${encodeURIComponent(listing.id)}&ts=${Date.now()}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setMessages(data.messages || []);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadTriggers = async () => {
    if (!listing?.id) return;
    const r = await fetch(`/api/expo/retailer/triggers?listingId=${encodeURIComponent(listing.id)}`, { cache: 'no-store' });
    const d = await r.json().catch(() => null);
    if (d?.success && d.enabled) {
      setTriggersState({ enabled: true, triggers: d.triggers || [], triggerTypes: d.triggerTypes || [] });
    } else {
      setTriggersState({ enabled: false, triggers: [], triggerTypes: [] });
    }
  };

  useEffect(() => {
    if (open && listing?.id) {
      loadHistory();
      void loadTriggers();
      fetch(`/api/ai/connected-apps/gmail?listingId=${encodeURIComponent(listing.id)}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          if (d?.success && d.enabled) {
            setGmailState({
              enabled: true,
              connected: Boolean(d.connected),
              email: d.email || null,
              authUrl: d.authUrl || null,
            });
          } else {
            setGmailState({ enabled: false, connected: false, email: null, authUrl: null });
          }
        })
        .catch(() => {});
    }
  }, [open, listing?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  if (!open) return null;

  const handleUploadPhoto = async (file: File) => {
    setUploading(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json().catch(() => null);
      const url = data?.url || data?.secure_url;
      if (res.ok && url) {
        setAttachedUrl(url);
      } else {
        setErrorMsg(data?.error || 'Photo upload failed.');
      }
    } catch {
      setErrorMsg('Photo upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleSend = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text && !attachedUrl) return;
    setErrorMsg(null);
    setSending(true);
    const optimistic = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      content: text || '[Photo attached]',
      imageUrl: attachedUrl,
    };
    setMessages((prev) => [...prev, optimistic]);
    const currentImage = attachedUrl;
    if (!textOverride) setInput('');
    setAttachedUrl(null);

    try {
      const res = await fetch('/api/expo/retailer/ai-manager', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          message: text,
          imageUrl: currentImage,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.message) {
        setMessages((prev) => [...prev, data.message]);
      } else {
        setErrorMsg(data?.error || "Couldn't reach the AI service, please try again.");
      }
    } catch {
      setErrorMsg("Couldn't reach the AI service, please try again.");
    } finally {
      setSending(false);
    }
  };

  const loadAuditHistory = async () => {
    try {
      const res = await fetch(`/api/ai/approval-cards?listingId=${encodeURIComponent(listing.id)}`, {
        cache: 'no-store',
      });
      const d = await res.json().catch(() => null);
      if (d?.success && Array.isArray(d.cards)) {
        setAuditCards(d.cards);
      }
    } catch {}
  };

  const handleApprovalCard = async (
    cardId: string,
    action: 'ALLOW' | 'DENY' | 'EDIT',
    extra?: { reason?: string; editedText?: string }
  ) => {
    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/ai/approval-cards', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          cardId,
          action,
          ...(extra?.reason ? { reason: extra.reason } : {}),
          ...(extra?.editedText ? { editedText: extra.editedText } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Approval action failed.');
        return;
      }
      if (action === 'EDIT' && data.card) {
        setEditingCardId(null);
        setMessages((prev) =>
          prev.map((m) =>
            m.pendingAction?.approvalCardId === cardId
              ? {
                  ...m,
                  pendingAction: {
                    ...m.pendingAction,
                    summary: data.card.summary,
                    args: data.card.payload?.args || m.pendingAction.args,
                    expiresAt: data.card.expiresAt,
                  },
                }
              : m
          )
        );
        return;
      }
      setDenyingCardId(null);
      setDenyReasonText('');
      await loadHistory();
      if (data.mutated) onDataChanged();
      if (auditOpen) void loadAuditHistory();
    } catch {
      setErrorMsg("Couldn't reach the AI service, please try again.");
    } finally {
      setSending(false);
    }
  };

  const handleConfirm = async (msgId: string, approve: boolean) => {
    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/expo/retailer/ai-manager', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          ...(approve ? { confirmMessageId: msgId } : { cancelMessageId: msgId }),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (data.message) {
          setMessages((prev) => [...prev, data.message]);
        } else {
          await loadHistory();
        }
        if (data.mutated) onDataChanged();
      } else {
        setErrorMsg(data?.error || 'Action failed.');
      }
    } catch {
      setErrorMsg("Couldn't reach the AI service, please try again.");
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = async () => {
    await fetch(`/api/expo/retailer/ai-manager?listingId=${encodeURIComponent(listing.id)}`, { method: 'DELETE' });
    setMessages([]);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex justify-end">
      <div className="w-full sm:max-w-md h-full bg-white dark:bg-zinc-900 border-l border-slate-200 dark:border-zinc-800 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-teal-600 text-white">
          <div className="min-w-0">
            <div className="font-black text-sm flex items-center gap-1.5 truncate">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="truncate">Retail AI Manager — {listing?.brandName}</span>
            </div>
            <div className="text-[10px] text-teal-100">Shop-scoped assistant • Products, Offers, WhatsApp, GST Bills</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {triggersState.enabled && (
              <button
                type="button"
                onClick={() => {
                  const next = !triggersOpen;
                  setTriggersOpen(next);
                  if (next) void loadTriggers();
                }}
                className="px-2 py-1 rounded-lg bg-teal-500/40 hover:bg-teal-500 text-[10px] font-bold"
                title="Routines & Triggers (Draft-Only)"
              >
                Routines ({triggersState.triggers.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const next = !auditOpen;
                setAuditOpen(next);
                if (next) void loadAuditHistory();
              }}
              className="px-2 py-1 rounded-lg bg-teal-500/40 hover:bg-teal-500 text-[10px] font-bold"
              title="Approval Audit Log"
            >
              Audit
            </button>
            <button type="button" onClick={handleClearChat} title="Clear chat" className="p-1.5 rounded-lg hover:bg-teal-500">
              <Trash2 className="w-4 h-4" />
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-teal-500">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {gmailState.enabled && (
          <div className="px-4 py-2 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-slate-600 dark:text-zinc-300">
              {gmailState.connected ? (
                <>
                  <strong className="text-emerald-700 dark:text-emerald-400">Gmail Connected</strong> ({gmailState.email})
                </>
              ) : (
                'Gmail: Not connected'
              )}
            </span>
            {gmailState.connected ? (
              <button
                type="button"
                onClick={async () => {
                  await fetch(`/api/ai/connected-apps/gmail?listingId=${encodeURIComponent(listing.id)}`, {
                    method: 'DELETE',
                  }).catch(() => {});
                  setGmailState((prev) => ({ ...prev, connected: false, email: null }));
                }}
                className="text-[10px] font-bold text-rose-600 hover:underline shrink-0"
              >
                Disconnect
              </button>
            ) : gmailState.authUrl ? (
              <a
                href={gmailState.authUrl}
                className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[10px] font-black shrink-0"
              >
                Connect Gmail
              </a>
            ) : null}
          </div>
        )}

        {triggersState.enabled && triggersOpen && (
          <div className="px-4 py-3 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 max-h-72 overflow-y-auto space-y-2.5 text-[11px]">
            <div className="flex items-center justify-between text-[10px] font-black uppercase text-slate-500">
              <span>Routines &amp; Triggers (Draft-Only • Quiet 22:00–08:00 IST)</span>
              <button type="button" onClick={() => setTriggersOpen(false)} className="underline">Close</button>
            </div>
            <div className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <select
                  value={newTriggerType}
                  onChange={(e) => setNewTriggerType(e.target.value)}
                  className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px]"
                >
                  {triggersState.triggerTypes.map((tt) => (
                    <option key={tt.value} value={tt.value}>{tt.label}</option>
                  ))}
                </select>
                <input
                  type="time"
                  value={newTriggerTime}
                  onChange={(e) => setNewTriggerTime(e.target.value)}
                  className="h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px]"
                />
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Optional custom template text..."
                  value={newTriggerTemplate}
                  onChange={(e) => setNewTriggerTemplate(e.target.value)}
                  className="flex-1 h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px]"
                />
                <button
                  type="button"
                  disabled={triggerBusy}
                  onClick={async () => {
                    setTriggerBusy(true);
                    setTriggerFeedback(null);
                    try {
                      const res = await fetch('/api/expo/retailer/triggers', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          listingId: listing.id,
                          triggerType: newTriggerType,
                          scheduleTimeIst: newTriggerTime,
                          templateText: newTriggerTemplate || undefined,
                        }),
                      });
                      const data = await res.json().catch(() => null);
                      if (!res.ok || !data?.success) {
                        setTriggerFeedback({ type: 'err', text: data?.error || 'Could not save routine.' });
                        return;
                      }
                      setNewTriggerTemplate('');
                      if (data.trigger) {
                        setTriggersState((prev) => ({
                          ...prev,
                          triggers: [data.trigger, ...prev.triggers.filter((t) => t.id !== data.trigger.id)],
                        }));
                      } else {
                        await loadTriggers();
                      }
                      setTriggerFeedback({ type: 'ok', text: 'Routine saved!' });
                    } catch {
                      setTriggerFeedback({ type: 'err', text: 'Network error while saving routine.' });
                    } finally {
                      setTriggerBusy(false);
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-black text-[10px] shrink-0 disabled:opacity-50"
                >
                  {triggerBusy ? 'Saving...' : 'Save Routine'}
                </button>
              </div>
              {triggerFeedback && (
                <div
                  className={`text-[10px] font-bold px-2 py-1 rounded ${
                    triggerFeedback.type === 'ok'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400'
                      : 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400'
                  }`}
                >
                  {triggerFeedback.text}
                </div>
              )}
            </div>
            {triggersState.triggers.map((tr) => (
              <div key={tr.id} className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{tr.title}</div>
                    <div className="text-[10px] text-slate-500">
                      {tr.kind} {tr.scheduleTimeIst ? `• ${tr.scheduleTimeIst} IST` : ''} • {tr.enabled ? 'Active' : 'Paused'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={triggerBusy}
                      onClick={async () => {
                        setTriggerBusy(true);
                        try {
                          await fetch('/api/expo/retailer/triggers', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              action: 'RUN_DRAFT_NOW',
                              listingId: listing.id,
                              triggerId: tr.id,
                              bypassQuietHours: true,
                            }),
                          });
                          await Promise.all([loadTriggers(), loadHistory()]);
                        } finally {
                          setTriggerBusy(false);
                        }
                      }}
                      className="px-2 py-1 rounded bg-teal-600 text-white text-[10px] font-bold"
                    >
                      Run Draft
                    </button>
                    <button
                      type="button"
                      disabled={triggerBusy}
                      onClick={async () => {
                        setTriggerBusy(true);
                        try {
                          await fetch('/api/expo/retailer/triggers', {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              listingId: listing.id,
                              triggerId: tr.id,
                              enabled: !tr.enabled,
                            }),
                          });
                          await loadTriggers();
                        } finally {
                          setTriggerBusy(false);
                        }
                      }}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-zinc-700 text-[10px] font-bold"
                    >
                      {tr.enabled ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      disabled={triggerBusy}
                      onClick={async () => {
                        setTriggerBusy(true);
                        try {
                          await fetch(
                            `/api/expo/retailer/triggers?listingId=${encodeURIComponent(listing.id)}&triggerId=${encodeURIComponent(tr.id)}`,
                            { method: 'DELETE' }
                          );
                          await loadTriggers();
                        } finally {
                          setTriggerBusy(false);
                        }
                      }}
                      className="px-2 py-1 rounded text-rose-600 text-[10px] font-bold hover:bg-rose-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {Array.isArray(tr.runs) && tr.runs.length > 0 && (
                  <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-100 dark:border-zinc-800">
                    Last run: <span className="font-bold">{tr.runs[0].status}</span> — {tr.runs[0].summary}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {auditOpen && (
          <div className="px-4 py-2.5 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 max-h-44 overflow-y-auto space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-black uppercase text-slate-500">
              <span>Approval Audit History ({auditCards.length})</span>
              <button type="button" onClick={() => setAuditOpen(false)} className="underline">Close</button>
            </div>
            {auditCards.length === 0 ? (
              <p className="text-[11px] text-slate-400">No approval cards recorded yet.</p>
            ) : (
              auditCards.map((c) => (
                <div key={c.id} className="p-2 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-[11px] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{c.summary}</div>
                    {c.denyReason && <div className="text-[10px] text-rose-600">Reason: {c.denyReason}</div>}
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 shrink-0">
                    {c.status}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {loading && messages.length === 0 && (
            <div className="flex items-center justify-center py-8 text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading shop chat...
            </div>
          )}

          {!loading && messages.length === 0 && (
            <div className="space-y-3 py-4">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 space-y-1.5">
                <div className="font-black text-teal-700 dark:text-teal-300">{t('retailAi.welcomeTitle', { brandName: listing?.brandName || 'your shop' })}</div>
                <p className="text-[11px] text-slate-500">
                  {t('retailAi.welcomeSubtitle')}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Aaj kitne QR scans aaye?',
                  'Products dikhao',
                  'Customers list dikhao',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="px-2.5 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 text-[11px] font-bold hover:bg-teal-100"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => {
            const isUser = m.role === 'user';
            const pending = m.pendingAction as any;
            const receiptSection = Array.isArray(m.toolCalls) ? m.toolCalls.find((t: any) => t?.receipt?.section)?.receipt?.section : null;

            return (
              <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-1.5`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 whitespace-pre-wrap break-words ${
                    isUser
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700'
                  }`}
                >
                  {m.imageUrl && (
                    <img src={m.imageUrl} alt="Attached" className="w-40 h-28 object-cover rounded-xl mb-1.5 border border-white/20" />
                  )}
                  <div>{m.content}</div>
                </div>

                {!isUser && pending?.toolName && pending?.approvalCardId ? (
                  <div className="max-w-[92%] p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wide text-amber-800 dark:text-amber-300">
                        Approval Card • 30m Expiry
                      </span>
                      {pending.expiresAt && (
                        <span className="text-[10px] text-amber-700/80">
                          Exp {new Date(pending.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-bold text-amber-950 dark:text-amber-100 whitespace-pre-wrap">
                      {pending.summary}
                    </div>
                    {pending.args?.customerPhone && (
                      <div className="text-[10px] text-slate-600 dark:text-zinc-300 bg-white/70 dark:bg-zinc-900/60 px-2.5 py-1.5 rounded-lg">
                        Recipient: <strong>{pending.args.customerName || 'Customer'}</strong> ({pending.args.customerPhone})
                      </div>
                    )}

                    {editingCardId === pending.approvalCardId ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={editCardText}
                          onChange={(e) => setEditCardText(e.target.value)}
                          className="w-full text-[11px] p-2 rounded-lg border border-amber-300 bg-white dark:bg-zinc-900"
                          placeholder="Edit message or label..."
                        />
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            disabled={sending || !editCardText.trim()}
                            onClick={() =>
                              void handleApprovalCard(pending.approvalCardId, 'EDIT', { editedText: editCardText })
                            }
                            className="h-7 px-3 rounded-lg bg-teal-600 text-white text-[11px] font-bold"
                          >
                            Save &amp; Re-Confirm
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setEditingCardId(null)}
                            className="h-7 px-2.5 rounded-lg text-[11px]"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : denyingCardId === pending.approvalCardId ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={denyReasonText}
                          onChange={(e) => setDenyReasonText(e.target.value)}
                          placeholder="Optional reason for denying..."
                          className="w-full text-[11px] px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white dark:bg-zinc-900"
                        />
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            disabled={sending}
                            onClick={() =>
                              void handleApprovalCard(pending.approvalCardId, 'DENY', { reason: denyReasonText })
                            }
                            className="h-7 px-3 rounded-lg bg-rose-600 text-white text-[11px] font-bold"
                          >
                            Confirm Deny
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setDenyingCardId(null)}
                            className="h-7 px-2.5 rounded-lg text-[11px]"
                          >
                            Back
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          disabled={sending}
                          onClick={() => void handleApprovalCard(pending.approvalCardId, 'ALLOW')}
                          className="h-7 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] gap-1"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Allow
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={sending}
                          onClick={() => {
                            setDenyingCardId(pending.approvalCardId);
                            setDenyReasonText('');
                          }}
                          className="h-7 px-3 rounded-lg text-[11px] font-bold text-rose-700 border-rose-200"
                        >
                          Deny
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={sending}
                          onClick={() => {
                            setEditingCardId(pending.approvalCardId);
                            setEditCardText(
                              String(pending.args?.message || pending.args?.offerLabel || pending.args?.name || pending.summary || '')
                            );
                          }}
                          className="h-7 px-3 rounded-lg text-[11px] font-bold"
                        >
                          Edit
                        </Button>
                      </div>
                    )}
                  </div>
                ) : !isUser && pending?.toolName ? (
                  <div className="max-w-[88%] p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 space-y-2">
                    <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200">{pending.summary}</div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        disabled={sending}
                        onClick={() => handleConfirm(m.id, true)}
                        className="h-7 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" /> {t('retailAi.confirmApprove')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={sending}
                        onClick={() => handleConfirm(m.id, false)}
                        className="h-7 px-3 rounded-lg text-[11px] font-bold"
                      >
                        {t('common.cancel')}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {!isUser && receiptSection && (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateSection(receiptSection);
                      onClose();
                    }}
                    className="text-[11px] font-bold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" /> {t('retailAi.openSection')}
                  </button>
                )}
              </div>
            );
          })}
          {sending && (
            <div className="flex items-center gap-2 text-slate-500 text-[11px]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('retailAi.thinking')}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Footer composer */}
        <div className="p-3 border-t border-slate-200 dark:border-zinc-800 space-y-2 bg-white dark:bg-zinc-900">
          {errorMsg && (
            <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">{errorMsg}</div>
          )}
          {attachedUrl && (
            <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200">
              <div className="flex items-center gap-2 min-w-0">
                <img src={attachedUrl} alt="Preview" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                <span className="text-[11px] font-bold truncate">Photo attached</span>
              </div>
              <button type="button" onClick={() => setAttachedUrl(null)} className="text-rose-600 p-1">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadPhoto(f);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={uploading || sending}
              onClick={() => fileRef.current?.click()}
              className="h-9 w-9 p-0 rounded-xl shrink-0"
              title="Attach product or gallery photo"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
            </Button>
            <input
              type="text"
              placeholder={t('retailAi.inputPlaceholder')}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 text-xs"
            />
            <Button
              type="button"
              disabled={sending || (!input.trim() && !attachedUrl)}
              onClick={() => handleSend()}
              className="h-9 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white shrink-0"
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
