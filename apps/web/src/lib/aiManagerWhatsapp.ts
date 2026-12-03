import { prisma } from '@/lib/prisma';
import { decryptSecret, resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { EvolutionEngine, isExternalEvolutionConfigured } from '@/lib/evolutionApiService';

function getStoredInstanceCreds(listingId: string, config?: { phoneNumberId: string | null; accessTokenEncrypted: string | null } | null) {
  const instanceName = config?.phoneNumberId || `tolee_retailer_${listingId}`;
  let instanceToken = `tolee_token_${instanceName}`;
  const raw = decryptSecret(config?.accessTokenEncrypted);
  if (raw && raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.token) instanceToken = String(parsed.token);
    } catch {}
  }
  return { instanceName, instanceToken };
}

export interface ParsedWhatsAppTask {
  listingId: string;
  title: string;
  messageText: string;
  recipients: Array<{ id?: string; name: string; phone: string }>;
}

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

function extractPhoneNumbers(text: string): string[] {
  const matches = text.match(/(?:\+?91[\s-]?)?[6-9]\d{9}\b|\b\d{10,13}\b/g) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    const digits = raw.replace(/\D/g, '');
    const normalized = digits.length === 10 ? `91${digits}` : digits;
    if (normalized.length >= 10 && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

function isWhatsAppDisconnectCommand(text: string): boolean {
  return /\b(whatsapp|wa)\b.*\b(disconnect|unlink|logout|hatao|band karo)\b|\b(disconnect|unlink|logout)\b.*\b(whatsapp|wa)\b/i.test(
    text
  );
}

function isWhatsAppStatusCommand(text: string): boolean {
  return /\b(whatsapp|wa)\b.*\b(status|connected|check|link)\b/i.test(text) && !/\b(shoot|bhejo|send|offer|deal|follow)\b/i.test(text);
}

function isWhatsAppTaskCommand(text: string): boolean {
  const hasChannel = /\b(whatsapp|shoot|follow[\s-]?up|deal karo|message bhejo|offer bhejo|bhejo)\b/i.test(text);
  const hasNumbers = extractPhoneNumbers(text).length > 0;
  const hasLeadRef = /\b(lead|leads|customer|customers|kal wale)\b/i.test(text);
  return hasChannel && (hasNumbers || hasLeadRef || /\bwhatsapp\b/i.test(text));
}

async function parseMessageAndTitleWithAI(rawText: string, shopName: string): Promise<{ title: string; messageText: string }> {
  const apiKey = process.env.NVIDIA_API_KEY || process.env.NVIDIA_API_KEY_2 || process.env.NVIDIA_RERANK_KEY;
  if (apiKey) {
    try {
      const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'nvidia/nemotron-3.5-bolt-e4b',
          messages: [
            {
              role: 'system',
              content: `Extract a clean WhatsApp campaign title and customer message from the shop owner's command.
Keep the exact offer, prices, dates, links, and language (Hindi/Hinglish/English) of the user's command.
Include {{name}} greeting if natural. Shop name: ${shopName}.
Respond ONLY with JSON: {"title":"short title","messageText":"ready to send whatsapp message"}`,
            },
            { role: 'user', content: rawText },
          ],
          temperature: 0.3,
          max_tokens: 300,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const content = String(data?.choices?.[0]?.message?.content || '').trim();
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed?.messageText) {
            return {
              title: String(parsed.title || 'AI Manager WhatsApp Shoot').slice(0, 60),
              messageText: String(parsed.messageText).trim(),
            };
          }
        }
      }
    } catch {}
  }

  // Fallback deterministic extraction
  const cleaned = rawText
    .replace(/\b(in numbers pe|whatsapp shoot karo|shoot karo|is customer se deal karo|follow[\s-]?up bhejo|bhejo|message)\b/gi, '')
    .replace(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, '')
    .replace(/^[\s,:—-]+|[\s,:—-]+$/g, '')
    .trim();

  return {
    title: 'AI Manager WhatsApp Shoot',
    messageText: cleaned
      ? `Hello {{name}}, ${shopName}: ${cleaned}`
      : `Hello {{name}}, ${shopName} ki taraf se special offer! Visit us today.`,
  };
}

