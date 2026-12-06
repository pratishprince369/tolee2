import {
  formatWhatsAppJidToPhone,
  isWhatsAppGatewayConfigured,
} from '@/lib/whatsappConnection';

export { formatWhatsAppJidToPhone };

export function isExternalEvolutionConfigured(): boolean {
  return isWhatsAppGatewayConfigured();
}

const DEFAULT_EVOLUTION_URL =
  process.env.EVOLUTION_GO_URL || process.env.EVOLUTION_API_URL || '';
const DEFAULT_EVOLUTION_KEY =
  process.env.EVOLUTION_GO_API_KEY || process.env.EVOLUTION_API_KEY || 'tolee_evolution_secret_key';

/**
 * Non-connection inbox/webhook helper for Evolution Go.
 * All WhatsApp connection, QR, status, disconnect, wake, and send operations
 * live exclusively in `@/lib/whatsappConnection`.
 */
export class EvolutionInboxService {
  private baseUrl: string;
  private apiKey: string;

  constructor(customUrl?: string, customKey?: string) {
    this.baseUrl = (customUrl || DEFAULT_EVOLUTION_URL).replace(/\/+$/, '');
    this.apiKey = customKey || DEFAULT_EVOLUTION_KEY;
  }

  private getHeaders(instanceToken?: string) {
    return {
      'Content-Type': 'application/json',
      apikey: instanceToken || this.apiKey,
    };
  }

  private getInstanceToken(instanceName: string) {
    return `tolee_token_${instanceName}`;
  }

  async setWebhook(instanceName: string, webhookUrl: string): Promise<boolean> {
    if (!this.baseUrl || !webhookUrl) return false;
    const instToken = this.getInstanceToken(instanceName);
    const events = ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'CONNECTION_UPDATE'];
    const attempts = [
      { url: `${this.baseUrl}/webhook/set`, headers: this.getHeaders(instToken), body: { url: webhookUrl, webhook: webhookUrl, enabled: true, events } },
      { url: `${this.baseUrl}/webhook`, headers: this.getHeaders(instToken), body: { url: webhookUrl, enabled: true, events } },
      {
        url: `${this.baseUrl}/webhook/set/${encodeURIComponent(instanceName)}`,
        headers: this.getHeaders(),
        body: { webhook: { enabled: true, url: webhookUrl, byEvents: false, base64: false, events } },
      },
    ];
    for (const a of attempts) {
      try {
        const res = await fetch(a.url, {
          method: 'POST',
          headers: a.headers,
          body: JSON.stringify(a.body),
          signal: AbortSignal.timeout(6000),
        });
        if (res.ok) return true;
      } catch {}
    }
    return false;
  }

  async fetchChats(instanceName: string): Promise<Array<{
    remoteJid: string;
    name: string | null;
    phoneNumber: string | null;
    isGroup: boolean;
    unreadCount: number;
    lastMessageText: string | null;
    lastMessageAt: Date | null;
    lastMessageFromMe: boolean;
  }>> {
    if (!this.baseUrl) return [];
    const instToken = this.getInstanceToken(instanceName);
    const attempts: Array<{ url: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: any }> = [
      { url: `${this.baseUrl}/chat/find`, method: 'GET', headers: this.getHeaders(instToken) },
      { url: `${this.baseUrl}/chat/findChats`, method: 'POST', headers: this.getHeaders(instToken), body: {} },
      { url: `${this.baseUrl}/chat/findChats/${encodeURIComponent(instanceName)}`, method: 'POST', headers: this.getHeaders(), body: {} },
      { url: `${this.baseUrl}/chats`, method: 'GET', headers: this.getHeaders(instToken) },
    ];

    for (const a of attempts) {
      try {
        const res = await fetch(a.url, {
          method: a.method,
          headers: a.headers,
          ...(a.method === 'POST' ? { body: JSON.stringify(a.body || {}) } : {}),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) continue;
        const raw = await res.json().catch(() => null);
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.chats) ? raw.chats : null;
        if (!list) continue;

        return list
          .map((c: any) => {
            const remoteJid = String(c?.remoteJid || c?.id || c?.jid || c?.Jid || '').trim();
            if (!remoteJid || remoteJid === 'status@broadcast') return null;
            const isGroup = remoteJid.endsWith('@g.us');
            const phoneNumber = isGroup ? null : formatWhatsAppJidToPhone(remoteJid);
            const name = c?.name || c?.pushName || c?.PushName || c?.subject || phoneNumber || remoteJid;
            const tsRaw = c?.conversationTimestamp || c?.lastMessageTimestamp || c?.updatedAt || c?.lastMsgTimestamp;
            const tsNum = Number(tsRaw);
            const lastMessageAt = tsRaw
              ? Number.isFinite(tsNum) && tsNum > 0
                ? new Date(tsNum < 1e12 ? tsNum * 1000 : tsNum)
                : new Date(tsRaw)
              : null;
            const lastMsg = c?.lastMessage || c?.LastMessage;
            const extracted = lastMsg ? extractWhatsAppTextAndMedia(lastMsg) : { text: c?.lastMessageText || null };
            return {
              remoteJid,
              name: name ? String(name) : null,
              phoneNumber,
              isGroup,
              unreadCount: Math.max(0, Number(c?.unreadCount ?? c?.UnreadCount ?? 0) || 0),
              lastMessageText: extracted.text || null,
              lastMessageAt: lastMessageAt && !Number.isNaN(lastMessageAt.getTime()) ? lastMessageAt : null,
              lastMessageFromMe: Boolean(lastMsg?.key?.fromMe ?? c?.lastMessageFromMe ?? false),
            };
          })
          .filter(Boolean) as any[];
      } catch {}
    }
    return [];
  }

  async fetchChatMessages(
    instanceName: string,
    remoteJid: string,
    limit = 50
  ): Promise<Array<{
    waMessageId: string;
    remoteJid: string;
    fromMe: boolean;
    senderName: string | null;
    senderPhone: string | null;
    text: string;
    mediaType: string;
    timestamp: Date;
  }>> {
    if (!this.baseUrl || !remoteJid) return [];
    const instToken = this.getInstanceToken(instanceName);
    const attempts: Array<{ url: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: any }> = [
      {
        url: `${this.baseUrl}/chat/findMessages`,
        method: 'POST',
        headers: this.getHeaders(instToken),
        body: { where: { key: { remoteJid } }, limit },
      },
      {
        url: `${this.baseUrl}/chat/findMessages/${encodeURIComponent(instanceName)}`,
        method: 'POST',
        headers: this.getHeaders(),
        body: { where: { key: { remoteJid } }, limit },
      },
      {
        url: `${this.baseUrl}/chat/messages?remoteJid=${encodeURIComponent(remoteJid)}&limit=${limit}`,
        method: 'GET',
        headers: this.getHeaders(instToken),
      },
    ];

    for (const a of attempts) {
      try {
        const res = await fetch(a.url, {
          method: a.method,
          headers: a.headers,
          ...(a.method === 'POST' ? { body: JSON.stringify(a.body) } : {}),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) continue;
        const raw = await res.json().catch(() => null);
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.messages?.records)
            ? raw.messages.records
            : Array.isArray(raw?.data)
              ? raw.data
              : Array.isArray(raw?.messages)
                ? raw.messages
                : null;
        if (!list) continue;

        return list
          .map((m: any) => normalizeEvolutionMessage(m, remoteJid))
          .filter((m: any): m is NonNullable<typeof m> => Boolean(m));
      } catch {}
    }
    return [];
  }
}

