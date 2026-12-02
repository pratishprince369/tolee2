import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decryptSecret, encryptSecret, resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { EvolutionEngine } from '@/lib/evolutionApiService';
import { sendWhatomateCloudMessage } from '@/lib/whatomateService';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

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

    const [config, shoots, optedInCustomers] = await Promise.all([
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
      }),
      prisma.retailerCustomer.findMany({
        where: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          whatsappOptIn: true,
          phone: { not: null },
        },
        select: { id: true, name: true, phone: true, source: true },
        take: 500,
      }),
    ]);

    return NextResponse.json({
      success: true,
      isDemoMode: Boolean(resolved.listing.isDemo || actor.isDemoActor),
      config: config
        ? {
            id: config.id,
            mode: config.mode,
            phoneNumberId: config.phoneNumberId,
            wabaId: config.wabaId,
            displayPhone: config.displayPhone,
            connectionStatus: config.connectionStatus,
            lastVerifiedAt: config.lastVerifiedAt,
            hasAccessToken: Boolean(config.accessTokenEncrypted),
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

    if (isDemo && (action === 'SAVE_CLOUD_CONFIG' || action === 'CHECK_EVOLUTION_QR')) {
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
      if (!phoneNumberId || !wabaId || !accessToken) {
        return NextResponse.json({ success: false, error: 'Phone Number ID, WABA ID, and Access Token are required.' }, { status: 400 });
      }

      // Live verification against Meta Graph API v20.0 (never fake verification)
      let displayPhone: string | null = null;
      try {
        const verifyRes = await fetch(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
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
              error: verifyData?.error?.message || 'Meta Cloud API rejected these credentials. Please check Token and Phone Number ID.',
            },
            { status: 400 }
          );
        }
        displayPhone = verifyData.display_phone_number || verifyData.verified_name || null;
      } catch (err: any) {
        return NextResponse.json({ success: false, error: err?.message || 'Unable to reach Meta Graph API.' }, { status: 502 });
      }

      const saved = await prisma.retailerWhatsappConfig.upsert({
        where: { listingId: resolved.listing.id },
        create: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          mode: 'CLOUD_API',
          phoneNumberId,
          wabaId,
          accessTokenEncrypted: encryptSecret(accessToken),
          displayPhone,
          connectionStatus: 'CONNECTED',
          lastVerifiedAt: new Date(),
        },
        update: {
          mode: 'CLOUD_API',
          phoneNumberId,
          wabaId,
          accessTokenEncrypted: encryptSecret(accessToken),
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

    if (action === 'CHECK_EVOLUTION_QR') {
      const instanceName = `tolee_retailer_${resolved.listing.id.slice(-8)}`;
      const evo = await EvolutionEngine.connectInstance(instanceName);
      if (!evo.success) {
        return NextResponse.json(
          {
            success: false,
            error:
              evo.error ||
              'Evolution QR gateway is currently unreachable. For reliable production messaging, configure Official Meta WhatsApp Cloud API.',
          },
          { status: 503 }
        );
      }

      await prisma.retailerWhatsappConfig.upsert({
        where: { listingId: resolved.listing.id },
        create: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          mode: 'EVOLUTION_QR',
          connectionStatus: evo.status === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED',
          lastVerifiedAt: evo.status === 'CONNECTED' ? new Date() : null,
        },
        update: {
          mode: 'EVOLUTION_QR',
          connectionStatus: evo.status === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED',
          ...(evo.status === 'CONNECTED' ? { lastVerifiedAt: new Date() } : {}),
        },
      });

      return NextResponse.json({
        success: true,
        status: evo.status,
        qrBase64: evo.qrBase64 || null,
      });
    }

    if (action === 'SEND_CAMPAIGN' || action === 'SEND_TEMPLATE_CAMPAIGN' || action === 'SIMULATE_DEMO_CAMPAIGN') {
      const title = String(body.title || 'WhatsApp Offer').trim();
      const messageText = String(body.message || '').trim();
      const templateName = body.templateName ? String(body.templateName).trim() : '';
      const customerIds = Array.isArray(body.customerIds) ? body.customerIds.map(String) : [];

      if (!messageText && !templateName) {
        return NextResponse.json({ success: false, error: 'Message or approved template name is required.' }, { status: 400 });
      }

      const customers = await prisma.retailerCustomer.findMany({
        where: {
          listingId: resolved.listing.id,
          ownerUserId: userId,
          whatsappOptIn: true,
          phone: { not: null },
          ...(customerIds.length > 0 ? { id: { in: customerIds } } : {}),
        },
        select: { id: true, name: true, phone: true },
        take: 100,
      });

      if (customers.length === 0) {
        return NextResponse.json({ success: false, error: 'No opted-in customers with phone numbers selected.' }, { status: 400 });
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
      if (!config || config.connectionStatus !== 'CONNECTED') {
        return NextResponse.json(
          { success: false, error: 'Connect and verify your WhatsApp gateway first before sending campaigns.' },
          { status: 400 }
        );
      }

      if (resolved.usage.whatsappMessagesThisMonth + customers.length > resolved.entitlements.monthlyWhatsappLimit) {
        return NextResponse.json(
          { success: false, error: `Monthly WhatsApp quota (${resolved.entitlements.monthlyWhatsappLimit}) exceeded.` },
          { status: 429 }
        );
      }

      const shoot = await prisma.whatsAppShoot.create({
        data: {
          userId,
          title,
          templateMessage: messageText || `[Template: ${templateName}]`,
          totalMessages: customers.length,
          pendingCount: customers.length,
          status: 'RUNNING',
          startedAt: new Date(),
        },
      });

      let sentCount = 0;
      let failedCount = 0;
      const accessToken = config.mode === 'CLOUD_API' ? decryptSecret(config.accessTokenEncrypted) : '';
      const instanceName = `tolee_retailer_${resolved.listing.id.slice(-8)}`;

      for (let idx = 0; idx < customers.length; idx++) {
        const cust = customers[idx];
        const rawPhone = String(cust.phone || '').replace(/[^0-9]/g, '');
        const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
        const personalized = (messageText || `Hello {{name}}, check out ${resolved.listing.brandName}!`).replace(
          /\{\{name\}\}/gi,
          cust.name || 'Customer'
        );

        let delivered = false;
        let msgId: string | null = null;
        let errText: string | null = null;

        if (!cleanPhone || cleanPhone.length < 10) {
          errText = 'Invalid phone number';
        } else if (config.mode === 'CLOUD_API') {
          if (!config.phoneNumberId || !accessToken) {
            errText = 'Missing Cloud API credentials';
          } else {
            const res = await sendWhatomateCloudMessage(
              { phoneNumberId: config.phoneNumberId, accessToken },
              {
                to: cleanPhone,
                type: templateName ? 'template' : 'text',
                templateName: templateName || undefined,
                text: personalized,
              }
            );
            delivered = res.success;
            msgId = res.messageId || null;
            errText = res.error || null;
          }
        } else {
          const evoRes = await EvolutionEngine.sendMessage(instanceName, cleanPhone, personalized);
          delivered = evoRes.success;
          msgId = evoRes.messageId || null;
          errText = evoRes.error || null;
        }

        if (delivered) sentCount++;
        else failedCount++;

        await prisma.whatsAppShootMessage.create({
          data: {
            shootId: shoot.id,
            messageNumber: idx + 1,
            recipient: cleanPhone || cust.phone || '',
            recipientName: cust.name,
            message: personalized,
            status: delivered ? 'SENT' : 'FAILED',
            openwaMessageId: msgId,
            errorMessage: errText,
            sentAt: delivered ? new Date() : null,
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
