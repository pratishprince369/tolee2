import { getToleeChatInbox, resolveToleeChatPeer, sendToleeChatMessage } from '@/lib/toleeChatInboxService';

export interface InboxRouterResult {
  handled: boolean;
  response: string;
  verified: boolean;
  failed?: boolean;
  failReason?: string;
  interactiveAction?: {
    type: string;
    label: string;
    payload: any;
    executed?: boolean;
  };
}

function hasExplicitWhatsAppMention(text: string): boolean {
  return /\b(whats\s*app|wa|qr|shoot)\b/i.test(text || '');
}

function isExplicitToleeChatIntent(
  text: string,
  history: Array<{ role?: string; content?: string }> = []
): boolean {
  const t = (text || '').trim();
  if (!t || hasExplicitWhatsAppMention(t)) return false;

  // 1. Direct Tolee Chat / Profile inbox mentions
  if (
    /\b(tolee\s*chat|tolee\s*pe\s*(?:msg|message|kis|kaun)|mere\s*profile\s*me\s*(?:msg|message|kis|kaun)|profile\s*(?:inbox|messages?)|tolee\s*(?:inbox|messages?)|tolee\s*chat\s*box)\b/i.test(
      t
    )
  ) {
    return true;
  }

  // 2. Explicit correction by user: "lekin mene tolee chat ka bola hai"
  if (/\b(lekin|par|nahi|maine|mene)\b.*\btolee\b/i.test(t)) {
    return true;
  }

  // 3. Remember correction from recent conversation turns
  const lastTurns = history.slice(-4).map((h) => String(h?.content || '')).join(' ');
  const correctedToTolee = /\b(tolee\s*chat|mere\s*profile\s*me)\b/i.test(lastTurns) && !/\b(whats\s*app)\b/i.test(t);
  const isFollowUp = /\b(check|dikhao|batao|kaun|kis(?:a)?ka|msg|message|box|inbox|reply)\b/i.test(t);
  if (correctedToTolee && isFollowUp) {
    return true;
  }

  return false;
}

function isAmbiguousChatQuery(
  text: string,
  history: Array<{ role?: string; content?: string }> = []
): boolean {
  const t = (text || '').trim();
  if (!t || hasExplicitWhatsAppMention(t)) return false;
  if (/\b(tolee|profile|group|ke\s+chat\s+me)\b/i.test(t)) return false;

  const isGenericChatOrMsg =
    /^(?:check\s+(?:my\s+)?chats?|chats?\s+check\s+karo|mere\s+chats?\s+dikhao|kis(?:a)?ka\s+(?:msg|message)\s+aaya(?:\s+hai)?(?:\s+check\s+karo)?)$/i.test(
      t
    );
  if (!isGenericChatOrMsg) return false;

  // If previous turn asked "Tolee chat ya WhatsApp?", don't loop
  const lastAssistant = [...history].reverse().find((h) => h?.role === 'assistant')?.content || '';
  if (/Tolee chat ki baat kar rahe hain ya WhatsApp ki/i.test(lastAssistant)) {
    return false;
  }

  return true;
}

