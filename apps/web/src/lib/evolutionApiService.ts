import { prismaAI } from '@/lib/prisma-ai';
import QRCode from 'qrcode';

/**
 * Evolution API Client (v2)
 * Based on https://github.com/evolution-foundation/evolution-api
 * 
 * The official Evolution API integration for WhatsApp Web / Baileys instances.
 */

const DEFAULT_EVOLUTION_URL =
  process.env.EVOLUTION_GO_URL || process.env.EVOLUTION_API_URL || '';
const DEFAULT_EVOLUTION_KEY =
  process.env.EVOLUTION_GO_API_KEY || process.env.EVOLUTION_API_KEY || 'tolee_evolution_secret_key';

export function isExternalEvolutionConfigured(): boolean {
  return Boolean((process.env.EVOLUTION_GO_URL || process.env.EVOLUTION_API_URL || '').trim());
}

export interface EvolutionConnectionState {
  state: 'open' | 'connecting' | 'close' | 'DISCONNECTED';
  instanceName: string;
  phoneNumber?: string | null;
  profileName?: string | null;
  qrCodeBase64?: string | null;
  pairingCode?: string | null;
}

export function formatWhatsAppJidToPhone(jid: string | null | undefined): string | null {
  if (!jid) return null;
  const raw = String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
  if (raw.length < 10) return null;
  return `+${raw}`;
}

export class EvolutionApiService {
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

