export interface WhatsAppChatResult {
  handled: boolean;
  response: string;
  interactiveAction?: {
    type: string;
    label: string;
    payload: any;
    executed?: boolean;
  };
}

function isWhatsAppShootIntent(
  text: string,
  history: Array<{ role?: string; content?: string }> = []
): boolean {
  const t = (text || '').trim();
  if (!t) return false;

  // Match "whatsapp", "whats app", "wa"
  const hasChannel = /\b(whats\s*app|wa)\b/i.test(t);
  const hasAction = /\b(shoot|bhejo|bhejna|send|offer|campaign|message|status|connect(?:ed|ing|ion)?|kare|karo|link|qr)\b/i.test(
    t
  );
  if (hasChannel && hasAction) return true;

  // Direct QR code requests ("send me qr code", "yes send me qr code", "qr dikhao", "qr bhejo")
  if (/\bqr(\s*code)?\b/i.test(t) && /\b(send|show|dikhao|bhejo|chahiye|generate|scan|yes|haan|please|pls|me)\b/i.test(t)) {
    return true;
  }

  // Multi-turn follow-up when previous turns mentioned WhatsApp / QR / connect
  const recentContext = history
    .slice(-4)
    .map((h) => String(h?.content || ''))
    .join(' ');
  const recentWasWhatsapp = /\b(whats\s*app|qr\s*code|linked devices|connect(?:ed)?)\b/i.test(recentContext);
  const isConnectFollowUp = /\b(connect|qr|link|scan|bhejo|send|karo|kare|status|check)\b/i.test(t);
  if (recentWasWhatsapp && isConnectFollowUp) {
    return true;
  }

  return false;
}

export async function handleAIManagerWhatsAppCommand(params: {
  userId: string;
  text: string;
  history?: Array<{ role?: string; content?: string }>;
}): Promise<WhatsAppChatResult | null> {
  const trimmed = (params.text || '').trim();
  if (!trimmed || !isWhatsAppShootIntent(trimmed, params.history || [])) {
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
