import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decryptSecret, encryptSecret, resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import {
  disconnectWhatsApp,
  getWhatsAppStatus,
  isWhatsAppGatewayConfigured,
  pollWhatsAppQrStatus,
  requestWhatsAppQr,
  resolveOwnerInstance,
  sendWhatsAppMessage,
} from '@/lib/whatsappConnection';
import { fetchMetaMessageTemplates, sendWhatomateCloudMessage } from '@/lib/whatomateService';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';
import { generateRewriteSamples, rewriteWhatsAppTemplate } from '@/lib/whatsappAiRewrite';
import { cleanupShootAttachment } from '@/lib/shootMediaCleanup';
import {
  GREETING_GAP_MAX_SEC,
  GREETING_GAP_MIN_SEC,
  buildAntiBlockStats,
  pickWarmupGreeting,
} from '@/lib/whatsappAntiBlock';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isBlockOrAuthError(errText: string | null | undefined): boolean {
  if (!errText) return false;
  return /401|403|429|blocked|banned|spam|rate.?limit|unauthorized|logged.?out|disconnected|not connected|session closed|invalid token/i.test(
    errText
  );
}

async function dispatchSingleWhatsappMessage(params: {
  listingId: string;
  config: { mode: string; phoneNumberId: string | null; accessTokenEncrypted: string | null };
  instanceName: string;
  cleanPhone: string;
  recipientName?: string | null;
  personalized: string;
  templateName?: string;
  languageCode?: string;
  media?: { url: string; type: 'image' | 'document'; fileName?: string };
}): Promise<{ delivered: boolean; msgId: string | null; errText: string | null }> {
  const { listingId, config, instanceName, cleanPhone, recipientName, personalized, templateName, languageCode, media } = params;
  if (!cleanPhone || cleanPhone.length < 10) {
    return { delivered: false, msgId: null, errText: 'Invalid phone number' };
  }
  const gatewaySecret = parseStoredGatewaySecret(config.accessTokenEncrypted);
  if (config.mode === 'CLOUD_API') {
    if (!config.phoneNumberId || !gatewaySecret.token) {
      return { delivered: false, msgId: null, errText: 'Missing Cloud API credentials' };
    }
    const res = await sendWhatomateCloudMessage(
      {
        phoneNumberId: config.phoneNumberId,
        accessToken: gatewaySecret.token,
        apiUrl: gatewaySecret.apiUrl,
        apiVersion: gatewaySecret.apiVersion,
      },
      {
        recipient: cleanPhone,
        recipientName: recipientName || undefined,
        message: personalized,
        type: templateName ? 'template' : 'text',
        templateName: templateName || undefined,
        languageCode: languageCode || 'en',
      }
    );
    return { delivered: res.success, msgId: res.messageId || null, errText: res.error || null };
  }
  if (config.mode === 'OPENWA_GATEWAY') {
    const gwUrl = (gatewaySecret.openwaUrl || process.env.OPENWA_URL || '').replace(/\/+$/, '');
    if (!gwUrl) {
      return { delivered: false, msgId: null, errText: 'OpenWA Gateway URL not configured' };
    }
    try {
      const owRes = await fetch(`${gwUrl}/api/v1/messages/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(gatewaySecret.openwaApiKey
            ? { 'x-api-key': gatewaySecret.openwaApiKey, Authorization: `Bearer ${gatewaySecret.openwaApiKey}` }
            : {}),
        },
        body: JSON.stringify({ to: cleanPhone, body: personalized }),
        signal: AbortSignal.timeout(12000),
      });
      const owData = await owRes.json().catch(() => ({}));
      return {
        delivered: owRes.ok,
        msgId: owData?.id || owData?.messageId || null,
        errText: owRes.ok ? null : owData?.error || `OpenWA HTTP ${owRes.status}`,
      };
    } catch (e: any) {
      return { delivered: false, msgId: null, errText: e?.message || 'OpenWA request failed' };
    }
  }
  const sendRes = await sendWhatsAppMessage({
    owner: { kind: 'retailer', listingId },
    toPhone: cleanPhone,
    text: personalized,
    media: media?.url
      ? {
          urlOrBase64: media.url,
          type: media.type,
          caption: personalized,
          fileName: media.fileName,
        }
      : undefined,
  });
  return {
    delivered: sendRes.success && Boolean(sendRes.messageId),
    msgId: sendRes.messageId || null,
    errText: sendRes.error || null,
  };
}

function parseStoredGatewaySecret(encrypted: string | null | undefined): {
  token: string;
  apiUrl?: string;
  apiVersion?: string;
  openwaUrl?: string;
  openwaApiKey?: string;
} {
  const raw = decryptSecret(encrypted);
  if (!raw) return { token: '' };
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      return {
        token: String(parsed.token || ''),
        apiUrl: parsed.apiUrl ? String(parsed.apiUrl) : undefined,
        apiVersion: parsed.apiVersion ? String(parsed.apiVersion) : undefined,
        openwaUrl: parsed.openwaUrl ? String(parsed.openwaUrl) : undefined,
        openwaApiKey: parsed.openwaApiKey ? String(parsed.openwaApiKey) : undefined,
      };
    } catch {
      return { token: raw };
    }
  }
  return { token: raw };
}

async function resolveRetailerInstance(listingId: string): Promise<{ instanceName: string; instanceToken: string }> {
  return resolveOwnerInstance({ kind: 'retailer', listingId });
}

// GET /api/expo/retailer/whatsapp?listingId=...
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (!resolved.listing || resolved.listing.userId !== userId || Boolean(resolved.listing.isDemo) !== actor.isDemoActor) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    const [config, shoots, rawCustomers, rawLeads] = await Promise.all([
      prisma.retailerWhatsappConfig.findUnique({
        where: { listingId: resolved.listing.id },
        select: {
          id: true,
          mode: true,
          phoneNumberId: true,
          wabaId: true,
          displayPhone: true,
          connectionStatus: true,
          lastVerifiedAt: true,
          accessTokenEncrypted: true,
          createdAt: true,
        },
      }),
      prisma.whatsAppShoot.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: {
          messages: {
            orderBy: { messageNumber: 'asc' },
            select: {
              id: true,
              messageNumber: true,
              recipient: true,
              recipientName: true,
              message: true,
              status: true,
              customVar: true,
              errorMessage: true,
              sentAt: true,
            },
          },
        },
      }),
      prisma.retailerCustomer.findMany({
        where: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          phone: { not: null },
        },
        select: { id: true, name: true, phone: true, source: true, whatsappOptIn: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      prisma.expoEnquiry.findMany({
        where: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          mobileNumber: { not: '' },
        },
        select: { id: true, customerName: true, mobileNumber: true },
        orderBy: { createdAt: 'desc' },
        take: 250,
      }),
    ]);

    const seenPhones = new Set<string>();
    const optedInCustomers: Array<{ id: string; name: string; phone: string; source: string; whatsappOptIn?: boolean }> = [];
    for (const c of rawCustomers) {
      const digits = String(c.phone || '').replace(/\D/g, '').slice(-10);
      if (digits.length < 10 || seenPhones.has(digits)) continue;
      seenPhones.add(digits);
      optedInCustomers.push({
        id: c.id,
        name: c.name || 'Customer',
        phone: c.phone || '',
        source: c.source || 'CUSTOMER',
        whatsappOptIn: c.whatsappOptIn,
      });
    }
    for (const l of rawLeads) {
      const digits = String(l.mobileNumber || '').replace(/\D/g, '').slice(-10);
      if (digits.length < 10 || seenPhones.has(digits)) continue;
      seenPhones.add(digits);
      optedInCustomers.push({
        id: `lead:${l.id}`,
        name: l.customerName || 'Enquiry Lead',
        phone: l.mobileNumber || '',
        source: 'ENQUIRY_LEAD',
        whatsappOptIn: true,
      });
    }

    let liveProfileName: string | null = null;
    let effectiveConfig = config;
    const isDemo = Boolean(resolved.listing.isDemo || actor.isDemoActor);

    if (!isDemo && isWhatsAppGatewayConfigured() && (!config || config.mode === 'EVOLUTION_QR')) {
      const live = await getWhatsAppStatus(
        { kind: 'retailer', listingId: resolved.listing.id },
        { allowOwnerFallback: false, syncDb: true }
      ).catch(() => null);
      if (live) {
        const liveStatus = live.connected ? 'CONNECTED' : 'DISCONNECTED';
        const nextPhone = live.connected ? live.phoneNumber : null;
        liveProfileName = live.profileName || null;
        if (config) {
          effectiveConfig = {
            ...config,
            phoneNumberId: live.instanceName,
            displayPhone: nextPhone,
            connectionStatus: liveStatus,
          };
        }
      }
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const oneHourAgo = new Date(Date.now() - 3600 * 1000);
    const [sentToday, sentLastHour] = await Promise.all([
      prisma.whatsAppShootMessage.count({
        where: { shoot: { userId }, status: 'SENT', sentAt: { gte: startOfToday } },
      }),
      prisma.whatsAppShootMessage.count({
        where: { shoot: { userId }, status: 'SENT', sentAt: { gte: oneHourAgo } },
      }),
    ]);
    const antiBlockStats = buildAntiBlockStats({
      pairedAt: config?.createdAt,
      sentToday,
      sentLastHour,
    });

    return NextResponse.json({
      success: true,
      isDemoMode: isDemo,
      antiBlockStats,
      config: effectiveConfig
        ? {
            id: effectiveConfig.id,
            mode: effectiveConfig.mode,
            phoneNumberId: effectiveConfig.phoneNumberId,
            wabaId: effectiveConfig.wabaId,
            displayPhone: effectiveConfig.displayPhone,
            profileName: liveProfileName,
            connectionStatus: effectiveConfig.connectionStatus,
            lastVerifiedAt: effectiveConfig.lastVerifiedAt,
            hasAccessToken: Boolean(effectiveConfig.accessTokenEncrypted),
          }
        : null,
      shoots,
      optedInCustomers,
      monthlyLimit: resolved.entitlements.monthlyWhatsappLimit,
      usedThisMonth: resolved.usage.whatsappMessagesThisMonth,
    });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/whatsapp]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/expo/retailer/whatsapp
export async function POST(req: Request) {
  try {
    if (apiRateLimiter.isRateLimited(`retailer_wa_post_${getClientIp()}`)) {
      return createRateLimitResponse(60);
    }
    const body = await req.json();
    const actor = await getExpoRetailerActor({ requestedListingId: body.listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const action = String(body.action || '');
    const resolved = await resolveRetailerEntitlements({ userId, listingId: body.listingId });
    if (!resolved.listing || resolved.listing.userId !== userId || Boolean(resolved.listing.isDemo) !== actor.isDemoActor) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }
    if (!resolved.canUseFeature('whatsappShoot')) {
      return NextResponse.json({ success: false, error: 'WhatsApp Shoot is not active in your current package.' }, { status: 403 });
    }

    const isDemo = Boolean(resolved.listing.isDemo || actor.isDemoActor);

    if (isDemo && (action === 'SAVE_CLOUD_CONFIG' || action === 'CHECK_EVOLUTION_QR' || action === 'CONNECT_OPENWA_GATEWAY')) {
      return NextResponse.json(
        {
          success: false,
          demoMode: true,
          error:
            'DEMO MODE — Live WhatsApp numbers and Meta Cloud API tokens are disabled in the demo account. Purchased retailer accounts verify credentials here.',
        },
        { status: 403 }
      );
    }

    if (action === 'SAVE_CLOUD_CONFIG') {
      const phoneNumberId = String(body.phoneNumberId || '').trim();
      const wabaId = String(body.wabaId || '').trim();
      const accessToken = String(body.accessToken || '').trim();
      const apiUrl = String(body.apiUrl || process.env.META_API_URL || 'https://graph.facebook.com').trim().replace(/\/+$/, '');
      const apiVersion = String(body.apiVersion || process.env.META_API_VERSION || 'v20.0').trim().replace(/^\/+|\/+$/g, '');
      if (!phoneNumberId || !wabaId || !accessToken) {
        return NextResponse.json({ success: false, error: 'Phone Number ID, WABA ID, and Access Token are required.' }, { status: 400 });
      }

      // Live verification against Meta Graph API or Botmitra BSP (never fake verification)
      let displayPhone: string | null = null;
      try {
        const verifyRes = await fetch(
          `${apiUrl}/${apiVersion}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(8000),
          }
        );
        const verifyData = await verifyRes.json();
        if (!verifyRes.ok) {
          return NextResponse.json(
            {
              success: false,
              error: verifyData?.error?.message || 'Cloud API rejected these credentials. Please check Token, Base URL, and Phone Number ID.',
            },
            { status: 400 }
          );
        }
        displayPhone = verifyData.display_phone_number || verifyData.verified_name || null;
      } catch (err: any) {
        return NextResponse.json({ success: false, error: err?.message || 'Unable to reach Meta / BSP Cloud API.' }, { status: 502 });
      }

      const secretPayload = JSON.stringify({ token: accessToken, apiUrl, apiVersion });
      const saved = await prisma.retailerWhatsappConfig.upsert({
        where: { listingId: resolved.listing.id },
        create: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          mode: 'CLOUD_API',
          phoneNumberId,
          wabaId,
          accessTokenEncrypted: encryptSecret(secretPayload),
          displayPhone,
          connectionStatus: 'CONNECTED',
          lastVerifiedAt: new Date(),
        },
        update: {
          mode: 'CLOUD_API',
          phoneNumberId,
          wabaId,
          accessTokenEncrypted: encryptSecret(secretPayload),
          displayPhone,
          connectionStatus: 'CONNECTED',
          lastVerifiedAt: new Date(),
        },
      });

      return NextResponse.json({
        success: true,
        config: {
          mode: saved.mode,
          phoneNumberId: saved.phoneNumberId,
          wabaId: saved.wabaId,
          displayPhone: saved.displayPhone,
          connectionStatus: saved.connectionStatus,
          lastVerifiedAt: saved.lastVerifiedAt,
          hasAccessToken: true,
        },
      });
    }

    if (action === 'CHECK_EVOLUTION_QR' || action === 'CHECK_QR_STATUS') {
      const owner = { kind: 'retailer' as const, listingId: resolved.listing.id };
      const qrResult =
        action === 'CHECK_QR_STATUS'
          ? await pollWhatsAppQrStatus(owner)
          : await requestWhatsAppQr(owner);

      if (!qrResult.success) {
        return NextResponse.json(
          { success: false, error: qrResult.error || 'Failed to generate WhatsApp QR code.' },
          { status: 502 }
        );
      }

      if (qrResult.connected && qrResult.phoneNumber) {
        await prisma.retailerWhatsappConfig
          .updateMany({
            where: { listingId: resolved.listing.id },
            data: {
              ownerUserId: userId,
              mode: 'EVOLUTION_QR',
              phoneNumberId: qrResult.instanceName,
              displayPhone: qrResult.phoneNumber,
              connectionStatus: 'CONNECTED',
              lastVerifiedAt: new Date(),
            },
          })
          .catch(() => {});
      }

      return NextResponse.json({
        success: true,
        status: qrResult.status,
        qrBase64: qrResult.qrDataUrl,
        phoneNumber: qrResult.phoneNumber,
        profileName: qrResult.profileName,
        instanceName: qrResult.instanceName,
        gateway: 'evolution-go',
      });
    }

    if (action === 'DISCONNECT_QR') {
      await disconnectWhatsApp({ kind: 'retailer', listingId: resolved.listing.id });
      return NextResponse.json({ success: true, status: 'DISCONNECTED' });
    }

    if (action === 'CONNECT_OPENWA_GATEWAY') {
      const openwaUrl = String(body.openwaUrl || process.env.OPENWA_URL || '').trim().replace(/\/+$/, '');
      const openwaApiKey = String(body.openwaApiKey || process.env.OPENWA_API_KEY || '').trim();
      if (!openwaUrl) {
        return NextResponse.json({ success: false, error: 'OpenWA Gateway URL is required (e.g. https://your-openwa-server.com).' }, { status: 400 });
      }

      try {
        const healthRes = await fetch(`${openwaUrl}/api/v1/sessions`, {
          headers: openwaApiKey ? { 'x-api-key': openwaApiKey, Authorization: `Bearer ${openwaApiKey}` } : {},
          signal: AbortSignal.timeout(6000),
        }).catch(() => fetch(`${openwaUrl}/health`, { signal: AbortSignal.timeout(6000) }));

        if (!healthRes.ok && healthRes.status !== 401) {
          return NextResponse.json({ success: false, error: `OpenWA gateway returned HTTP ${healthRes.status}.` }, { status: 502 });
        }
      } catch (err: any) {
        return NextResponse.json({ success: false, error: err?.message || 'Unable to reach OpenWA Gateway server.' }, { status: 502 });
      }

      const secretPayload = JSON.stringify({ openwaUrl, openwaApiKey });
      await prisma.retailerWhatsappConfig.upsert({
        where: { listingId: resolved.listing.id },
        create: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          mode: 'OPENWA_GATEWAY',
          displayPhone: openwaUrl,
          accessTokenEncrypted: encryptSecret(secretPayload),
          connectionStatus: 'CONNECTED',
          lastVerifiedAt: new Date(),
        },
        update: {
          mode: 'OPENWA_GATEWAY',
          displayPhone: openwaUrl,
          accessTokenEncrypted: encryptSecret(secretPayload),
          connectionStatus: 'CONNECTED',
          lastVerifiedAt: new Date(),
        },
      });

      return NextResponse.json({ success: true, status: 'CONNECTED', mode: 'OPENWA_GATEWAY' });
    }

    if (action === 'FETCH_META_TEMPLATES') {
      const config = await prisma.retailerWhatsappConfig.findUnique({ where: { listingId: resolved.listing.id } });
      const parsed = parseStoredGatewaySecret(config?.accessTokenEncrypted);
      const wabaId = String(body.wabaId || config?.wabaId || process.env.META_WABA_ID || '').trim();
      const token = String(body.accessToken || parsed.token || process.env.META_ACCESS_TOKEN || '').trim();
      if (!wabaId || !token) {
        return NextResponse.json({ success: false, error: 'Connect Meta Cloud API (WABA ID + Token) first to load approved templates.' }, { status: 400 });
      }
      const tplRes = await fetchMetaMessageTemplates(wabaId, token, parsed.apiUrl, parsed.apiVersion);
      return NextResponse.json(tplRes, { status: tplRes.success ? 200 : 400 });
    }

    if (action === 'MARK_DIRECT_SENT') {
      const msgId = String(body.messageId || '');
      const shootId = String(body.shootId || '');
      if (!msgId || !shootId) {
        return NextResponse.json({ success: false, error: 'messageId and shootId are required' }, { status: 400 });
      }
      const msg = await prisma.whatsAppShootMessage.findUnique({ where: { id: msgId }, select: { id: true, status: true, shootId: true } });
      if (!msg || msg.shootId !== shootId) {
        return NextResponse.json({ success: false, error: 'Message not found' }, { status: 404 });
      }
      if (msg.status !== 'SENT') {
        const [, updatedShoot] = await prisma.$transaction([
          prisma.whatsAppShootMessage.update({
            where: { id: msgId },
            data: { status: 'SENT', sentAt: new Date() },
          }),
          prisma.whatsAppShoot.update({
            where: { id: shootId },
            data: { sentCount: { increment: 1 }, pendingCount: { decrement: 1 }, status: 'COMPLETED' },
          }),
        ]);
        if (updatedShoot.pendingCount <= 0) {
          await cleanupShootAttachment(shootId);
        }
      }
      return NextResponse.json({ success: true });
    }

    if (action === 'PREVIEW_REWRITES') {
      const messageText = String(body.message || '').trim();
      const sampleName = String(body.sampleName || 'Aarav').trim();
      if (!messageText) {
        return NextResponse.json({ success: false, error: 'Enter a message first to preview AI variations.' }, { status: 400 });
      }
      const preview = await generateRewriteSamples({
        template: messageText,
        shopName: resolved.listing.brandName,
        sampleName,
        count: 3,
      });
      if (!preview.aiAvailable || preview.samples.length === 0) {
        return NextResponse.json(
          { success: false, error: preview.error || 'AI preview failed: no variations returned.' },
          { status: 502 }
        );
      }
      return NextResponse.json({ success: true, ...preview });
    }

    if (action === 'SEND_CAMPAIGN_STEP') {
      const shootId = String(body.shootId || '').trim();
      const messageId = String(body.messageId || '').trim();
      const aiRewrite = body.aiRewrite !== false;
      const usedVariants = Array.isArray(body.usedVariants) ? body.usedVariants.map(String) : [];
      const delaySec = Number(body.delaySec || 0);
      const variationSeed = Number(body.variationSeed || 0);

      const warmUpGreeting = body.warmUpGreeting !== false;
      const greetingTemplates = Array.isArray(body.greetingTemplates) ? body.greetingTemplates.map(String) : [];
      const usedGreetings = Array.isArray(body.usedGreetings) ? body.usedGreetings.map(String) : [];

      const [shoot, msg, config] = await Promise.all([
        prisma.whatsAppShoot.findFirst({ where: { id: shootId, userId } }),
        prisma.whatsAppShootMessage.findFirst({ where: { id: messageId, shootId } }),
        prisma.retailerWhatsappConfig.findUnique({ where: { listingId: resolved.listing.id } }),
      ]);
      if (!shoot || !msg) {
        return NextResponse.json({ success: false, error: 'Campaign message not found.' }, { status: 404 });
      }
      if (!config || config.connectionStatus !== 'CONNECTED') {
        return NextResponse.json({ success: false, error: 'WhatsApp is not connected.' }, { status: 400 });
      }

      const { instanceName } = await resolveRetailerInstance(resolved.listing.id);
      let greetingStatus: 'yes' | 'no' | 'skipped' = 'skipped';
      let greetingVariant: string | null = null;
      if (warmUpGreeting && config.mode !== 'CLOUD_API') {
        const baseGreeting = pickWarmupGreeting({
          templates: greetingTemplates,
          recipientName: msg.recipientName,
          seed: variationSeed,
        });
        const rewrittenGreeting = await rewriteWhatsAppTemplate({
          template: baseGreeting,
          shopName: resolved.listing.brandName,
          avoidVariants: usedGreetings,
          variationSeed,
        }).catch(() => ({ text: baseGreeting }));
        greetingVariant = rewrittenGreeting.text;
        const greetRes = await dispatchSingleWhatsappMessage({
          listingId: resolved.listing.id,
          config,
          instanceName,
          cleanPhone: msg.recipient,
          recipientName: msg.recipientName,
          personalized: rewrittenGreeting.text,
        });
        greetingStatus = greetRes.delivered ? 'yes' : 'no';
        if (!greetRes.delivered && isBlockOrAuthError(greetRes.errText)) {
          await prisma.$transaction([
            prisma.whatsAppShootMessage.update({
              where: { id: msg.id },
              data: {
                status: 'FAILED',
                customVar: `greeting=no|main=no|gap=${delaySec}s|${rewriteMode}`,
                errorMessage: greetRes.errText,
              },
            }),
            prisma.whatsAppShoot.update({
              where: { id: shoot.id },
              data: { failedCount: { increment: 1 }, pendingCount: { decrement: 1 } },
            }),
          ]);
          return NextResponse.json({
            success: true,
            delivered: false,
            greetingSent: false,
            greetingVariant,
            messageId: msg.id,
            recipient: msg.recipient,
            recipientName: msg.recipientName,
            error: greetRes.errText,
            fatalStop: true,
          });
        }
        const greetWaitMs =
          (GREETING_GAP_MIN_SEC + Math.floor(Math.random() * (GREETING_GAP_MAX_SEC - GREETING_GAP_MIN_SEC + 1))) * 1000;
        await new Promise((r) => setTimeout(r, greetWaitMs));
      }

      const rawTemplate = shoot.templateMessage || `Hello {{name}}, check out ${resolved.listing.brandName}!`;
      let variantText = rawTemplate;
      let rewriteMode: 'ai-rewritten' | 'fallback' | 'original' = 'original';

      if (aiRewrite) {
        const rewritten = await rewriteWhatsAppTemplate({
          template: rawTemplate,
          shopName: resolved.listing.brandName,
          avoidVariants: usedVariants,
          variationSeed,
        });
        variantText = rewritten.text;
        rewriteMode = rewritten.mode;
      }

      const rawAttachment = body.attachment && typeof body.attachment === 'object' ? body.attachment : null;
      const media =
        rawAttachment?.url && (rawAttachment.type === 'image' || rawAttachment.type === 'document')
          ? {
              url: String(rawAttachment.url).trim(),
              type: rawAttachment.type as 'image' | 'document',
              fileName: rawAttachment.fileName ? String(rawAttachment.fileName).trim() : undefined,
            }
          : undefined;

      const personalized = variantText.replace(/\{\{name\}\}/gi, msg.recipientName || 'Customer');
      const sendRes = await dispatchSingleWhatsappMessage({
        listingId: resolved.listing.id,
        config,
        instanceName,
        cleanPhone: msg.recipient,
        recipientName: msg.recipientName,
        personalized,
        media,
      });

      const fatalStop = !sendRes.delivered && isBlockOrAuthError(sendRes.errText);

      await prisma.$transaction([
        prisma.whatsAppShootMessage.update({
          where: { id: msg.id },
          data: {
            message: personalized,
            status: sendRes.delivered ? 'SENT' : 'FAILED',
            customVar: `greeting=${greetingStatus}|main=${sendRes.delivered ? 'yes' : 'no'}|gap=${delaySec}s|${rewriteMode}`,
            openwaMessageId: sendRes.msgId,
            errorMessage: sendRes.errText,
            sentAt: sendRes.delivered ? new Date() : null,
          },
        }),
        prisma.whatsAppShoot.update({
          where: { id: shoot.id },
          data: {
            sentCount: { increment: sendRes.delivered ? 1 : 0 },
            failedCount: { increment: sendRes.delivered ? 0 : 1 },
            pendingCount: { decrement: 1 },
          },
        }),
      ]);

      return NextResponse.json({
        success: true,
        delivered: sendRes.delivered,
        greetingSent: greetingStatus === 'yes',
        greetingStatus,
        greetingVariant,
        messageId: msg.id,
        recipient: msg.recipient,
        recipientName: msg.recipientName,
        variantText,
        personalized,
        rewriteMode,
        error: sendRes.errText,
        fatalStop,
      });
    }

    if (action === 'FINALIZE_CAMPAIGN') {
      const shootId = String(body.shootId || '').trim();
      const stoppedReason = body.stoppedReason ? String(body.stoppedReason).trim() : null;
      const shoot = await prisma.whatsAppShoot.findFirst({ where: { id: shootId, userId } });
      if (!shoot) {
        return NextResponse.json({ success: false, error: 'Campaign not found.' }, { status: 404 });
      }
      if (stoppedReason) {
        await prisma.whatsAppShootMessage.updateMany({
          where: { shootId: shoot.id, status: 'PENDING' },
          data: { status: 'FAILED', errorMessage: stoppedReason },
        });
      }
      const finalShoot = await prisma.whatsAppShoot.update({
        where: { id: shoot.id },
        data: {
          pendingCount: 0,
          status: stoppedReason ? 'FAILED' : shoot.sentCount > 0 ? 'COMPLETED' : 'FAILED',
          completedAt: new Date(),
        },
      });
      await cleanupShootAttachment(shoot.id);
      return NextResponse.json({ success: true, shoot: finalShoot });
    }

    if (action === 'INIT_CAMPAIGN' || action === 'SEND_CAMPAIGN' || action === 'SEND_TEMPLATE_CAMPAIGN' || action === 'SIMULATE_DEMO_CAMPAIGN' || action === 'SEND_DIRECT_CAMPAIGN') {
      const title = String(body.title || 'WhatsApp Offer').trim();
      const messageText = String(body.message || '').trim();
      const templateName = body.templateName ? String(body.templateName).trim() : '';
      const languageCode = body.languageCode ? String(body.languageCode).trim() : 'en';
      const customerIds = Array.isArray(body.customerIds) ? body.customerIds.map(String) : [];

      if (!messageText && !templateName) {
        return NextResponse.json({ success: false, error: 'Message or approved template name is required.' }, { status: 400 });
      }

      const rawExtra = String(body.extraNumbers || '').trim();
      const leadIds = customerIds.filter((id: string) => id.startsWith('lead:')).map((id: string) => id.slice(5));
      const realCustomerIds = customerIds.filter((id: string) => !id.startsWith('lead:'));

      const explicitRecipients = Array.isArray(body.recipients) ? body.recipients : [];
      const recipientMap = new Map<string, { id: string; name: string; phone: string }>();

      if (explicitRecipients.length > 0) {
        explicitRecipients.forEach((r: any, i: number) => {
          const phone = String(r?.phone || '').trim();
          const digitsAll = phone.replace(/\D/g, '');
          const digits = digitsAll.slice(-10);
          if (digitsAll.length >= 10 && digitsAll.length <= 15 && digits.length === 10 && !recipientMap.has(digits)) {
            recipientMap.set(digits, {
              id: String(r?.id || `chat_${i}`),
              name: String(r?.name || 'Customer'),
              phone,
            });
          }
        });
      } else {
        // Strict selection: NEVER fall back to all customers/leads when customerIds is empty
        const [dbCustomers, dbLeads] = await Promise.all([
          realCustomerIds.length > 0
            ? prisma.retailerCustomer.findMany({
                where: {
                  listingId: resolved.listing.id,
                  ownerUserId: userId,
                  phone: { not: null },
                  id: { in: realCustomerIds },
                },
                select: { id: true, name: true, phone: true },
                take: 200,
              })
            : Promise.resolve([]),
          leadIds.length > 0
            ? prisma.expoEnquiry.findMany({
                where: {
                  listingId: resolved.listing.id,
                  ownerUserId: userId,
                  mobileNumber: { not: '' },
                  id: { in: leadIds },
                },
                select: { id: true, customerName: true, mobileNumber: true },
                take: 150,
              })
            : Promise.resolve([]),
        ]);

        for (const c of dbCustomers) {
          const digits = String(c.phone || '').replace(/\D/g, '').slice(-10);
          if (digits.length === 10 && !recipientMap.has(digits)) {
            recipientMap.set(digits, { id: c.id, name: c.name || 'Customer', phone: c.phone || '' });
          }
        }
        for (const l of dbLeads) {
          const digits = String(l.mobileNumber || '').replace(/\D/g, '').slice(-10);
          if (digits.length === 10 && !recipientMap.has(digits)) {
            recipientMap.set(digits, { id: l.id, name: l.customerName || 'Enquiry Lead', phone: l.mobileNumber || '' });
          }
        }
        if (rawExtra) {
          rawExtra
            .split(/[\n,;]+/)
            .map((n) => n.trim())
            .filter(Boolean)
            .forEach((num, i) => {
              const digitsAll = num.replace(/\D/g, '');
              const digits = digitsAll.slice(-10);
              if (digitsAll.length >= 10 && digitsAll.length <= 15 && digits.length === 10 && !recipientMap.has(digits)) {
                recipientMap.set(digits, { id: `extra_${i}`, name: 'Manual Number', phone: num });
              }
            });
        }
      }

      const customers = Array.from(recipientMap.values()).slice(0, 150);

      if (customers.length === 0) {
        return NextResponse.json(
          { success: false, error: 'No valid customers or 10-digit phone numbers selected.' },
          { status: 400 }
        );
      }

      // Strict Demo Mode safeguard: never call Meta or Evolution external APIs, never send real WhatsApp messages
      if (isDemo) {
        const previewShoot = await prisma.whatsAppShoot.create({
          data: {
            userId,
            title: `[DEMO] ${title}`,
            templateMessage: messageText || `[Template: ${templateName}]`,
            totalMessages: customers.length,
            sentCount: customers.length,
            failedCount: 0,
            pendingCount: 0,
            status: 'DEMO_SIMULATED',
            startedAt: new Date(),
            completedAt: new Date(),
          },
        });
        return NextResponse.json({
          success: true,
          demoMode: true,
          simulated: true,
          shoot: previewShoot,
          sentCount: customers.length,
          failedCount: 0,
          message: 'DEMO MODE — Messages are not actually sent. Sample campaign preview recorded.',
        });
      }

      const config = await prisma.retailerWhatsappConfig.findUnique({
        where: { listingId: resolved.listing.id },
      });

      if (resolved.usage.whatsappMessagesThisMonth + customers.length > resolved.entitlements.monthlyWhatsappLimit) {
        return NextResponse.json(
          { success: false, error: `Monthly WhatsApp quota (${resolved.entitlements.monthlyWhatsappLimit}) exceeded.` },
          { status: 429 }
        );
      }

      const reqAtt = body.attachment && typeof body.attachment === 'object' ? body.attachment : null;
      const reqAttUrl = reqAtt?.url ? String(reqAtt.url).trim() : null;
      const reqAttType = reqAtt?.type ? String(reqAtt.type).trim() : null;

      // Direct WhatsApp Shoot Queue (No Cloud API / OpenWA server required — generates wa.me links per customer)
      if (action === 'SEND_DIRECT_CAMPAIGN' || !config || config.connectionStatus !== 'CONNECTED') {
        const directShoot = await prisma.whatsAppShoot.create({
          data: {
            userId,
            sessionId: `retail:${resolved.listing.id}`,
            title: `[Direct Shoot] ${title}`,
            templateMessage: messageText || `[Template: ${templateName}]`,
            mediaUrl: reqAttUrl,
            mediaType: reqAttType,
            totalMessages: customers.length,
            sentCount: 0,
            failedCount: 0,
            pendingCount: customers.length,
            status: 'DIRECT_QUEUE',
            startedAt: new Date(),
          },
        });

        const rawAtt = body.attachment && typeof body.attachment === 'object' ? body.attachment : null;
        const attUrl = rawAtt?.url ? String(rawAtt.url).trim() : '';
        const attName = rawAtt?.fileName ? String(rawAtt.fileName).trim() : 'Attachment';

        const directQueue = [];
        for (let idx = 0; idx < customers.length; idx++) {
          const cust = customers[idx];
          const rawPhone = String(cust.phone || '').replace(/[^0-9]/g, '');
          const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
          const baseText = (messageText || `Hello {{name}}, check out ${resolved.listing.brandName}!`).replace(
            /\{\{name\}\}/gi,
            cust.name || 'Customer'
          );
          const personalized = attUrl ? `${baseText}\n\n${attName}: ${attUrl}` : baseText;
          const createdMsg = await prisma.whatsAppShootMessage.create({
            data: {
              shootId: directShoot.id,
              messageNumber: idx + 1,
              recipient: cleanPhone || cust.phone || '',
              recipientName: cust.name,
              message: personalized,
              status: 'PENDING',
            },
          });
          directQueue.push({
            id: createdMsg.id,
            shootId: directShoot.id,
            name: cust.name || 'Customer',
            phone: cleanPhone,
            message: personalized,
            waMeUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(personalized)}`,
          });
        }

        return NextResponse.json({
          success: true,
          directMode: true,
          shoot: directShoot,
          directQueue,
          message: `Direct WhatsApp Shoot queue ready for ${directQueue.length} customer(s). Click Send to open WhatsApp with pre-filled message.`,
        });
      }

      if (action === 'INIT_CAMPAIGN') {
        const startDay = new Date();
        startDay.setHours(0, 0, 0, 0);
        const hrAgo = new Date(Date.now() - 3600 * 1000);
        const [todayCount, hourCount] = await Promise.all([
          prisma.whatsAppShootMessage.count({ where: { shoot: { userId }, status: 'SENT', sentAt: { gte: startDay } } }),
          prisma.whatsAppShootMessage.count({ where: { shoot: { userId }, status: 'SENT', sentAt: { gte: hrAgo } } }),
        ]);
        const capStats = buildAntiBlockStats({ pairedAt: config?.createdAt, sentToday: todayCount, sentLastHour: hourCount });
        if (customers.length > capStats.remainingToday) {
          return NextResponse.json(
            {
              success: false,
              capExceeded: true,
              antiBlockStats: capStats,
              error: `Aaj aap sirf ${capStats.remainingToday} aur numbers par bhej sakte ho (Daily limit: ${capStats.dailyCap}).`,
            },
            { status: 429 }
          );
        }
        if (capStats.remainingHour <= 0) {
          return NextResponse.json(
            {
              success: false,
              capExceeded: true,
              antiBlockStats: capStats,
              error: `Hourly anti-block limit (${capStats.hourlyCap}/hour) reached. Please wait a few minutes before sending more.`,
            },
            { status: 429 }
          );
        }
      }

      const shoot = await prisma.whatsAppShoot.create({
        data: {
          userId,
          sessionId: `retail:${resolved.listing.id}`,
          title,
          templateMessage: messageText || `[Template: ${templateName}]`,
          mediaUrl: reqAttUrl,
          mediaType: reqAttType,
          totalMessages: customers.length,
          pendingCount: customers.length,
          status: 'RUNNING',
          startedAt: new Date(),
        },
      });

      if (action === 'INIT_CAMPAIGN') {
        const recipients = [];
        for (let idx = 0; idx < customers.length; idx++) {
          const cust = customers[idx];
          const rawPhone = String(cust.phone || '').replace(/[^0-9]/g, '');
          const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
          const created = await prisma.whatsAppShootMessage.create({
            data: {
              shootId: shoot.id,
              messageNumber: idx + 1,
              recipient: cleanPhone || cust.phone || '',
              recipientName: cust.name,
              message: messageText || `[Template: ${templateName}]`,
              status: 'PENDING',
            },
            select: { id: true, messageNumber: true, recipient: true, recipientName: true },
          });
          recipients.push(created);
        }
        return NextResponse.json({ success: true, shootId: shoot.id, recipients });
      }

      let sentCount = 0;
      let failedCount = 0;
      const { instanceName } = await resolveRetailerInstance(resolved.listing.id);

      for (let idx = 0; idx < customers.length; idx++) {
        const cust = customers[idx];
        const rawPhone = String(cust.phone || '').replace(/[^0-9]/g, '');
        const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
        const personalized = (messageText || `Hello {{name}}, check out ${resolved.listing.brandName}!`).replace(
          /\{\{name\}\}/gi,
          cust.name || 'Customer'
        );

        const sendRes = await dispatchSingleWhatsappMessage({
          listingId: resolved.listing.id,
          config,
          instanceName,
          cleanPhone,
          recipientName: cust.name,
          personalized,
          templateName: templateName || undefined,
          languageCode,
        });

        if (sendRes.delivered) sentCount++;
        else failedCount++;

        await prisma.whatsAppShootMessage.create({
          data: {
            shootId: shoot.id,
            messageNumber: idx + 1,
            recipient: cleanPhone || cust.phone || '',
            recipientName: cust.name,
            message: personalized,
            customVar: 'original|delay=0s',
            status: sendRes.delivered ? 'SENT' : 'FAILED',
            openwaMessageId: sendRes.msgId,
            errorMessage: sendRes.errText,
            sentAt: sendRes.delivered ? new Date() : null,
          },
        });
      }

      const finalShoot = await prisma.whatsAppShoot.update({
        where: { id: shoot.id },
        data: {
          sentCount,
          failedCount,
          pendingCount: 0,
          status: sentCount > 0 ? 'COMPLETED' : 'FAILED',
          completedAt: new Date(),
        },
      });

      return NextResponse.json({ success: true, shoot: finalShoot, sentCount, failedCount });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/whatsapp]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
