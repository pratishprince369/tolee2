import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { EvolutionEngine, isExternalEvolutionConfigured } from '@/lib/evolutionApiService';
import { generateRewriteSamples, rewriteWhatsAppTemplate } from '@/lib/whatsappAiRewrite';

export const dynamic = 'force-dynamic';

function getUserInstanceCreds(userId: string) {
  const instanceName = `tolee_user_${userId}`;
  return {
    instanceName,
    instanceToken: `tolee_token_${instanceName}`,
  };
}

function isBlockOrAuthError(errText: string | null | undefined): boolean {
  if (!errText) return false;
  return /401|403|429|blocked|banned|spam|rate.?limit|unauthorized|logged.?out|disconnected|not connected|session closed|invalid token/i.test(
    errText
  );
}

function normalizeIndianPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function parseRecipientsInput(rawNumbers: string): Array<{ name: string; phone: string }> {
  const lines = String(rawNumbers || '')
    .split(/[\n;]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const out: Array<{ name: string; phone: string }> = [];

  for (const line of lines) {
    // Support either "Name, 9876543210" on a line or comma-separated numbers "9876543210, 9123456789"
    const parts = line.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 2 && !/^\+?\d[\d\s-]{8,}$/.test(parts[0]) && /\d{10}/.test(parts[1])) {
      const phone = normalizeIndianPhone(parts[1]);
      if (phone.length >= 10 && !seen.has(phone)) {
        seen.add(phone);
        out.push({ name: parts[0], phone });
      }
    } else {
      for (const token of parts) {
        const phone = normalizeIndianPhone(token);
        if (phone.length >= 10 && !seen.has(phone)) {
          seen.add(phone);
          out.push({ name: 'Friend', phone });
        }
      }
    }
  }
  return out.slice(0, 150);
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { instanceName, instanceToken } = getUserInstanceCreds(userId);
    const [dbSession, shoots] = await Promise.all([
      prisma.whatsAppSession.findUnique({ where: { userId } }),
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
    ]);

    let status: 'CONNECTED' | 'DISCONNECTED' = 'DISCONNECTED';
    let phoneNumber: string | null = null;
    let profileName: string | null = null;
    let connectedAt: Date | null = null;

    if (isExternalEvolutionConfigured()) {
      const live = await EvolutionEngine.getConnectionState(instanceName, instanceToken).catch(() => null);
      const isTrulyConnected = Boolean(live && live.state === 'open' && live.phoneNumber);
      status = isTrulyConnected ? 'CONNECTED' : 'DISCONNECTED';
      phoneNumber = isTrulyConnected ? live!.phoneNumber || null : null;
      profileName = isTrulyConnected ? live!.profileName || null : null;
      connectedAt = isTrulyConnected ? dbSession?.lastConnectedAt || new Date() : null;

      await prisma.whatsAppSession.upsert({
        where: { userId },
        create: {
          userId,
          openwaSessionId: instanceName,
          phoneNumber,
          status,
          lastConnectedAt: connectedAt,
          lastActivityAt: new Date(),
        },
        update: {
          status,
          phoneNumber,
          lastConnectedAt: connectedAt,
          lastActivityAt: new Date(),
        },
      });
    }

    const stats = shoots.reduce(
      (acc, s) => {
        acc.totalShoots += 1;
        acc.totalSent += s.sentCount || 0;
        acc.totalFailed += s.failedCount || 0;
        return acc;
      },
      { totalShoots: 0, totalSent: 0, totalFailed: 0 }
    );

    const lastRecipients =
      shoots[0]?.messages?.map((m) => ({
        name: m.recipientName || 'Friend',
        phone: m.recipient,
      })) || [];

    return NextResponse.json(
      {
        success: true,
        connection: {
          connected: status === 'CONNECTED',
          status,
          phoneNumber,
          profileName,
          instanceName,
          lastConnectedAt: connectedAt ? connectedAt.toISOString() : null,
          lastSyncAt: new Date().toISOString(),
        },
        stats,
        shoots,
        lastRecipients,
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/dashboard]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load WhatsApp dashboard' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const { instanceName, instanceToken } = getUserInstanceCreds(userId);

    if (action === 'CHECK_QR' || action === 'CHECK_QR_STATUS') {
      const live = await EvolutionEngine.getConnectionState(instanceName, instanceToken).catch(() => ({
        state: 'close' as const,
        instanceName,
        phoneNumber: null,
        profileName: null,
      }));

      let isConnected = live.state === 'open' && Boolean(live.phoneNumber);
      let qrBase64: string | null = null;
      let qrExpired = false;
      let evoError: string | undefined;

      if (!isConnected) {
        if (action === 'CHECK_QR_STATUS' && isExternalEvolutionConfigured()) {
          const polled = await EvolutionEngine.fetchCurrentQr(instanceName, instanceToken);
          if (polled.success && polled.qrCodeDataUrl) {
            qrBase64 = polled.qrCodeDataUrl;
          } else {
            qrExpired = true;
          }
        } else {
          const evo = await EvolutionEngine.connectInstance(instanceName);
          if (evo.success && evo.qrCodeDataUrl) {
            qrBase64 = evo.qrCodeDataUrl;
          } else {
            evoError = evo.error || 'WhatsApp QR gateway did not return a QR code.';
          }
        }
      }

      if (action === 'CHECK_QR_STATUS' && qrExpired) {
        return NextResponse.json({ success: true, status: 'EXPIRED', qrBase64: null });
      }
      if (!isConnected && !qrBase64) {
        return NextResponse.json({ success: false, error: evoError || 'Unable to generate QR code.' }, { status: 502 });
      }

      const nextStatus = isConnected ? 'CONNECTED' : 'DISCONNECTED';
      await prisma.whatsAppSession.upsert({
        where: { userId },
        create: {
          userId,
          openwaSessionId: instanceName,
          phoneNumber: isConnected ? live.phoneNumber || null : null,
          status: nextStatus,
          lastConnectedAt: isConnected ? new Date() : null,
          lastActivityAt: new Date(),
        },
        update: {
          status: nextStatus,
          phoneNumber: isConnected ? live.phoneNumber || null : null,
          lastConnectedAt: isConnected ? new Date() : null,
          lastActivityAt: new Date(),
        },
      });

      return NextResponse.json({
        success: true,
        status: nextStatus,
        qrBase64: isConnected ? null : qrBase64,
        phoneNumber: isConnected ? live.phoneNumber || null : null,
        profileName: isConnected ? live.profileName || null : null,
      });
    }

    if (action === 'DISCONNECT_QR') {
      await EvolutionEngine.logoutInstance(instanceName, instanceToken).catch(() => {});
      await prisma.whatsAppSession.upsert({
        where: { userId },
        create: {
          userId,
          openwaSessionId: instanceName,
          status: 'DISCONNECTED',
          phoneNumber: null,
          lastConnectedAt: null,
        },
        update: {
          status: 'DISCONNECTED',
          phoneNumber: null,
          lastConnectedAt: null,
          lastActivityAt: new Date(),
        },
      });
      return NextResponse.json({
        success: true,
        connected: false,
        status: 'DISCONNECTED',
        phoneNumber: null,
        connectedAt: null,
      });
    }

    if (action === 'PREVIEW_REWRITES') {
      const message = String(body.message || '').trim();
      if (!message) {
        return NextResponse.json({ success: false, error: 'Enter a message first.' }, { status: 400 });
      }
      const preview = await generateRewriteSamples({
        template: message,
        shopName: (session?.user as any)?.name || 'Tolee',
        sampleName: 'Aarav',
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

    if (action === 'SEND_QUICK_MESSAGE') {
      const phone = normalizeIndianPhone(String(body.phone || ''));
      const message = String(body.message || '').trim();
      if (phone.length < 10 || !message) {
        return NextResponse.json({ success: false, error: 'Valid phone number and message are required.' }, { status: 400 });
      }
      const sendRes = await EvolutionEngine.sendTextMessage(instanceName, phone, message);
      if (!sendRes.success) {
        return NextResponse.json({ success: false, error: sendRes.error || 'Failed to send message.' }, { status: 502 });
      }
      return NextResponse.json({ success: true, messageId: sendRes.messageId || null });
    }

    if (action === 'INIT_CAMPAIGN') {
      const title = String(body.title || 'WhatsApp Shoot').trim();
      const messageText = String(body.message || '').trim();
      const recipients = parseRecipientsInput(String(body.numbers || ''));
      if (!messageText) {
        return NextResponse.json({ success: false, error: 'Message text is required.' }, { status: 400 });
      }
      if (recipients.length === 0) {
        return NextResponse.json({ success: false, error: 'Enter at least one valid 10-digit phone number.' }, { status: 400 });
      }

      const shoot = await prisma.whatsAppShoot.create({
        data: {
          userId,
          title,
          templateMessage: messageText,
          totalMessages: recipients.length,
          pendingCount: recipients.length,
          status: 'RUNNING',
          startedAt: new Date(),
        },
      });

      const createdRecipients = [];
      for (let i = 0; i < recipients.length; i++) {
        const r = recipients[i];
        const msg = await prisma.whatsAppShootMessage.create({
          data: {
            shootId: shoot.id,
            messageNumber: i + 1,
            recipient: r.phone,
            recipientName: r.name,
            message: messageText,
            status: 'PENDING',
          },
          select: { id: true, messageNumber: true, recipient: true, recipientName: true },
        });
        createdRecipients.push(msg);
      }

      return NextResponse.json({ success: true, shootId: shoot.id, recipients: createdRecipients });
    }

    if (action === 'SEND_CAMPAIGN_STEP') {
      const shootId = String(body.shootId || '').trim();
      const messageId = String(body.messageId || '').trim();
      const aiRewrite = body.aiRewrite !== false;
      const usedVariants = Array.isArray(body.usedVariants) ? body.usedVariants.map(String) : [];
      const delaySec = Number(body.delaySec || 0);
      const variationSeed = Number(body.variationSeed || 0);

      const [shoot, msg] = await Promise.all([
        prisma.whatsAppShoot.findFirst({ where: { id: shootId, userId } }),
        prisma.whatsAppShootMessage.findFirst({ where: { id: messageId, shootId } }),
      ]);
      if (!shoot || !msg) {
        return NextResponse.json({ success: false, error: 'Campaign message not found.' }, { status: 404 });
      }
      if (shoot.status === 'CANCELLED') {
        return NextResponse.json({ success: true, cancelled: true, delivered: false });
      }

      let variantText = shoot.templateMessage;
      let rewriteMode: 'ai-rewritten' | 'fallback' | 'original' = 'original';
      if (aiRewrite) {
        const rewritten = await rewriteWhatsAppTemplate({
          template: shoot.templateMessage,
          shopName: (session?.user as any)?.name || 'Tolee',
          avoidVariants: usedVariants,
          variationSeed,
        });
        variantText = rewritten.text;
        rewriteMode = rewritten.mode;
      }

      const personalized = variantText.replace(/\{\{name\}\}/gi, msg.recipientName || 'Friend');
      const sendRes = await EvolutionEngine.sendTextMessage(instanceName, msg.recipient, personalized);
      const fatalStop = !sendRes.success && isBlockOrAuthError(sendRes.error);

      await prisma.$transaction([
        prisma.whatsAppShootMessage.update({
          where: { id: msg.id },
          data: {
            message: personalized,
            status: sendRes.success ? 'SENT' : 'FAILED',
            customVar: `${rewriteMode}|delay=${delaySec}s`,
            openwaMessageId: sendRes.messageId || null,
            errorMessage: sendRes.error || null,
            sentAt: sendRes.success ? new Date() : null,
          },
        }),
        prisma.whatsAppShoot.update({
          where: { id: shoot.id },
          data: {
            sentCount: { increment: sendRes.success ? 1 : 0 },
            failedCount: { increment: sendRes.success ? 0 : 1 },
            pendingCount: { decrement: 1 },
          },
        }),
      ]);

      return NextResponse.json({
        success: true,
        delivered: sendRes.success,
        variantText,
        rewriteMode,
        error: sendRes.error || null,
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
          status:
            shoot.status === 'CANCELLED'
              ? 'CANCELLED'
              : stoppedReason
                ? 'FAILED'
                : shoot.sentCount > 0
                  ? 'COMPLETED'
                  : 'FAILED',
          completedAt: shoot.completedAt || new Date(),
        },
      });
      return NextResponse.json({ success: true, shoot: finalShoot });
    }

    if (action === 'CANCEL_CAMPAIGN') {
      const shootId = String(body.shootId || '').trim();
      const shoot = await prisma.whatsAppShoot.findFirst({ where: { id: shootId, userId } });
      if (!shoot) {
        return NextResponse.json({ success: false, error: 'Campaign not found.' }, { status: 404 });
      }
      if (shoot.status === 'CANCELLED' || shoot.status === 'COMPLETED' || shoot.status === 'FAILED') {
        return NextResponse.json({ success: true, alreadyStopped: true, shoot });
      }
      await prisma.whatsAppShootMessage.updateMany({
        where: { shootId: shoot.id, status: 'PENDING' },
        data: { status: 'CANCELLED', errorMessage: 'Stopped by user' },
      });
      const cancelledShoot = await prisma.whatsAppShoot.update({
        where: { id: shoot.id },
        data: {
          pendingCount: 0,
          status: 'CANCELLED',
          completedAt: new Date(),
        },
      });
      return NextResponse.json({ success: true, shoot: cancelledShoot });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/whatsapp/dashboard]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'WhatsApp action failed' }, { status: 500 });
  }
}
