import { callChatCompletionsWithFallback } from '@/lib/ai-gateway/muse-config';
import { normalizeIndicToRoman } from '@/lib/hindiTransliterate';
import {
  getUserChatMessages,
  getUserUnreadSummary,
  getWhatsAppSyncStats,
  listUserWhatsAppChats,
  normalizeWhatsAppDigits,
  sendSingleWhatsAppMessage,
  syncWhatsAppInboxForUser,
} from '@/lib/whatsappInboxService';

export interface WhatsAppChatResult {
  handled: boolean;
  response: string;
  verified?: boolean;
  failed?: boolean;
  failReason?: string;
  interactiveAction?: {
    type: string;
    label: string;
    payload: any;
    executed?: boolean;
  };
}

function isWhatsAppConnectOrShootIntent(
  text: string,
  history: Array<{ role?: string; content?: string }> = []
): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  if (/\b(cancel|chhodo|mat\s*bhejo|band\s*karo|tolee\s*chat|mere\s*profile)\b/i.test(t)) return false;

  const hasChannel = /\b(whats\s*app|wa)\b/i.test(t);
  const hasConnectOrShoot = /\b(shoot|campaign|offer|status|connect(?:ed|ing|ion)?|link|qr)\b/i.test(t);
  if (hasChannel && hasConnectOrShoot) return true;

  if (/\bqr(\s*code)?\b/i.test(t) && /\b(send|show|dikhao|bhejo|chahiye|generate|scan|yes|haan|please|pls|me)\b/i.test(t)) {
    return true;
  }

  // Only treat short connect/QR follow-ups as WhatsApp if the immediately preceding assistant message asked about WhatsApp/QR
  const lastAssistant = [...history].reverse().find((h) => h?.role === 'assistant')?.content || '';
  const prevWasWhatsappPrompt = /\b(qr\s*code|linked devices|whatsapp\s*connect|whatsapp\s*status)\b/i.test(lastAssistant);
  const isStrictConnectFollowUp = /^(connect|qr|link|scan|status|check|haan|yes)$/i.test(t);
  if (prevWasWhatsappPrompt && isStrictConnectFollowUp) {
    return true;
  }

  return false;
}

function detectPhase1InboxIntent(
  text: string,
  history: Array<{ role?: string; content?: string }> = []
): 'SYNC_STATS' | 'UNREAD' | 'CHAT_HISTORY' | 'CHATS_LIST' | 'SEND_CONFIRM_REPLY' | 'SEND_REQUEST' | null {
  const t = (text || '').trim();
  if (!t) return null;

  // Sync stats ("kitne chats sync hue hain", "whatsapp sync status", "sync status")
  if (/\b(kitne\s+chats?\s+sync|sync\s+status|chats?\s+sync\s+hue)\b/i.test(t)) {
    return 'SYNC_STATS';
  }

  // Check if user is replying "haan / yes / bhejo / send" to a pending 1-to-1 send confirmation
  const lastAssistant = [...history].reverse().find((h) => h?.role === 'assistant')?.content || '';
  if (
    /Confirm karein:.*WhatsApp message/i.test(lastAssistant) &&
    /^(haan|ha|yes|ok|okay|confirm|bhejo|bhej do|send|kar do|kardo)\b/i.test(t)
  ) {
    return 'SEND_CONFIRM_REPLY';
  }

  // 1-to-1 send on instruction ("is number pe ye msg karo", "9876543210 pe Hello bhejo", "send whatsapp to ...")
  if (
    (/\b(whats\s*app|wa|number|no\.?)\b/i.test(t) || /\b\d{10,13}\b/.test(t)) &&
    /\b(msg\s*karo|message\s*karo|bhejo|bhej\s*do|send\s*(?:karo|message|msg|whatsapp)|likh\s*do)\b/i.test(t) &&
    !/\b(shoot|campaign|bulk)\b/i.test(t)
  ) {
    return 'SEND_REQUEST';
  }

  // Unread check ("koi naya msg aaya kya", "unread messages", "new whatsapp msg")
  if (
    /\b(koi\s+naya\s+(?:msg|message)|naya\s+(?:msg|message)\s+aaya|new\s+(?:wa|whatsapp)\s+(?:msg|message)|unread\s*(?:msg|message|chat|whatsapp)?)\b/i.test(
      t
    )
  ) {
    return 'UNREAD';
  }

  // Specific chat history ("Rahul ke chat me kya hua", "9876543210 ke chat ka summary")
  if (
    /\b(ke\s+chat\s+me|ki\s+chat\s+me|chat\s+me\s+kya\s+hua|chat\s+history|chat\s+summary|conversation\s+with)\b/i.test(
      t
    )
  ) {
    return 'CHAT_HISTORY';
  }

  // Inbox / conversation list ("whats app me last kisaka msg aaya hai check karo", "check whats app conversation", "mere WhatsApp pe aaj kisne msg kiya")
  if (
    (/\b(whats\s*app|wa)\b/i.test(t) &&
      /\b(kisne\s+(?:msg|message)|kis(?:a)?ka\s+(?:msg|message)|last\s+.*(?:msg|message)|conversation|conversations|inbox|chats|messages\s+aaye|aaj\s+kisne)\b/i.test(
        t
      )) ||
    /\b(last\s+kis(?:a)?ka\s+(?:msg|message)|check\s+whats\s*app\s+conversation)\b/i.test(t)
  ) {
    return 'CHATS_LIST';
  }

  return null;
}

