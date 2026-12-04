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
      const url = `${this.baseUrl}/instance/create`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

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
      return { success: false, error: err?.message || 'Unable to reach Evolution Go server' };
    }
  }

  /**
   * 2. Connect / Fetch Live Real QR Code from Evolution Go (/instance/connect + /instance/qr) or Evolution v2
   */
  async connectInstance(instanceName: string): Promise<{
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

      const instToken = this.getInstanceToken(instanceName);

      // Evolution Go: POST /instance/connect with instance token, then poll GET /instance/qr
      let connectStatus = 0;
      try {
        const connRes = await fetch(`${this.baseUrl}/instance/connect`, {
          method: 'POST',
          headers: this.getHeaders(instToken),
          body: JSON.stringify({}),
          signal: AbortSignal.timeout(15000),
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

      // Poll Evolution Go /instance/qr (fast, up to ~4s total)
      if (connectStatus !== 404) {
        for (let attempt = 0; attempt < 5; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 900));
          try {
            const res = await fetch(`${this.baseUrl}/instance/qr`, {
              headers: this.getHeaders(instToken),
              signal: AbortSignal.timeout(10000),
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
            signal: AbortSignal.timeout(8000),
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
      return {
        success: false,
        error: err?.message || 'Evolution Go server unreachable.',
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
   * 4. Send Real Text Message over Evolution Go (/send/text) or Evolution v2 (/message/sendText/{instance})
   */
  async sendTextMessage(
    instanceName: string,
    phoneNumber: string,
    messageText: string
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const cleanNumber = phoneNumber.replace(/[^\d]/g, '');
    const instToken = this.getInstanceToken(instanceName);

    const attempts: Array<{ url: string; headers: Record<string, string> }> = [
      { url: `${this.baseUrl}/send/text`, headers: this.getHeaders(instToken) },
      { url: `${this.baseUrl}/message/sendText/${encodeURIComponent(instanceName)}`, headers: this.getHeaders() },
      { url: `${this.baseUrl}/message/sendText`, headers: { ...this.getHeaders(), instanceName } },
    ];

    for (const attempt of attempts) {
      try {
        const res = await fetch(attempt.url, {
          method: 'POST',
          headers: attempt.headers,
          signal: AbortSignal.timeout(6000),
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

        const data = await res.json().catch(() => ({}));
        const payload = data?.data || data;
        if (res.ok && (payload?.key?.id || payload?.id || payload?.ID || payload?.messageId || data?.message === 'success')) {
          return { success: true, messageId: payload?.key?.id || payload?.ID || payload?.id || payload?.messageId };
        }
      } catch {
        // Try next endpoint format
      }
    }

    return { success: false, error: 'Evolution Go / API send error' };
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
    caption?: string
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const cleanNumber = phoneNumber.replace(/[^\d]/g, '');

    try {
      const url = `${this.baseUrl}/message/sendMedia/${encodeURIComponent(instanceName)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const mimetype = mediaType === 'image' ? 'image/jpeg' : mediaType === 'video' ? 'video/mp4' : 'application/pdf';
      const fileName = mediaType === 'document' ? 'document.pdf' : mediaType === 'video' ? 'video.mp4' : 'image.jpg';

      const res = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          number: cleanNumber,
          mediatype: mediaType,
          mimetype,
          caption: caption || '',
          media: mediaUrl,
          fileName,
        }),
      });
      clearTimeout(timeout);

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.key?.id) {
        return { success: true, messageId: data.key.id };
      }

      return { success: false, error: data?.response?.message || 'Evolution API media send error' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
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
}

/**
 * Singleton Evolution API Dispatcher
 */
export const EvolutionEngine = new EvolutionApiService();
