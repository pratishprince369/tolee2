'use client';

import React, { useEffect, useState } from 'react';
import { X, Sparkles, Loader2, RefreshCw, CheckCircle2 } from 'lucide-react';
import { normalizeIndianMobileInput, validateLeadName } from '@/lib/standeeLeadValidation';
import { useLanguage } from '@/components/LanguageProvider';

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=in.tolee.app';
const SALON_SERVICE_SLUG = 'she-and-he-family-salon';

const SALON_SERVICE_GROUPS = [
  {
    category: 'Hair Treatments',
    options: [
      { value: 'hair-treatments-smoothing', label: 'Smoothing' },
      { value: 'hair-treatments-botox', label: 'Botox' },
      { value: 'hair-treatments-nanoplastia', label: 'Nanoplastia' },
    ],
  },
  {
    category: 'Hair Spa',
    options: [
      { value: 'hair-spa-loreal', label: "L'Oreal" },
      { value: 'hair-spa-keratine', label: 'Keratine' },
      { value: 'hair-spa-botox', label: 'Botox' },
      { value: 'hair-spa-dandruff', label: 'Dandruff' },
      { value: 'hair-spa-luxury', label: 'Luxury Hair Spa' },
    ],
  },
  {
    category: 'Hair Wash',
    options: [
      { value: 'hair-wash-normal', label: 'Normal Hair Wash' },
      { value: 'hair-wash-sulfate-free', label: 'Sulfate Free Hair Wash' },
      { value: 'hair-wash-dandruff-hairfall', label: 'Dandruff / Hairfall Shampoo Wash' },
    ],
  },
  {
    category: 'Relaxation',
    options: [
      { value: 'relaxation-relaxation', label: 'Relaxation' },
      { value: 'relaxation-head-massage', label: 'Head Massage' },
    ],
  },
  {
    category: 'Waxing',
    options: [
      { value: 'waxing-stripless', label: 'Stripless Wax' },
      { value: 'waxing-honey', label: 'Honey Wax' },
      { value: 'waxing-premium', label: 'Premium Wax' },
    ],
  },
  {
    category: 'Skin',
    options: [
      { value: 'skin-facials', label: 'Facials' },
      { value: 'skin-cleanup', label: 'Cleanup' },
      { value: 'skin-threading', label: 'Threading' },
    ],
  },
] as const;

const SALON_SERVICE_MAP = new Map<string, { category: string; name: string }>(
  SALON_SERVICE_GROUPS.flatMap((group) =>
    group.options.map((opt): [string, { category: string; name: string }] => [
      opt.value,
      { category: group.category, name: opt.label },
    ])
  )
);

interface StandeeLeadPopupProps {
  listingId: string;
  slug?: string;
  brandName: string;
  logoUrl?: string | null;
  qrStandeeCode?: string | null;
  isOwner?: boolean;
}

export function StandeeLeadPopup({
  listingId,
  slug,
  brandName,
  logoUrl,
  qrStandeeCode,
  isOwner = false,
}: StandeeLeadPopupProps) {
  const { t } = useLanguage();
  const isSalonPopup = slug === SALON_SERVICE_SLUG;
  const storageKey = `tolee_lead_${listingId}`;
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedServiceValue, setSelectedServiceValue] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOwner) return;
    try {
      if (localStorage.getItem(storageKey) === 'submitted') {
        setIsSubmitted(true);
        return;
      }
    } catch {}

    // Show modal within 1 second (400ms) without waiting for heavy media
    const timer = setTimeout(() => {
      setIsOpen(true);
    }, 400);
    return () => clearTimeout(timer);
  }, [storageKey, isOwner]);

  if (isOwner || isSubmitted) return null;

  const submitLead = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setValidationError(null);
    setSaveError(null);

    const nameCheck = validateLeadName(name);
    if (!nameCheck.valid) {
      setValidationError(nameCheck.error || 'Sahi naam daalein.');
      return;
    }

    const phoneCheck = normalizeIndianMobileInput(phone);
    if (!phoneCheck.valid) {
      setValidationError(phoneCheck.error || 'Sahi 10-digit mobile number daalein.');
      return;
    }

    const selectedService = isSalonPopup ? SALON_SERVICE_MAP.get(selectedServiceValue) : undefined;
    if (isSalonPopup && !selectedService) {
      setValidationError('Please select a service');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/api/expo/enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId,
          customerName: nameCheck.name,
          mobileNumber: phoneCheck.digits10,
          source: 'Standee QR scan',
          qrStandeeCode: qrStandeeCode || undefined,
          ...(selectedService
            ? {
                serviceCategory: selectedService.category,
                serviceName: selectedService.name,
                productInterest: `${selectedService.category} — ${selectedService.name}`,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setSaveError('Save nahi ho paya, dobara try karo.');
        setIsSaving(false);
        return;
      }

      // Save succeeded -> mark per-shop flag -> redirect in same tab
      try {
        localStorage.setItem(storageKey, 'submitted');
      } catch {}
      setIsSubmitted(true);
      window.location.href = PLAY_STORE_URL;
    } catch {
      setSaveError('Save nahi ho paya, dobara try karo.');
      setIsSaving(false);
    }
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="standee-lead-title"
        >
          <div className="w-full max-w-[340px] sm:max-w-md bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-4 sm:p-6 relative overflow-hidden">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close"
              className="absolute top-3 right-3 p-1.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Shop Logo + Name */}
            <div className="flex items-center gap-3 pr-7">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={brandName}
                  className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-teal-600 text-white font-black flex items-center justify-center shrink-0">
                  {brandName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h2 id="standee-lead-title" className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {brandName}
                </h2>
                <p className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>Exclusive Shop Offers & Updates</span>
                </p>
              </div>
            </div>

            <p className="mt-3 text-xs sm:text-sm text-slate-700 dark:text-zinc-300 font-medium leading-snug">
              {t('standee.subtitle')}
            </p>

            <form onSubmit={submitLead} className="mt-3.5 space-y-2.5" noValidate>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-1">
                  Naam *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Apna naam likhein"
                  autoComplete="off"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-1">
                  Mobile Number (10-digit) *
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  autoComplete="off"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {isSalonPopup && (
                <div>
                  <label
                    htmlFor="standee-salon-service"
                    className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-1"
                  >
                    Service Select Karein *
                  </label>
                  <select
                    id="standee-salon-service"
                    value={selectedServiceValue}
                    onChange={(e) => setSelectedServiceValue(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="">Select a service</option>
                    {SALON_SERVICE_GROUPS.map((group) => (
                      <optgroup key={group.category} label={group.category}>
                        {group.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              )}

              {validationError && (
                <div className="text-xs font-semibold text-rose-600 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-1.5">
                  {validationError}
                </div>
              )}

              {saveError && (
                <div className="text-xs font-semibold text-rose-600 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2">
                  <span>{saveError}</span>
                  <button
                    type="button"
                    onClick={() => submitLead()}
                    disabled={isSaving}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-600 text-white text-[11px] font-bold shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Retry
                  </button>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                {t('standee.consent')}
              </p>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 h-10 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving…</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Submit &amp; Follow</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  disabled={isSaving}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
                >
                  Abhi nahi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating "Follow karo" button after dismissing popup */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="fixed bottom-4 right-4 z-[65] h-10 px-3.5 rounded-full bg-teal-600 hover:bg-teal-500 text-white text-xs font-extrabold shadow-lg inline-flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Follow karo</span>
        </button>
      )}
    </>
  );
}