function extractChatQueryFromText(text: string): string {
  const m1 = text.match(/([a-zA-Z0-9+\s._-]{2,40}?)\s+(?:ke|ki|ka)\s+chat/i);
  if (m1?.[1]) return m1[1].trim();
  const m2 = text.match(/chat\s+(?:history\s+)?(?:with|of)\s+([a-zA-Z0-9+\s._-]{2,40})/i);
  if (m2?.[1]) return m2[1].trim();
  const phone = text.match(/\+?\d[\d\s-]{8,14}\d/);
  if (phone?.[0]) return phone[0].replace(/\D/g, '');
  return text.trim();
}

function extractPhoneAndMessage(text: string): { phone: string | null; message: string | null } {
  const phoneMatch = text.match(/(?:\+?91[\s-]?)?[6-9]\d{9}|\+?\d{10,15}/);
  const phone = phoneMatch ? normalizeWhatsAppDigits(phoneMatch[0]) : null;

  // Try quoted text first: "Hello" or 'Hello'
  const quoted = text.match(/["']([^"']{1,1000})["']/);
  if (quoted?.[1]) {
    return { phone, message: quoted[1].trim() };
  }

  // Try after colon or keywords like saying / ki / msg:
  const afterColon = text.match(/(?:saying|likho|likh do|msg karo|message karo|bhejo|bhej do|:)\s*[:\-]?\s*(.+)$/i);
  if (afterColon?.[1]) {
    const cleaned = afterColon[1]
      .replace(/\b(bhejo|bhej do|karo|send karo|on whatsapp|whatsapp pe)\b\.?$/i, '')
      .trim();
    if (cleaned && (!phoneMatch || cleaned !== phoneMatch[0])) {
      return { phone, message: cleaned };
    }
  }

  return { phone, message: null };
}