function extractToleeSendParts(text: string): { recipient: string | null; message: string | null } {
  const t = (text || '').trim();
  const quoted = t.match(/["'“”‘’]([^"'“”‘’]{1,500})["'“”‘’]/);
  const message = quoted?.[1]?.trim() || null;

  const beforeKo = t.match(/^(.+?)\s+ko\b/i);
  const recipient = beforeKo?.[1]
    ? beforeKo[1].replace(/\b(tolee\s*chat\s*(?:se|par|pe|me)?|message|msg|send|bhejo)\b/gi, '').trim()
    : null;

  if (!message && beforeKo) {
    const afterKo = t
      .slice(beforeKo[0].length)
      .replace(/\b(tolee\s*chat\s*(?:se|par|pe|me)?|yeh|ye|message|msg|bhejo|bhej\s*do|send\s*karo|likh\s*do)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (afterKo.length >= 2) {
      return { recipient: recipient || null, message: afterKo };
    }
  }

  return { recipient: recipient || null, message };
}

export async function handleToleeOrAmbiguousInbox(params: {
  userId: string;
  text: string;
  history?: Array<{ role?: string; content?: string }>;
}): Promise<InboxRouterResult | null> {
  const trimmed = (params.text || '').trim();
  const history = params.history || [];

  // 0a. Confirmation reply for pending Tolee Chat send ("haan bhejo", "हां भेजो", "yes")
  const lastAssistant = [...history].reverse().find((h) => h?.role === 'assistant')?.content || '';
  if (
    /Confirm karein:.*Tolee Chat par yeh message bhejun/i.test(lastAssistant) &&
    /^(haan|ha|yes|ok|okay|confirm|bhejo|bhej\s*do|send|kar\s*do|kardo|हां|हाँ)/i.test(trimmed)
  ) {
    const toMatch = lastAssistant.match(/\*\*To:\*\*\s*([^\n]+)/);
    const msgMatch = lastAssistant.match(/\*\*Message:\*\*\s*"([\s\S]+?)"/);
    const recipientQuery = toMatch?.[1]?.trim() || '';
    const messageText = msgMatch?.[1]?.trim() || '';
    if (recipientQuery && messageText) {
      const receipt = await sendToleeChatMessage({
        userId: params.userId,
        recipientQuery,
        messageText,
      });
      if (!receipt.success || !receipt.messageId) {
        return {
          handled: true,
          verified: false,
          failed: true,
          failReason: receipt.error || 'Send failed',
          response: `❌ Bhej nahi paya, wajah: ${receipt.error || 'message save nahi hua'}`,
        };
      }
      return {
        handled: true,
        verified: true,
        response: `✅ **Tolee Chat Message Sent!**\n• **To:** ${receipt.peerName}\n• **Message:** "${messageText}"\n• **Receipt ID:** \`${receipt.messageId}\`\n• **Time:** ${receipt.sentAtLabel}\n• **Verify:** [Open Chat](${receipt.link})`,
        interactiveAction: {
          type: 'TOLEE_CHAT_SENT',
          label: 'View in Tolee Chat',
          payload: receipt,
          executed: true,
        },
      };
    }
  }

  // 0b. New Tolee Chat SEND request ("pratish prince ko Tolee chat se 'khana hua kya?' bhejo")
  if (
    !hasExplicitWhatsAppMention(trimmed) &&
    /\b(ko)\b/i.test(trimmed) &&
    /\b(bhejo|bhej\s*do|send|likh\s*do|msg\s*karo|message\s*karo)\b/i.test(trimmed) &&
    (/\b(tolee|chat)\b/i.test(trimmed) || /["'“”‘’]/.test(trimmed))
  ) {
    const { recipient, message } = extractToleeSendParts(trimmed);
    if (!recipient || !message) {
      return {
        handled: true,
        verified: false,
        response: 'Kis user ko aur kya message bhejna hai? Jaise: `pratish prince ko Tolee chat se "khana hua kya?" bhejo`',
      };
    }
    const peer = await resolveToleeChatPeer(params.userId, recipient);
    if (!peer) {
      return {
        handled: true,
        verified: false,
        failed: true,
        failReason: 'Recipient not found',
        response: `❌ "${recipient}" naam ka user Tolee Chat par nahi mila. Sahi naam ya username batayein.`,
      };
    }
    return {
      handled: true,
      verified: false,
      response: `Confirm karein: kya main **${peer.peerName}** ko Tolee Chat par yeh message bhejun?\n\n• **To:** ${peer.peerName}\n• **Message:** "${message}"\n\nBhejne ke liye **"Haan, bhejo"** bolen.`,
      interactiveAction: {
        type: 'TOLEE_CHAT_SEND_CONFIRM',
        label: `Send to ${peer.peerName}`,
        payload: { recipientQuery: peer.peerName, messageText: message },
      },
    };
  }

  if (isExplicitToleeChatIntent(trimmed, history)) {
    console.info('[AI_MANAGER_TOOL] Triggered tolee.chat.inbox', { userId: params.userId });
    const inbox = await getToleeChatInbox(params.userId, { limit: 5 });

    if (!inbox.success) {
      return {
        handled: true,
        verified: false,
        failed: true,
        failReason: inbox.error || 'Tolee chat read failed',
        response: `Tolee chat abhi read nahi ho raha, error: ${inbox.error || 'database unavailable'}`,
      };
    }

    if (inbox.totalChats === 0) {
      return {
        handled: true,
        verified: true,
        response: 'Aapke Tolee Chat inbox me abhi koi personal chat nahi hai.',
        interactiveAction: {
          type: 'TOLEE_CHAT_INBOX',
          label: 'Tolee Chat Inbox',
          payload: { totalChats: 0, chats: [] },
          executed: true,
        },
      };
    }

    const topChats = inbox.chats.slice(0, 3);
    const lines = topChats.map((c) => {
      const unreadTag = c.unreadCount > 0 ? ` (${c.unreadCount} unread)` : '';
      return `• **${c.peerName}** (${c.lastMessageDate})${unreadTag}: "${c.lastMessage}"`;
    });

    const summaryHeader = `Aapke Tolee Chat me total **${inbox.totalChats} chats** hain${
      inbox.totalUnreadChats > 0 ? ` (**${inbox.totalUnreadChats}** me unread hai)` : ''
    }:`;

    const proactive = topChats[0] ? `\n\nKya main **${topChats[0].peerName}** ko reply karun?` : '';

    return {
      handled: true,
      verified: true,
      response: `${summaryHeader}\n${lines.join('\n')}${proactive}`,
      interactiveAction: {
        type: 'TOLEE_CHAT_INBOX',
        label: 'Open Tolee Chat',
        payload: {
          totalChats: inbox.totalChats,
          totalUnreadChats: inbox.totalUnreadChats,
          chats: topChats,
        },
        executed: true,
      },
    };
  }

  if (isAmbiguousChatQuery(trimmed, history)) {
    console.info('[AI_MANAGER_TOOL] Ambiguous chat query -> clarifying', { userId: params.userId });
    return {
      handled: true,
      verified: false,
      response: 'Tolee chat ki baat kar rahe hain ya WhatsApp ki?',
    };
  }

  return null;
}
