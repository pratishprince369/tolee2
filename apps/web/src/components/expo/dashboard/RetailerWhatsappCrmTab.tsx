'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Pencil,
  Phone,
  Search,
  StickyNote,
  Trash2,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

interface CrmCustomer {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  source: string | null;
  tags: string[];
  whatsappOptIn: boolean;
  notes: string | null;
  lastInteractionAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface WhatsappStatusInfo {
  connectionStatus: string;
  displayPhone: string | null;
  mode: string | null;
}

interface Props {
  listing: { id: string; businessName?: string | null };
  entitlementState?: unknown;
}

export function RetailerWhatsappCrmTab({ listing }: Props) {
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [whatsappStatus, setWhatsappStatus] = useState<WhatsappStatusInfo>({
    connectionStatus: 'DISCONNECTED',
    displayPhone: null,
    mode: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteFeedback, setNoteFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fetchCrmData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/expo/retailer/whatsapp-crm?listingId=${encodeURIComponent(listing.id)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setError(data?.error || 'Failed to load WhatsApp CRM customers');
        setCustomers([]);
        return;
      }
      const list: CrmCustomer[] = Array.isArray(data.customers) ? data.customers : [];
      setCustomers(list);
      if (data.whatsappStatus) {
        setWhatsappStatus(data.whatsappStatus);
      }
      setSelectedId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list.length > 0 ? list[0].id : null;
      });
    } catch {
      setError('Network error while loading WhatsApp CRM');
    } finally {
      setLoading(false);
    }
  }, [listing.id]);

  useEffect(() => {
    void fetchCrmData();
  }, [fetchCrmData]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q)
    );
  }, [customers, searchQuery]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) || null,
    [customers, selectedId]
  );

  useEffect(() => {
    setIsEditingNote(false);
    setNoteDraft(selectedCustomer?.notes || '');
    setNoteFeedback(null);
  }, [selectedCustomer?.id, selectedCustomer?.notes]);

  const handleSaveNote = async (nextNotes: string | null) => {
    if (!selectedCustomer || savingNote) return;
    setSavingNote(true);
    setNoteFeedback(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp-crm', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          customerId: selectedCustomer.id,
          notes: nextNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.customer) {
        setNoteFeedback({ type: 'err', text: data?.error || 'Could not save note' });
        return;
      }
      const updated: CrmCustomer = data.customer;
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setIsEditingNote(false);
      setNoteDraft(updated.notes || '');
      setNoteFeedback({
        type: 'ok',
        text: updated.notes ? 'Note saved.' : 'Note deleted.',
      });
    } catch {
      setNoteFeedback({ type: 'err', text: 'Network error while saving note' });
    } finally {
      setSavingNote(false);
    }
  };

  const isConnected = whatsappStatus.connectionStatus === 'CONNECTED';

  return (
    <div className="space-y-4">
      {/* Header + Read-Only Evolution Go Status */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-emerald-600" />
            <h2 className="text-lg font-bold text-slate-900">WhatsApp CRM</h2>
            <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              Phase 1
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            View your shop customers and manage internal CRM notes. Messaging &amp; shoot stay in 8. WhatsApp Shoot.
          </p>
        </div>

        <div
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium self-start sm:self-auto ${
            isConnected
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
          title="Read-only Evolution Go WhatsApp connection status"
        >
          {isConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          <span>
            WhatsApp: {isConnected ? 'Paired' : 'Not Paired'}
            {whatsappStatus.displayPhone ? ` (${whatsappStatus.displayPhone})` : ''}
          </span>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-3 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchCrmData()}
            className="text-xs font-semibold underline ml-3"
          >
            Retry
          </button>
        </div>
      )}

      {/* 2-Pane wacrm-inspired Workspace */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[520px]">
        {/* Left Pane: Search + Customer List (hidden on mobile when a customer is selected) */}
        <div
          className={`md:col-span-5 lg:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col ${
            selectedCustomer ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-slate-200 bg-slate-50/70">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, phone, or notes..."
                className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 px-0.5">
              <span>{filteredCustomers.length} customer{filteredCustomers.length === 1 ? '' : 's'}</span>
              <span>Read-only list</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto max-h-[480px] divide-y divide-slate-100">
            {loading ? (
              <div className="p-8 flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                <span>Loading customers...</span>
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {customers.length === 0
                  ? 'No customers found yet. Add customers in 6. Customer Management.'
                  : 'No customers match your search.'}
              </div>
            ) : (
              filteredCustomers.map((customer) => {
                const active = customer.id === selectedId;
                const initial = (customer.name || customer.phone || '?').trim().charAt(0).toUpperCase();
                return (
                  <button
                    key={customer.id}
                    type="button"
                    onClick={() => setSelectedId(customer.id)}
                    className={`w-full text-left px-3.5 py-3 transition-colors flex items-start gap-3 ${
                      active ? 'bg-emerald-50/80 border-l-4 border-l-emerald-600' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-full bg-slate-200 text-slate-700 font-semibold text-sm flex items-center justify-center shrink-0">
                      {initial}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-slate-900 truncate">
                          {customer.name || 'Unnamed Customer'}
                        </span>
                        {customer.notes && (
                          <StickyNote
                            className="w-3.5 h-3.5 text-amber-500 shrink-0"
                            aria-label="Has note"
                          />
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{customer.phone}</p>
                      {customer.notes && (
                        <p className="text-[11px] text-slate-500 truncate mt-1 bg-amber-50/70 px-1.5 py-0.5 rounded">
                          {customer.notes}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Customer Profile (Read-Only) + Internal Notes CRUD */}
        <div
          className={`md:col-span-7 lg:col-span-8 flex flex-col bg-slate-50/40 ${
            selectedCustomer ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedCustomer ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
              <User className="w-10 h-10 mb-2 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">Select a customer</p>
              <p className="text-xs text-slate-400 mt-1">
                Choose a customer from the left list to view details and manage CRM notes.
              </p>
            </div>
          ) : (
            <div className="p-4 sm:p-6 space-y-5 flex-1">
              {/* Mobile Back Button */}
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="md:hidden inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-3 py-1.5 rounded-lg"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Customer List
              </button>

              {/* Read-Only Customer Header */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900">
                      {selectedCustomer.name || 'Unnamed Customer'}
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 mt-1">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        {selectedCustomer.phone}
                      </span>
                      {selectedCustomer.email && <span>{selectedCustomer.email}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedCustomer.source && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {selectedCustomer.source}
                      </span>
                    )}
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                        selectedCustomer.whatsappOptIn
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {selectedCustomer.whatsappOptIn ? 'WhatsApp Opt-In' : 'Opt-Out'}
                    </span>
                  </div>
                </div>

                {selectedCustomer.tags && selectedCustomer.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedCustomer.tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[11px] px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Customer Notes Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StickyNote className="w-4 h-4 text-amber-500" />
                    <h4 className="text-sm font-bold text-slate-900">Customer Notes</h4>
                  </div>

                  {!isEditingNote && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNoteDraft(selectedCustomer.notes || '');
                          setIsEditingNote(true);
                          setNoteFeedback(null);
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {selectedCustomer.notes ? 'Edit Note' : 'Add Note'}
                      </button>
                      {selectedCustomer.notes && (
                        <button
                          type="button"
                          disabled={savingNote}
                          onClick={() => void handleSaveNote(null)}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {noteFeedback && (
                  <div
                    className={`text-xs px-3 py-2 rounded-lg flex items-center gap-1.5 ${
                      noteFeedback.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-red-50 text-red-700 border border-red-200'
                    }`}
                  >
                    {noteFeedback.type === 'ok' && <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>{noteFeedback.text}</span>
                  </div>
                )}

                {isEditingNote ? (
                  <div className="space-y-2.5">
                    <textarea
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      maxLength={4000}
                      rows={5}
                      placeholder="Write internal shop notes about this customer (preferences, follow-up, order history)..."
                      className="w-full text-sm p-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-400">{noteDraft.length}/4000</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={savingNote}
                          onClick={() => {
                            setIsEditingNote(false);
                            setNoteDraft(selectedCustomer.notes || '');
                          }}
                          className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingNote}
                          onClick={() => void handleSaveNote(noteDraft)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {savingNote && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Save Note
                        </button>
                      </div>
                    </div>
                  </div>
                ) : selectedCustomer.notes ? (
                  <div className="text-sm text-slate-700 whitespace-pre-wrap bg-amber-50/50 border border-amber-100 rounded-lg p-3.5">
                    {selectedCustomer.notes}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic py-2">
                    No internal notes yet. Click &ldquo;Add Note&rdquo; to save follow-up details for this customer.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
