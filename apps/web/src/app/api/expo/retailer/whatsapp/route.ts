import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decryptSecret, encryptSecret, resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { EvolutionEngine, isExternalEvolutionConfigured } from '@/lib/evolutionApiService';
import { fetchMetaMessageTemplates, sendWhatomateCloudMessage } from '@/lib/whatomateService';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';
import { generateRewriteSamples, rewriteWhatsAppTemplate } from '@/lib/whatsappAiRewrite';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isBlockOrAuthError(errText: string | null | undefined): boolean {
  if (!errText) return false;
  return /401|403|429|blocked|banned|spam|rate.?limit|unauthorized|logged.?out|disconnected|not connected|session closed|invalid token/i.test(
    errText
  );
}

async function dispatchSingleWhatsappMessage(params: {
  config: { mode: string; phoneNumberId: string | null; accessTokenEncrypted: string | null };
  instanceName: string;
  cleanPhone: string;
  recipientName?: string | null;
  personalized: string;
  templateName?: string;
  languageCode?: string;
}): Promise<{ delivered: boolean; msgId: string | null; errText: string | null }> {
  const { config, instanceName, cleanPhone, recipientName, personalized, templateName, languageCode } = params;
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
  const evoRes = await EvolutionEngine.sendTextMessage(instanceName, cleanPhone, personalized);
  if (evoRes.success) {
    return { delivered: true, msgId: evoRes.messageId || null, errText: null };
  }
  const { sendDirectWhatsAppMessage } = await import('@/lib/baileysSession');
  const baileysRes = await sendDirectWhatsAppMessage(instanceName, cleanPhone, personalized).catch(() => ({
    success: false,
    error: evoRes.error,
  }));
  return {
    delivered: Boolean(baileysRes.success),
    msgId: (baileysRes as any).messageId || null,
    errText: (baileysRes as any).error || evoRes.error || null,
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

async function resolveRetailerInstance(
  listingId: string,
  existingConfig?: { phoneNumberId?: string | null; accessTokenEncrypted?: string | null } | null
): Promise<{ instanceName: string; instanceToken: string }> {
  if (existingConfig?.phoneNumberId && existingConfig.phoneNumberId.startsWith('tolee_retailer_')) {
    const parsed = parseStoredGatewaySecret(existingConfig.accessTokenEncrypted);
    const instanceName = existingConfig.phoneNumberId;
    return {
      instanceName,
      instanceToken: parsed.token || `tolee_token_${instanceName}`,
    };
  }

  // Backward-compatible adoption for an already-linked legacy 8-char suffix instance
  const legacyName = `tolee_retailer_${listingId.slice(-8)}`;
  const legacyFound = await EvolutionEngine.findInstanceByName(legacyName);
  if (legacyFound) {
    return {
      instanceName: legacyName,
      instanceToken: legacyFound.token || `tolee_token_${legacyName}`,
    };
  }

  // Guaranteed unique per-retailer instance name & token
  const instanceName = `tolee_retailer_${listingId}`;
  return {
    instanceName,
    instanceToken: `tolee_token_${instanceName}`,
  };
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

    if (!isDemo && isExternalEvolutionConfigured() && config?.mode === 'EVOLUTION_QR') {
      const { instanceName, instanceToken } = await resolveRetailerInstance(resolved.listing.id, config);
      const live = await EvolutionEngine.ensureInstanceConnected(instanceName, instanceToken).catch(() => null);
      if (live) {
        const liveStatus = live.state === 'open' ? 'CONNECTED' : 'DISCONNECTED';
        const nextPhone = live.phoneNumber || config.displayPhone || null;
        liveProfileName = live.profileName || null;
        if (
          liveStatus !== config.connectionStatus ||
          nextPhone !== config.displayPhone ||
          config.phoneNumberId !== instanceName
        ) {
          effectiveConfig = await prisma.retailerWhatsappConfig.update({
            where: { listingId: resolved.listing.id },
            data: {
              phoneNumberId: instanceName,
              displayPhone: nextPhone,
              connectionStatus: liveStatus,
              ...(liveStatus === 'CONNECTED' ? { lastVerifiedAt: new Date() } : {}),
            },
            select: {
              id: true,
              mode: true,
              phoneNumberId: true,
              wabaId: true,
              displayPhone: true,
              connectionStatus: true,
              lastVerifiedAt: true,
              accessTokenEncrypted: true,
            },
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      isDemoMode: isDemo,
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
      const existingConfig = await prisma.retailerWhatsappConfig.findUnique({
        where: { listingId: resolved.listing.id },
        select: { phoneNumberId: true, accessTokenEncrypted: true, connectionStatus: true },
      });
      const { instanceName, instanceToken } = await resolveRetailerInstance(resolved.listing.id, existingConfig);
      const skipPreCheck = action === 'CHECK_EVOLUTION_QR' && existingConfig?.connectionStatus !== 'CONNECTED';
      const connState = skipPreCheck
        ? { state: 'close' as const, instanceName, phoneNumber: null, profileName: null }
        : await EvolutionEngine.getConnectionState(instanceName, instanceToken).catch(() => ({
            state: 'close' as const,
            instanceName,
            phoneNumber: null,
            profileName: null,
          }));

      let isConnected = connState.state === 'open';
      let qrBase64: string | null = null;
      let phoneNumber: string | null = connState.phoneNumber || null;
      const profileName: string | null = (connState as any).profileName || null;
      let gateway = 'evolution-go';

      let evoError: string | undefined;
      let qrExpired = false;
      if (!isConnected) {
        if (action === 'CHECK_QR_STATUS' && isExternalEvolutionConfigured()) {
          const polled = await EvolutionEngine.fetchCurrentQr(instanceName, instanceToken);
          if (polled.success && polled.qrCodeDataUrl) {
            qrBase64 = polled.qrCodeDataUrl;
          } else {
            qrExpired = true;
          }
        } else {
          const evo = await EvolutionEngine.connectInstance(instanceName, instanceToken);
          if (evo.success && evo.qrCodeDataUrl) {
            qrBase64 = evo.qrCodeDataUrl;
          } else if (isExternalEvolutionConfigured()) {
            evoError = evo.error || 'Evolution Go did not return a QR code.';
          } else {
            // Fallback to in-process Baileys QR session ONLY when external Evolution Go server is not configured
            gateway = 'baileys-direct';
            const { getOrCreateWhatsAppSession } = await import('@/lib/baileysSession');
            let sessionState = await getOrCreateWhatsAppSession(instanceName);
            for (let attempt = 0; attempt < 8 && !sessionState.qrCodeDataUrl && sessionState.status !== 'CONNECTED'; attempt++) {
              await new Promise((r) => setTimeout(r, 500));
              sessionState = await getOrCreateWhatsAppSession(instanceName);
            }
            if (sessionState.status === 'CONNECTED') {
              isConnected = true;
              phoneNumber = sessionState.phoneNumber || phoneNumber;
            } else {
              qrBase64 = sessionState.qrCodeDataUrl || null;
            }
          }
        }
      }

      if (action === 'CHECK_QR_STATUS' && qrExpired) {
        return NextResponse.json({
          success: true,
          status: 'EXPIRED',
          qrBase64: null,
          instanceName,
        });
      }

      if (!isConnected && !qrBase64) {
        return NextResponse.json(
          {
            success: false,
            error:
              evoError ||
              'QR Gateway is currently offline (set EVOLUTION_GO_URL in environment or use Direct WhatsApp Shoot below to message customers immediately).',
          },
          { status: 503 }
        );
      }

      const encryptedInst = encryptSecret(JSON.stringify({ token: instanceToken }));
      await prisma.retailerWhatsappConfig.upsert({
        where: { listingId: resolved.listing.id },
        create: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          mode: 'EVOLUTION_QR',
          phoneNumberId: instanceName,
          accessTokenEncrypted: encryptedInst,
          displayPhone: phoneNumber,
          connectionStatus: isConnected ? 'CONNECTED' : 'DISCONNECTED',
          lastVerifiedAt: isConnected ? new Date() : null,
        },
        update: {
          mode: 'EVOLUTION_QR',
          phoneNumberId: instanceName,
          accessTokenEncrypted: encryptedInst,
          ...(phoneNumber ? { displayPhone: phoneNumber } : {}),
          connectionStatus: isConnected ? 'CONNECTED' : 'DISCONNECTED',
          ...(isConnected ? { lastVerifiedAt: new Date() } : {}),
        },
      });

      return NextResponse.json({
        success: true,
        status: isConnected ? 'CONNECTED' : 'SCAN_QR',
        qrBase64,
        phoneNumber,
        profileName,
        instanceName,
        gateway,
      });
    }

    if (action === 'DISCONNECT_QR') {
      const existingConfig = await prisma.retailerWhatsappConfig.findUnique({
        where: { listingId: resolved.listing.id },
        select: { phoneNumberId: true, accessTokenEncrypted: true },
      });
      const { instanceName, instanceToken } = await resolveRetailerInstance(resolved.listing.id, existingConfig);
      await EvolutionEngine.logoutInstance(instanceName, instanceToken);
      if (existingConfig) {
        await prisma.retailerWhatsappConfig.update({
          where: { listingId: resolved.listing.id },
          data: {
            connectionStatus: 'DISCONNECTED',
            displayPhone: null,
          },
        });
      }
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
        await prisma.$transaction([
          prisma.whatsAppShootMessage.update({
            where: { id: msgId },
            data: { status: 'SENT', sentAt: new Date() },
          }),
          prisma.whatsAppShoot.update({
            where: { id: shootId },
            data: { sentCount: { increment: 1 }, pendingCount: { decrement: 1 }, status: 'COMPLETED' },
          }),
        ]);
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

      const personalized = variantText.replace(/\{\{name\}\}/gi, msg.recipientName || 'Customer');
      const { instanceName } = await resolveRetailerInstance(resolved.listing.id, config);
      const sendRes = await dispatchSingleWhatsappMessage({
        config,
        instanceName,
        cleanPhone: msg.recipient,
        recipientName: msg.recipientName,
        personalized,
      });

      const fatalStop = !sendRes.delivered && isBlockOrAuthError(sendRes.errText);

      await prisma.$transaction([
        prisma.whatsAppShootMessage.update({
          where: { id: msg.id },
          data: {
            message: personalized,
            status: sendRes.delivered ? 'SENT' : 'FAILED',
            customVar: `${rewriteMode}|delay=${delaySec}s`,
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
          const digits = phone.replace(/\D/g, '').slice(-10);
          if (digits.length >= 10 && !recipientMap.has(digits)) {
            recipientMap.set(digits, {
              id: String(r?.id || `chat_${i}`),
              name: String(r?.name || 'Customer'),
              phone,
            });
          }
        });
      } else {
        const [dbCustomers, dbLeads] = await Promise.all([
          prisma.retailerCustomer.findMany({
            where: {
              listingId: resolved.listing.id,
              ownerUserId: userId,
              phone: { not: null },
              ...(customerIds.length > 0 ? { id: { in: realCustomerIds.length > 0 ? realCustomerIds : ['__none__'] } } : {}),
            },
            select: { id: true, name: true, phone: true },
            take: 200,
          }),
          prisma.expoEnquiry.findMany({
            where: {
              listingId: resolved.listing.id,
              ownerUserId: userId,
              mobileNumber: { not: '' },
              ...(customerIds.length > 0 ? { id: { in: leadIds.length > 0 ? leadIds : ['__none__'] } } : {}),
            },
            select: { id: true, customerName: true, mobileNumber: true },
            take: 150,
          }),
        ]);

        for (const c of dbCustomers) {
          const digits = String(c.phone || '').replace(/\D/g, '').slice(-10);
          if (digits.length >= 10 && !recipientMap.has(digits)) {
            recipientMap.set(digits, { id: c.id, name: c.name || 'Customer', phone: c.phone || '' });
          }
        }
        for (const l of dbLeads) {
          const digits = String(l.mobileNumber || '').replace(/\D/g, '').slice(-10);
          if (digits.length >= 10 && !recipientMap.has(digits)) {
            recipientMap.set(digits, { id: l.id, name: l.customerName || 'Enquiry Lead', phone: l.mobileNumber || '' });
          }
        }
        if (rawExtra) {
          rawExtra
            .split(/[\n,;]+/)
            .map((n) => n.trim())
            .filter(Boolean)
            .forEach((num, i) => {
              const digits = num.replace(/\D/g, '').slice(-10);
              if (digits.length >= 10 && !recipientMap.has(digits)) {
                recipientMap.set(digits, { id: `extra_${i}`, name: 'Customer', phone: num });
              }
            });
        }
      }

      const customers = Array.from(recipientMap.values()).slice(0, 150);

      if (customers.length === 0) {
        return NextResponse.json({ success: false, error: 'No customers or phone numbers selected.' }, { status: 400 });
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

      // Direct WhatsApp Shoot Queue (No Cloud API / OpenWA server required — generates wa.me links per customer)
      if (action === 'SEND_DIRECT_CAMPAIGN' || !config || config.connectionStatus !== 'CONNECTED') {
        const directShoot = await prisma.whatsAppShoot.create({
          data: {
            userId,
            sessionId: `retail:${resolved.listing.id}`,
            title: `[Direct Shoot] ${title}`,
            templateMessage: messageText || `[Template: ${templateName}]`,
            totalMessages: customers.length,
            sentCount: 0,
            failedCount: 0,
            pendingCount: customers.length,
            status: 'DIRECT_QUEUE',
            startedAt: new Date(),
          },
        });

        const directQueue = [];
        for (let idx = 0; idx < customers.length; idx++) {
          const cust = customers[idx];
          const rawPhone = String(cust.phone || '').replace(/[^0-9]/g, '');
          const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
          const personalized = (messageText || `Hello {{name}}, check out ${resolved.listing.brandName}!`).replace(
            /\{\{name\}\}/gi,
            cust.name || 'Customer'
          );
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

      const shoot = await prisma.whatsAppShoot.create({
        data: {
          userId,
          sessionId: `retail:${resolved.listing.id}`,
          title,
          templateMessage: messageText || `[Template: ${templateName}]`,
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
      const { instanceName } = await resolveRetailerInstance(resolved.listing.id, config);

      for (let idx = 0; idx < customers.length; idx++) {
        const cust = customers[idx];
        const rawPhone = String(cust.phone || '').replace(/[^0-9]/g, '');
        const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
        const personalized = (messageText || `Hello {{name}}, check out ${resolved.listing.brandName}!`).replace(
          /\{\{name\}\}/gi,
          cust.name || 'Customer'
        );

        const sendRes = await dispatchSingleWhatsappMessage({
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
