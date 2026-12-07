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

  useEffect(() => {
    if (open && listing?.id) {
      loadHistory();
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
            <button type="button" onClick={handleClearChat} title="Clear chat" className="p-1.5 rounded-lg hover:bg-teal-500">
              <Trash2 className="w-4 h-4" />
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-teal-500">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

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

                {!isUser && pending?.toolName && (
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
                )}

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
