'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react';

export interface GuidedTourStep {
  id: string;
  section: string;
  title: string;
  description: string;
  salesPitch: string;
}

export const EXPO_GUIDED_TOUR_STEPS: GuidedTourStep[] = [
  {
    id: 'welcome',
    section: 'overview',
    title: '1. Welcome to Tolee Expo',
    description: 'This interactive demo showcases Demo Fashion Store (Mumbai) with sample business metrics and tools.',
    salesPitch: 'Show the shop owner how their entire digital storefront, customer CRM, and local marketing live in one screen.',
  },
  {
    id: 'dashboard',
    section: 'overview',
    title: '2. Retailer Dashboard Overview',
    description: 'Track sample website visitors, product views, customer enquiries, QR scans, and scratch rewards at a glance.',
    salesPitch: 'Point out that every metric updates automatically as shoppers browse or scan their shop QR code.',
  },
  {
    id: 'micro-website',
    section: 'micro-website',
    title: '3. Business Micro Website',
    description: 'Edit brand logo, store timings, address, WhatsApp number, and special store offers live.',
    salesPitch: 'Demonstrate changing the business name or festive offer — updates reflect immediately on the public store page.',
  },
  {
    id: 'products-gallery',
    section: 'products-services',
    title: '4. Products and Gallery',
    description: 'Add, edit, or remove store products with pricing, discounts, and photo galleries.',
    salesPitch: 'Explain how shop owners can showcase new arrivals without hiring a web developer.',
  },
  {
    id: 'customers',
    section: 'customers',
    title: '5. Customer Management (CRM)',
    description: 'Every enquiry, QR follower, scratch card shopper, and walk-in customer is organized with opt-in flags.',
    salesPitch: 'Highlight how retailers stop losing customer phone numbers across paper notebooks.',
  },
  {
    id: 'tolee-shoot',
    section: 'tolee-shoot',
    title: '6. Tolee Shoot (Simulated Demo)',
    description: 'Preview sending targeted in-app broadcasts to opted-in customers & store followers.',
    salesPitch: 'In Demo Mode this simulates campaign delivery safely without messaging real users.',
  },
  {
    id: 'whatsapp-shoot',
    section: 'whatsapp-shoot',
    title: '7. WhatsApp Shoot (Demo Mode)',
    description: 'Preview WhatsApp promotional messages & template broadcasts. No real WhatsApp messages are sent in Demo.',
    salesPitch: 'Show how paid accounts connect Meta Cloud API or QR pairing to engage repeat buyers.',
  },
  {
    id: 'qr-standee',
    section: 'qr-standee',
    title: '8. QR Code Standee',
    description: 'Dedicated shop counter QR standee linking directly to Demo Fashion Store micro-website.',
    salesPitch: 'Walk-in shoppers scan at the billing counter to follow the store and send enquiries.',
  },
  {
    id: 'scratch-cards',
    section: 'scratch-cards',
    title: '9. Scratch Card Loyalty System',
    description: 'Issue demo reward cards by mobile number and let customers scratch interactively for DEMO-only codes.',
    salesPitch: 'Encourages repeat visits after every purchase with trackable redemption.',
  },
  {
    id: 'analytics',
    section: 'website-analytics',
    title: '10. Business & QR Analytics',
    description: 'Monitor daily visitors, product clicks, enquiries, and QR scan conversions using date filters.',
    salesPitch: 'Gives owners clear ROI proof each month (labeled SAMPLE DATA inside Demo Mode).',
  },
  {
    id: 'packages',
    section: 'package-details',
    title: '11. Package Comparison',
    description: 'Compare Silver, Gold, Platinum, and Diamond entitlements using live Super Admin pricing.',
    salesPitch: 'Switch demo preview tiers anytime and capture an interested shopkeeper lead before finishing!',
  },
];

export function ExpoGuidedDemoTour({
  stepIndex,
  onStepChange,
  onSkip,
  onOpenSection,
}: {
  stepIndex: number;
  onStepChange: (nextIdx: number) => void;
  onSkip: () => void;
  onOpenSection: (section: string) => void;
}) {
  const step = EXPO_GUIDED_TOUR_STEPS[stepIndex];
  if (!step) return null;

  const go = (idx: number) => {
    const clamped = Math.max(0, Math.min(EXPO_GUIDED_TOUR_STEPS.length - 1, idx));
    onStepChange(clamped);
    onOpenSection(EXPO_GUIDED_TOUR_STEPS[clamped].section);
  };

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-3xl bg-slate-900 text-white border border-amber-400/50 shadow-2xl p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950">
          <Sparkles className="w-3 h-3" />
          Guided Demo Tour ({stepIndex + 1}/{EXPO_GUIDED_TOUR_STEPS.length})
        </span>
        <button
          type="button"
          onClick={onSkip}
          title="Skip Tour"
          className="text-slate-400 hover:text-white p-1 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <h3 className="text-sm font-black text-white">{step.title}</h3>
        <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">{step.description}</p>
        <p className="text-[11px] text-amber-300 mt-1.5 font-semibold">
          Sales Tip: {step.salesPitch}
        </p>
      </div>

      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={onSkip}
          className="text-[11px] font-bold text-slate-400 hover:text-white underline"
        >
          Skip Tour
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => go(stepIndex - 1)}
            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>
          {stepIndex < EXPO_GUIDED_TOUR_STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => go(stepIndex + 1)}
              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSkip}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black"
            >
              Finish Tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