export function extractWhatsAppTextAndMedia(msgObj: any): { text: string; mediaType: string } {
  const m = msgObj?.message || msgObj?.Message || msgObj || {};
  if (typeof m?.conversation === 'string' && m.conversation.trim()) {
    return { text: m.conversation.trim(), mediaType: 'text' };
  }
  if (typeof m?.extendedTextMessage?.text === 'string' && m.extendedTextMessage.text.trim()) {
    return { text: m.extendedTextMessage.text.trim(), mediaType: 'text' };
  }
  if (m?.imageMessage) {
    return { text: String(m.imageMessage.caption || '[Image]').trim(), mediaType: 'image' };
  }
  if (m?.videoMessage) {
    return { text: String(m.videoMessage.caption || '[Video]').trim(), mediaType: 'video' };
  }
  if (m?.audioMessage) {
    return { text: '[Voice / Audio message]', mediaType: 'audio' };
  }
  if (m?.documentMessage) {
    return { text: String(m.documentMessage.caption || m.documentMessage.fileName || '[Document]').trim(), mediaType: 'document' };
  }
  if (m?.stickerMessage) {
    return { text: '[Sticker]', mediaType: 'sticker' };
  }
  if (typeof msgObj?.text === 'string' && msgObj.text.trim()) {
    return { text: msgObj.text.trim(), mediaType: 'text' };
  }
  return { text: '', mediaType: 'text' };
}

export function normalizeEvolutionMessage(m: any, fallbackJid?: string) {
  const key = m?.key || m?.Info || {};
  const remoteJid = String(key?.remoteJid || m?.remoteJid || fallbackJid || '').trim();
  const waMessageId = String(key?.id || m?.id || m?.messageId || '').trim();
  if (!remoteJid || !waMessageId) return null;
  const { text, mediaType } = extractWhatsAppTextAndMedia(m);
  if (!text) return null;
  const tsRaw = m?.messageTimestamp || m?.timestamp || m?.Info?.Timestamp;
  const tsNum = Number(tsRaw);
  const timestamp = tsRaw
    ? Number.isFinite(tsNum) && tsNum > 0
      ? new Date(tsNum < 1e12 ? tsNum * 1000 : tsNum)
      : new Date(tsRaw)
    : new Date();
  const fromMe = Boolean(key?.fromMe ?? key?.IsFromMe ?? m?.fromMe ?? false);
  const senderJid = String(key?.participant || m?.participant || remoteJid);
  return {
    waMessageId,
    remoteJid,
    fromMe,
    senderName: m?.pushName || m?.PushName || null,
    senderPhone: formatWhatsAppJidToPhone(senderJid),
    text,
    mediaType,
    timestamp: Number.isNaN(timestamp.getTime()) ? new Date() : timestamp,
  };
}

export const EvolutionEngine = new EvolutionInboxService();
