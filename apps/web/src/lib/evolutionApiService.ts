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

  private getHeaders() {
    return {
      'Content-Type': 'application/json',
      apikey: this.apiKey,
    };
  }

  /**
   * 1. Create or Find Instance in Evolution API
   */
  async createInstance(instanceName: string): Promise<{ success: boolean; instance?: any; error?: string }> {
    try {
      const url = `${this.baseUrl}/instance/create`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);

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
   * 2. Connect / Fetch Live Real QR Code from Evolution Go (/instance/{name}/qrcode) or Evolution v2 (/instance/connect/{name})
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

      const candidateUrls = [
        `${this.baseUrl}/instance/${encodeURIComponent(instanceName)}/qrcode`,
        `${this.baseUrl}/instance/connect/${encodeURIComponent(instanceName)}`,
      ];

      for (const url of candidateUrls) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 3500);
          const res = await fetch(url, {
            headers: this.getHeaders(),
            signal: controller.signal,
          });
          clearTimeout(timeout);

          const data = await res.json().catch(() => ({}));
          const rawBase64 = data.base64 || data.qrcode?.base64 || data.qr;
          const rawCode = data.code || data.qrcode?.code;
          if (res.ok && (rawBase64 || rawCode)) {
            const qrUrl = rawBase64?.startsWith('data:image')
              ? rawBase64
              : rawBase64
              ? `data:image/png;base64,${rawBase64}`
              : null;
            return {
              success: true,
              qrCodeDataUrl: qrUrl || (await generateInstantQR(rawCode)),
              code: rawCode,
              pairingCode: data.pairingCode,
            };
          }
        } catch {
          // Try next endpoint format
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
   * 3. Get Real Connection State (open, connecting, close)
   */
  async getConnectionState(instanceName: string): Promise<EvolutionConnectionState> {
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
   * 4. Send Real Text Message over Evolution Go (/message/sendText) or Evolution v2 (/message/sendText/{instance})
   */
  async sendTextMessage(
    instanceName: string,
    phoneNumber: string,
    messageText: string
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const cleanNumber = phoneNumber.replace(/[^\d]/g, '');

    const endpoints = [
      `${this.baseUrl}/message/sendText/${encodeURIComponent(instanceName)}`,
      `${this.baseUrl}/message/sendText`,
    ];

    for (const url of endpoints) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);

        const res = await fetch(url, {
          method: 'POST',
          headers: {
            ...this.getHeaders(),
            instanceName,
          },
          signal: controller.signal,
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
        clearTimeout(timeout);

        const data = await res.json().catch(() => ({}));
        if (res.ok && (data?.key?.id || data?.id || data?.messageId || data?.success)) {
          return { success: true, messageId: data?.key?.id || data?.id || data?.messageId };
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
