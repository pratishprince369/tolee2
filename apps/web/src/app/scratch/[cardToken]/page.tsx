'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Gift, Sparkles, CheckCircle2, Clock, Store, Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function CustomerScratchCardPage() {
  const params = useParams<{ cardToken: string }>();
  const [card, setCard] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scratching, setScratching] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const strokesRef = useRef(0);

  const loadCard = async () => {
    if (!params?.cardToken) return;
    try {
      const res = await fetch(`/api/scratch/${encodeURIComponent(params.cardToken)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Scratch card not found.');
      } else {
        setCard(data.card);
      }
    } catch {
      setError('Unable to load scratch card.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCard();
  }, [params?.cardToken]);

  useEffect(() => {
    if (!card || card.status !== 'ISSUED' || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0, '#0f766e');
    grad.addColorStop(0.5, '#0d9488');
    grad.addColorStop(1, '#115e59');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SCRATCH HERE TO REVEAL', canvas.width / 2, canvas.height / 2 - 6);
    ctx.font = '13px sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText('Swipe or drag across the card', canvas.width / 2, canvas.height / 2 + 20);
  }, [card]);

  const completeScratch = async () => {
    if (!params?.cardToken || scratching || card?.status !== 'ISSUED') return;
    setScratching(true);
    try {
      const res = await fetch(`/api/scratch/${encodeURIComponent(params.cardToken)}/scratch`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success) {
        setCard((prev: any) => ({
          ...prev,
          status: data.status,
          reward: data.reward,
          claimCode: data.claimCode,
          scratchedAt: data.scratchedAt,
        }));
      } else {
        setError(data.error || 'Unable to reveal reward.');
      }
    } finally {
      setScratching(false);
    }
  };

  const handleScratchMove = (clientX: number, clientY: number) => {
    if (!isDrawingRef.current || !canvasRef.current || card?.status !== 'ISSUED') return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, 24, 0, Math.PI * 2);
    ctx.fill();
    strokesRef.current += 1;
    if (strokesRef.current >= 16) {
      completeScratch();
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">
        <Loader2 className="w-7 h-7 animate-spin text-teal-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-teal-950/30 to-slate-950 text-white flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-zinc-900/95 border border-zinc-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5 text-center">
        {error ? (
          <div className="space-y-4 py-6">
            <Gift className="w-12 h-12 text-rose-400 mx-auto" />
            <h1 className="text-xl font-black">Scratch Card Unavailable</h1>
            <p className="text-xs text-zinc-400">{error}</p>
            <Link href="/expo" className="inline-block px-5 py-2.5 rounded-xl bg-teal-600 text-xs font-bold">
              Explore Tolee Expo
            </Link>
          </div>
        ) : card ? (
          <>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 text-[11px] font-black uppercase">
                <Store className="w-3.5 h-3.5" />
                <span>{card.brandName}</span>
              </div>
              {card.isDemo && (
                <div className="mt-2 p-2 rounded-xl bg-amber-400 text-slate-950 text-[11px] font-black uppercase tracking-wide">
                  DEMO REWARD — NOT VALID FOR REAL PURCHASES
                </div>
              )}
              <h1 className="text-xl font-black mt-2">{card.campaignName}</h1>
              <p className="text-xs text-zinc-400">
                Hello {card.customerName || 'Customer'} • Valid until {new Date(card.expiresAt).toLocaleDateString('en-IN')}
              </p>
            </div>

            {card.status === 'ISSUED' ? (
              <div className="space-y-3">
                <div className="relative w-full h-52 rounded-2xl overflow-hidden border-2 border-teal-500/40 bg-zinc-950 flex items-center justify-center select-none touch-none">
                  <div className="text-zinc-500 text-xs font-bold px-6">
                    Scratch the foil layer to unlock your verified store reward
                  </div>
                  <canvas
                    ref={canvasRef}
                    width={360}
                    height={208}
                    onMouseDown={() => { isDrawingRef.current = true; }}
                    onMouseUp={() => { isDrawingRef.current = false; }}
                    onMouseLeave={() => { isDrawingRef.current = false; }}
                    onMouseMove={(e) => handleScratchMove(e.clientX, e.clientY)}
                    onTouchStart={() => { isDrawingRef.current = true; }}
                    onTouchEnd={() => { isDrawingRef.current = false; }}
                    onTouchMove={(e) => {
                      const t = e.touches[0];
                      if (t) handleScratchMove(t.clientX, t.clientY);
                    }}
                    className="absolute inset-0 w-full h-full cursor-crosshair"
                  />
                </div>
                <Button
                  onClick={completeScratch}
                  disabled={scratching}
                  className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold"
                >
                  {scratching ? 'Revealing...' : 'Tap to Complete Scratch & Reveal Reward'}
                </Button>
              </div>
            ) : card.status === 'EXPIRED' ? (
              <div className="p-6 rounded-2xl bg-zinc-950 border border-zinc-800 space-y-2">
                <Clock className="w-10 h-10 text-amber-400 mx-auto" />
                <h2 className="font-black text-base">Offer Expired</h2>
                <p className="text-xs text-zinc-400">This scratch card expired on {new Date(card.expiresAt).toLocaleDateString('en-IN')}.</p>
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-gradient-to-br from-emerald-950/70 to-zinc-950 border border-emerald-500/40 space-y-3">
                <Sparkles className="w-9 h-9 text-amber-400 mx-auto" />
                <div className="text-[11px] uppercase font-black text-emerald-300">
                  {card.status === 'REDEEMED' ? 'Reward Redeemed' : 'Congratulations! Reward Unlocked'}
                </div>
                <div className="text-2xl font-black text-white">{card.reward?.title}</div>
                <div className="text-sm font-bold text-amber-300">
                  {card.reward?.type === 'DISCOUNT_PCT'
                    ? `${card.reward.value}% OFF`
                    : card.reward?.type === 'FIXED_DISCOUNT'
                      ? `₹${card.reward.value} OFF`
                      : card.reward?.value}
                </div>

                {card.claimCode && (
                  <button
                    onClick={() => {
                      navigator?.clipboard?.writeText(card.claimCode);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }}
                    className="mx-auto inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black/50 border border-dashed border-emerald-400/60 font-mono font-black text-sm"
                  >
                    <span>CODE: {card.claimCode}</span>
                    <Copy className="w-3.5 h-3.5 text-emerald-300" />
                    {copiedCode && <span className="text-[10px] text-amber-300">Copied</span>}
                  </button>
                )}

                <p className="text-[11px] text-zinc-400">
                  {card.status === 'REDEEMED'
                    ? `Redeemed on ${new Date(card.redeemedAt).toLocaleString('en-IN')}`
                    : `Show this code at ${card.brandName} store counter to redeem once.`}
                </p>
              </div>
            )}

            {card.rulesText && (
              <p className="text-[11px] text-zinc-500 border-t border-zinc-800 pt-3">
                Terms: {card.rulesText}
              </p>
            )}

            <Link
              href={`/expo/${card.brandSlug}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-400 hover:underline"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Visit {card.brandName} Micro-Website</span>
            </Link>
          </>
        ) : null}
      </div>
    </div>
  );
}
