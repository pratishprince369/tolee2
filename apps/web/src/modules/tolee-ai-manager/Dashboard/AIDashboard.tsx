'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { 
  Bot, Sparkles, Calendar, CheckSquare, Users, MessageSquare, 
  Brain, Newspaper, LayoutDashboard, Download, Search, FileText,
  Lightbulb, LayoutGrid, FileSpreadsheet, Menu, X, Plus, Mic, MicOff,
  Send, MoreHorizontal, ArrowUp, ThumbsUp, ThumbsDown, Copy,
  Check, ExternalLink, Globe, Shield, Clock, Fingerprint,
  Pencil, ChevronRight, Share2, UserPlus, Sparkle, PanelLeft, Trash2, Volume2, VolumeX
} from 'lucide-react';
import { AIMessageRenderer } from '../Components/AIMessageRenderer';
import { useVoiceChat } from '../Components/useVoiceChat';
import { VoiceModeOverlay } from '../Components/VoiceModeOverlay';
import {
  isExplicitShootCancel,
  isShootCollectInput,
  isShootResumeIntent,
  type ShootFlowState,
} from '@/lib/whatsappShootState';
import { OpenDotsApprovalCard } from '../Components/OpenDotsApprovalCard';
import { OpenMuseTaskCard } from '../Components/OpenMuseTaskCard';
import { LiveBrowserOperatorCanvas } from '../Components/LiveBrowserOperatorCanvas';
import { getAIDashboardSummary, processAIPersonalMessage, executeConfirmedAIAction, getAgentTasks, cancelAgentTask, resumeAgentTask } from '@/actions/ai-manager';
import { GenerativeAiStudioModal } from '@/components/GenerativeAiStudioModal';
import { WhatsAppConnectButton } from '@/components/whatsapp/WhatsAppConnectButton';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export type AIModuleTab = 
  | 'chat'
  | 'search'
  | 'documents'
  | 'ideas'
  | 'tasks'
  | 'tools'
  | 'reports';

interface Message {
  id: string;
  sender: string;
  text: string;
  isAI: boolean;
  time: string;
  attachment?: {
    url?: string;
    type?: string;
    name?: string;
  };
  approvalPayload?: any;
  interactiveAction?: {
    type: string;
    label: string;
    payload: any;
    executed?: boolean;
  };
  browserCard?: {
    title: string;
    url: string;
    snippet?: string;
  };
  browserSession?: any;
}

interface ActivityItem {
  id: string;
  title: string;
  subtitle: string;
  time: string;
  completed: boolean;
}

interface ChatThread {
  id: string;
  title: string;
  lastMessageTime: string;
}

function formatTime(d: Date = new Date()) {
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
}

