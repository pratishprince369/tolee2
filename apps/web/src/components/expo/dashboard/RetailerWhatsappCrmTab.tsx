'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  MessageSquare,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  Send,
  StickyNote,
  Tag,
  Trash2,
  Upload,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

interface TagDef {
  id: string;
  name: string;
  color: string;
}

const TAG_COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];

function isValidShootPhone(raw: string | null | undefined): boolean {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

interface CsvPreviewRow {
  rowNum: number;
  name: string;
  phone: string;
  tags: string[];
  notes: string;
  status: 'valid' | 'duplicate' | 'invalid';
  reason?: string;
}

interface CrmCustomer {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  source: string | null;
  tags: string[];
  whatsappOptIn: boolean;
  notes: string | null;
  chatId: string | null;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  lastMessageFromMe: boolean;
  unreadCount: number;
  lastInteractionAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface CrmMessage {
  id: string;
  waMessageId: string;
  fromMe: boolean;
  senderName: string | null;
  text: string;
  mediaType: string;
  timestamp: string;
  isRead: boolean;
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

const POLL_INTERVAL_MS = 9000;

function formatShortTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

export function RetailerWhatsappCrmTab({ listing }: Props) {
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [messages, setMessages] = useState<CrmMessage[]>([]);
  const [whatsappStatus, setWhatsappStatus] = useState<WhatsappStatusInfo>({
    connectionStatus: 'DISCONNECTED',
    displayPhone: null,
    mode: null,
  });
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteFeedback, setNoteFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Phase 3: Tags + Tag-wise Shoot
  const [tagDefs, setTagDefs] = useState<TagDef[]>([]);
  const [activeTagFilter, setActiveTagFilter] = useState<string>('');
  const [manageTagsOpen, setManageTagsOpen] = useState(false);
  const [tagFormName, setTagFormName] = useState('');
  const [tagFormColor, setTagFormColor] = useState('#10b981');
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagBusy, setTagBusy] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  const [shootModalOpen, setShootModalOpen] = useState(false);
  const [shootTag, setShootTag] = useState('');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [shootMessage, setShootMessage] = useState('');
  const [shootSpeed, setShootSpeed] = useState<'safe' | 'normal'>('safe');
  const [shootStep, setShootStep] = useState<'compose' | 'confirm' | 'running'>('compose');
  const [shootConfirmed, setShootConfirmed] = useState(false);
  const [shootCap, setShootCap] = useState<{ dailyCap: number; remainingToday: number; remainingHour: number } | null>(null);
  const [shootError, setShootError] = useState<string | null>(null);
  const [shootStatus, setShootStatus] = useState<{ sent: number; failed: number; total: number; done: boolean; current?: string } | null>(null);
  const shootAbortRef = useRef(false);

  // Phase 4: CSV Import
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvPreview, setCsvPreview] = useState<CsvPreviewRow[]>([]);
  const [csvDuplicateMode, setCsvDuplicateMode] = useState<'skip' | 'update'>('skip');
  const [csvFileError, setCsvFileError] = useState<string | null>(null);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvResult, setCsvResult] = useState<{ imported: number; updated: number; skipped: number; invalid: number } | null>(null);

  const webhookEnsuredRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fetchCrmData = useCallback(
    async (opts?: { silent?: boolean; sync?: boolean; targetCustomerId?: string | null }) => {
      const silent = Boolean(opts?.silent);
      const doSync = Boolean(opts?.sync);
      const activeCustomerId = opts?.targetCustomerId !== undefined ? opts.targetCustomerId : selectedId;

      if (doSync) {
        setSyncing(true);
        setSyncNotice(null);
      } else if (!silent) {
        setLoading(true);
      }
      if (!silent) setError(null);

      try {
        const params = new URLSearchParams({ listingId: listing.id });
        if (activeCustomerId) params.set('customerId', activeCustomerId);
        if (doSync) {
          params.set('sync', '1');
        } else if (!webhookEnsuredRef.current) {
          params.set('ensureWebhook', '1');
          webhookEnsuredRef.current = true;
        }

        const res = await fetch(`/api/expo/retailer/whatsapp-crm?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          if (!silent) {
            setError(data?.error || 'Failed to load WhatsApp CRM');
            setCustomers([]);
          }
          return;
        }

        const list: CrmCustomer[] = Array.isArray(data.customers) ? data.customers : [];
        setCustomers(list);
        if (Array.isArray(data.tagDefs)) {
          setTagDefs(data.tagDefs);
        }
        if (data.whatsappStatus) {
          setWhatsappStatus(data.whatsappStatus);
        }
        if (Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
        if (doSync && data.syncSummary) {
          setSyncNotice(
            `Synced ${data.syncSummary.syncedChats} chats & ${data.syncSummary.syncedMessages} messages.`
          );
        }

        setSelectedId((prev) => {
          if (prev && list.some((c) => c.id === prev)) return prev;
          return list.length > 0 ? list[0].id : null;
        });
      } catch {
        if (!silent) {
          setError('Network error while loading WhatsApp CRM');
        }
      } finally {
        if (doSync) setSyncing(false);
        if (!silent) setLoading(false);
      }
    },
    [listing.id, selectedId]
  );

  // Initial load (no auto history sync; webhook ensured once)
  useEffect(() => {
    webhookEnsuredRef.current = false;
    void fetchCrmData({ silent: false, sync: false, targetCustomerId: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing.id]);

  // Load selected customer's messages on selection change
  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    void fetchCrmData({ silent: true, sync: false, targetCustomerId: selectedId });
  }, [selectedId, fetchCrmData]);

  // DB-only polling every 9s ONLY while browser tab is visible
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchCrmData({ silent: true, sync: false });
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchCrmData({ silent: true, sync: false });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchCrmData]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedId]);

  const tagColorMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const td of tagDefs) m.set(td.name, td.color);
    return m;
  }, [tagDefs]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (activeTagFilter && !(c.tags || []).includes(activeTagFilter)) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q) ||
        (c.lastMessageText || '').toLowerCase().includes(q) ||
        (c.tags || []).some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [customers, searchQuery, activeTagFilter]);

  const tagShootCandidates = useMemo(() => {
    if (!shootTag) return { valid: [] as CrmCustomer[], excludedCount: 0 };
    const inTag = customers.filter((c) => (c.tags || []).includes(shootTag));
    const valid = inTag.filter((c) => c.whatsappOptIn && isValidShootPhone(c.phone));
    return { valid, excludedCount: inTag.length - valid.length };
  }, [customers, shootTag]);

  const checkedShootRecipients = useMemo(
    () => tagShootCandidates.valid.filter((c) => checkedIds.includes(c.id)),
    [tagShootCandidates.valid, checkedIds]
  );

  const preview3Samples = useMemo(() => {
    const tpl = shootMessage.trim() || `Hello {{name}}, check out ${listing.businessName || 'our shop'}!`;
    return checkedShootRecipients.slice(0, 3).map((c) => ({
      name: c.name || 'Customer',
      phone: c.phone,
      text: tpl.replace(/\{\{name\}\}/gi, c.name || 'Customer'),
    }));
  }, [checkedShootRecipients, shootMessage, listing.businessName]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) || null,
    [customers, selectedId]
  );

  useEffect(() => {
    setIsEditingNote(false);
    setNoteDraft(selectedCustomer?.notes || '');
    setNoteFeedback(null);
    setReplyError(null);
  }, [selectedCustomer?.id]);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || sendingReply) return;
    const text = replyText.trim();
    if (!text) return;

    setSendingReply(true);
    setReplyError(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp-crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          customerId: selectedCustomer.id,
          messageText: text,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.message) {
        setReplyError(data?.error || 'Could not send WhatsApp reply');
        return;
      }

      const savedMsg: CrmMessage = data.message;
      setReplyText('');
      setMessages((prev) =>
        prev.some((m) => m.waMessageId === savedMsg.waMessageId || m.id === savedMsg.id)
          ? prev
          : [...prev, savedMsg]
      );
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === selectedCustomer.id
            ? {
                ...c,
                lastMessageText: savedMsg.text,
                lastMessageAt: savedMsg.timestamp,
                lastMessageFromMe: true,
                unreadCount: 0,
              }
            : c
        )
      );
    } catch {
      setReplyError('Network error while sending reply');
    } finally {
      setSendingReply(false);
    }
  };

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
      const updated = data.customer as Partial<CrmCustomer> & { id: string; notes: string | null };
      setCustomers((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...c, notes: updated.notes } : c))
      );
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

  const handleToggleCustomerTag = async (tagName: string) => {
    if (!selectedCustomer || tagBusy) return;
    const current = selectedCustomer.tags || [];
    const nextTags = current.includes(tagName)
      ? current.filter((t) => t !== tagName)
      : [...current, tagName];
    setTagBusy(true);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp-crm', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId: listing.id, customerId: selectedCustomer.id, tags: nextTags }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data?.customer) {
        setCustomers((prev) => prev.map((c) => (c.id === selectedCustomer.id ? { ...c, tags: data.customer.tags || nextTags } : c)));
      }
    } finally {
      setTagBusy(false);
    }
  };

  const handleSaveTagDef = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = tagFormName.trim();
    if (!name || tagBusy) return;
    setTagBusy(true);
    setTagError(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp-crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: editingTagId ? 'UPDATE_TAG' : 'CREATE_TAG',
          listingId: listing.id,
          tagId: editingTagId || undefined,
          name,
          color: tagFormColor,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setTagError(data?.error || 'Could not save tag');
        return;
      }
      setTagFormName('');
      setEditingTagId(null);
      await fetchCrmData({ silent: true });
    } finally {
      setTagBusy(false);
    }
  };

  const handleDeleteTagDef = async (tagId: string) => {
    if (tagBusy) return;
    setTagBusy(true);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp-crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'DELETE_TAG', listingId: listing.id, tagId }),
      });
      if (res.ok) {
        await fetchCrmData({ silent: true });
      }
    } finally {
      setTagBusy(false);
    }
  };

  const openTagShootModal = async (initialTag?: string) => {
    const firstTag = initialTag || activeTagFilter || tagDefs[0]?.name || '';
    setShootTag(firstTag);
    const initialValid = customers
      .filter((c) => (c.tags || []).includes(firstTag) && c.whatsappOptIn && isValidShootPhone(c.phone))
      .map((c) => c.id);
    setCheckedIds(initialValid);
    setShootStep('compose');
    setShootConfirmed(false);
    setShootError(null);
    setShootStatus(null);
    setShootModalOpen(true);
    const res = await fetch(`/api/expo/retailer/whatsapp?listingId=${encodeURIComponent(listing.id)}`, { cache: 'no-store' }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (data?.antiBlockStats) {
      setShootCap(data.antiBlockStats);
    }
  };

  const startTagShoot = async () => {
    if (!shootConfirmed || checkedShootRecipients.length === 0 || !shootMessage.trim()) return;
    setShootError(null);
    setShootStep('running');
    shootAbortRef.current = false;

    try {
      const initRes = await fetch('/api/expo/retailer/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'INIT_CAMPAIGN',
          listingId: listing.id,
          title: `Tag Shoot: ${shootTag}`,
          message: shootMessage.trim(),
          targetType: 'SELECTED',
          selectedCustomerIds: checkedShootRecipients.map((c) => c.id),
        }),
      });
      const initData = await initRes.json().catch(() => null);
      if (!initRes.ok || !initData?.success || !Array.isArray(initData.recipients)) {
        setShootError(initData?.error || 'Could not start tag shoot.');
        setShootStep('confirm');
        return;
      }

      const queue: Array<{ id: string; recipientName?: string; recipient: string }> = initData.recipients;
      let sent = 0;
      let failed = 0;
      setShootStatus({ sent: 0, failed: 0, total: queue.length, done: false });
      const usedVariants: string[] = [];
      const usedGreetings: string[] = [];

      for (let i = 0; i < queue.length; i++) {
        if (shootAbortRef.current) break;
        const item = queue[i];
        setShootStatus({ sent, failed, total: queue.length, done: false, current: `${item.recipientName || 'Customer'} (${item.recipient})` });
        if (i > 0) {
          const minSec = shootSpeed === 'safe' ? 60 : 30;
          const maxSec = shootSpeed === 'safe' ? 150 : 60;
          const waitMs = (minSec + Math.floor(Math.random() * (maxSec - minSec + 1))) * 1000;
          await new Promise((r) => setTimeout(r, waitMs));
          if (shootAbortRef.current) break;
        }
        const stepRes = await fetch('/api/expo/retailer/whatsapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'SEND_CAMPAIGN_STEP',
            listingId: listing.id,
            shootId: initData.shootId,
            messageId: item.id,
            aiRewrite: true,
            usedVariants,
            usedGreetings,
            variationSeed: i + 1,
          }),
        });
        const stepData = await stepRes.json().catch(() => null);
        if (stepData?.delivered) sent++;
        else failed++;
        if (stepData?.variantUsed) usedVariants.push(stepData.variantUsed);
        if (stepData?.greetingUsed) usedGreetings.push(stepData.greetingUsed);
        if (stepData?.blockSignal) {
          setShootError(stepData.error || 'Shoot stopped due to WhatsApp rate-limit/block signal.');
          break;
        }
      }
      setShootStatus({ sent, failed, total: queue.length, done: true });
    } catch {
      setShootError('Network error during tag shoot.');
      setShootStep('confirm');
    }
  };

  const downloadSampleCsv = () => {
    const csv = 'Name,Phone,Tags,Notes\nRahul Sharma,9876543210,"VIP,Regular",Prefers evening calls\nPriya Patel,919812345678,New,Interested in bridal package\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'whatsapp-crm-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFileChange = async (file: File | null) => {
    setCsvFileError(null);
    setCsvResult(null);
    setCsvPreview([]);
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setCsvFileError('CSV file size must be 1 MB or less.');
      return;
    }
    const text = await file.text();
    const grid = parseCsvLines(text);
    if (grid.length < 2) {
      setCsvFileError('CSV must have a header row and at least 1 customer row.');
      return;
    }
    const header = grid[0].map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
    const nameIdx = header.findIndex((h) => h.includes('name'));
    const phoneIdx = header.findIndex((h) => h.includes('phone') || h.includes('mobile') || h.includes('number'));
    const tagsIdx = header.findIndex((h) => h.includes('tag'));
    const notesIdx = header.findIndex((h) => h.includes('note'));
    if (nameIdx === -1 || phoneIdx === -1) {
      setCsvFileError('CSV header must include Name and Phone columns.');
      return;
    }
    const dataRows = grid.slice(1);
    if (dataRows.length > 500) {
      setCsvFileError(`Too many rows (${dataRows.length}). Maximum 500 rows allowed per import.`);
      return;
    }

    const existingKeys = new Set(
      customers.map((c) => {
        const d = String(c.phone || '').replace(/\D/g, '');
        return d.length >= 10 ? d.slice(-10) : d;
      }).filter(Boolean)
    );
    const seenKeys = new Set<string>();

    const parsed: CsvPreviewRow[] = dataRows.map((cols, i) => {
      const name = (cols[nameIdx] || '').trim();
      const rawPhone = (cols[phoneIdx] || '').trim();
      const digits = rawPhone.replace(/\D/g, '');
      const key = digits.length >= 10 ? digits.slice(-10) : digits;
      const tags = tagsIdx >= 0 && cols[tagsIdx]
        ? cols[tagsIdx].split(',').map((t) => t.trim()).filter(Boolean)
        : [];
      const notes = notesIdx >= 0 ? (cols[notesIdx] || '').trim() : '';

      if (!name) {
        return { rowNum: i + 2, name, phone: rawPhone, tags, notes, status: 'invalid', reason: 'Empty name' };
      }
      if (digits.length < 10 || digits.length > 15) {
        return { rowNum: i + 2, name, phone: rawPhone, tags, notes, status: 'invalid', reason: 'Phone must be 10–15 digits' };
      }
      if (seenKeys.has(key) || existingKeys.has(key)) {
        seenKeys.add(key);
        return { rowNum: i + 2, name, phone: rawPhone, tags, notes, status: 'duplicate', reason: 'Duplicate phone' };
      }
      seenKeys.add(key);
      return { rowNum: i + 2, name, phone: rawPhone, tags, notes, status: 'valid' };
    });
    setCsvPreview(parsed);
  };

  const handleConfirmCsvImport = async () => {
    const rowsToSend = csvPreview.filter((r) => r.status === 'valid' || (r.status === 'duplicate' && csvDuplicateMode === 'update'));
    if (rowsToSend.length === 0 || csvImporting) return;
    setCsvImporting(true);
    setCsvFileError(null);
    try {
      const res = await fetch('/api/expo/retailer/whatsapp-crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'IMPORT_CSV',
          listingId: listing.id,
          duplicateMode: csvDuplicateMode,
          rows: rowsToSend.map((r) => ({ name: r.name, phone: r.phone, tags: r.tags, notes: r.notes })),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setCsvFileError(data?.error || 'CSV import failed.');
        return;
      }
      setCsvResult({
        imported: Number(data.imported || 0),
        updated: Number(data.updated || 0),
        skipped: Number(data.skipped || 0),
        invalid: Number(data.invalid || 0) + csvPreview.filter((r) => r.status === 'invalid').length,
      });
      await fetchCrmData({ silent: true });
    } finally {
      setCsvImporting(false);
    }
  };

  const isConnected = whatsappStatus.connectionStatus === 'CONNECTED';

  return (
    <div className="space-y-4">
      {/* Header + Sync + Read-Only Evolution Go Status */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-emerald-600" />
            <h2 className="text-lg font-bold text-slate-900">WhatsApp CRM</h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Live 1-to-1 customer inbox &amp; CRM notes using your paired shop WhatsApp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setCsvPreview([]);
              setCsvFileError(null);
              setCsvResult(null);
              setCsvDuplicateMode('skip');
              setCsvModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-600" />
            Import CSV
          </button>

          <button
            type="button"
            onClick={() => setManageTagsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Tag className="w-3.5 h-3.5 text-emerald-600" />
            Manage Tags
          </button>

          <button
            type="button"
            disabled={!isConnected}
            onClick={() => void openTagShootModal()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            title={isConnected ? 'Send safe paced shoot to a customer tag' : 'Pair WhatsApp in 8. WhatsApp Shoot first'}
          >
            <Send className="w-3.5 h-3.5" />
            Shoot to Tag
          </button>

          <button
            type="button"
            disabled={syncing || !isConnected}
            onClick={() => void fetchCrmData({ silent: true, sync: true })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
            title="Sync recent WhatsApp chats from Evolution Go"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing...' : 'Sync'}
          </button>

          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium ${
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
      </div>

      {syncNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl px-3.5 py-2 flex items-center justify-between">
          <span>{syncNotice}</span>
          <button type="button" onClick={() => setSyncNotice(null)} className="text-emerald-700">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-3 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchCrmData({ silent: false, sync: false })}
            className="text-xs font-semibold underline ml-3"
          >
            Retry
          </button>
        </div>
      )}

      {/* 2-Pane Live Inbox + Notes Workspace */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[580px]">
        {/* Left Pane: Search + Customer List */}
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
                placeholder="Search name, phone, or message..."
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
              <span>Live inbox</span>
            </div>
            {tagDefs.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTagFilter('')}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    !activeTagFilter
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  All
                </button>
                {tagDefs.map((tg) => {
                  const active = activeTagFilter === tg.name;
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() => setActiveTagFilter(active ? '' : tg.name)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        active ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: tg.color }} />
                      <span>{tg.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto max-h-[540px] divide-y divide-slate-100">
            {loading ? (
              <div className="p-8 flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                <span>Loading customers...</span>
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {customers.length === 0
                  ? 'No customers found yet. Incoming WhatsApp messages or customers from 6. Customer Management will appear here.'
                  : 'No customers match your search.'}
              </div>
            ) : (
              filteredCustomers.map((customer) => {
                const active = customer.id === selectedId;
                const initial = (customer.name || customer.phone || '?').trim().charAt(0).toUpperCase();
                const lastTime = formatShortTime(customer.lastMessageAt);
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
                        <div className="flex items-center gap-1.5 shrink-0">
                          {lastTime && <span className="text-[11px] text-slate-400">{lastTime}</span>}
                          {customer.notes && (
                            <StickyNote className="w-3 h-3 text-amber-500" aria-label="Has note" />
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{customer.phone}</p>
                      {(customer.tags || []).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {customer.tags.map((tg) => (
                            <span
                              key={tg}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-700"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: tagColorMap.get(tg) || '#10b981' }}
                              />
                              {tg}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <p className="text-xs text-slate-600 truncate">
                          {customer.lastMessageText
                            ? `${customer.lastMessageFromMe ? 'You: ' : ''}${customer.lastMessageText}`
                            : 'No messages yet'}
                        </p>
                        {customer.unreadCount > 0 && (
                          <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                            {customer.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Conversation View + 1-to-1 Reply + Customer Notes */}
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
                Choose a customer from the left list to view WhatsApp chat history, reply, and manage CRM notes.
              </p>
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-4 flex-1 flex flex-col">
              {/* Mobile Back Button */}
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="md:hidden inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-3 py-1.5 rounded-lg self-start"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Customer List
              </button>

              {/* Customer Header */}
              <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedCustomer.name || 'Unnamed Customer'}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 mt-0.5">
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

              {/* Customer Tags Assignment */}
              <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-600 inline-flex items-center gap-1 mr-1">
                  <Tag className="w-3.5 h-3.5 text-emerald-600" /> Tags:
                </span>
                {tagDefs.map((tg) => {
                  const assigned = (selectedCustomer.tags || []).includes(tg.name);
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      disabled={tagBusy}
                      onClick={() => void handleToggleCustomerTag(tg.name)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                        assigned
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                          : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: tg.color }} />
                      <span>{tg.name}</span>
                      {assigned && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                    </button>
                  );
                })}
              </div>

              {/* Conversation Thread + 1-to-1 Reply Box */}
              <div className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">WhatsApp Conversation</span>
                  <span className="text-[11px] text-slate-400">
                    {messages.length} message{messages.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="p-4 space-y-2.5 h-[260px] overflow-y-auto bg-slate-50/50">
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 px-4">
                      <p>No synced messages for this customer yet.</p>
                      <p className="mt-1">
                        New incoming messages appear automatically, or click <strong>Sync</strong> above to pull recent history.
                      </p>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-xl px-3 py-2 text-sm shadow-sm ${
                            m.fromMe
                              ? 'bg-emerald-600 text-white rounded-br-sm'
                              : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{m.text}</p>
                          <div
                            className={`text-[10px] mt-1 text-right ${
                              m.fromMe ? 'text-emerald-100' : 'text-slate-400'
                            }`}
                          >
                            {formatShortTime(m.timestamp)}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {replyError && (
                  <div className="px-3.5 py-2 bg-red-50 border-t border-red-200 text-xs text-red-700">
                    {replyError}
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleSendReply(e)}
                  className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    disabled={!isConnected || sendingReply}
                    placeholder={
                      isConnected
                        ? 'Type a 1-to-1 WhatsApp reply...'
                        : 'Pair WhatsApp in 8. WhatsApp Shoot to reply'
                    }
                    className="flex-1 text-sm px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 disabled:bg-slate-100 disabled:text-slate-400"
                  />
                  <button
                    type="submit"
                    disabled={!isConnected || sendingReply || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {sendingReply ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Send
                  </button>
                </form>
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
                      rows={4}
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

      {/* Manage Tags Modal */}
      {manageTagsOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-emerald-600" />
                Manage CRM Tags
              </h3>
              <button
                type="button"
                onClick={() => {
                  setManageTagsOpen(false);
                  setEditingTagId(null);
                  setTagFormName('');
                  setTagError(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveTagDef(e)} className="space-y-2.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={tagFormName}
                  onChange={(e) => setTagFormName(e.target.value)}
                  placeholder="Tag name (e.g. Bridal, Follow-up)"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 text-xs"
                />
                <button
                  type="submit"
                  disabled={tagBusy || !tagFormName.trim()}
                  className="h-9 px-3.5 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
                >
                  {editingTagId ? 'Update' : 'Add Tag'}
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500 mr-1">Colour:</span>
                {TAG_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setTagFormColor(col)}
                    className={`w-5 h-5 rounded-full border-2 ${tagFormColor === col ? 'border-slate-900 scale-110' : 'border-transparent'}`}
                    style={{ backgroundColor: col }}
                    aria-label={`Select color ${col}`}
                  />
                ))}
              </div>
              {tagError && <p className="text-xs text-rose-600 font-semibold">{tagError}</p>}
            </form>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {tagDefs.map((tg) => (
                <div key={tg.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: tg.color }} />
                    <span className="font-semibold text-slate-800 truncate">{tg.name}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTagId(tg.id);
                        setTagFormName(tg.name);
                        setTagFormColor(tg.color);
                      }}
                      className="p-1 text-slate-500 hover:text-slate-800"
                      title="Edit tag"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={tagBusy}
                      onClick={() => void handleDeleteTagDef(tg.id)}
                      className="p-1 text-rose-500 hover:text-rose-700"
                      title="Delete tag"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tag-Wise Shoot Modal (with Checked-Only + Preview 3 Samples + Exact Confirmation) */}
      {shootModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                <Send className="w-4 h-4 text-emerald-600" />
                Tag-wise WhatsApp Shoot
              </h3>
              <button
                type="button"
                onClick={() => {
                  if (shootStep === 'running' && !shootStatus?.done) {
                    shootAbortRef.current = true;
                  }
                  setShootModalOpen(false);
                }}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {shootCap && (
              <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 font-medium">
                Today&apos;s limit: <strong>{shootCap.dailyCap}</strong> • Remaining today: <strong>{shootCap.remainingToday}</strong> • Hourly left: <strong>{shootCap.remainingHour}</strong>
              </div>
            )}

            {shootError && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 rounded-lg px-3 py-2 font-semibold">
                {shootError}
              </div>
            )}

            {shootStep === 'compose' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Select Tag</label>
                  <select
                    value={shootTag}
                    onChange={(e) => {
                      const nextTag = e.target.value;
                      setShootTag(nextTag);
                      const validIds = customers
                        .filter((c) => (c.tags || []).includes(nextTag) && c.whatsappOptIn && isValidShootPhone(c.phone))
                        .map((c) => c.id);
                      setCheckedIds(validIds);
                    }}
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
                  >
                    {tagDefs.map((tg) => (
                      <option key={tg.id} value={tg.name}>{tg.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1">
                    <span>Checked Recipients ({checkedShootRecipients.length} of {tagShootCandidates.valid.length} valid)</span>
                    {tagShootCandidates.excludedCount > 0 && (
                      <span className="text-[10px] font-medium text-amber-700">
                        {tagShootCandidates.excludedCount} invalid/opted-out excluded
                      </span>
                    )}
                  </div>
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {tagShootCandidates.valid.length === 0 ? (
                      <p className="p-3 text-xs text-slate-400">No opted-in customers with valid 10–15 digit numbers in this tag.</p>
                    ) : (
                      tagShootCandidates.valid.map((c) => {
                        const checked = checkedIds.includes(c.id);
                        return (
                          <label key={c.id} className="px-3 py-1.5 flex items-center gap-2 text-xs cursor-pointer hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCheckedIds((prev) =>
                                  checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                                )
                              }
                            />
                            <span className="font-semibold text-slate-800 truncate">{c.name || 'Customer'}</span>
                            <span className="text-slate-500 ml-auto shrink-0">{c.phone}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Message (use {'{{name}}'})</label>
                  <textarea
                    rows={3}
                    value={shootMessage}
                    onChange={(e) => setShootMessage(e.target.value)}
                    placeholder="Hello {{name}}, special offer at our shop this weekend!"
                    className="w-full p-2.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Anti-Block Speed</label>
                    <select
                      value={shootSpeed}
                      onChange={(e) => setShootSpeed(e.target.value === 'normal' ? 'normal' : 'safe')}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                    >
                      <option value="safe">Safe (60–150s gap, Recommended)</option>
                      <option value="normal">Normal (30–60s gap)</option>
                    </select>
                  </div>
                </div>

                {preview3Samples.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <div className="text-[10px] font-black uppercase text-slate-500">Preview 3 Samples</div>
                    {preview3Samples.map((s, i) => (
                      <div key={i} className="text-[11px] text-slate-700">
                        <strong>{s.name} ({s.phone}):</strong> {s.text}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShootModalOpen(false)}
                    className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      checkedShootRecipients.length === 0 ||
                      !shootMessage.trim() ||
                      Boolean(shootCap && checkedShootRecipients.length > shootCap.remainingToday)
                    }
                    onClick={() => {
                      setShootConfirmed(false);
                      setShootStep('confirm');
                    }}
                    className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
                  >
                    Review &amp; Confirm ({checkedShootRecipients.length})
                  </button>
                </div>
              </div>
            )}

            {shootStep === 'confirm' && (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Confirm exact recipients for tag <strong>{shootTag}</strong> ({checkedShootRecipients.length} total • {shootSpeed === 'safe' ? 'Safe 60–150s' : 'Normal 30–60s'} pacing + AI rewrite + warm-up greeting):
                </div>
                <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {checkedShootRecipients.map((c, idx) => (
                    <div key={c.id} className="px-3 py-1.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{idx + 1}. {c.name || 'Customer'}</span>
                      <span className="text-slate-600">{c.phone}</span>
                    </div>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shootConfirmed}
                    onChange={(e) => setShootConfirmed(e.target.checked)}
                  />
                  <span>I confirm sending this WhatsApp shoot to these {checkedShootRecipients.length} recipient(s).</span>
                </label>
                <div className="flex justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShootStep('compose')}
                    className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={!shootConfirmed}
                    onClick={() => void startTagShoot()}
                    className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
                  >
                    Start Tag Shoot ({checkedShootRecipients.length})
                  </button>
                </div>
              </div>
            )}

            {shootStep === 'running' && shootStatus && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-bold text-slate-900">
                    {shootStatus.done ? 'Tag Shoot Finished' : 'Sending with Anti-Block Pacing...'}
                  </div>
                  <div>
                    Sent: <strong className="text-emerald-700">{shootStatus.sent}</strong> • Failed: <strong className="text-rose-600">{shootStatus.failed}</strong> • Total: <strong>{shootStatus.total}</strong>
                  </div>
                  {shootStatus.current && !shootStatus.done && (
                    <div className="text-slate-500">Current: {shootStatus.current}</div>
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  {!shootStatus.done ? (
                    <button
                      type="button"
                      onClick={() => {
                        shootAbortRef.current = true;
                      }}
                      className="h-9 px-3.5 rounded-lg bg-rose-600 text-white font-bold"
                    >
                      Stop Shoot
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShootModalOpen(false)}
                      className="h-9 px-4 rounded-lg bg-slate-900 text-white font-bold"
                    >
                      Close
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {csvModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-emerald-600" />
                Import Customers from CSV
              </h3>
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
              <span className="text-slate-600">
                Columns: <strong>Name</strong>, <strong>Phone</strong> (10–15 digit), <strong>Tags</strong> (optional), <strong>Notes</strong> (optional). Max 1 MB / 500 rows.
              </span>
              <button
                type="button"
                onClick={downloadSampleCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 font-semibold text-slate-700 shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" />
                Download Sample CSV
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 text-xs">
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvFileChange(e.target.files?.[0] || null)}
                className="flex-1 text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-700 file:font-bold hover:file:bg-emerald-100"
              />
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-semibold text-slate-600">Duplicates:</span>
                <select
                  value={csvDuplicateMode}
                  onChange={(e) => setCsvDuplicateMode(e.target.value === 'update' ? 'update' : 'skip')}
                  className="h-8 px-2 rounded-lg border border-slate-200 text-xs"
                >
                  <option value="skip">Skip (Default)</option>
                  <option value="update">Update existing</option>
                </select>
              </div>
            </div>

            {csvFileError && (
              <div className="text-xs bg-rose-50 border border-rose-200 text-rose-700 rounded-lg px-3 py-2 font-semibold">
                {csvFileError}
              </div>
            )}

            {csvResult && (
              <div className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-3 py-2.5 font-semibold">
                Import complete: Imported <strong>{csvResult.imported}</strong> • Updated <strong>{csvResult.updated}</strong> • Skipped <strong>{csvResult.skipped}</strong> • Invalid <strong>{csvResult.invalid}</strong>
              </div>
            )}

            {csvPreview.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">
                    Valid: {csvPreview.filter((r) => r.status === 'valid').length}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800">
                    Duplicate: {csvPreview.filter((r) => r.status === 'duplicate').length}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700">
                    Invalid: {csvPreview.filter((r) => r.status === 'invalid').length}
                  </span>
                </div>

                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 text-xs">
                  {csvPreview.slice(0, 100).map((r) => (
                    <div key={r.rowNum} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">
                          Row {r.rowNum}: {r.name || '(Empty name)'} • {r.phone || '(No phone)'}
                        </div>
                        {(r.tags.length > 0 || r.notes) && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {r.tags.length > 0 ? `Tags: ${r.tags.join(', ')}` : ''} {r.notes ? `• ${r.notes}` : ''}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          r.status === 'valid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : r.status === 'duplicate'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {r.status === 'valid' ? 'VALID' : r.status === 'duplicate' ? 'DUPLICATE' : `INVALID: ${r.reason}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                disabled={
                  csvImporting ||
                  csvPreview.filter((r) => r.status === 'valid' || (r.status === 'duplicate' && csvDuplicateMode === 'update')).length === 0
                }
                onClick={() => void handleConfirmCsvImport()}
                className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {csvImporting
                  ? 'Importing...'
                  : `Import ${csvPreview.filter((r) => r.status === 'valid' || (r.status === 'duplicate' && csvDuplicateMode === 'update')).length} Customer(s)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