export async function handleAIManagerWhatsAppCommand(params: {
  userId: string;
  text: string;
  history?: Array<{ role?: string; content?: string }>;
}): Promise<WhatsAppChatResult | null> {
  const trimmed = normalizeIndicToRoman((params.text || '').trim());
  if (!trimmed) return null;

  const history = params.history || [];
  const phase1Intent = detectPhase1InboxIntent(trimmed, history);

  if (phase1Intent === 'SYNC_STATS') {
    console.info('[AI_MANAGER_TOOL] Triggered whatsapp.sync.stats', { userId: params.userId });
    const stats = await getWhatsAppSyncStats(params.userId);
    if (stats.error && !stats.connected) {
      return {
        handled: true,
        verified: false,
        failed: true,
        failReason: stats.error,
        response: `Abhi sync status check nahi ho paya (${stats.error}).`,
      };
    }
    const lastSyncLabel = stats.lastSyncAt ? new Date(stats.lastSyncAt).toLocaleString('en-IN') : 'abhi tak nahi';
    return {
      handled: true,
      verified: true,
      response: stats.connected
        ? `📊 **WhatsApp Sync Status (${stats.phoneNumber})**:\n• Last sync: **${lastSyncLabel}**\n• Synced chats: **${stats.chatCount}**\n• Synced messages: **${stats.messageCount}**`
        : `WhatsApp abhi connected nahi hai. Synced DB me **${stats.chatCount} chats** aur **${stats.messageCount} messages** hain (last sync: ${lastSyncLabel}).`,
    };
  }

  if (phase1Intent === 'UNREAD') {
    console.info('[AI_MANAGER_TOOL] Triggered whatsapp.unread.summary', { userId: params.userId });
    const syncRes = await syncWhatsAppInboxForUser(params.userId, { syncMessagesForTopChats: 5 });
    if (!syncRes.connected) {
      return {
        handled: true,
        response: 'WhatsApp abhi connected nahi hai, isliye unread messages check nahi ho sakte. Pehle QR scan karke connect karein:',
        interactiveAction: {
          type: 'WHATSAPP_MUSE_START',
          label: 'Connect WhatsApp',
          payload: { initialText: 'whatsapp status' },
          executed: true,
        },
      };
    }

    const summary = await getUserUnreadSummary(params.userId, false);
    if (summary.totalUnread === 0) {
      return {
        handled: true,
        response: `✅ WhatsApp (${syncRes.phoneNumber}) par abhi koi naya unread message nahi hai.`,
      };
    }

    const lines = summary.chats.slice(0, 12).map(
      (c, i) => `${i + 1}. **${c.name}** (${c.unreadCount} unread): "${c.preview || '[Media]'}"`
    );
    return {
      handled: true,
      response: `📩 **${summary.totalUnread} unread WhatsApp messages** (${summary.unreadChatCount} chats):\n\n${lines.join('\n')}\n\n_${syncRes.partialHistoryNote}_`,
    };
  }

  if (phase1Intent === 'CHATS_LIST') {
    console.info('[AI_MANAGER_TOOL] Triggered whatsapp.chats.list', { userId: params.userId });
    const syncRes = await syncWhatsAppInboxForUser(params.userId, { syncMessagesForTopChats: 8 });
    if (!syncRes.connected) {
      return {
        handled: true,
        response: 'WhatsApp abhi connected nahi hai. Inbox dekhne ke liye pehle QR scan karke connect karein:',
        interactiveAction: {
          type: 'WHATSAPP_MUSE_START',
          label: 'Connect WhatsApp',
          payload: { initialText: 'whatsapp status' },
          executed: true,
        },
      };
    }

    const chats = await listUserWhatsAppChats(params.userId, { limit: 15, sync: false });
    if (chats.length === 0) {
      return {
        handled: true,
        verified: false,
        response: `WhatsApp connected hai (${syncRes.phoneNumber}), lekin purana chat history sync nahi hua hai — naye messages aate hi dikhenge.`,
      };
    }

    const lines = chats.map((c, i) => {
      const label = c.name || c.phoneNumber || c.remoteJid;
      const unread = c.unreadCount > 0 ? ` • **${c.unreadCount} unread**` : '';
      const preview = String(c.lastMessageText || '[No text]').slice(0, 90);
      return `${i + 1}. **${label}**${unread}\n   Last: "${preview}"`;
    });
    return {
      handled: true,
      verified: true,
      response: `💬 **WhatsApp Inbox (${syncRes.phoneNumber})**:\n\n${lines.join('\n')}\n\n_${syncRes.partialHistoryNote}_`,
    };
  }

  if (phase1Intent === 'CHAT_HISTORY') {
    const query = extractChatQueryFromText(trimmed);
    console.info('[AI_MANAGER_TOOL] Triggered whatsapp.messages.list', { userId: params.userId });
    const syncRes = await syncWhatsAppInboxForUser(params.userId, { syncMessagesForTopChats: 5 });
    if (!syncRes.connected) {
      return {
        handled: true,
        response: 'WhatsApp abhi connected nahi hai. Chat history padhne ke liye pehle connect karein:',
        interactiveAction: {
          type: 'WHATSAPP_MUSE_START',
          label: 'Connect WhatsApp',
          payload: { initialText: 'whatsapp status' },
          executed: true,
        },
      };
    }

    const data = await getUserChatMessages(params.userId, query, { limit: 25, sync: true });
    if (!data.chat) {
      const topChats = await listUserWhatsAppChats(params.userId, { limit: 6, sync: false });
      const available = topChats.map((c) => c.name || c.phoneNumber || c.remoteJid).join(', ');
      return {
        handled: true,
        response: `Mujhe "${query}" naam ya number se koi synced WhatsApp chat nahi mili.${available ? `\n\nAvailable recent chats: ${available}` : ''}`,
      };
    }

    if (data.messages.length === 0) {
      return {
        handled: true,
        response: `**${data.chat.name || data.chat.phoneNumber}** ka chat mila, lekin WhatsApp Web ne abhi koi message sync nahi kiya.`,
      };
    }

    const transcript = data.messages
      .slice(-15)
      .map((m) => `${m.fromMe ? 'You' : m.senderName || data.chat!.name || 'Client'}: ${m.text}`)
      .join('\n');

    const aiSummary = await callChatCompletionsWithFallback({
      messages: [
        {
          role: 'system',
          content:
            'Summarize this WhatsApp conversation concisely in Hinglish (3-5 bullet points). ONLY use facts present in the messages. Never invent older messages or details.',
        },
        { role: 'user', content: `Chat with ${data.chat.name || data.chat.phoneNumber}:\n${transcript}` },
      ],
      maxTokens: 350,
    }).catch(() => null);

    const summaryText = aiSummary?.ok ? aiSummary.content : transcript;
    return {
      handled: true,
      response: `📋 **${data.chat.name || data.chat.phoneNumber}** (${data.messages.length} synced messages):\n\n${summaryText}\n\n_Sirf WhatsApp Web session se sync hui recent history dikhayi gayi hai._`,
    };
  }

  if (phase1Intent === 'SEND_CONFIRM_REPLY') {
    const lastAssistant = [...history].reverse().find((h) => h?.role === 'assistant')?.content || '';
    const phoneMatch = lastAssistant.match(/\+?(\d{10,15})/);
    const msgMatch = lastAssistant.match(/Message:\s*"([\s\S]+?)"/);
    if (phoneMatch?.[1] && msgMatch?.[1]) {
      const sendRes = await sendSingleWhatsAppMessage({
        userId: params.userId,
        recipientPhone: phoneMatch[1],
        messageText: msgMatch[1],
      });
      if (!sendRes.success) {
        return {
          handled: true,
          response: `❌ Message send nahi ho paya: ${sendRes.error}`,
        };
      }
      return {
        handled: true,
        response: `✅ **Message Sent!**\n• To: **${sendRes.phone}**\n• Message: "${msgMatch[1]}"\n• Status: Delivered to WhatsApp queue (ID: \`${sendRes.messageId || sendRes.shootId}\`)`,
      };
    }
  }

  if (phase1Intent === 'SEND_REQUEST') {
    const { phone, message } = extractPhoneAndMessage(trimmed);
    if (!phone || !message) {
      return {
        handled: true,
        response:
          'Zaroor! Bhejne se pehle please **exact phone number** (10-digit) aur **message text** clear likh dein — jaise:\n`+919876543210 pe "Hello sir, aapka order ready hai" bhejo`',
      };
    }
    return {
      handled: true,
      response: `Confirm karein: kya main yeh WhatsApp message bhejun?\n\n• **Number:** +${phone}\n• **Message:** "${message}"\n\nReply karein **"Haan bhejo"** ya neeche button dabayein.`,
      interactiveAction: {
        type: 'WHATSAPP_SEND_CONFIRM',
        label: `Send to +${phone}`,
        payload: { phone, message },
      },
    };
  }

  if (!isWhatsAppConnectOrShootIntent(trimmed, history)) {
    return null;
  }

  console.info('[AI_MANAGER_TOOL] Triggered WHATSAPP_MUSE_START', {
    userId: params.userId,
    textLength: trimmed.length,
  });

  return {
    handled: true,
    response: '⏳ WhatsApp status check kar raha hoon…',
    interactiveAction: {
      type: 'WHATSAPP_MUSE_START',
      label: 'Check WhatsApp Status',
      payload: { initialText: trimmed },
      executed: true,
    },
  };
}