export function AIDashboard() {
  const { data: session } = useSession();
  const [activeNavIcon, setActiveNavIcon] = useState<AIModuleTab>('chat');
  const [activeThreadId, setActiveThreadId] = useState<string>('main');
  
  // Desktop panel state
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);
  const [rightPanelTab, setRightPanelTab] = useState<'tasks' | 'safety' | 'history' | 'memory' | 'browser'>('tasks');
  const [browserSession, setBrowserSession] = useState<any>(null);
  const [isGenerativeStudioOpen, setIsGenerativeStudioOpen] = useState(false);
  
  // Mobile responsive drawer states
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isMobileActivityOpen, setIsMobileActivityOpen] = useState(false);

  const [inputMessage, setInputMessage] = useState('');
  const [waFlow, setWaFlow] = useState<ShootFlowState>({ step: 'IDLE', aiRewrite: true });
  const [searchThreadQuery, setSearchThreadQuery] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isVoiceOverlayOpen, setIsVoiceOverlayOpen] = useState(false);
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);
  const [musicState, setMusicState] = useState<{
    song: any | null;
    isPlaying: boolean;
    isPaused: boolean;
    currentTime: number;
  }>({ song: null, isPlaying: false, isPaused: false, currentTime: 0 });

  const controlSharedPlayer = async (
    actionType: string,
    payload: any,
    rawTranscript: string
  ): Promise<string | null> => {
    const audio = sharedAudioRef.current;
    const before = {
      isPlaying: Boolean(audio && audio.src && !audio.paused),
      isPaused: Boolean(audio && audio.src && audio.paused),
      currentTime: audio ? Math.round(audio.currentTime) : 0,
    };

    if (actionType === 'MUSIC_PLAYER' && payload?.song?.audioUrl) {
      if (payload.confirmRequired) {
        setMusicState((prev) => ({ ...prev, song: payload.song }));
        return null;
      }
      if (!audio) return null;
      try {
        audio.src = payload.song.audioUrl;
        audio.currentTime = 0;
        await audio.play();
        const after = { isPlaying: !audio.paused, isPaused: audio.paused, currentTime: Math.round(audio.currentTime) };
        setMusicState({ song: payload.song, ...after });
        console.info('[PLAYER_CONTROL]', { rawTranscript, routedIntent: actionType, playerCall: 'play()', before, after });
        return null;
      } catch {
        return '❌ Gana play nahi ho paya, Play button dabayein.';
      }
    }

    if (actionType === 'STOP_MUSIC_PLAYER') {
      const hadTrack = Boolean(audio && (audio.src || musicState.song) && (!audio.paused || audio.currentTime > 0 || musicState.isPlaying || musicState.isPaused));
      if (!hadTrack || !audio) {
        console.info('[PLAYER_CONTROL]', { rawTranscript, routedIntent: actionType, playerCall: 'none (idle)', before, after: before });
        return 'Koi gana nahi chal raha hai.';
      }
      audio.pause();
      audio.currentTime = 0;
      audio.removeAttribute('src');
      audio.load();
      const stopped = audio.paused && audio.currentTime === 0;
      const after = { isPlaying: !audio.paused, isPaused: false, currentTime: 0 };
      if (stopped) setMusicState({ song: null, isPlaying: false, isPaused: false, currentTime: 0 });
      console.info('[PLAYER_CONTROL]', { rawTranscript, routedIntent: actionType, playerCall: 'stop()', before, after });
      return stopped ? '⏹️ Gana band kar diya gaya hai.' : '❌ Gana band nahi ho paya, phir se try karta hoon.';
    }

    if (actionType === 'PAUSE_MUSIC_PLAYER') {
      if (!audio || !audio.src || audio.paused) {
        console.info('[PLAYER_CONTROL]', { rawTranscript, routedIntent: actionType, playerCall: 'none (not playing)', before, after: before });
        return 'Koi gana nahi chal raha hai.';
      }
      audio.pause();
      const isPausedNow = audio.paused;
      const after = { isPlaying: !audio.paused, isPaused: audio.paused, currentTime: Math.round(audio.currentTime) };
      setMusicState((prev) => ({ ...prev, ...after }));
      console.info('[PLAYER_CONTROL]', { rawTranscript, routedIntent: actionType, playerCall: 'pause()', before, after });
      return isPausedNow
        ? `⏸️ Gana pause kar diya (${after.currentTime}s par ruka hai).`
        : '❌ Gana pause nahi ho paya, phir se try karta hoon.';
    }

    if (actionType === 'RESUME_MUSIC_PLAYER') {
      if (!audio || !audio.src) {
        console.info('[PLAYER_CONTROL]', { rawTranscript, routedIntent: actionType, playerCall: 'none (no track)', before, after: before });
        return 'Koi paused gana nahi hai. Kaunsa gana play karun?';
      }
      try {
        await audio.play();
        const resumed = !audio.paused;
        const after = { isPlaying: !audio.paused, isPaused: audio.paused, currentTime: Math.round(audio.currentTime) };
        setMusicState((prev) => ({ ...prev, ...after }));
        console.info('[PLAYER_CONTROL]', { rawTranscript, routedIntent: actionType, playerCall: 'play() [resume]', before, after });
        return resumed ? '▶️ Gana wahin se resume kar diya gaya hai.' : '❌ Gana resume nahi ho paya, phir se try karta hoon.';
      } catch {
        return '❌ Gana resume nahi ho paya, Play button dabayein.';
      }
    }

    return null;
  };
  const handleSendMessageRef = useRef<((text?: string) => void) | null>(null);
  const voiceChat = useVoiceChat({
    onTranscriptCommit: (transcript) => handleSendMessageRef.current?.(transcript),
  });
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  // Chat History Management States (Delete Single & Delete All)
  const [threadToDelete, setThreadToDelete] = useState<string | null>(null);
  const [isDeleteAllOpen, setIsDeleteAllOpen] = useState(false);
  const [activeMenuThreadId, setActiveMenuThreadId] = useState<string | null>(null);

  // 1. CHAT THREADS: Blank by default for 1st-time users!
  const [threads, setThreads] = useState<ChatThread[]>([]);

  // 2. MESSAGES: Friendly clean welcome on 1st visit
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome_1',
      sender: 'Tolee AI Manager',
      text: `Namaste! 👋 Main aapka 24×7 Tolee AI Personal Manager hoon.\n\nAap mujhse Tolee posts banana, reels script, creative design, web search, schedule karna, ya koi bhi sawaal pooch sakte hain.\n\nBataiye, aaj main aapki kya madad karoon?`,
      isAI: true,
      time: formatTime()
    }
  ]);

  const [isLoading, setIsLoading] = useState(false);
  const [publishingActionId, setPublishingActionId] = useState<string | null>(null);

  // 3. TODAY'S ACTIVITIES: Blank by default for 1st-time users!
  const [activities, setActivities] = useState<ActivityItem[]>([]);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const seenBriefingIdsRef = useRef<Set<string>>(new Set());

  // Always-Active Proactive Watcher & Briefing (deduped + respects quiet hours for background pings)
  useEffect(() => {
    let active = true;
    const checkBriefing = async (isInitial: boolean) => {
      try {
        const res = await fetch('/api/ai-manager/briefing', { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!active || !data?.success || !Array.isArray(data.items) || data.items.length === 0) return;
        if (!isInitial && data.isQuietHours) return;

        const fresh = data.items.filter((it: any) => it?.id && !seenBriefingIdsRef.current.has(it.id));
        if (fresh.length === 0) return;
        for (const it of fresh) seenBriefingIdsRef.current.add(it.id);

        const lines = fresh.slice(0, 5).map((it: any) => `• ${it.text} ([Open](${it.link}))`);
        appendAiMessage(`🔔 **Live Update (${fresh.length}):**\n${lines.join('\n')}`);
      } catch {}
    };

    checkBriefing(true);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkBriefing(false);
      }
    }, 45000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // Load saved threads & activities from localStorage for returning users
  useEffect(() => {
    try {
      const savedThreads = localStorage.getItem('tolee_ai_threads');
      if (savedThreads) {
        const parsed = JSON.parse(savedThreads);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setThreads(parsed);
        }
      }

      const savedActs = localStorage.getItem('tolee_ai_activities');
      if (savedActs) {
        const parsed = JSON.parse(savedActs);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setActivities(parsed);
        }
      }

      const savedMsgs = localStorage.getItem('tolee_ai_messages');
      if (savedMsgs) {
        const parsed = JSON.parse(savedMsgs);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
        }
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const appendAiMessage = (text: string, extra?: Partial<Message>): string => {
    const id = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const aiMsg: Message = {
      id,
      sender: 'Tolee AI Manager',
      text,
      isAI: true,
      time: formatTime(),
      ...extra,
    };
    setMessages((prev) => {
      const next = [...prev, aiMsg];
      saveCurrentThreadMessages(activeThreadId, next);
      return next;
    });
    return id;
  };

  const parseChatRecipients = (raw: string): { valid: Array<{ name: string; phone: string }>; invalid: string[] } => {
    const valid: Array<{ name: string; phone: string }> = [];
    const invalid: string[] = [];
    const seen = new Set<string>();

    const lines = raw.split(/[\n;]+/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const parts = line.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length === 2 && !/^\d[\d\s+-]{3,}$/.test(parts[0]) && /\d{4,}/.test(parts[1])) {
        const digits = parts[1].replace(/\D/g, '');
        if (/^[6-9]\d{9}$/.test(digits)) {
          const phone = `91${digits}`;
          if (!seen.has(phone)) {
            seen.add(phone);
            valid.push({ name: parts[0], phone });
          }
        } else if (/^91[6-9]\d{9}$/.test(digits) || (digits.length >= 11 && digits.length <= 15)) {
          if (!seen.has(digits)) {
            seen.add(digits);
            valid.push({ name: parts[0], phone: digits });
          }
        } else {
          invalid.push(parts[1]);
        }
        continue;
      }

      const tokens = line.match(/(?:\+?\d[\d\s-]{3,}\d|\b\d{4,15}\b)/g) || [];
      for (const tok of tokens) {
        const digits = tok.replace(/\D/g, '');
        if (/^[6-9]\d{9}$/.test(digits)) {
          const phone = `91${digits}`;
          if (!seen.has(phone)) {
            seen.add(phone);
            valid.push({ name: 'Friend', phone });
          }
        } else if (/^91[6-9]\d{9}$/.test(digits) || (digits.length >= 11 && digits.length <= 15)) {
          if (!seen.has(digits)) {
            seen.add(digits);
            valid.push({ name: digits, phone: digits });
          }
        } else if (digits.length >= 4) {
          invalid.push(tok.trim());
        }
      }
    }
    return { valid, invalid };
  };

  const updateActivityStatus = (activityId: string | undefined, completed: boolean, subtitle: string) => {
    if (!activityId) return;
    setActivities((prev) => {
      const updated = prev.map((a) => (a.id === activityId ? { ...a, completed, subtitle } : a));
      try {
        localStorage.setItem('tolee_ai_activities', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });
  };

  const showQrInChatAndPoll = async (activityId?: string) => {
    const fetchQr = async () => {
      const res = await fetch('/api/whatsapp/qr', { cache: 'no-store' });
      return res.json().catch(() => null);
    };

    const first = await fetchQr();
    if (first?.connected && first?.phoneNumber) {
      const dashRes = await fetch('/api/whatsapp/dashboard', { cache: 'no-store' }).catch(() => null);
      const dashData = dashRes ? await dashRes.json().catch(() => null) : null;
      const lastRecipients = Array.isArray(dashData?.lastRecipients) ? dashData.lastRecipients : [];
      updateActivityStatus(activityId, true, `WhatsApp connected (${first.phoneNumber})`);
      appendAiMessage(
        `✅ **WhatsApp Connected!** Connected as **${first.phoneNumber}**\n\nKya WhatsApp shoot karu? Message aur numbers batao.${
          lastRecipients.length > 0 ? `\n\n(Pichhli baar wali list me ${lastRecipients.length} numbers the — **"Pichhli baar wali list use karo"** bhi bol sakte ho.)` : ''
        }`
      );
      setWaFlow({ step: 'COLLECT', aiRewrite: true, lastRecipients });
      return;
    }

    if (!first?.success || !first?.qrImage) {
      updateActivityStatus(activityId, false, 'QR fetch failed');
      appendAiMessage(`❌ check nahi ho paya, dobara try karo (${first?.error || 'WhatsApp QR error'})`);
      return;
    }

    updateActivityStatus(activityId, true, 'QR shown — waiting for scan');
    const qrMsgId = appendAiMessage(
      '📱 Apne WhatsApp se scan karo: **WhatsApp → Linked Devices → Link a Device**',
      { attachment: { url: first.qrImage, type: 'whatsapp_qr', name: 'WhatsApp QR Code' } }
    );

    let elapsed = 0;
    let ttl = Number(first.expiresInSeconds || 45);

    for (let poll = 0; poll < 80; poll++) {
      await new Promise((r) => setTimeout(r, 3000));
      elapsed += 3;

      const stRes = await fetch('/api/whatsapp/status', { cache: 'no-store' }).catch(() => null);
      const stData = stRes ? await stRes.json().catch(() => null) : null;

      if (stData?.connected && stData?.phoneNumber) {
        setMessages((prev) => prev.map((m) => (m.id === qrMsgId ? { ...m, attachment: undefined } : m)));
        const dashRes = await fetch('/api/whatsapp/dashboard', { cache: 'no-store' }).catch(() => null);
        const dashData = dashRes ? await dashRes.json().catch(() => null) : null;
        const lastRecipients = Array.isArray(dashData?.lastRecipients) ? dashData.lastRecipients : [];
        appendAiMessage(
          `✅ **WhatsApp Connected!** Connected as **${stData.phoneNumber}**\n\nKya WhatsApp shoot karu? Message aur numbers batao.${
            lastRecipients.length > 0 ? `\n\n(Pichhli baar wali list me ${lastRecipients.length} numbers the — **"Pichhli baar wali list use karo"** bhi bol sakte ho.)` : ''
          }`
        );
        setWaFlow({ step: 'COLLECT', aiRewrite: true, lastRecipients });
        return;
      }

      if (elapsed >= ttl) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === qrMsgId ? { ...m, text: '🔄 QR expire ho gaya — naya QR le raha hoon…' } : m
          )
        );
        const fresh = await fetchQr();
        if (fresh?.success && fresh?.qrImage) {
          elapsed = 0;
          ttl = Number(fresh.expiresInSeconds || 45);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === qrMsgId
                ? {
                    ...m,
                    text: '📱 Naya QR aa gaya — **WhatsApp → Linked Devices → Link a Device** se scan karo.',
                    attachment: { url: fresh.qrImage, type: 'whatsapp_qr', name: 'WhatsApp QR Code' },
                  }
                : m
            )
          );
        } else {
          appendAiMessage('❌ Naya QR nahi mil paya. Dobara "WhatsApp shoot" likhkar try karein.');
          return;
        }
      }
    }
  };

  const startWhatsappMuseFlow = async (activityId?: string, initialText: string = '') => {
    setIsLoading(true);
    try {
      const stRes = await fetch('/api/whatsapp/status', { cache: 'no-store' });
      const stData = await stRes.json().catch(() => null);
      if (!stRes.ok || !stData?.success) {
        updateActivityStatus(activityId, false, 'WhatsApp status check failed');
        appendAiMessage('❌ check nahi ho paya, dobara try karo.');
        return;
      }
      if (stData.connected && stData.phoneNumber) {
        const wantsShoot = /\b(shoot|campaign|offer|bhejo|bhejna|send)\b/i.test(initialText);
        updateActivityStatus(activityId, true, `Completed & verified (${stData.phoneNumber})`);
        if (!wantsShoot) {
          appendAiMessage(`WhatsApp connected hai (**${stData.phoneNumber}**).`);
          return;
        }
        const dashRes = await fetch('/api/whatsapp/dashboard', { cache: 'no-store' }).catch(() => null);
        const dashData = dashRes ? await dashRes.json().catch(() => null) : null;
        const lastRecipients = Array.isArray(dashData?.lastRecipients) ? dashData.lastRecipients : [];
        appendAiMessage(
          `WhatsApp connected hai, **${stData.phoneNumber}**.\n\nKya WhatsApp shoot karu? Message aur numbers batao.${
            lastRecipients.length > 0 ? `\n\n(Pichhli baar wali list me ${lastRecipients.length} numbers the — **"Pichhli baar wali list use karo"** bhi bol sakte ho.)` : ''
          }`
        );
        setWaFlow({ step: 'COLLECT', aiRewrite: true, lastRecipients });
      } else {
        appendAiMessage('WhatsApp connected nahi hai.');
        await showQrInChatAndPoll(activityId);
      }
    } catch {
      updateActivityStatus(activityId, false, 'WhatsApp status check failed');
      appendAiMessage('❌ check nahi ho paya, dobara try karo.');
    } finally {
      setIsLoading(false);
    }
  };

  const runWhatsappPreviewInChat = async (
    messageText: string,
    recipients: Array<{ name: string; phone: string }>,
    aiRewrite: boolean
  ) => {
    setIsLoading(true);
    try {
      if (aiRewrite) {
        const res = await fetch('/api/whatsapp/dashboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'PREVIEW_REWRITES', message: messageText }),
        });
        const data = await res.json().catch(() => null);
        const samples: string[] = Array.isArray(data?.samples) ? data.samples : [];
        if (!res.ok || !data?.success || samples.length === 0) {
          appendAiMessage(
            `❌ Preview nahi ban paya, isliye shoot nahi bhej raha — dobara try karo (${data?.error || 'AI service unavailable'}).`
          );
          setWaFlow({ step: 'COLLECT', messageText, recipients, aiRewrite });
          return;
        }

        const sampleList = samples
          .map((s, i) => `**${i + 1}.** ${s.replace(/Aarav/g, recipients[i % recipients.length]?.name || 'Friend')}`)
          .join('\n');

        setWaFlow({ step: 'PREVIEW', messageText, recipients, aiRewrite: true });
        appendAiMessage(
          `📋 **Shoot Preview (${recipients.length} numbers • AI Rewrite: ON)**\n\n**Original Message:**\n> ${messageText}\n\n**3 AI-Rewritten Variations:**\n${sampleList}\n\nKya shoot bhej du? (**"Haan, bhejo"** bolen ya button dabayein)`,
          {
            interactiveAction: {
              type: 'WHATSAPP_PREVIEW_CONFIRM',
              label: 'Confirm Shoot',
              payload: { messageText, recipients, aiRewrite: true },
              executed: false,
            },
          }
        );
      } else {
        setWaFlow({ step: 'PREVIEW', messageText, recipients, aiRewrite: false });
        appendAiMessage(
          `📋 **Shoot Preview (${recipients.length} numbers • AI Rewrite: OFF)**\n\n**Exact Message to Send:**\n> ${messageText}\n\n⚠ Same message sabhi numbers par jayega.\n\nKya shoot bhej du? (**"Haan, bhejo"** bolen ya button dabayein)`,
          {
            interactiveAction: {
              type: 'WHATSAPP_PREVIEW_CONFIRM',
              label: 'Confirm Shoot',
              payload: { messageText, recipients, aiRewrite: false },
              executed: false,
            },
          }
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const executeMuseWhatsappShoot = async (
    messageText: string,
    recipients: Array<{ name: string; phone: string }>,
    aiRewrite: boolean
  ) => {
    setIsLoading(true);
    try {
      const shootRes = await fetch('/api/whatsapp/shoot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `AI Manager Shoot (${recipients.length})`,
          recipients,
          message: messageText,
          aiRewrite,
        }),
      });
      const shootData = await shootRes.json().catch(() => null);
      if (!shootRes.ok || !shootData?.success || !shootData?.shootId) {
        appendAiMessage(`❌ Shoot start nahi ho paya: ${shootData?.error || `HTTP ${shootRes.status}`}`);
        return;
      }

      const shootId = shootData.shootId;
      const queued: Array<{ id: string; recipient: string; recipientName: string | null }> = shootData.recipients || [];
      appendAiMessage('🚀 Shoot shuru ho gaya hai — report aate hi bhejunga.');

      const usedVariants: string[] = [];
      let stoppedError: string | null = null;

      for (let idx = 0; idx < queued.length; idx++) {
        const item = queued[idx];
        const hasNext = idx < queued.length - 1;
        const baseDelay = 8 + Math.floor(Math.random() * 13);
        const batchPause = (idx + 1) % 10 === 0 ? 15 : 0;
        const nextDelaySec = hasNext ? baseDelay + batchPause : 0;

        const stepRes = await fetch('/api/whatsapp/dashboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'SEND_CAMPAIGN_STEP',
            shootId,
            messageId: item.id,
            aiRewrite,
            usedVariants,
            delaySec: nextDelaySec,
            variationSeed: idx,
          }),
        });
        const stepData = await stepRes.json().catch(() => null);
        if (stepData?.variantText && stepData.rewriteMode === 'ai-rewritten') {
          usedVariants.push(stepData.variantText);
        }
        if (stepData?.fatalStop) {
          stoppedError = stepData.error || 'WhatsApp gateway reported block/rate-limit/auth error.';
          break;
        }
        if (hasNext) {
          await new Promise((r) => setTimeout(r, nextDelaySec * 1000));
        }
      }

      await fetch('/api/whatsapp/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'FINALIZE_CAMPAIGN', shootId, stoppedReason: stoppedError }),
      }).catch(() => {});

      const repRes = await fetch(`/api/whatsapp/shoots/${encodeURIComponent(shootId)}/report`, { cache: 'no-store' });
      const rep = await repRes.json().catch(() => null);
      if (repRes.ok && rep?.success) {
        const failureLines =
          Array.isArray(rep.failures) && rep.failures.length > 0
            ? `\n\n**Failed Numbers:**\n${rep.failures.map((f: any) => `• +${f.phone} — ${f.reason}`).join('\n')}`
            : '';
        appendAiMessage(
          `✅ **Shoot complete — ${rep.title || 'WhatsApp Shoot'}**\n\n• Total numbers: **${rep.total}**\n• Sent: **${rep.sent}**\n• Delivered: **${rep.delivered}**\n• Failed: **${rep.failed}**${failureLines}\n\nPoori report WhatsApp Dashboard par bhi hai: https://www.tolee.in/whatsapp-dashboard`
        );
      } else {
        appendAiMessage('⚠️ Shoot finish hua par report fetch nahi ho payi. WhatsApp Dashboard par check karein: https://www.tolee.in/whatsapp-dashboard');
      }
    } finally {
      setWaFlow({ step: 'IDLE', aiRewrite: true });
      setIsLoading(false);
    }
  };

  const handleSendMessage = async (textToSend: string) => {
    const text = textToSend.trim();
    if (!text) return;

    const userMsg: Message = {
      id: `usr_${Date.now()}`,
      sender: session?.user?.name || 'You',
      text,
      isAI: false,
      time: formatTime()
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    setInputMessage('');

    // Handle active Muse-style WhatsApp state machine
    if (waFlow.step === 'PREVIEW') {
      if (/^(no|nahi|na|cancel|mat bhejo|ruko)\b/i.test(text)) {
        setWaFlow({ step: 'IDLE', aiRewrite: true });
        setMessages((prev) =>
          prev.map((m) =>
            m.interactiveAction?.type === 'WHATSAPP_PREVIEW_CONFIRM'
              ? { ...m, interactiveAction: { ...m.interactiveAction, executed: true } }
              : m
          )
        );
        appendAiMessage('Theek hai, WhatsApp shoot cancel kar diya.');
        return;
      }
      if (/\b(ai rewrite off|rewrite off)\b/i.test(text) && waFlow.messageText && waFlow.recipients) {
        await runWhatsappPreviewInChat(waFlow.messageText, waFlow.recipients, false);
        return;
      }
      if (/\b(ai rewrite on|rewrite on)\b/i.test(text) && waFlow.messageText && waFlow.recipients) {
        await runWhatsappPreviewInChat(waFlow.messageText, waFlow.recipients, true);
        return;
      }
      if (/^(yes|haan|ha|han|ok|okay|haan,?\s*bhejo|bhej do|bhejo|send|confirm)\b/i.test(text) && waFlow.messageText && waFlow.recipients) {
        const { messageText, recipients, aiRewrite } = waFlow;
        setWaFlow({ step: 'IDLE', aiRewrite: true });
        setMessages((prev) =>
          prev.map((m) =>
            m.interactiveAction?.type === 'WHATSAPP_PREVIEW_CONFIRM'
              ? { ...m, interactiveAction: { ...m.interactiveAction, executed: true } }
              : m
          )
        );
        await executeMuseWhatsappShoot(messageText, recipients, aiRewrite);
        return;
      }
    }

    if (waFlow.step !== 'IDLE' && isExplicitShootCancel(text)) {
      console.info('[WA_SHOOT_STATE]', { prevStep: waFlow.step, nextStep: 'IDLE', reason: 'explicit_cancel' });
      setWaFlow({ step: 'IDLE', aiRewrite: true, lastRecipients: waFlow.lastRecipients });
      setMessages((prev) =>
        prev.map((m) =>
          m.interactiveAction?.type === 'WHATSAPP_PREVIEW_CONFIRM'
            ? { ...m, interactiveAction: { ...m.interactiveAction, executed: true } }
            : m
        )
      );
      appendAiMessage('Theek hai, WhatsApp shoot cancel kar diya.');
      return;
    }

    if (waFlow.step === 'PARKED' && isShootResumeIntent(text)) {
      console.info('[WA_SHOOT_STATE]', { prevStep: 'PARKED', nextStep: 'COLLECT', reason: 'user_resumed' });
      const resumed: ShootFlowState = { ...waFlow, step: 'COLLECT' };
      setWaFlow(resumed);
      if ((resumed.recipients?.length || 0) > 0 && resumed.messageText) {
        await runWhatsappPreviewInChat(resumed.messageText, resumed.recipients!, resumed.aiRewrite);
        return;
      }
      if ((resumed.recipients?.length || 0) > 0) {
        appendAiMessage(`Shoot resume kiya (**${resumed.recipients!.length} numbers** saved hain). Ab batao **kya message bhejna hai**?`);
        return;
      }
      appendAiMessage(
        `Shoot resume kiya. Kin numbers par bheju?${
          resumed.lastRecipients?.length ? ` Pichhli baar wali list (${resumed.lastRecipients.length} numbers) use karu?` : ''
        }`
      );
      return;
    }

    if (waFlow.step === 'COLLECT') {
      let nextAiRewrite = waFlow.aiRewrite;
      if (/\b(ai rewrite off|without ai|rewrite off)\b/i.test(text)) nextAiRewrite = false;
      if (/\b(ai rewrite on|with ai|rewrite on)\b/i.test(text)) nextAiRewrite = true;

      const parsed = parseChatRecipients(text);
      const shouldStayInShoot = isShootCollectInput({
        text,
        hasParsedNumbers: parsed.valid.length > 0 || parsed.invalid.length > 0,
        hasSavedRecipients: (waFlow.recipients?.length || 0) > 0,
        hasLastRecipients: (waFlow.lastRecipients?.length || 0) > 0,
      });

      if (!shouldStayInShoot) {
        // Park the shoot (do NOT lose context, do NOT hijack unrelated messages)
        console.info('[WA_SHOOT_STATE]', {
          prevStep: 'COLLECT',
          nextStep: 'PARKED',
          hasRecipients: (waFlow.recipients?.length || 0) > 0,
          hasMessage: Boolean(waFlow.messageText),
        });
        setWaFlow({ ...waFlow, step: 'PARKED' });
      } else {
        let nextRecipients = waFlow.recipients || [];
        if (parsed.valid.length > 0) {
          nextRecipients = parsed.valid;
        } else if (waFlow.lastRecipients && waFlow.lastRecipients.length > 0 && /\b(pichhli|last list|previous|use karo|wahi|haan|yes)\b/i.test(text)) {
          nextRecipients = waFlow.lastRecipients;
        }

        if (parsed.invalid.length > 0) {
          setWaFlow({ ...waFlow, recipients: nextRecipients, aiRewrite: nextAiRewrite });
          appendAiMessage(
            `⚠️ Ye ${parsed.invalid.length} number(s) galat hain: **${parsed.invalid.join(', ')}**. Inhe hata du ya sahi 10-digit number bhejo?${
              nextRecipients.length > 0 ? ` (${nextRecipients.length} valid numbers save kar liye hain.)` : ''
            }`
          );
          return;
        }

        const strippedMsg = text
          .replace(/(?:\+?\d[\d\s-]{3,}\d|\b\d{4,15}\b)/g, '')
          .replace(/\b(ai rewrite (on|off)|pichhli baar wali list use karo|sabko|bhej do|bhejo|numbers?:?)\b/gi, '')
          .replace(/^[\s,:—-]+|[\s,:—-]+$/g, '')
          .trim();
        const nextMsg = strippedMsg.length >= 4 ? strippedMsg : waFlow.messageText;

        if (nextRecipients.length === 0) {
          console.info('[WA_SHOOT_STATE]', { step: 'COLLECT', waitingFor: 'recipients' });
          setWaFlow({ ...waFlow, messageText: nextMsg, aiRewrite: nextAiRewrite });
          appendAiMessage(
            `Kin numbers par bheju? Numbers paste karo (comma separated ya ek per line, 'Name, 9876543210' format bhi chalega).${
              waFlow.lastRecipients && waFlow.lastRecipients.length > 0
                ? `\n\nPichhli baar wali list (${waFlow.lastRecipients.length} numbers) use karu?`
                : ''
            }`
          );
          return;
        }

        if (!nextMsg) {
          console.info('[WA_SHOOT_STATE]', { step: 'COLLECT', waitingFor: 'messageText', recipientsCount: nextRecipients.length });
          setWaFlow({ ...waFlow, recipients: nextRecipients, aiRewrite: nextAiRewrite });
          appendAiMessage(
            `Total **${nextRecipients.length} valid number(s)** ready hain. Ab batao **kya message bhejna hai**? (Aap \`{{name}}\` bhi use kar sakte hain.)`
          );
          return;
        }

        await runWhatsappPreviewInChat(nextMsg, nextRecipients, nextAiRewrite);
        return;
      }
    }

    setIsLoading(true);

    // If first message in this thread, add thread to Left side history!
    const threadTitle = text.length > 28 ? text.substring(0, 28) + '...' : text;
    setThreads((prev) => {
      const exists = prev.some((t) => t.id === activeThreadId);
      let updated: ChatThread[];
      if (exists) {
        updated = prev.map((t) => (t.id === activeThreadId ? { ...t, lastMessageTime: formatTime() } : t));
      } else {
        updated = [{ id: activeThreadId === 'main' ? `thread_${Date.now()}` : activeThreadId, title: threadTitle, lastMessageTime: formatTime() }, ...prev];
      }
      try {
        localStorage.setItem('tolee_ai_threads', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    // Add activity to Right side timeline!
    const newAct: ActivityItem = {
      id: `act_${Date.now()}`,
      title: threadTitle,
      subtitle: 'Executing personal assistant command',
      time: formatTime(),
      completed: false
    };
    setActivities((prev) => {
      const updated = [newAct, ...prev];
      try {
        localStorage.setItem('tolee_ai_activities', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    try {
      const clientISO = new Date().toISOString();
      const timeZone = typeof window !== 'undefined' && window.Intl ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'Asia/Kolkata';

      const recentHistory = updatedMessages.slice(-10).map((m) => ({
        role: m.isAI ? 'assistant' : 'user',
        content: m.text
      }));

      const streamRes = await fetch('/api/ai-manager/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: recentHistory,
          clientLocalISO: clientISO,
          timeZone,
          inputMode: isVoiceOverlayOpen ? 'voice' : 'text',
        }),
      });

      let aiText = '';
      let doneMeta: any = {};

      if (streamRes.ok && streamRes.body && streamRes.headers.get('content-type')?.includes('text/event-stream')) {
        const aiMsgId = `ai_${Date.now()}`;
        const initialAiMsg: Message = {
          id: aiMsgId,
          sender: 'Tolee AI Manager',
          text: '',
          isAI: true,
          time: formatTime(),
        };
        setMessages([...updatedMessages, initialAiMsg]);
        setIsLoading(false);

        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let sseBuf = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuf += decoder.decode(value, { stream: true });
          const lines = sseBuf.split('\n');
          sseBuf = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            try {
              const ev = JSON.parse(trimmed.slice(5).trim());
              if (ev.type === 'TOKEN' && typeof ev.text === 'string') {
                aiText += ev.text;
                setMessages((prev) =>
                  prev.map((m) => (m.id === aiMsgId ? { ...m, text: aiText } : m))
                );
              } else if (ev.type === 'DONE') {
                doneMeta = ev;
              }
            } catch {}
          }
        }

        const sessionData =
          doneMeta.browserSession ||
          (doneMeta.interactiveAction?.type === 'BROWSER_SESSION' ? doneMeta.interactiveAction.payload : undefined);
        if (doneMeta.taskRecord || doneMeta.interactiveAction?.type === 'OPENMUSE_TASK') {
          getAgentTasks().catch(() => {});
        }
        if (sessionData) {
          setBrowserSession(sessionData);
          setIsRightPanelOpen(true);
          setRightPanelTab('browser');
        }

        const finalAiMsg: Message = {
          ...initialAiMsg,
          text: doneMeta.replaceText || aiText || 'Task processed successfully.',
          approvalPayload: doneMeta.approvalPayload || doneMeta.interactiveAction?.approval,
          interactiveAction: doneMeta.interactiveAction,
          browserSession: sessionData,
        };
        const finalMessages = [...updatedMessages, finalAiMsg];
        setMessages(finalMessages);
        saveCurrentThreadMessages(activeThreadId, finalMessages);
        const actionType = finalAiMsg.interactiveAction?.type;
        if (
          actionType === 'MUSIC_PLAYER' ||
          actionType === 'STOP_MUSIC_PLAYER' ||
          actionType === 'PAUSE_MUSIC_PLAYER' ||
          actionType === 'RESUME_MUSIC_PLAYER'
        ) {
          const verifiedText = await controlSharedPlayer(actionType, finalAiMsg.interactiveAction?.payload, text);
          if (verifiedText) {
            finalAiMsg.text = verifiedText;
            setMessages((prev) => prev.map((m) => (m.id === finalAiMsg.id ? { ...m, text: verifiedText } : m)));
            saveCurrentThreadMessages(activeThreadId, [...updatedMessages, { ...finalAiMsg, text: verifiedText }]);
          }
        }
        if (isVoiceOverlayOpen) {
          console.info('[VOICE_TRACE]', {
            rawTranscript: text,
            routedAction: actionType || 'TEXT_REPLY',
            playerTriggered: actionType === 'MUSIC_PLAYER',
          });
        }
        if (actionType !== 'MUSIC_PLAYER') {
          voiceChat.speakManagerReply(finalAiMsg.text);
        }

        let isWhatsappStart = false;
        if (finalAiMsg.interactiveAction?.type === 'WHATSAPP_MUSE_START') {
          isWhatsappStart = true;
          startWhatsappMuseFlow(newAct.id, finalAiMsg.interactiveAction?.payload?.initialText || text);
        }
        if (!isWhatsappStart) {
          if (doneMeta.failed) {
            updateActivityStatus(newAct.id, false, doneMeta.failReason || 'Tool failed');
          } else if (doneMeta.verified === true) {
            updateActivityStatus(newAct.id, true, 'Completed & verified');
          } else {
            updateActivityStatus(newAct.id, true, 'Replied');
          }
        }
      } else {
        const errJson = await streamRes.json().catch(() => null);
        if (errJson?.error) {
          aiText = errJson.error;
          const errAiMsg: Message = {
            id: `ai_${Date.now()}`,
            sender: 'Tolee AI Manager',
            text: aiText,
            isAI: true,
            time: formatTime(),
          };
          const finalMessages = [...updatedMessages, errAiMsg];
          setMessages(finalMessages);
          saveCurrentThreadMessages(activeThreadId, finalMessages);
        } else {
          const result = await processAIPersonalMessage(text, recentHistory, clientISO, timeZone);
          aiText = (result as any).response || (result as any).reply || 'Task processed successfully.';
          const sessionData = (result as any).browserSession || ((result as any).interactiveAction?.type === 'BROWSER_SESSION' ? (result as any).interactiveAction.payload : undefined);
          if ((result as any).taskRecord || ((result as any).interactiveAction?.type === 'OPENMUSE_TASK')) {
            getAgentTasks().catch(() => {});
          }
          if (sessionData) {
            setBrowserSession(sessionData);
            setIsRightPanelOpen(true);
            setRightPanelTab('browser');
          }
          const aiMsg: Message = {
            id: `ai_${Date.now()}`,
            sender: 'Tolee AI Manager',
            text: aiText,
            isAI: true,
            time: formatTime(),
            approvalPayload: (result as any).approvalPayload || (result as any).interactiveAction?.approval,
            interactiveAction: (result as any).interactiveAction || (result as any).actionPayload,
            browserSession: sessionData,
          };
          if (aiMsg.interactiveAction?.type === 'WHATSAPP_MUSE_START') {
            startWhatsappMuseFlow(newAct.id);
          } else {
            updateActivityStatus(newAct.id, true, 'Completed & verified');
          }
          const finalMessages = [...updatedMessages, aiMsg];
          setMessages(finalMessages);
          saveCurrentThreadMessages(activeThreadId, finalMessages);
          voiceChat.speakManagerReply(aiMsg.text);
        }
      }
    } catch (err: any) {
      updateActivityStatus(newAct.id, false, 'Request failed');
      const errMsg: Message = {
        id: `err_${Date.now()}`,
        sender: 'Tolee AI Manager',
        text: 'Maaf kijiye, main abhi request poori nahi kar paya. Kripya thodi der baad dobara koshish karein.',
        isAI: true,
        time: formatTime()
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setIsLoading(false);
    }
  };
  handleSendMessageRef.current = handleSendMessage;

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedMsgId(id);
    setTimeout(() => setCopiedMsgId(null), 2000);
  };

  const getInitialWelcomeMessage = (): Message => ({
    id: 'welcome_1',
    sender: 'Tolee AI Manager',
    text: `Namaste! 👋 Main aapka 24×7 Tolee AI Personal Manager hoon.\n\nAap mujhse Tolee posts banana, reels script, creative design, web search, schedule karna, ya koi bhi sawaal pooch sakte hain.\n\nBataiye, aaj main aapki kya madad karoon?`,
    isAI: true,
    time: formatTime()
  });

  const getThreadStarterMessage = (): Message => ({
    id: `init_${Date.now()}`,
    sender: 'Tolee AI Manager',
    text: 'Naya conversation shuru hua! 👋 Bataiye aaj kya kaam karna hai?',
    isAI: true,
    time: formatTime()
  });

  const saveCurrentThreadMessages = (threadId: string, currentMsgs: Message[]) => {
    try {
      const key = threadId === 'main' ? 'tolee_ai_messages' : `tolee_ai_thread_msgs_${threadId}`;
      localStorage.setItem(key, JSON.stringify(currentMsgs.slice(-50)));
    } catch (_) {}
  };

  const loadThreadMessages = (threadId: string): Message[] => {
    try {
      const key = threadId === 'main' ? 'tolee_ai_messages' : `tolee_ai_thread_msgs_${threadId}`;
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    return [threadId === 'main' ? getInitialWelcomeMessage() : getThreadStarterMessage()];
  };

  const handleSelectThread = (targetThreadId: string) => {
    if (targetThreadId === activeThreadId) {
      setIsMobileNavOpen(false);
      return;
    }
    saveCurrentThreadMessages(activeThreadId, messages);
    setActiveThreadId(targetThreadId);
    const loaded = loadThreadMessages(targetThreadId);
    setMessages(loaded);
    setIsMobileNavOpen(false);
    setActiveMenuThreadId(null);
  };

  const handleCreateNewThread = () => {
    saveCurrentThreadMessages(activeThreadId, messages);
    const newId = `thread_${Date.now()}`;
    setActiveThreadId(newId);
    const initial = [getThreadStarterMessage()];
    setMessages(initial);
    saveCurrentThreadMessages(newId, initial);
    setIsMobileNavOpen(false);
    setActiveMenuThreadId(null);
  };

  const confirmDeleteThread = (threadId: string) => {
    try {
      localStorage.removeItem(`tolee_ai_thread_msgs_${threadId}`);
    } catch (_) {}

    setThreads((prev) => {
      const updated = prev.filter((t) => t.id !== threadId);
      try {
        localStorage.setItem('tolee_ai_threads', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    if (activeThreadId === threadId) {
      setActiveThreadId('main');
      setMessages(loadThreadMessages('main'));
    }
    setThreadToDelete(null);
    setActiveMenuThreadId(null);
  };

  const confirmDeleteAllThreads = () => {
    try {
      threads.forEach((t) => {
        localStorage.removeItem(`tolee_ai_thread_msgs_${t.id}`);
      });
      localStorage.removeItem('tolee_ai_threads');
    } catch (_) {}

    setThreads([]);
    setActiveThreadId('main');
    setMessages(loadThreadMessages('main'));
    setIsDeleteAllOpen(false);
    setActiveMenuThreadId(null);
  };

  const handleStopTask = (targetMsgId?: string) => {
    setBrowserSession((prev: any) =>
      prev
        ? { ...prev, isStopped: true, status: 'stopped', statusText: 'Task stopped by user' }
        : { isStopped: true, status: 'stopped', statusText: 'Task stopped by user' }
    );

    setMessages((prev) =>
      prev.map((m) =>
        m.browserSession
          ? {
              ...m,
              browserSession: {
                ...m.browserSession,
                isStopped: true,
                status: 'stopped',
                statusText: 'Task stopped by user',
              },
            }
          : m
      )
    );

    const stopMsg: Message = {
      id: `stop_${Date.now()}`,
      sender: 'Tolee AI Manager',
      text: '🛑 **Task Stopped.** The automated browser task has been paused. You can resume at any time or ask a new question.',
      isAI: true,
      time: formatTime(),
    };
    setMessages((prev) => [...prev, stopMsg]);

    setActivities((prev) => [
      {
        id: `act_${Date.now()}`,
        title: 'Browser Task Paused',
        subtitle: 'Automated workflow halted by user',
        time: formatTime(),
        completed: false,
      },
      ...prev,
    ]);
  };

  const handleResumeTask = (targetMsgId?: string) => {
    setBrowserSession((prev: any) =>
      prev
        ? { ...prev, isStopped: false, status: 'waiting_user', statusText: 'Active · Waiting for verification' }
        : null
    );

    setMessages((prev) =>
      prev.map((m) =>
        m.browserSession
          ? {
              ...m,
              browserSession: {
                ...m.browserSession,
                isStopped: false,
                status: 'waiting_user',
                statusText: 'Active · Waiting for verification',
              },
            }
          : m
      )
    );
  };

  const filteredThreads = threads.filter((t) =>
    t.title.toLowerCase().includes(searchThreadQuery.toLowerCase())
  );

  return (
    <div className="flex w-full h-[100dvh] bg-white dark:bg-[#0c0d10] text-slate-800 dark:text-zinc-100 overflow-hidden font-sans relative">
      
      {/* ========================================================= */}
      {/* 1. FAR-LEFT NARROW ICON NAVIGATION DOCK (Desktop)          */}
      {/* ========================================================= */}
      <aside className="hidden md:flex w-14 sm:w-16 shrink-0 bg-white dark:bg-[#121317] border-r border-slate-200/80 dark:border-zinc-800/80 flex-col items-center justify-between py-3 z-30">
        
        {/* Top Icons */}
        <div className="flex flex-col items-center gap-4 w-full">
          {/* Brand Logo / Return to Tolee */}
          <Link
            href="/feed"
            title="Tolee Feed par wapas jayein"
            className="w-9 h-9 rounded-xl bg-gradient-to-tr from-teal-500 to-emerald-600 text-white flex items-center justify-center font-black text-base shadow-sm hover:opacity-90 transition-opacity mb-2"
          >
            t
          </Link>

          <button
            onClick={() => setActiveNavIcon('chat')}
            title="Main Chat"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all ${
              activeNavIcon === 'chat'
                ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white font-bold shadow-xs'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-900'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              setActiveNavIcon('search');
              handleSendMessage('Trending topics and breaking news search karo');
            }}
            title="Search Web & Tolee"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-900 transition-all"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              setActiveNavIcon('ideas');
              handleSendMessage('Viral reel ideas aur post scripts banao');
            }}
            title="Creator Ideas & Reels"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-900 transition-all"
          >
            <Lightbulb className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              setActiveNavIcon('tasks');
              handleSendMessage('Mere scheduled posts aur reminders dikhao');
            }}
            title="Tasks & Reminders"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-900 transition-all"
          >
            <CheckSquare className="w-4 h-4" />
          </button>

          <button
            onClick={() => setIsGenerativeStudioOpen(true)}
            title="Open AI Studio (Image, Video, Lip-sync)"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/40 transition-all cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              const textBlob = messages.map(m => `[${m.time}] ${m.sender}: ${m.text}`).join('\n\n');
              const blob = new Blob([textBlob], { type: 'text/plain' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `tolee-ai-session-${Date.now()}.txt`;
              a.click();
            }}
            title="Export Transcript"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-900 transition-all"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>

        {/* Bottom Menu & Profile */}
        <div className="flex flex-col items-center gap-3">
          <Link
            href="/settings"
            title="Settings & Memory"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-900 transition-all"
          >
            <Menu className="w-4 h-4" />
          </Link>

          <div 
            title={session?.user?.name || 'Account'}
            className="w-8 h-8 rounded-full bg-slate-200 dark:bg-zinc-800 border border-slate-300 dark:border-zinc-700 flex items-center justify-center text-xs font-bold text-slate-700 dark:text-zinc-200 overflow-hidden"
          >
            {session?.user?.image ? (
              <img src={session.user.image} alt="User" className="w-full h-full object-cover" />
            ) : (
              (session?.user?.name || 'T')[0].toUpperCase()
            )}
          </div>
        </div>
      </aside>

      {/* ========================================================= */}
      {/* 2. LEFT SUB-SIDEBAR (Desktop)                             */}
      {/* ========================================================= */}
      <aside className="hidden md:flex w-60 lg:w-64 shrink-0 bg-[#f9fafb] dark:bg-[#101114] border-r border-slate-200/80 dark:border-zinc-800/80 flex-col justify-between py-4 px-3">
        <div className="flex flex-col gap-4 overflow-y-auto no-scrollbar">
          
          {/* Search Box */}
          <div className="flex items-center gap-1.5 bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 rounded-xl px-2.5 py-1.5 shadow-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Search chats..."
              value={searchThreadQuery}
              onChange={(e) => setSearchThreadQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          {/* Main Chat Item */}
          <div className="space-y-1">
            <button
              onClick={() => handleSelectThread('main')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                activeThreadId === 'main'
                  ? 'bg-slate-200/70 dark:bg-zinc-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800/50'
              }`}
            >
              <span className="truncate">Main chat</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            </button>
          </div>

          {/* Side chats section header with + and delete-all buttons */}
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between px-2 text-[11px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">
              <span>Side chats</span>
              <div className="flex items-center gap-1">
                {threads.length > 0 && (
                  <button
                    onClick={() => setIsDeleteAllOpen(true)}
                    title="Clear all chat history"
                    className="w-5 h-5 rounded-lg flex items-center justify-center hover:bg-rose-100 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-500 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={handleCreateNewThread}
                  title="New chat thread"
                  className="w-5 h-5 rounded-lg flex items-center justify-center hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Side Chat Threads (Blank on 1st visit, populates as user chats!) */}
            {filteredThreads.length === 0 ? (
              <div className="px-3 py-6 text-center text-slate-400 dark:text-zinc-500 space-y-1">
                <MessageSquare className="w-5 h-5 mx-auto stroke-[1.5] text-slate-300 dark:text-zinc-600 mb-1" />
                <p className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">No chat history yet</p>
                <p className="text-[10px] text-slate-400 dark:text-zinc-500 leading-tight">Start chatting to record tasks</p>
              </div>
            ) : (
              <div className="space-y-0.5 mt-1">
                {filteredThreads.map((thread) => (
                  <div key={thread.id} className="relative group">
                    <div
                      onClick={() => handleSelectThread(thread.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-all flex items-center justify-between cursor-pointer select-none ${
                        activeThreadId === thread.id
                          ? 'bg-slate-200/70 dark:bg-zinc-800 text-slate-900 dark:text-white font-medium shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      <span className="truncate pr-2">{thread.title}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] text-slate-400 group-hover:hidden">
                          {thread.lastMessageTime}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveMenuThreadId(activeMenuThreadId === thread.id ? null : thread.id);
                          }}
                          title="Options"
                          className="hidden group-hover:flex p-1 rounded hover:bg-slate-300/60 dark:hover:bg-zinc-700 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 transition-colors"
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Popover Dropdown Menu */}
                    {activeMenuThreadId === thread.id && (
                      <>
                        <div
                          className="fixed inset-0 z-40"
                          onClick={() => setActiveMenuThreadId(null)}
                        />
                        <div className="absolute right-1 top-full mt-1 z-50 w-32 rounded-xl bg-white dark:bg-[#1a1b20] border border-slate-200 dark:border-zinc-800 shadow-xl py-1 text-xs animate-in fade-in-50 zoom-in-95">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenuThreadId(null);
                              setThreadToDelete(thread.id);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-left font-medium transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quick Suggestion Chips at Bottom */}
        <div className="border-t border-slate-200/80 dark:border-zinc-800/80 pt-3 space-y-1.5">
          <p className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 px-1 uppercase tracking-wider">
            Quick Actions
          </p>
          <button
            onClick={() => handleSendMessage('Diwali ke liye ek attractive reel script aur hashtags banao')}
            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18191e] border border-slate-200/80 dark:border-zinc-800 text-[11px] text-slate-600 dark:text-zinc-300 hover:border-teal-500 transition-colors truncate"
          >
            🎬 Reel script & hooks
          </button>
          <button
            onClick={() => handleSendMessage('Tolee ke competitor apps ke naye features check karke batao')}
            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18191e] border border-slate-200/80 dark:border-zinc-800 text-[11px] text-slate-600 dark:text-zinc-300 hover:border-teal-500 transition-colors truncate"
          >
            🔍 Competitor check karo
          </button>
          <button
            onClick={() => handleSendMessage('Kal subah 10 baje ke liye ek business promotional post plan karo')}
            className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18191e] border border-slate-200/80 dark:border-zinc-800 text-[11px] text-slate-600 dark:text-zinc-300 hover:border-teal-500 transition-colors truncate"
          >
            📅 Post schedule plan
          </button>
        </div>
      </aside>

      {/* ========================================================= */}
      {/* 2B. MOBILE NAVIGATION & THREADS DRAWER (Slide-over)       */}
      {/* ========================================================= */}
      {isMobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          {/* Backdrop */}
          <div 
            onClick={() => setIsMobileNavOpen(false)}
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
          />

          {/* Drawer Body */}
          <div className="relative w-72 max-w-[80vw] bg-white dark:bg-[#121317] h-full shadow-2xl flex flex-col justify-between py-4 px-3 z-10 animate-in slide-in-from-left duration-200">
            <div className="flex flex-col gap-4 overflow-y-auto no-scrollbar">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-teal-500 to-emerald-600 text-white flex items-center justify-center font-black text-sm">
                    t
                  </div>
                  <span className="font-bold text-sm text-slate-900 dark:text-white">Tolee AI</span>
                </div>
                <button
                  onClick={() => setIsMobileNavOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Main chat button */}
              <button
                onClick={() => handleSelectThread('main')}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold ${
                  activeThreadId === 'main'
                    ? 'bg-slate-200/80 dark:bg-zinc-800 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <span>Main chat</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              </button>

              {/* Side Chats */}
              <div className="space-y-1">
                <div className="flex items-center justify-between px-2 text-[11px] font-bold text-slate-400 uppercase">
                  <span>Side chats</span>
                  <div className="flex items-center gap-1">
                    {threads.length > 0 && (
                      <button
                        onClick={() => setIsDeleteAllOpen(true)}
                        title="Clear all chat history"
                        className="p-1 rounded-md hover:bg-rose-100 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={handleCreateNewThread}
                      className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {filteredThreads.length === 0 ? (
                  <p className="text-[11px] text-slate-400 px-2 py-3 text-center">No chat history yet</p>
                ) : (
                  filteredThreads.map((t) => (
                    <div
                      key={t.id}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs ${
                        activeThreadId === t.id ? 'bg-slate-200/80 dark:bg-zinc-800 font-bold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      <button
                        onClick={() => handleSelectThread(t.id)}
                        className="truncate text-left flex-1 mr-2"
                      >
                        {t.title}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setThreadToDelete(t.id);
                        }}
                        title="Delete chat"
                        className="p-1 rounded text-slate-400 hover:text-rose-500 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-zinc-800 pt-3">
              <Link
                href="/feed"
                className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs font-bold text-slate-700 dark:text-zinc-200"
              >
                <span>Exit to Tolee Feed</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 3. CENTER MAIN CHAT CANVAS                                 */}
      {/* ========================================================= */}
      <main className="flex-1 flex flex-col h-full bg-white dark:bg-[#0c0d10] relative min-w-0 overflow-hidden">
        
        {/* Top Header Bar (Desktop & Mobile) */}
        <header className="h-14 shrink-0 border-b border-slate-200/80 dark:border-zinc-800/80 px-3 sm:px-6 flex items-center justify-between bg-white/80 dark:bg-[#0c0d10]/80 backdrop-blur-md z-10">
          
          <div className="flex items-center gap-2 min-w-0">
            {/* Mobile Menu Button */}
            <button
              onClick={() => setIsMobileNavOpen(true)}
              className="md:hidden p-1.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
              title="Open Navigation"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Mascot Icon in Mobile header */}
            <div className="w-7 h-7 rounded-full overflow-hidden bg-teal-50 dark:bg-zinc-800 border border-teal-200 dark:border-zinc-700 flex items-center justify-center shrink-0">
              <img src="/tolee-ai-avatar.png" alt="Tolee" className="w-full h-full object-contain" />
            </div>

            <div className="min-w-0">
              <h2 className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                {activeThreadId === 'main' ? 'Main chat' : threads.find(t => t.id === activeThreadId)?.title || 'Side chat'}
              </h2>
            </div>
            
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-full px-2 py-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Active
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* New Chat Button */}
            <button
              onClick={handleCreateNewThread}
              title="Start new chat"
              className="h-8 w-8 sm:w-auto sm:px-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center gap-1 text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New</span>
            </button>

            {/* Generative AI Studio Button */}
            <Button
              size="sm"
              onClick={() => setIsGenerativeStudioOpen(true)}
              className="h-8 rounded-xl px-2.5 sm:px-3 text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white flex items-center gap-1.5 shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">AI Studio</span>
            </Button>

            {/* Shared WhatsApp Connect Button */}
            <WhatsAppConnectButton />

            {/* Invite Button */}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(window.location.href);
                alert('Tolee AI Manager link copied to clipboard!');
              }}
              className="h-8 rounded-xl px-2.5 text-xs font-semibold border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-1"
            >
              <UserPlus className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Invite</span>
            </Button>

            {/* Toggle Right Activity Panel (Desktop: toggle panel, Mobile: open drawer) */}
            <button
              onClick={() => {
                if (window.innerWidth < 768) {
                  setIsMobileActivityOpen(true);
                } else {
                  setIsRightPanelOpen(!isRightPanelOpen);
                }
              }}
              title="Activity & Tolee Assistant"
              className="w-8 h-8 rounded-xl flex items-center justify-center border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
            >
              <Bot className="w-4 h-4 text-teal-600" />
            </button>
          </div>
        </header>

        {/* Chat Feed */}
        <div className="flex-1 overflow-y-auto min-h-0 px-3 sm:px-8 py-3 sm:py-6 space-y-3 sm:space-y-6 max-w-3xl mx-auto w-full">
          
          {messages.map((msg) => (
            <div key={msg.id} className="space-y-3">
              
              {/* Optional: Embedded Browser Action Card */}
              {msg.browserCard && (
                <div className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-[#f9fafb] dark:bg-[#141519] overflow-hidden shadow-xs animate-in fade-in transition-all">
                  <div className="flex items-center justify-between px-3 py-2 bg-slate-100 dark:bg-[#18191e] border-b border-slate-200/80 dark:border-zinc-800/80">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-zinc-700" />
                        <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-zinc-700" />
                        <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-zinc-700" />
                      </div>
                      <div className="flex items-center gap-1 text-[10px] sm:text-[11px] text-slate-500 dark:text-zinc-400 bg-white dark:bg-[#101114] border border-slate-200 dark:border-zinc-800 rounded-lg px-2 py-0.5 truncate max-w-[200px] sm:max-w-md">
                        <Globe className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{msg.browserCard.url}</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 sm:p-5 flex flex-col items-center justify-center text-center space-y-2.5 bg-white dark:bg-[#121316]">
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400 flex items-center justify-center">
                      <Globe className="w-5 h-5 sm:w-6 sm:h-6 animate-pulse" />
                    </div>
                    <div className="max-w-md space-y-1">
                      <h4 className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">
                        {msg.browserCard.title}
                      </h4>
                      <p className="text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">
                        {msg.browserCard.snippet}
                      </p>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => window.open(msg.browserCard?.url, '_blank')}
                      className="rounded-xl text-xs font-semibold h-7 sm:h-8 px-3 sm:px-4 border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center gap-1.5"
                    >
                      <span>Open browser</span>
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              )}

              {/* Muse Browser Task Status Badge */}
              {msg.browserSession && (
                <div className="flex w-full justify-start">
                  <div className="flex items-center justify-between w-full max-w-[90%] sm:max-w-2xl bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 rounded-2xl p-3 shadow-xs mb-1">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          msg.browserSession.isBlocked
                            ? 'bg-rose-500/15 text-rose-500'
                            : msg.browserSession.isStopped
                            ? 'bg-rose-500/10 text-rose-500'
                            : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        <Globe className={`w-4 h-4 ${msg.browserSession.isStopped || msg.browserSession.isBlocked ? '' : 'animate-spin'}`} />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                            Browser Operator
                          </span>
                          {msg.browserSession.diagnosticState === 'CAPTCHA_REQUIRED' ? (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-500 font-bold">
                              CAPTCHA Required
                            </span>
                          ) : msg.browserSession.diagnosticState === 'NAVIGATION_TIMEOUT' ? (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-500 font-bold">
                              Timeout
                            </span>
                          ) : msg.browserSession.isBlocked ? (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-500 font-bold">
                              Access Blocked
                            </span>
                          ) : msg.browserSession.isStopped ? (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-400 font-bold">
                              Paused
                            </span>
                          ) : null}
                        </div>
                        <p
                          className={`text-[11px] font-semibold ${
                            msg.browserSession.isBlocked
                              ? 'text-rose-600 dark:text-rose-400'
                              : msg.browserSession.isStopped
                              ? 'text-slate-400 dark:text-zinc-500'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {msg.browserSession.statusText || (msg.browserSession.isBlocked ? 'Access Blocked by Website Security Service' : 'Waiting for you...')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          setBrowserSession(msg.browserSession);
                          setIsRightPanelOpen(true);
                          setRightPanelTab('browser');
                        }}
                        className="px-3 py-1 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                      >
                        Open View
                      </button>
                      {msg.browserSession.isBlocked ? (
                        <button
                          onClick={() => window.open(msg.browserSession.currentUrl || `https://${msg.browserSession.targetDomain}`, '_blank', 'noopener,noreferrer')}
                          className="px-2.5 py-1 rounded-xl border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <span>Popout</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      ) : msg.browserSession.isStopped ? (
                        <button
                          onClick={() => handleResumeTask(msg.id)}
                          className="px-2.5 py-1 rounded-xl border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer"
                        >
                          Resume task
                        </button>
                      ) : (
                        <button
                          onClick={() => handleStopTask(msg.id)}
                          className="px-2.5 py-1 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                        >
                          Stop task
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Message Bubble */}
              {msg.text && (
                <div className={`flex w-full ${msg.isAI ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`relative max-w-[90%] sm:max-w-2xl text-xs sm:text-[13.5px] leading-relaxed transition-all ${
                      msg.isAI
                        ? 'bg-[#f8f9fa] dark:bg-[#15161b] text-slate-800 dark:text-zinc-100 border border-slate-200/70 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-5 shadow-xs'
                        : 'bg-teal-600 text-white rounded-2xl px-3.5 sm:px-4 py-2.5 sm:py-3 shadow-xs'
                    }`}
                  >
                    <AIMessageRenderer content={msg.text} isAI={msg.isAI} />

                    {/* Footer bar for AI messages (Copy, Thumbs) */}
                    {msg.isAI && (
                      <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-slate-200/50 dark:border-zinc-800/60 text-[11px] text-slate-400">
                        <span className="text-[10px]">{msg.time}</span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleCopy(msg.id, msg.text)}
                            title="Copy message"
                            className="p-1 hover:text-slate-700 dark:hover:text-zinc-200 rounded-md transition-colors"
                          >
                            {copiedMsgId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button title="Good response" className="p-1 hover:text-slate-700 dark:hover:text-zinc-200 rounded-md transition-colors">
                            <ThumbsUp className="w-3.5 h-3.5" />
                          </button>
                          <button title="Bad response" className="p-1 hover:text-slate-700 dark:hover:text-zinc-200 rounded-md transition-colors">
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Approval Card */}
              {msg.approvalPayload && (
                <div className="max-w-[92%] sm:max-w-2xl">
                  <OpenDotsApprovalCard
                    approval={msg.approvalPayload}
                    isExecuting={publishingActionId === msg.id}
                    isExecuted={Boolean(msg.interactiveAction?.executed)}
                    onApprove={async (data) => {
                      setPublishingActionId(msg.id);
                      try {
                        const res = await executeConfirmedAIAction(msg.approvalPayload.actionType, undefined, data);
                        if (res.success) {
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === msg.id
                                ? {
                                    ...m,
                                    text: `${m.text}\n\n✅ **Approved & Executed!** ${res.message || 'Action executed successfully.'}`,
                                    interactiveAction: { type: 'EXECUTED', label: 'Executed', payload: data, executed: true },
                                    approvalPayload: undefined
                                  }
                                : m
                            )
                          );
                        }
                      } finally {
                        setPublishingActionId(null);
                      }
                    }}
                    onReject={() => {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === msg.id
                            ? {
                                ...m,
                                text: `${m.text}\n\n❌ **Action Cancelled** by user.`,
                                approvalPayload: undefined
                              }
                            : m
                        )
                      );
                    }}
                  />
                </div>
              )}

              {msg.attachment?.type === 'whatsapp_qr' && msg.attachment.url && (
                <div className="p-3 rounded-2xl bg-white border-2 border-emerald-500 shadow-sm w-fit">
                  <img src={msg.attachment.url} alt="WhatsApp QR Code" className="w-44 h-44 rounded-xl" />
                  <div className="text-[11px] font-bold text-emerald-700 mt-1.5 text-center">
                    Scan with WhatsApp → Linked Devices
                  </div>
                </div>
              )}

              {/* Interactive Action Card (Open-Higgsfield Video / Image / WhatsApp actions) */}
              {msg.interactiveAction && !msg.interactiveAction.executed && (
                <div className="pt-1 flex items-center gap-2">
                  {msg.interactiveAction.type === 'MUSIC_PLAYER' && msg.interactiveAction.payload?.song && (
                    <div className="w-full max-w-md p-3.5 rounded-2xl bg-gradient-to-br from-teal-950 to-slate-900 text-white border border-teal-700/40 shadow-md space-y-2.5">
                      <div className="flex items-center gap-3">
                        {msg.interactiveAction.payload.song.coverUrl && (
                          <img
                            src={msg.interactiveAction.payload.song.coverUrl}
                            alt={msg.interactiveAction.payload.song.title}
                            className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white/10"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] font-black uppercase text-teal-400 tracking-wider">Now Playing • Tolee Songs</div>
                          <div className="text-xs font-black truncate">{msg.interactiveAction.payload.song.title}</div>
                          <div className="text-[11px] text-slate-300 truncate">{msg.interactiveAction.payload.song.artistName}</div>
                        </div>
                        <Link
                          href={msg.interactiveAction.payload.url || `/songs/audio/${msg.interactiveAction.payload.song.id}`}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white shrink-0"
                        >
                          Open
                        </Link>
                      </div>
                      {msg.interactiveAction.payload.song.audioUrl && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (musicState.song?.id === msg.interactiveAction?.payload?.song?.id && musicState.isPlaying) {
                                controlSharedPlayer('PAUSE_MUSIC_PLAYER', {}, 'ui_pause');
                              } else if (musicState.song?.id === msg.interactiveAction?.payload?.song?.id && musicState.isPaused) {
                                controlSharedPlayer('RESUME_MUSIC_PLAYER', {}, 'ui_resume');
                              } else {
                                controlSharedPlayer('MUSIC_PLAYER', { ...msg.interactiveAction?.payload, confirmRequired: false }, 'ui_play');
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold cursor-pointer"
                          >
                            {musicState.song?.id === msg.interactiveAction.payload.song.id && musicState.isPlaying ? '⏸ Pause' : '▶ Play'}
                          </button>
                          {musicState.song?.id === msg.interactiveAction.payload.song.id && (musicState.isPlaying || musicState.isPaused) && (
                            <button
                              type="button"
                              onClick={() => controlSharedPlayer('STOP_MUSIC_PLAYER', {}, 'ui_stop')}
                              className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                            >
                              ⏹ Stop
                            </button>
                          )}
                        </div>
                      )}
                      {Array.isArray(msg.interactiveAction.payload.allResults) &&
                        msg.interactiveAction.payload.allResults.length > 1 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {msg.interactiveAction.payload.allResults.slice(1).map((alt: any) => (
                              <button
                                key={alt.id}
                                type="button"
                                onClick={() =>
                                  setMessages((prev) =>
                                    prev.map((m) =>
                                      m.id === msg.id
                                        ? {
                                            ...m,
                                            interactiveAction: {
                                              ...m.interactiveAction!,
                                              payload: {
                                                ...m.interactiveAction!.payload,
                                                song: alt,
                                                url: `/songs/audio/${alt.id}`,
                                              },
                                            },
                                          }
                                        : m
                                    )
                                  )
                                }
                                className="text-[10px] px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 truncate max-w-[180px] cursor-pointer"
                              >
                                ▶ {alt.title}
                              </button>
                            ))}
                          </div>
                        )}
                    </div>
                  )}
                  {(msg.interactiveAction.type === 'WHATSAPP_SEND_CONFIRM' || msg.interactiveAction.type === 'TOLEE_CHAT_SEND_CONFIRM') && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => handleSendMessage('Haan bhejo')}
                        disabled={isLoading}
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 h-8 shadow-xs"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{msg.interactiveAction.label || 'Confirm & Send'}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === msg.id
                                ? { ...m, interactiveAction: { ...m.interactiveAction!, executed: true }, text: `${m.text}\n\n❌ Cancelled.` }
                                : m
                            )
                          )
                        }
                        disabled={isLoading}
                        className="rounded-xl text-xs font-bold h-8"
                      >
                        Cancel
                      </Button>
                    </>
                  )}
                  {msg.interactiveAction.type === 'WHATSAPP_PREVIEW_CONFIRM' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => handleSendMessage('Haan, bhejo')}
                        disabled={isLoading}
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 h-8 shadow-xs"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Haan, Bhejo</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          handleSendMessage(
                            msg.interactiveAction?.payload?.aiRewrite ? 'AI Rewrite OFF' : 'AI Rewrite ON'
                          )
                        }
                        disabled={isLoading}
                        className="rounded-xl text-xs font-bold h-8"
                      >
                        {msg.interactiveAction?.payload?.aiRewrite ? 'AI Rewrite OFF Karo' : 'AI Rewrite ON Karo'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleSendMessage('Cancel')}
                        disabled={isLoading}
                        className="rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold h-8"
                      >
                        Cancel
                      </Button>
                    </>
                  )}
                  {msg.interactiveAction.type === 'PREVIEW_VIDEO' && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        const res = await executeConfirmedAIAction('SAVE_REEL_DRAFT', undefined, msg.interactiveAction?.payload);
                        if (res.success) {
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === msg.id
                                ? {
                                    ...m,
                                    text: `${m.text}\n\n✅ **Reel Draft Saved!** Aapke account me private reel draft save ho gaya hai (Draft ID: ${res.draftId}).`,
                                    interactiveAction: { ...m.interactiveAction!, executed: true },
                                  }
                                : m
                            )
                          );
                        }
                      }}
                      className="rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold gap-1.5 h-8 shadow-xs"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>💾 Save as Reel Draft</span>
                    </Button>
                  )}
                  {msg.interactiveAction.type === 'PREVIEW_IMAGE' && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setMessages((prev) =>
                          prev.map((m) =>
                            m.id === msg.id
                              ? {
                                  ...m,
                                  approvalPayload: {
                                    actionType: 'PUBLISH_POST',
                                    title: 'Publish Creative to Feed',
                                    description: 'Confirm publishing this AI creative to your public Tolee feed.',
                                    summary: msg.interactiveAction?.payload?.caption,
                                    data: msg.interactiveAction?.payload,
                                  },
                                }
                              : m
                          )
                        );
                      }}
                      className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold gap-1.5 h-8 shadow-xs"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>🚀 Review & Publish to Feed</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}

          {/* Loading Indicator */}
          {isLoading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl px-3 py-2 w-fit animate-pulse">
              <Bot className="w-3.5 h-3.5 animate-spin text-teal-600" />
              <span>Tolee AI soch raha hai aur tools chala raha hai...</span>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* ========================================================= */}
        {/* BOTTOM FLOATING INPUT DOCK (Mobile & Desktop)             */}
        {/* ========================================================= */}
        <div className="shrink-0 w-full p-2.5 sm:p-4 lg:p-6 bg-gradient-to-t from-white via-white/95 to-transparent dark:from-[#0c0d10] dark:via-[#0c0d10]/95 pb-[calc(4.8rem+env(safe-area-inset-bottom))] lg:pb-6 z-20">
          {/* Muse-Style "A task needs review" Floating Banner */}
          {browserSession && browserSession.status === 'waiting_user' && !browserSession.isStopped && !browserSession.isBlocked && browserSession.status !== 'blocked' && (
            <div className="max-w-3xl mx-auto mb-2.5 px-1 animate-in fade-in slide-in-from-bottom duration-200">
              <div className="flex items-center justify-between p-2.5 sm:p-3 rounded-2xl bg-amber-500/15 dark:bg-amber-950/40 border border-amber-500/30 shadow-xs">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping" />
                  <div>
                    <p className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                      A task needs review
                    </p>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300/80">
                      {browserSession.statusText || 'Action required in live browser session.'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setIsRightPanelOpen(true);
                    setRightPanelTab('browser');
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs shadow-sm active:scale-95 transition-all cursor-pointer"
                >
                  Review
                </button>
              </div>
            </div>
          )}

          <div className="max-w-3xl mx-auto relative bg-[#f4f5f7] dark:bg-[#17181d] border border-slate-200/90 dark:border-zinc-800/90 rounded-2xl shadow-xs transition-all focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/20">
            <div className="flex items-center px-2.5 sm:px-3.5 py-1.5 sm:py-2 gap-1.5 sm:gap-2">
              
              {/* Plus Button for Attachments */}
              <button
                type="button"
                onClick={() => {
                  const input = document.createElement('input');
                  input.type = 'file';
                  input.accept = 'image/*,application/pdf,.doc,.docx,.txt';
                  input.onchange = (e: any) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      handleSendMessage(`Attached file: ${file.name}. Please inspect and summarize.`);
                    }
                  };
                  input.click();
                }}
                title="Add attachment"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-zinc-800 transition-colors shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>

              {/* Text Input */}
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage(inputMessage);
                  }
                }}
                placeholder="+ Message"
                className="flex-1 bg-transparent text-xs sm:text-sm text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none py-1"
              />

              {/* Voice Chat Status / Partial Transcript / Permission Notice (only when VOICE_CHAT_ENABLED=true) */}
              {voiceChat.voiceEnabled && (voiceChat.isListening || voiceChat.partialTranscript || voiceChat.voiceNotice) && (
                <div className="mb-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 truncate text-slate-700 dark:text-zinc-200">
                    {voiceChat.voiceNotice ? (
                      <span className="text-amber-700 dark:text-amber-400">{voiceChat.voiceNotice}</span>
                    ) : (
                      <span>
                        <span className="font-bold text-rose-500 mr-1.5">● Listening…</span>
                        {voiceChat.partialTranscript || 'Boliye, main sun raha hoon…'}
                      </span>
                    )}
                  </div>
                  {voiceChat.voiceNotice && (
                    <button
                      type="button"
                      onClick={() => voiceChat.setVoiceNotice(null)}
                      className="text-[10px] font-bold text-slate-400 hover:text-slate-600"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              )}

              {/* Speaker / Mode Controls (only when VOICE_CHAT_ENABLED=true) */}
              {voiceChat.voiceEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() => voiceChat.setVoiceMode(voiceChat.voiceMode === 'push-to-talk' ? 'hands-free' : 'push-to-talk')}
                    title="Switch voice mode (Push-to-Talk / Hands-Free)"
                    className="px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200 shrink-0"
                  >
                    {voiceChat.voiceMode === 'push-to-talk' ? 'PTT' : 'Auto'}
                  </button>
                  <button
                    type="button"
                    onClick={voiceChat.toggleMute}
                    title={voiceChat.isMuted ? 'Unmute AI voice' : 'Mute AI voice'}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                      voiceChat.isMuted
                        ? 'text-slate-400 hover:text-slate-700'
                        : 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                    }`}
                  >
                    {voiceChat.isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </>
              )}

              {/* Voice / Mic Button */}
              <button
                type="button"
                onClick={() => {
                  if (voiceChat.voiceEnabled) {
                    setIsVoiceOverlayOpen(true);
                    voiceChat.startListening('hands-free');
                    return;
                  }
                  if (!('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)) {
                    alert('Speech recognition is not supported in this browser.');
                    return;
                  }
                  const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
                  const rec = new SpeechRec();
                  rec.lang = 'hi-IN';
                  rec.onstart = () => setIsListening(true);
                  rec.onend = () => setIsListening(false);
                  rec.onresult = (e: any) => {
                    const transcript = e.results[0][0].transcript;
                    if (transcript) {
                      setInputMessage(transcript);
                    }
                  };
                  rec.start();
                }}
                title={
                  voiceChat.voiceEnabled
                    ? 'Open Voice Mode'
                    : isListening
                      ? 'Listening...'
                      : 'Voice input'
                }
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                  (voiceChat.voiceEnabled ? voiceChat.isListening : isListening)
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-zinc-800'
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>

              {/* Send Button */}
              <button
                type="button"
                onClick={() => handleSendMessage(inputMessage)}
                disabled={!inputMessage.trim() || isLoading}
                title="Send message"
                className="w-7 h-7 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-90 transition-opacity shrink-0"
              >
                <ArrowUp className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* ========================================================= */}
      {/* 4. RIGHT SIDEBAR (Desktop: Panel, Mobile: Drawer)         */}
      {/* ========================================================= */}
      
      {/* Helper function to render Right Sidebar Content */}
      {(() => {
        const renderSidebarContent = (isMobileView: boolean = false) => {
          if (rightPanelTab === 'browser') {
            return (
              <LiveBrowserOperatorCanvas
                onClose={() => {
                  if (isMobileView) setIsMobileActivityOpen(false);
                  else setIsRightPanelOpen(false);
                  setRightPanelTab('tasks');
                }}
                onStopTask={handleStopTask}
                onResumeTask={handleResumeTask}
                onVerifyLink={async (siteId) => {
                  const res = await executeConfirmedAIAction('CONFIRM_BACKLINK_VERIFICATION', undefined, { siteId });
                  if (res.success) {
                    const verifiedName =
                      siteId === 'linkedin'
                        ? 'LinkedIn'
                        : siteId === 'alternativeto'
                        ? 'AlternativeTo'
                        : 'Crunchbase';
                    setMessages((prev) => [
                      ...prev,
                      {
                        id: `ai_${Date.now()}`,
                        sender: 'Tolee AI Manager',
                        text: `✅ **Verified!** ${verifiedName} backlink confirmation completed. Tolee AI has verified domain ownership.`,
                        isAI: true,
                        time: formatTime(),
                      },
                    ]);
                    setActivities((prev) => [
                      {
                        id: `act_${Date.now()}`,
                        title: `${verifiedName} Backlink Verified`,
                        subtitle: 'Live backlink active for tolee.in',
                        time: formatTime(),
                        completed: true,
                      },
                      ...prev,
                    ]);
                  }
                }}
                session={browserSession}
                targetDomain={browserSession?.targetDomain || 'linkedin.com'}
                initialUrl={browserSession?.currentUrl || 'https://www.linkedin.com'}
                isStopped={Boolean(browserSession?.isStopped)}
              />
            );
          }

          return (
            <div className="flex flex-col justify-between h-full py-4 px-4 z-20 overflow-y-auto no-scrollbar">
              <div className="space-y-5">
                
                {/* Header with Close X Button */}
                <div className="flex items-center justify-between pb-1">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Assistant</span>
                  <button
                    onClick={() => {
                      if (isMobileView) setIsMobileActivityOpen(false);
                      else setIsRightPanelOpen(false);
                    }}
                    title="Close panel"
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 rounded-lg transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Assistant Profile: Animated Mascot Avatar & Name "Tolee" */}
                <div className="flex flex-col items-center text-center space-y-2">
                  <div className="relative group cursor-pointer pt-2">
                    {/* Soft Pulsing Radial Glow */}
                    <div className="absolute inset-0 bg-gradient-to-tr from-teal-500/25 via-emerald-400/20 to-teal-400/25 rounded-full blur-xl opacity-75 group-hover:opacity-100 animate-pulse transition-opacity" />

                    {/* Mascot Floating & Waving Stage */}
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center">
                      <img
                        src="/tolee-ai-avatar.png"
                        alt="Tolee Mascot"
                        className="w-full h-full object-contain filter drop-shadow-[0_8px_16px_rgba(20,184,166,0.25)] select-none animate-tolee-mascot-idle hover:scale-105 transition-transform"
                      />

                      {/* Hi / Waving Badge */}
                      <span className="absolute -top-1 -right-1 text-sm bg-white dark:bg-zinc-800 border border-teal-200 dark:border-teal-800 shadow-sm rounded-full px-1.5 py-0.5 animate-tolee-hi select-none">
                        👋
                      </span>

                      {/* Ground Pedestal Shadow */}
                      <div className="absolute -bottom-1 w-16 h-2 bg-black/10 dark:bg-white/10 rounded-full blur-[2px] animate-tolee-shadow" />
                    </div>

                    {/* Edit Pencil Icon Badge */}
                    <button
                      title="Customize Tolee AI Manager personality"
                      onClick={() => alert('Customizing Tolee AI Manager personality & prompts...')}
                      className="absolute bottom-1 right-1 w-6 h-6 rounded-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 flex items-center justify-center shadow-xs hover:scale-110 transition-transform z-10"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Name "Tolee" & Live Status */}
                  <div>
                    <h3 className="font-extrabold text-base text-slate-900 dark:text-white flex items-center justify-center gap-1">
                      <span>Tolee</span>
                      <Sparkles className="w-3.5 h-3.5 text-amber-500 fill-amber-500 animate-bounce" />
                    </h3>
                    <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                      <span className="font-semibold text-[11px] text-teal-600 dark:text-teal-400">Personal AI Manager</span>
                    </div>
                  </div>
                </div>

                {/* 5 Icon Segmented Tabs (Including Live Browser) */}
                <div className="flex items-center justify-around bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 rounded-xl p-1 shadow-xs">
                  <button
                    onClick={() => setRightPanelTab('tasks')}
                    title="Activity & Tasks"
                    className={`p-1.5 rounded-lg transition-all ${
                      rightPanelTab === 'tasks'
                        ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-300'
                    }`}
                  >
                    <CheckSquare className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => setRightPanelTab('browser')}
                    title="Live Browser Operator"
                    className={`p-1.5 rounded-lg transition-all ${
                      (rightPanelTab as string) === 'browser'
                        ? 'bg-slate-100 dark:bg-zinc-800 text-teal-600 dark:text-teal-400 shadow-xs'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-300'
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => setRightPanelTab('safety')}
                    title="Approvals & Safety"
                    className={`p-1.5 rounded-lg transition-all ${
                      rightPanelTab === 'safety'
                        ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-300'
                    }`}
                  >
                    <Shield className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => setRightPanelTab('history')}
                    title="History"
                    className={`p-1.5 rounded-lg transition-all ${
                      rightPanelTab === 'history'
                        ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-300'
                    }`}
                  >
                    <Clock className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => setRightPanelTab('memory')}
                    title="Memory"
                    className={`p-1.5 rounded-lg transition-all ${
                      rightPanelTab === 'memory'
                        ? 'bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-300'
                    }`}
                  >
                    <Fingerprint className="w-4 h-4" />
                  </button>
                </div>

                {/* TAB 1: "Today" Activity Timeline (Blank for 1st visit, populates live!) */}
                {rightPanelTab === 'tasks' && (
                  <div className="space-y-3 pt-1">
                    <p className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                      Today
                    </p>

                    {activities.length === 0 ? (
                      <div className="px-3 py-6 text-center text-slate-400 dark:text-zinc-500 space-y-1.5 bg-white dark:bg-[#18191e] border border-slate-200/80 dark:border-zinc-800 rounded-2xl">
                        <CheckSquare className="w-6 h-6 mx-auto stroke-[1.5] text-teal-500/70 dark:text-teal-400/70" />
                        <p className="text-xs font-bold text-slate-700 dark:text-zinc-300">No activity yet</p>
                        <p className="text-[11px] leading-relaxed">When you ask Tolee to search, write, or schedule, your live task history will appear here.</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {activities.map((act) => (
                          <div key={act.id} className="flex items-start gap-2.5 text-xs group">
                            <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                              act.completed
                                ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                                : 'border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-400'
                            }`}>
                              <Check className="w-3 h-3 stroke-[2.5]" />
                            </div>

                            <div className="flex-1 min-w-0">
                              <p className="font-semibold text-slate-800 dark:text-zinc-100 leading-tight truncate">
                                {act.title}
                              </p>
                              <p className="text-[11px] text-slate-400 dark:text-zinc-500 line-clamp-1 mt-0.5">
                                {act.subtitle}
                              </p>
                              <span className="text-[10px] text-slate-400 dark:text-zinc-500">
                                {act.time}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: Approvals / Safety */}
                {rightPanelTab === 'safety' && (
                  <div className="space-y-2 pt-1 text-xs">
                    <p className="font-bold text-slate-800 dark:text-zinc-200">Pending Approvals</p>
                    <div className="p-3 rounded-xl bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 space-y-1.5">
                      <p className="text-slate-500 dark:text-zinc-400 text-[11px]">
                        No pending high-risk actions. All drafts are secure.
                      </p>
                    </div>
                  </div>
                )}

                {/* TAB 3: History */}
                {rightPanelTab === 'history' && (
                  <div className="space-y-2 pt-1 text-xs">
                    <p className="font-bold text-slate-800 dark:text-zinc-200">Recent Sessions</p>
                    {threads.length === 0 ? (
                      <p className="text-[11px] text-slate-400 p-2 text-center">No past sessions yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {threads.map((t) => (
                          <div key={t.id} className="p-2 rounded-lg bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 text-[11px]">
                            <p className="font-medium text-slate-700 dark:text-zinc-300">{t.title}</p>
                            <p className="text-slate-400 text-[10px]">{t.lastMessageTime}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 4: Memory */}
                {rightPanelTab === 'memory' && (
                  <div className="space-y-2 pt-1 text-xs">
                    <p className="font-bold text-slate-800 dark:text-zinc-200">AI Memory & Facts</p>
                    <div className="p-3 rounded-xl bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 space-y-2 text-[11px] text-slate-600 dark:text-zinc-300">
                      <p>• Language: Hinglish preferred</p>
                      <p>• Platform: Tolee AI Social Media</p>
                      <p>• Region: India / Worldwide</p>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          try {
                            localStorage.removeItem('tolee_ai_threads');
                            localStorage.removeItem('tolee_ai_activities');
                            localStorage.removeItem('tolee_ai_messages');
                          } catch (_) {}
                          setThreads([]);
                          setActivities([]);
                          alert('History & Memory reset for this session.');
                        }}
                        className="w-full text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[10px] h-6 mt-1"
                      >
                        Clear session data
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Brand Footer */}
              <div className="border-t border-slate-200/80 dark:border-zinc-800/80 pt-3 flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1">
                  <Shield className="w-3 h-3 text-emerald-500" />
                  <span>Safe Agent Loop</span>
                </span>
                <span className="text-[10px]">v1.7.6</span>
              </div>
            </div>
          );
        };

        return (
          <>
            {/* Desktop Panel */}
            {isRightPanelOpen && (
              <aside className={`hidden md:flex ${rightPanelTab === 'browser' ? 'w-[480px] lg:w-[540px] xl:w-[600px]' : 'w-72 lg:w-80'} shrink-0 bg-[#f9fafb] dark:bg-[#101114] border-l border-slate-200/80 dark:border-zinc-800/80 flex-col justify-between transition-all duration-300`}>
                {renderSidebarContent(false)}
              </aside>
            )}

            {/* Mobile Activity Drawer */}
            {isMobileActivityOpen && (
              <div className="fixed inset-0 z-50 md:hidden flex justify-end">
                <div 
                  onClick={() => setIsMobileActivityOpen(false)}
                  className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
                />
                <div className={`relative ${rightPanelTab === 'browser' ? 'w-full max-w-[96vw]' : 'w-80 max-w-[85vw]'} bg-[#f9fafb] dark:bg-[#101114] h-full shadow-2xl z-10 animate-in slide-in-from-right duration-200`}>
                  {renderSidebarContent(true)}
                </div>
              </div>
            )}
          </>
        );
      })()}

      {/* Scoped CSS Keyframe Animations for Tolee Mascot */}
      <style jsx global>{`
        @keyframes toleeMascotIdle {
          0%, 100% {
            transform: translateY(0px) rotate(0deg) scale(1);
          }
          20% {
            transform: translateY(-6px) rotate(-4deg) scale(1.02);
          }
          40% {
            transform: translateY(-1px) rotate(3deg) scale(1.01);
          }
          60% {
            transform: translateY(-7px) rotate(-3deg) scale(1.03);
          }
          80% {
            transform: translateY(-2px) rotate(2deg) scale(1.01);
          }
        }

        @keyframes toleeShadow {
          0%, 100% {
            transform: scale(1);
            opacity: 0.28;
          }
          20%, 60% {
            transform: scale(0.82);
            opacity: 0.12;
          }
          40%, 80% {
            transform: scale(0.95);
            opacity: 0.22;
          }
        }

        @keyframes toleeHiWave {
          0%, 100% {
            transform: rotate(0deg) translateY(0);
          }
          15% {
            transform: rotate(24deg) translateY(-3px) scale(1.1);
          }
          30% {
            transform: rotate(-12deg) translateY(-2px);
          }
          45% {
            transform: rotate(22deg) translateY(-3px) scale(1.1);
          }
          60% {
            transform: rotate(-8deg) translateY(-1px);
          }
          75% {
            transform: rotate(14deg) translateY(-2px);
          }
        }

        .animate-tolee-mascot-idle {
          animation: toleeMascotIdle 3.6s ease-in-out infinite;
          transform-origin: center bottom;
        }

        .animate-tolee-shadow {
          animation: toleeShadow 3.6s ease-in-out infinite;
          transform-origin: center center;
        }

        .animate-tolee-hi {
          animation: toleeHiWave 2.4s ease-in-out infinite;
          transform-origin: 70% 70%;
        }
      `}</style>

      {/* Delete Single Thread Confirmation Modal */}
      {threadToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-500 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white text-sm">Delete chat?</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Are you sure you want to delete this chat thread? This action cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <button
                onClick={() => setThreadToDelete(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => confirmDeleteThread(threadToDelete)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-xs transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Threads Confirmation Modal */}
      {isDeleteAllOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-[#18191e] border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-500 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white text-sm">Delete all chat history?</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  This will permanently clear all your saved chat threads and history.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <button
                onClick={() => setIsDeleteAllOpen(false)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteAllThreads}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-xs transition-colors"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      <GenerativeAiStudioModal
        isOpen={isGenerativeStudioOpen}
        onClose={() => setIsGenerativeStudioOpen(false)}
        title="Tolee AI Creative Studio"
      />

      <audio
        ref={sharedAudioRef}
        className="hidden"
        onPlay={() =>
          setMusicState((prev) => ({ ...prev, isPlaying: true, isPaused: false }))
        }
        onPause={() =>
          setMusicState((prev) => ({
            ...prev,
            isPlaying: false,
            isPaused: Boolean(sharedAudioRef.current?.src && (sharedAudioRef.current?.currentTime || 0) > 0),
          }))
        }
        onEnded={() =>
          setMusicState((prev) => ({ ...prev, isPlaying: false, isPaused: false, currentTime: 0 }))
        }
      />

      {voiceChat.voiceEnabled && (
        <VoiceModeOverlay
          isOpen={isVoiceOverlayOpen}
          onClose={() => {
            setIsVoiceOverlayOpen(false);
            voiceChat.stopListening();
            voiceChat.stopSpeaking();
          }}
          messages={messages}
          isThinking={isLoading}
          isListening={voiceChat.isListening}
          isSpeaking={voiceChat.isSpeaking}
          isSpeakerMuted={voiceChat.isMuted}
          onToggleSpeakerMute={voiceChat.toggleMute}
          partialTranscript={voiceChat.partialTranscript}
          voiceNotice={voiceChat.voiceNotice}
          onDismissNotice={() => voiceChat.setVoiceNotice(null)}
          onStartListening={() => voiceChat.startListening('hands-free')}
          onStopListening={voiceChat.stopListening}
          onSendTypedMessage={(t) => handleSendMessage(t)}
          musicState={musicState}
          onMusicControl={(cmd) => {
            if (cmd === 'pause') controlSharedPlayer('PAUSE_MUSIC_PLAYER', {}, 'overlay_pause');
            else if (cmd === 'resume') controlSharedPlayer('RESUME_MUSIC_PLAYER', {}, 'overlay_resume');
            else controlSharedPlayer('STOP_MUSIC_PLAYER', {}, 'overlay_stop');
          }}
        />
      )}
    </div>
  );
}
