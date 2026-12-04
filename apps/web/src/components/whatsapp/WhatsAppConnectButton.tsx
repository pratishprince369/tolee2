'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';

interface WhatsAppStatusState {
  connected: boolean;
  phoneNumber: string | null;
}

export function WhatsAppConnectButton({ className = '' }: { className?: string }) {
  const [status, setStatus] = useState<WhatsAppStatusState>({
    connected: false,
    phoneNumber: null,
  });

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/status', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.connected === true && data.phoneNumber) {
        setStatus({ connected: true, phoneNumber: String(data.phoneNumber) });
      } else {
        setStatus({ connected: false, phoneNumber: null });
      }
    } catch {
      // On failure, never claim connected
      setStatus({ connected: false, phoneNumber: null });
    }
  }, []);

  useEffect(() => {
    refreshStatus();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshStatus();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const timer = setInterval(refreshStatus, 30000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      clearInterval(timer);
    };
  }, [refreshStatus]);

  const label = status.connected
    ? `WhatsApp Connected ✓ (${status.phoneNumber})`
    : 'WhatsApp Connect';

  return (
    <Link
      href="/whatsapp-dashboard"
      title={label}
      className={`h-8 rounded-xl px-2.5 sm:px-3 text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors shrink-0 whitespace-nowrap ${
        status.connected
          ? 'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500/40'
          : 'bg-[#25D366] hover:bg-[#1fb857] text-white'
      } ${className}`}
    >
      {/* WhatsApp Icon */}
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        className="w-3.5 h-3.5 shrink-0"
        aria-hidden="true"
      >
        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.77 14.01c-.24.68-1.4 1.3-1.94 1.38-.49.08-1.12.11-1.81-.11-.42-.13-.96-.31-1.65-.61-2.91-1.26-4.81-4.2-4.96-4.4-.15-.19-1.19-1.58-1.19-3.02 0-1.44.75-2.15 1.02-2.44.27-.29.58-.36.78-.36h.56c.18 0 .42-.07.66.5.24.58.82 2 .89 2.15.07.15.12.32.02.51-.1.19-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.29.76 1.26 1.64 2.04 1.13 1.01 2.08 1.32 2.38 1.47.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.7.8 1.99.95.29.15.49.22.56.34.07.12.07.7-.17 1.38z" />
      </svg>

      {status.connected ? (
        <>
          <span className="sm:hidden inline-flex items-center gap-0.5">
            <span>WA</span>
            <Check className="w-3 h-3" />
          </span>
          <span className="hidden sm:inline">{label}</span>
        </>
      ) : (
        <>
          <span className="sm:hidden">WhatsApp</span>
          <span className="hidden sm:inline">WhatsApp Connect</span>
        </>
      )}
    </Link>
  );
}