  /**
   * 1. Create or Find Instance in Evolution Go (name + token) / Evolution API v2
   */
  async createInstance(instanceName: string): Promise<{ success: boolean; instance?: any; error?: string }> {
    if (!this.baseUrl) {
      return { success: false, error: 'EVOLUTION_GO_URL is not configured on the server.' };
    }
    try {
      const existing = await this.findInstanceByName(instanceName).catch(() => null);
      if (existing) {
        return { success: true, instance: existing };
      }

      const url = `${this.baseUrl}/instance/create`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const res = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          name: instanceName,
          instanceName,
          token: this.getInstanceToken(instanceName),
          qrcode: true,
          integration: 'WHATSAPP-BAILEYS',
          reject_call: false,
          msg_call: 'Calls are not supported.',
          groupsIgnore: false,
          alwaysOnline: true,
          readMessages: false,
          readStatus: false,
          syncFullHistory: false,
          sync_full_history: false,
        }),
      });
      clearTimeout(timeout);

      const data = await res.json().catch(() => ({}));
      const errText = String(data?.error || data?.response?.message || '');
      if (
        res.ok ||
        res.status === 409 ||
        /already exists|duplicate/i.test(errText) ||
        data?.data?.id ||
        data?.instance?.instanceName
      ) {
        return { success: true, instance: data?.data || data?.instance || { instanceName } };
      }

      return { success: false, error: errText || `Instance creation failed (HTTP ${res.status})` };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (err?.name === 'AbortError' || /abort|timeout/i.test(msg)) {
        return { success: false, error: 'Evolution Go server timed out while creating WhatsApp instance. Please retry.' };
      }
      return { success: false, error: msg || 'Unable to reach Evolution Go server' };
    }
  }

  /**
   * 2. Connect / Fetch Live Real QR Code from Evolution Go (/instance/connect + /instance/qr) or Evolution v2
   */
  async connectInstance(instanceName: string, customToken?: string): Promise<{
    success: boolean;
    qrCodeDataUrl?: string;
    code?: string;
    pairingCode?: string;
    error?: string;
  }> {
    if (!this.baseUrl) {
      return { success: false, error: 'EVOLUTION_GO_URL is not configured on the server.' };
    }
    try {
      const created = await this.createInstance(instanceName);
      if (!created.success) {
        return { success: false, error: created.error || 'Failed to initialize WhatsApp instance.' };
      }

      const instToken = customToken || this.getInstanceToken(instanceName);

      // Evolution Go: POST /instance/connect with instance token, then poll GET /instance/qr
      let connectStatus = 0;
      try {
        const connRes = await fetch(`${this.baseUrl}/instance/connect`, {
          method: 'POST',
          headers: this.getHeaders(instToken),
          body: JSON.stringify({}),
          signal: AbortSignal.timeout(7000),
        });
        connectStatus = connRes.status;
      } catch {}

      const extractQr = async (data: any) => {
        const payload = data?.data || data;
        const rawBase64 = payload?.Qrcode || payload?.qrcode || payload?.base64 || payload?.qr || data?.qrcode?.base64;
        const rawCode = payload?.Code || payload?.code || data?.qrcode?.code;
        if (!rawBase64 && !rawCode) return null;
        const qrUrl =
          typeof rawBase64 === 'string' && rawBase64.startsWith('data:image')
            ? rawBase64
            : typeof rawBase64 === 'string' && rawBase64.length > 30
              ? `data:image/png;base64,${rawBase64}`
              : null;
        return {
          success: true,
          qrCodeDataUrl: qrUrl || (await QRCode.toDataURL(String(rawCode), { margin: 2, scale: 8 })),
          code: rawCode,
          pairingCode: payload?.pairingCode,
        };
      };

      // Poll Evolution Go /instance/qr (fast, up to ~3.5s total so Vercel serverless never times out)
      if (connectStatus !== 404) {
        for (let attempt = 0; attempt < 4; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 600));
          try {
            const res = await fetch(`${this.baseUrl}/instance/qr`, {
              headers: this.getHeaders(instToken),
              signal: AbortSignal.timeout(4000),
            });
            const data = await res.json().catch(() => ({}));
            const extracted = res.ok ? await extractQr(data) : null;
            if (extracted) return extracted;
            if (res.status === 404) break;
          } catch {}
        }
      }

      // Fallback for Evolution API v2 / alternate forks
      const fallbackUrls = [
        `${this.baseUrl}/instance/connect/${encodeURIComponent(instanceName)}`,
        `${this.baseUrl}/instance/${encodeURIComponent(instanceName)}/qrcode`,
      ];
      for (const url of fallbackUrls) {
        try {
          const res = await fetch(url, {
            headers: this.getHeaders(),
            signal: AbortSignal.timeout(4000),
          });
          const data = await res.json().catch(() => ({}));
          const extracted = res.ok ? await extractQr(data) : null;
          if (extracted) return extracted;
        } catch {}
      }

      return {
        success: false,
        error: 'Evolution Go did not return a QR code yet. Please click Generate WhatsApp QR Code again.',
      };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (err?.name === 'AbortError' || /abort|timeout/i.test(msg)) {
        return { success: false, error: 'Evolution Go timed out while generating QR. Please click Generate WhatsApp QR Code again.' };
      }
      return {
        success: false,
        error: msg || 'Evolution Go server unreachable.',
      };
    }
  }

  /**
   * 2.1 Request Official WhatsApp 8-Character Pairing Code
   */
  async requestPairingCode(
    instanceName: string,
    phoneNumber: string
  ): Promise<{ success: boolean; pairingCode?: string; error?: string }> {
    try {
      await this.createInstance(instanceName);
      const cleanNumber = phoneNumber.replace(/[^\d]/g, '');
      const url = `${this.baseUrl}/instance/connect/${encodeURIComponent(instanceName)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders(),
        signal: controller.signal,
        body: JSON.stringify({ number: cleanNumber }),
      });
      clearTimeout(timeout);

      const data = await res.json().catch(() => ({}));
      if (data.pairingCode || data.code) {
        return { success: true, pairingCode: data.pairingCode || data.code };
      }
      return { success: false, error: data.response?.message || 'Could not fetch pairing code' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Fetch existing QR code once without re-creating instance (used for 3s polling)
   */
  async fetchCurrentQr(
    instanceName: string,
    customToken?: string
  ): Promise<{ success: boolean; qrCodeDataUrl?: string; error?: string }> {
    if (!this.baseUrl) return { success: false, error: 'EVOLUTION_GO_URL is not configured.' };
    const instToken = customToken || this.getInstanceToken(instanceName);
    try {
      const res = await fetch(`${this.baseUrl}/instance/qr`, {
        headers: this.getHeaders(instToken),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => ({}));
      const payload = data?.data || data;
      const rawBase64 = payload?.Qrcode || payload?.qrcode || payload?.base64 || payload?.qr;
      const rawCode = payload?.Code || payload?.code;
      if (res.ok && (rawBase64 || rawCode)) {
        const qrUrl =
          typeof rawBase64 === 'string' && rawBase64.startsWith('data:image')
            ? rawBase64
            : typeof rawBase64 === 'string' && rawBase64.length > 30
              ? `data:image/png;base64,${rawBase64}`
              : null;
        return {
          success: true,
          qrCodeDataUrl: qrUrl || (await QRCode.toDataURL(String(rawCode), { margin: 2, scale: 8 })),
        };
      }
      return { success: false, error: data?.error || data?.message || undefined };
    } catch (err: any) {
      return { success: false, error: err?.message };
    }
  }

  /**
   * Check if a specific instance name already exists on Evolution Go
   */
  async findInstanceByName(instanceName: string): Promise<{ id?: string; name: string; token?: string; jid?: string; connected?: boolean } | null> {
    if (!this.baseUrl) return null;
    try {
      const res = await fetch(`${this.baseUrl}/instance/all`, {
        headers: this.getHeaders(),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      const list = Array.isArray(data?.data) ? data.data : [];
      return list.find((i: any) => i?.name === instanceName) || null;
    } catch {
      return null;
    }
  }

  /**
   * 3. Get Real Connection State (Evolution Go /instance/status + /instance/all JID + Evolution v2)
   */
  async getConnectionState(instanceName: string, customToken?: string): Promise<EvolutionConnectionState> {
    const instToken = customToken || this.getInstanceToken(instanceName);
    try {
      const goRes = await fetch(`${this.baseUrl}/instance/status`, {
        headers: this.getHeaders(instToken),
        signal: AbortSignal.timeout(8000),
      });
      if (goRes.ok) {
        const goData = await goRes.json().catch(() => ({}));
        const st = goData?.data || goData;
        // Evolution Go sets Connected=true as soon as WS opens to fetch QR; ONLY LoggedIn=true means a phone actually paired.
        const hasLoggedInFlag = typeof st?.LoggedIn === 'boolean' || typeof st?.loggedIn === 'boolean';
        const isLoggedIn = hasLoggedInFlag
          ? Boolean(st?.LoggedIn ?? st?.loggedIn)
          : Boolean(st?.Connected && (st?.Jid || st?.jid));
        let phone = formatWhatsAppJidToPhone(st?.Jid || st?.jid);
        let profileName: string | null = st?.PushName || st?.pushName || null;

        let instanceConnected = isLoggedIn;
        if (isLoggedIn && !phone) {
          const info = await this.findInstanceByName(instanceName);
          phone = formatWhatsAppJidToPhone(info?.jid);
          if (info && info.connected === false) instanceConnected = false;
        }

        const trulyOpen = Boolean(isLoggedIn && instanceConnected && phone);
        return {
          instanceName,
          state: trulyOpen ? 'open' : 'close',
          phoneNumber: trulyOpen ? phone : null,
          profileName: trulyOpen ? profileName : null,
        };
      }
    } catch {}

    try {
      const url = `${this.baseUrl}/instance/connectionState/${encodeURIComponent(instanceName)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);

      const res = await fetch(url, {
        headers: this.getHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const state = data?.instance?.state || 'close';
        return {
          instanceName,
          state: state === 'open' ? 'open' : state === 'connecting' ? 'connecting' : 'close',
          phoneNumber: formatWhatsAppJidToPhone(data?.instance?.ownerJid),
        };
      }
    } catch {}

    return {
      instanceName,
      state: 'close',
      phoneNumber: null,
    };
  }

  /**
   * 3b. Auto-Reconnect / Heal sleeping or transiently dropped Evolution Go / v2 instance
   * using persisted server-side WhatsApp credentials (no QR re-scan unless logged out on phone).
   */
  async ensureInstanceConnected(
    instanceName: string,
    customToken?: string
  ): Promise<EvolutionConnectionState & { reconnected?: boolean }> {
    const instToken = customToken || this.getInstanceToken(instanceName);
    const current = await this.getConnectionState(instanceName, instToken).catch(() => null);
    if (current && current.state === 'open' && current.phoneNumber) {
      return current;
    }

    // Wake / reconnect persisted session on Evolution Go & v2
    await Promise.allSettled([
      fetch(`${this.baseUrl}/instance/connect`, {
        method: 'POST',
        headers: this.getHeaders(instToken),
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(8000),
      }),
      fetch(`${this.baseUrl}/instance/connect/${encodeURIComponent(instanceName)}`, {
        method: 'GET',
        headers: this.getHeaders(),
        signal: AbortSignal.timeout(6000),
      }),
    ]);

    for (const waitMs of [900, 1400, 1400]) {
      await new Promise((r) => setTimeout(r, waitMs));
      const next = await this.getConnectionState(instanceName, instToken).catch(() => null);
      if (next && next.state === 'open' && next.phoneNumber) {
        return { ...next, reconnected: true };
      }
    }

    return {
      instanceName,
      state: 'close',
      phoneNumber: null,
    };
  }

  /**
   * 4. Send Real Text Message over Evolution Go (/send/text) or Evolution v2 (/message/sendText/{instance})
   */
  async sendTextMessage(
    instanceName: string,
    phoneNumber: string,
    messageText: string,
    customToken?: string,
    _retriedAfterReconnect = false
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const cleanNumber = phoneNumber.replace(/[^\d]/g, '');
    const instToken = customToken || this.getInstanceToken(instanceName);

    const attempts: Array<{ label: string; url: string; headers: Record<string, string> }> = [
      { label: 'POST /send/text', url: `${this.baseUrl}/send/text`, headers: this.getHeaders(instToken) },
      { label: `POST /message/sendText/${instanceName}`, url: `${this.baseUrl}/message/sendText/${encodeURIComponent(instanceName)}`, headers: this.getHeaders() },
      { label: 'POST /message/sendText', url: `${this.baseUrl}/message/sendText`, headers: { ...this.getHeaders(), instanceName } },
    ];

    const attemptErrors: string[] = [];

    for (const attempt of attempts) {
      try {
        const res = await fetch(attempt.url, {
          method: 'POST',
          headers: attempt.headers,
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            number: cleanNumber,
            text: messageText,
            options: {
              delay: 1200,
              presence: 'composing',
              linkPreview: true,
            },
          }),
        });

        const rawText = await res.text().catch(() => '');
        let data: any = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = {};
        }
        const payload = data?.data || data;
        if (res.ok && (payload?.key?.id || payload?.id || payload?.ID || payload?.messageId || data?.message === 'success')) {
          return { success: true, messageId: payload?.key?.id || payload?.ID || payload?.id || payload?.messageId };
        }
        attemptErrors.push(`${attempt.label} (${res.status}): ${data?.error || data?.message || rawText.slice(0, 120) || res.statusText}`);
      } catch (err: any) {
        attemptErrors.push(`${attempt.label} (err): ${err?.message || 'failed'}`);
      }
    }

    if (!_retriedAfterReconnect) {
      const healed = await this.ensureInstanceConnected(instanceName, instToken).catch(() => null);
      if (healed?.state === 'open') {
        return this.sendTextMessage(instanceName, phoneNumber, messageText, customToken, true);
      }
    }

    return { success: false, error: attemptErrors.join(' | ') || 'Evolution Go / API send error' };
  }

  async sendMessage(instanceName: string, phoneNumber: string, messageText: string) {
    return this.sendTextMessage(instanceName, phoneNumber, messageText);
  }

  /**
   * 5. Send Media Message (Image, Video, Document)
   */
  async sendMediaMessage(
    instanceName: string,
    phoneNumber: string,
    mediaUrl: string,
    mediaType: 'image' | 'video' | 'document',
    caption?: string,
    customToken?: string,
    customFileName?: string,
    _retriedAfterReconnect = false
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const cleanNumber = phoneNumber.replace(/[^\d]/g, '');
    const instToken = customToken || this.getInstanceToken(instanceName);
    const mimetype = mediaType === 'image' ? 'image/jpeg' : mediaType === 'video' ? 'video/mp4' : 'application/pdf';
    const fileName = customFileName || (mediaType === 'document' ? 'document.pdf' : mediaType === 'video' ? 'video.mp4' : 'image.jpg');
    const goMediaUrl = /^(https?:|data:)/i.test(mediaUrl) ? mediaUrl : `data:${mimetype};base64,${mediaUrl}`;

    const attempts: Array<{ label: string; url: string; headers: Record<string, string>; body: Record<string, any> }> = [
      {
        label: 'POST /send/media',
        url: `${this.baseUrl}/send/media`,
        headers: this.getHeaders(instToken),
        body: {
          number: cleanNumber,
          type: mediaType,
          url: goMediaUrl,
          filename: fileName,
          caption: caption || '',
        },
      },
      {
        label: `POST /message/sendMedia/${instanceName}`,
        url: `${this.baseUrl}/message/sendMedia/${encodeURIComponent(instanceName)}`,
        headers: this.getHeaders(),
        body: {
          number: cleanNumber,
          mediatype: mediaType,
          mimetype,
          caption: caption || '',
          media: mediaUrl,
          fileName,
        },
      },
      {
        label: 'POST /message/sendMedia',
        url: `${this.baseUrl}/message/sendMedia`,
        headers: { ...this.getHeaders(), instanceName },
        body: {
          number: cleanNumber,
          mediatype: mediaType,
          mimetype,
          caption: caption || '',
          media: mediaUrl,
          fileName,
        },
      },
    ];

    const attemptErrors: string[] = [];

    for (const attempt of attempts) {
      try {
        const res = await fetch(attempt.url, {
          method: 'POST',
          headers: attempt.headers,
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify(attempt.body),
        });

        const rawText = await res.text().catch(() => '');
        let data: any = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = {};
        }
        const payload = data?.data || data;
        const msgId = payload?.key?.id || payload?.ID || payload?.id || payload?.messageId || payload?.Info?.ID;

        console.log(`[EvolutionEngine.sendMediaMessage] ${attempt.label} -> HTTP ${res.status}`, {
          instanceName,
          mediaType,
          fileName,
          hasMsgId: Boolean(msgId),
          bodyPreview: rawText.slice(0, 200),
        });

        if (res.ok && (msgId || data?.message === 'success')) {
          return { success: true, messageId: msgId || 'sent' };
        }

        const errMsg =
          data?.response?.message ||
          data?.error ||
          data?.message ||
          rawText.slice(0, 160) ||
          res.statusText;
        attemptErrors.push(`${attempt.label} (${res.status}): ${typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg)}`);
      } catch (err: any) {
        console.warn(`[EvolutionEngine.sendMediaMessage] ${attempt.label} threw:`, err?.message || err);
        attemptErrors.push(`${attempt.label} (err): ${err?.message || 'request failed'}`);
      }
    }

    if (!_retriedAfterReconnect) {
      const healed = await this.ensureInstanceConnected(instanceName, instToken).catch(() => null);
      if (healed?.state === 'open') {
        return this.sendMediaMessage(instanceName, phoneNumber, mediaUrl, mediaType, caption, customToken, customFileName, true);
      }
    }

    return { success: false, error: attemptErrors.join(' | ') || 'Evolution API media send error' };
  }

  /**
   * 6. Logout & Disconnect Instance (Evolution Go + Evolution v2)
   */
  async logoutInstance(instanceName: string, customToken?: string): Promise<boolean> {
    const instToken = customToken || this.getInstanceToken(instanceName);
    try {
      await fetch(`${this.baseUrl}/instance/disconnect`, {
        method: 'POST',
        headers: this.getHeaders(instToken),
        signal: AbortSignal.timeout(6000),
      }).catch(() => {});

      await fetch(`${this.baseUrl}/instance/logout`, {
        method: 'DELETE',
        headers: this.getHeaders(instToken),
        signal: AbortSignal.timeout(6000),
      }).catch(() => {});

      // Delete the Evolution Go instance completely so stored pairing credentials are wiped and next QR is fresh
      const info = await this.findInstanceByName(instanceName);
      if (info?.id) {
        await fetch(`${this.baseUrl}/instance/delete/${encodeURIComponent(info.id)}`, {
          method: 'DELETE',
          headers: this.getHeaders(),
          signal: AbortSignal.timeout(8000),
        }).catch(() => {});
      }

      await fetch(`${this.baseUrl}/instance/logout/${encodeURIComponent(instanceName)}`, {
        method: 'DELETE',
        headers: this.getHeaders(),
        signal: AbortSignal.timeout(4000),
      }).catch(() => {});

      return true;
    } catch {
      return false;
    }
  }

  /**
   * 7. Register Webhook on Evolution Go / v2 so incoming messages stream in real time
   */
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

  /**
   * 8. Fetch Chats List from Evolution Go / Evolution v2
   */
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

  /**
   * 9. Fetch Message History for a single Chat from Evolution Go / Evolution v2
   */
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

/**
 * Singleton Evolution API Dispatcher
 */
export const EvolutionEngine = new EvolutionApiService();
