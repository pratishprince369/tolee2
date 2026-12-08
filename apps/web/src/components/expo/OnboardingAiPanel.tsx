'use client';

import React, { useState } from 'react';
import { Bot, Send, Sparkles, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface OnboardingAiPanelProps {
  formData: Record<string, any>;
  currentStep: number;
  onApplyFields: (updates: Record<string, any>) => void;
  initialGreeting?: string;
}

export function OnboardingAiPanel({
  formData,
  currentStep,
  onApplyFields,
  initialGreeting,
}: OnboardingAiPanelProps) {
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([
    {
      role: 'assistant',
      content:
        initialGreeting ||
        'Namaste! Main aapka Retail AI Manager hoon. Apni shop ka naam, city, phone number, ya main offer batayein — main left side ka form live fill kar dunga.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const sendMessage = async (text?: string) => {
    const msgText = (text ?? input).trim();
    if (!msgText || busy) return;
    const nextMessages = [...messages, { role: 'user' as const, content: msgText }];
    setMessages(nextMessages);
    if (!text) setInput('');
    setBusy(true);
    try {
      const res = await fetch('/api/expo/retailer/ai-manager/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages, formData, currentStep }),
      });
      const d = await res.json().catch(() => null);
      if (d?.fieldUpdates && Object.keys(d.fieldUpdates).length > 0) {
        onApplyFields(d.fieldUpdates);
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: d?.reply || 'Form updated. You can edit any field on the left anytime.',
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'Network issue — please continue filling the form directly on the left.' },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200/80 dark:border-zinc-800 shadow-sm flex flex-col h-[580px] lg:sticky lg:top-6 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-slate-100 dark:border-zinc-800 flex items-center gap-2.5 bg-teal-50/60 dark:bg-teal-950/20">
        <div className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
          <Bot className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1">
            Retail AI Manager
            <Sparkles className="w-3 h-3 text-teal-600" />
          </div>
          <div className="text-[11px] text-slate-500 truncate">Live synced with your listing form</div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 text-xs">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`p-2.5 rounded-2xl max-w-[90%] whitespace-pre-wrap leading-relaxed ${
              m.role === 'user'
                ? 'ml-auto bg-teal-600 text-white font-medium'
                : 'bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-100'
            }`}
          >
            {m.content}
          </div>
        ))}
        {busy && (
          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" /> Updating form...
          </div>
        )}
      </div>

      <div className="px-3 pb-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => sendMessage('Write a catchy short and full description + offer label from my current shop info.')}
          className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-zinc-800 hover:bg-teal-50 text-slate-700 dark:text-zinc-200"
        >
          Auto-write descriptions
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => sendMessage('What required fields are still missing in my form?')}
          className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-zinc-800 hover:bg-teal-50 text-slate-700 dark:text-zinc-200"
        >
          Check missing fields
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="p-3 border-t border-slate-100 dark:border-zinc-800 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Tell AI Manager your shop details..."
          className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-900 dark:text-white"
        />
        <Button type="submit" disabled={busy || !input.trim()} size="sm" className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white h-9 px-3">
          <Send className="w-3.5 h-3.5" />
        </Button>
      </form>
    </div>
  );
}
