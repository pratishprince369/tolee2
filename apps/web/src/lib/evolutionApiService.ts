import { prismaAI } from '@/lib/prisma-ai';
import { generateInstantQR, sendDirectWhatsAppMessage } from '@/lib/baileysSession';

/**
 * Evolution API Client (v2)
 * Based on https://github.com/evolution-foundation/evolution-api
 * 
 * The official Evolution API integration for WhatsApp Web / Baileys instances.
 */

const DEFAULT_EVOLUTION_URL =
  process.env.EVOLUTION_GO_URL || process.env.EVOLUTION_API_URL || 'https://evolution-api.tolee.in';
const DEFAULT_EVOLUTION_KEY =
  process.env.EVOLUTION_GO_API_KEY || process.env.EVOLUTION_API_KEY || 'tolee_evolution_secret_key';

export interface EvolutionConnectionState {
  state: 'open' | 'connecting' | 'close' | 'DISCONNECTED';
  instanceName: string;
  phoneNumber?: string | null;
  qrCodeBase64?: string | null;
  pairingCode?: string | null;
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
   * 1. Create or Find Instance in Evolution API
   */
  async createInstance(instanceName: string): Promise<{ success: boolean; instance?: any; error?: string }> {
    try {
      const url = `${this.baseUrl}/instance/create`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      const res = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          instanceName,
          token: `tolee_token_${instanceName}`,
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
      if (res.ok || res.status === 403 || data?.instance?.instanceName) {
        return { success: true, instance: data.instance || { instanceName } };
      }

      return { success: false, error: data.response?.message || 'Instance creation error' };
    } catch (err: any) {
      return { success: false, error: err.message };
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
    try {
      await this.createInstance(instanceName);
      const instToken = this.getInstanceToken(instanceName);

      // Evolution Go: POST /instance/connect with instance token, then poll GET /instance/qr
      try {
        await fetch(`${this.baseUrl}/instance/connect`, {
          method: 'POST',
          headers: this.getHeaders(instToken),
          body: JSON.stringify({}),
          signal: AbortSignal.timeout(15000),
        });
      } catch {}

      const candidateRequests: Array<{ url: string; headers: Record<string, string> }> = [
        { url: `${this.baseUrl}/instance/qr`, headers: this.getHeaders(instToken) },
        { url: `${this.baseUrl}/instance/${encodeURIComponent(instanceName)}/qrcode`, headers: this.getHeaders() },
        { url: `${this.baseUrl}/instance/connect/${encodeURIComponent(instanceName)}`, headers: this.getHeaders() },
      ];

      for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1200));
        for (const reqInfo of candidateRequests) {
          try {
            const res = await fetch(reqInfo.url, {
              headers: reqInfo.headers,
              signal: AbortSignal.timeout(12000),
            });
            const data = await res.json().catch(() => ({}));
            const payload = data?.data || data;
            const rawBase64 = payload?.Qrcode || payload?.qrcode || payload?.base64 || payload?.qr || data?.qrcode?.base64;
            const rawCode = payload?.Code || payload?.code || data?.qrcode?.code;
            if (res.ok && (rawBase64 || rawCode)) {
              const qrUrl = typeof rawBase64 === 'string' && rawBase64.startsWith('data:image')
                ? rawBase64
                : typeof rawBase64 === 'string' && rawBase64.length > 30
                ? `data:image/png;base64,${rawBase64}`
                : null;
              return {
                success: true,
                qrCodeDataUrl: qrUrl || (await generateInstantQR(rawCode)),
                code: rawCode,
                pairingCode: payload?.pairingCode,
              };
            }
          } catch {
            // Try next endpoint format
          }
        }
      }

      return {
        success: false,
        error: 'Evolution Go / API server is not responding yet.',
      };
    } catch (err: any) {
      return {
        success: false,
        error: 'Evolution Go / API server unreachable.',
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
   * 3. Get Real Connection State (Evolution Go /instance/status + Evolution v2)
   */
  async getConnectionState(instanceName: string): Promise<EvolutionConnectionState> {
    const instToken = this.getInstanceToken(instanceName);
    try {
      const goRes = await fetch(`${this.baseUrl}/instance/status`, {
        headers: this.getHeaders(instToken),
        signal: AbortSignal.timeout(3000),
      });
      if (goRes.ok) {
        const goData = await goRes.json().catch(() => ({}));
        const st = goData?.data || goData;
        const isOpen = Boolean(st?.Connected || st?.LoggedIn || st?.connected || st?.loggedIn);
        return {
          instanceName,
          state: isOpen ? 'open' : 'connecting',
          phoneNumber: st?.Jid || st?.jid || null,
        };
      }
    } catch {}

    try {
      const url = `${this.baseUrl}/instance/connectionState/${encodeURIComponent(instanceName)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);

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
          phoneNumber: data?.instance?.ownerJid ? `+${data.instance.ownerJid.split('@')[0]}` : null,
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
   * 6. Logout & Delete Instance
   */
  async logoutInstance(instanceName: string): Promise<boolean> {
    try {
      const url = `${this.baseUrl}/instance/logout/${encodeURIComponent(instanceName)}`;
      await fetch(url, {
        method: 'DELETE',
        headers: this.getHeaders(),
      }).catch(() => {});

      const deleteUrl = `${this.baseUrl}/instance/delete/${encodeURIComponent(instanceName)}`;
      await fetch(deleteUrl, {
        method: 'DELETE',
        headers: this.getHeaders(),
      }).catch(() => {});

      return true;
    } catch {
      return true;
    }
  }
}

/**
 * Singleton Evolution API Dispatcher
 */
export const EvolutionEngine = new EvolutionApiService();
