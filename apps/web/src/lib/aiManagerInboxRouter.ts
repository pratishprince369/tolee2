import { getToleeChatInbox } from '@/lib/toleeChatInboxService';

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

export async function handleToleeOrAmbiguousInbox(params: {
  userId: string;
  text: string;
  history?: Array<{ role?: string; content?: string }>;
}): Promise<InboxRouterResult | null> {
  const trimmed = (params.text || '').trim();
  const history = params.history || [];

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