export async function handleAIManagerWhatsAppCommand(params: {
  userId: string;
  text: string;
}): Promise<WhatsAppChatResult | null> {
  const { userId, text } = params;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const isDisconnect = isWhatsAppDisconnectCommand(trimmed);
  const isStatus = isWhatsAppStatusCommand(trimmed);
  const isTask = isWhatsAppTaskCommand(trimmed);

  if (!isDisconnect && !isStatus && !isTask) {
    return null;
  }

  const resolved = await resolveRetailerEntitlements({ userId });
  if (!resolved.listing) {
    return {
      handled: true,
      response: 'Aapke account me abhi koi active Tolee Retailer shop/listing nahi mili. Pehle apni shop listing active karein.',
    };
  }

  const listingId = resolved.listing.id;
  const shopName = resolved.listing.brandName || 'Our Shop';

  if (isDisconnect) {
    const existingConfig = await prisma.retailerWhatsappConfig.findUnique({
      where: { listingId },
      select: { phoneNumberId: true, accessTokenEncrypted: true },
    });
    const { instanceName, instanceToken } = getStoredInstanceCreds(listingId, existingConfig);
    if (isExternalEvolutionConfigured()) {
      await EvolutionEngine.logoutInstance(instanceName, instanceToken).catch(() => {});
    }
    await prisma.retailerWhatsappConfig
      .update({
        where: { listingId },
        data: { connectionStatus: 'DISCONNECTED', displayPhone: null },
      })
      .catch(() => {});

    return {
      handled: true,
      response: '✅ **WhatsApp disconnected.** Ab next shoot ke liye dubara QR scan karna hoga.',
      interactiveAction: {
        type: 'WHATSAPP_DISCONNECTED',
        label: 'WhatsApp Disconnected',
        payload: { listingId },
        executed: true,
      },
    };
  }

  if (isStatus) {
    const config = await prisma.retailerWhatsappConfig.findUnique({
      where: { listingId },
      select: { connectionStatus: true, displayPhone: true, phoneNumberId: true, accessTokenEncrypted: true },
    });
    const { instanceName, instanceToken } = getStoredInstanceCreds(listingId, config);
    const live = await EvolutionEngine.getConnectionState(instanceName, instanceToken).catch(() => null);
    const connected = live?.state === 'open' || config?.connectionStatus === 'CONNECTED';
    const phone = live?.phoneNumber || config?.displayPhone || '';
    return {
      handled: true,
      response: connected
        ? `✅ **WhatsApp Connected!** Connected as **${phone || 'Linked WhatsApp'}**. Aap chat me shoot ya follow-up command de sakte hain.`
        : '⚠️ Abhi WhatsApp connected nahi hai. Koi bhi shoot command bhejiye — main yahin chat me QR code de dunga!',
    };
  }

  // Task command: extract numbers or fetch recent leads/customers
  const explicitNumbers = extractPhoneNumbers(trimmed);
  let recipients: Array<{ id?: string; name: string; phone: string }> = explicitNumbers.map((num, idx) => ({
    id: `chat_${idx}`,
    name: 'Customer',
    phone: num,
  }));

  if (recipients.length === 0) {
    const [leads, customers] = await Promise.all([
      prisma.expoEnquiry.findMany({
        where: { listingId, ownerUserId: userId, mobileNumber: { not: '' } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, customerName: true, mobileNumber: true },
      }),
      prisma.retailerCustomer.findMany({
        where: { listingId, ownerUserId: userId, phone: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, name: true, phone: true },
      }),
    ]);

    const seen = new Set<string>();
    for (const l of leads) {
      const digits = String(l.mobileNumber || '').replace(/\D/g, '').slice(-10);
      if (digits.length === 10 && !seen.has(`91${digits}`)) {
        seen.add(`91${digits}`);
        recipients.push({ id: `lead:${l.id}`, name: l.customerName || 'Lead', phone: `91${digits}` });
      }
    }
    if (recipients.length === 0) {
      for (const c of customers) {
        const digits = String(c.phone || '').replace(/\D/g, '').slice(-10);
        if (digits.length === 10 && !seen.has(`91${digits}`)) {
          seen.add(`91${digits}`);
          recipients.push({ id: c.id, name: c.name || 'Customer', phone: `91${digits}` });
        }
      }
    }
  }

  if (recipients.length === 0) {
    return {
      handled: true,
      response: 'Kripya kam se kam ek phone number likhein (jaise `9876543210`) ya pehle customer/lead add karein, phir main WhatsApp shoot kar dunga.',
    };
  }

  const { title, messageText } = await parseMessageAndTitleWithAI(trimmed, shopName);
  const previewNumbers = recipients.slice(0, 3).map((r) => `+${r.phone}`).join(', ') + (recipients.length > 3 ? ` +${recipients.length - 3} more` : '');

  return {
    handled: true,
    response: `Main **${recipients.length} number(s)** (${previewNumbers}) par ye message bhejunga:\n\n> ${messageText}\n\n**Bhej dun?** (Chat me **Yes** / **Haan** likhein ya neeche **Yes, Bhej Do** button dabayein)`,
    interactiveAction: {
      type: 'WHATSAPP_CONFIRM',
      label: 'Confirm & Send WhatsApp',
      payload: {
        listingId,
        title,
        messageText,
        recipients,
      },
      executed: false,
    },
  };
}
