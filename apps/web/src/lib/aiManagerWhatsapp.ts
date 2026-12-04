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

function isWhatsAppShootIntent(text: string): boolean {
  const hasChannel = /\b(whatsapp|wa)\b/i.test(text);
  const hasAction = /\b(shoot|bhejo|bhejna|send|offer|campaign|message|status|connect|deal|follow[\s-]?up)\b/i.test(text);
  return hasChannel && hasAction;
}

export async function handleAIManagerWhatsAppCommand(params: {
  userId: string;
  text: string;
}): Promise<WhatsAppChatResult | null> {
  const trimmed = (params.text || '').trim();
  if (!trimmed || !isWhatsAppShootIntent(trimmed)) {
    return null;
  }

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
