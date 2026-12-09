import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  disconnectWhatsApp,
  getWhatsAppStatus,
  isWhatsAppGatewayConfigured,
  pollWhatsAppQrStatus,
  requestWhatsAppQr,
  sendWhatsAppMessage,
} from '@/lib/whatsappConnection';
import { generateRewriteSamples, rewriteWhatsAppTemplate } from '@/lib/whatsappAiRewrite';
import { translate } from '@/lib/i18n';
import { getUserPreferredLanguage } from '@/lib/i18n/server';
import {
  GREETING_GAP_MAX_SEC,
  GREETING_GAP_MIN_SEC,
  buildAntiBlockStats,
  pickWarmupGreeting,
} from '@/lib/whatsappAntiBlock';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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

const MAX_BROADCAST_RECIPIENTS = 256;
const BROADCAST_LIMIT_ERROR =
  'WhatsApp broadcast me max 256 log hote hain. Zyada logo ko bhejne ke liye Bulk Shoot use karo ya broadcast ko 2 hisso me baanto.';

function normalizeStrictIndian10(raw: string): string | null {
  let digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}

function parseBroadcastRecipients(
  rawNumbers: string,
  extraRecipients?: Array<{ name?: string | null; phone?: string | null }>
): { recipients: Array<{ name: string; phone: string }>; error?: string } {
  const seen = new Set<string>();
  const out: Array<{ name: string; phone: string }> = [];

  const addOne = (nameRaw: string, phoneRaw: string): string | null => {
    const normalized = normalizeStrictIndian10(phoneRaw);
    if (!normalized) {
      return `Invalid mobile number "${phoneRaw.trim()}". Enter a 10-digit Indian number starting with 6-9 (+91/91/0 prefix allowed).`;
    }
    if (!seen.has(normalized)) {
      if (out.length >= MAX_BROADCAST_RECIPIENTS) {
        return BROADCAST_LIMIT_ERROR;
      }
      seen.add(normalized);
      out.push({ name: nameRaw.trim() || 'Friend', phone: normalized });
    }
    return null;
  };

  const lines = String(rawNumbers || '')
    .split(/[\n;]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const parts = line.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 2 && !/^\+?\d[\d\s-]{6,}$/.test(parts[0])) {
      const err = addOne(parts[0], parts[1]);
      if (err) return { recipients: [], error: err };
    } else {
      for (const token of parts) {
        const err = addOne('Friend', token);
        if (err) return { recipients: [], error: err };
      }
    }
  }

  if (Array.isArray(extraRecipients)) {
    for (const item of extraRecipients) {
      if (!item?.phone) continue;
      const err = addOne(String(item.name || 'Friend'), String(item.phone));
      if (err) return { recipients: [], error: err };
    }
  }

  return { recipients: out };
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
    const lang = await getUserPreferredLanguage(userId);

    const { instanceName, instanceToken } = getUserInstanceCreds(userId);
    const [dbSession, shoots, broadcasts] = await Promise.all([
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
      prisma.whatsAppBroadcast.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        include: {
          recipients: {
            orderBy: { createdAt: 'asc' },
            select: { id: true, name: true, phone: true },
          },
          shoots: {
            orderBy: { createdAt: 'desc' },
            take: 15,
            select: {
              id: true,
              title: true,
              templateMessage: true,
              totalMessages: true,
              sentCount: true,
              failedCount: true,
              status: true,
              createdAt: true,
              completedAt: true,
            },
          },
        },
      }),
    ]);

    let status: 'CONNECTED' | 'DISCONNECTED' = 'DISCONNECTED';
    let phoneNumber: string | null = null;
    let profileName: string | null = null;
    let connectedAt: Date | null = null;

    if (isWhatsAppGatewayConfigured()) {
      const live = await getWhatsAppStatus({ kind: 'user', userId }, { syncDb: true }).catch(() => null);
      const isTrulyConnected = Boolean(live && live.connected && live.phoneNumber);
      status = isTrulyConnected ? 'CONNECTED' : 'DISCONNECTED';
      phoneNumber = isTrulyConnected ? live!.phoneNumber || null : null;
      profileName = isTrulyConnected ? live!.profileName || null : null;
      connectedAt = isTrulyConnected ? dbSession?.lastConnectedAt || new Date() : null;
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
      pairedAt: dbSession?.createdAt,
      sentToday,
      sentLastHour,
    });

    return NextResponse.json(
      {
        success: true,
        antiBlockStats,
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
        broadcasts,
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
    const lang = await getUserPreferredLanguage(userId);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const { instanceName, instanceToken } = getUserInstanceCreds(userId);

    if (action === 'CHECK_QR' || action === 'CHECK_QR_STATUS') {
      const owner = { kind: 'user' as const, userId };
      const qrResult =
        action === 'CHECK_QR_STATUS'
          ? await pollWhatsAppQrStatus(owner)
          : await requestWhatsAppQr(owner);

      if (!qrResult.success) {
        return NextResponse.json(
          { success: false, error: qrResult.error || 'Unable to generate QR code.' },
          { status: 502 }
        );
      }

      return NextResponse.json({
        success: true,
        status: qrResult.connected ? 'CONNECTED' : qrResult.status,
        qrBase64: qrResult.qrDataUrl,
        phoneNumber: qrResult.phoneNumber,
        profileName: qrResult.profileName,
      });
    }

    if (action === 'DISCONNECT_QR') {
      await disconnectWhatsApp({ kind: 'user', userId });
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
      const sendRes = await sendWhatsAppMessage({
        owner: { kind: 'user', userId },
        toPhone: phone,
        text: message,
      });
      if (!sendRes.success || !sendRes.messageId) {
        return NextResponse.json({ success: false, error: sendRes.error || 'Failed to send message.' }, { status: 502 });
      }
      return NextResponse.json({ success: true, messageId: sendRes.messageId });
    }

    if (action === 'CREATE_BROADCAST') {
      const name = String(body.name || '').trim();
      const description = body.description ? String(body.description).trim() : null;
      if (name.length < 2) {
        return NextResponse.json({ success: false, error: 'Broadcast name must be at least 2 characters.' }, { status: 400 });
      }
      const existing = await prisma.whatsAppBroadcast.findFirst({
        where: { userId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json({ success: false, error: 'A broadcast with this name already exists.' }, { status: 400 });
      }

      const parsed = parseBroadcastRecipients(String(body.numbers || ''), body.recipients);
      if (parsed.error) {
        return NextResponse.json(
          { success: false, error: parsed.error === BROADCAST_LIMIT_ERROR ? translate(lang, 'broadcast.limitError') : parsed.error },
          { status: 400 }
        );
      }
      if (parsed.recipients.length === 0) {
        return NextResponse.json({ success: false, error: 'Add at least 1 valid 10-digit Indian mobile number.' }, { status: 400 });
      }

      const broadcast = await prisma.whatsAppBroadcast.create({
        data: {
          userId,
          name,
          description,
          recipients: {
            create: parsed.recipients.map((r) => ({ name: r.name, phone: r.phone })),
          },
        },
        include: {
          recipients: { orderBy: { createdAt: 'asc' }, select: { id: true, name: true, phone: true } },
        },
      });
      return NextResponse.json({ success: true, broadcast });
    }

    if (action === 'UPDATE_BROADCAST') {
      const broadcastId = String(body.broadcastId || '').trim();
      const name = String(body.name || '').trim();
      const description = body.description ? String(body.description).trim() : null;
      const broadcast = await prisma.whatsAppBroadcast.findFirst({ where: { id: broadcastId, userId } });
      if (!broadcast) {
        return NextResponse.json({ success: false, error: 'Broadcast not found.' }, { status: 404 });
      }
      if (name.length < 2) {
        return NextResponse.json({ success: false, error: 'Broadcast name must be at least 2 characters.' }, { status: 400 });
      }
      const duplicate = await prisma.whatsAppBroadcast.findFirst({
        where: { userId, name: { equals: name, mode: 'insensitive' }, NOT: { id: broadcast.id } },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json({ success: false, error: 'Another broadcast already has this name.' }, { status: 400 });
      }

      const parsed = parseBroadcastRecipients(String(body.numbers || ''), body.recipients);
      if (parsed.error) {
        return NextResponse.json(
          { success: false, error: parsed.error === BROADCAST_LIMIT_ERROR ? translate(lang, 'broadcast.limitError') : parsed.error },
          { status: 400 }
        );
      }
      if (parsed.recipients.length === 0) {
        return NextResponse.json({ success: false, error: 'Broadcast must have at least 1 valid recipient.' }, { status: 400 });
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.whatsAppBroadcastRecipient.deleteMany({ where: { broadcastId: broadcast.id } });
        return tx.whatsAppBroadcast.update({
          where: { id: broadcast.id },
          data: {
            name,
            description,
            recipients: {
              create: parsed.recipients.map((r) => ({ name: r.name, phone: r.phone })),
            },
          },
          include: {
            recipients: { orderBy: { createdAt: 'asc' }, select: { id: true, name: true, phone: true } },
          },
        });
      });
      return NextResponse.json({ success: true, broadcast: updated });
    }

    if (action === 'DELETE_BROADCAST') {
      const broadcastId = String(body.broadcastId || '').trim();
      const broadcast = await prisma.whatsAppBroadcast.findFirst({ where: { id: broadcastId, userId } });
      if (!broadcast) {
        return NextResponse.json({ success: false, error: 'Broadcast not found.' }, { status: 404 });
      }
      await prisma.whatsAppBroadcast.delete({ where: { id: broadcast.id } });
      return NextResponse.json({ success: true });
    }

    if (action === 'INIT_CAMPAIGN') {
      const broadcastId = body.broadcastId ? String(body.broadcastId).trim() : null;
      const messageText = String(body.message || '').trim();
      if (!messageText) {
        return NextResponse.json({ success: false, error: 'Message text is required.' }, { status: 400 });
      }

      let title = String(body.title || 'WhatsApp Shoot').trim();
      let recipients: Array<{ name: string; phone: string }> = [];

      if (broadcastId) {
        if (isWhatsAppGatewayConfigured()) {
          const live = await getWhatsAppStatus({ kind: 'user', userId }, { syncDb: true }).catch(() => null);
          if (!live || !live.connected || !live.phoneNumber) {
            return NextResponse.json(
              { success: false, error: live?.error || translate(lang, 'common.connectWhatsappFirst') },
              { status: 400 }
            );
          }
        }
        const broadcast = await prisma.whatsAppBroadcast.findFirst({
          where: { id: broadcastId, userId },
          include: { recipients: { orderBy: { createdAt: 'asc' } } },
        });
        if (!broadcast) {
          return NextResponse.json({ success: false, error: 'Broadcast not found.' }, { status: 404 });
        }
        if (broadcast.recipients.length === 0) {
          return NextResponse.json({ success: false, error: 'This broadcast has no recipients.' }, { status: 400 });
        }
        title = `Broadcast: ${broadcast.name}`;
        recipients = broadcast.recipients.slice(0, MAX_BROADCAST_RECIPIENTS).map((r) => ({
          name: r.name || 'Friend',
          phone: r.phone.replace(/^\+/, ''),
        }));
      } else {
        recipients = parseRecipientsInput(String(body.numbers || ''));
        if (recipients.length === 0) {
          return NextResponse.json({ success: false, error: 'Enter at least one valid 10-digit phone number.' }, { status: 400 });
        }
      }

      const shoot = await prisma.whatsAppShoot.create({
        data: {
          userId,
          broadcastId: broadcastId || null,
          title,
          templateMessage: messageText,
          totalMessages: recipients.length,
          pendingCount: recipients.length,
          status: 'RUNNING',
          startedAt: new Date(),
        },
      });

      if (broadcastId) {
        await prisma.whatsAppBroadcast.update({
          where: { id: broadcastId },
          data: { lastSentAt: new Date() },
        });
      }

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

      const warmUpGreeting = body.warmUpGreeting !== false;
      const greetingTemplates = Array.isArray(body.greetingTemplates) ? body.greetingTemplates.map(String) : [];
      const usedGreetings = Array.isArray(body.usedGreetings) ? body.usedGreetings.map(String) : [];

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

      let greetingStatus: 'yes' | 'no' | 'skipped' = 'skipped';
      let greetingVariant: string | null = null;
      if (warmUpGreeting) {
        const baseGreeting = pickWarmupGreeting({
          templates: greetingTemplates,
          recipientName: msg.recipientName,
          seed: variationSeed,
        });
        const rewrittenGreeting = await rewriteWhatsAppTemplate({
          template: baseGreeting,
          shopName: (session?.user as any)?.name || 'Tolee',
          avoidVariants: usedGreetings,
          variationSeed,
        }).catch(() => ({ text: baseGreeting }));
        greetingVariant = rewrittenGreeting.text;
        const greetRes = await sendWhatsAppMessage({
          owner: { kind: 'user', userId },
          toPhone: msg.recipient,
          text: rewrittenGreeting.text,
        });
        greetingStatus = greetRes.success && greetRes.messageId ? 'yes' : 'no';
        if (!greetRes.success && isBlockOrAuthError(greetRes.error)) {
          return NextResponse.json({
            success: true,
            delivered: false,
            greetingSent: false,
            greetingVariant,
            messageId: msg.id,
            recipient: msg.recipient,
            recipientName: msg.recipientName,
            error: greetRes.error,
            fatalStop: true,
          });
        }
        const greetWaitMs =
          (GREETING_GAP_MIN_SEC + Math.floor(Math.random() * (GREETING_GAP_MAX_SEC - GREETING_GAP_MIN_SEC + 1))) * 1000;
        await new Promise((r) => setTimeout(r, greetWaitMs));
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
      const sendRes = await sendWhatsAppMessage({
        owner: { kind: 'user', userId },
        toPhone: msg.recipient,
        text: personalized,
      });
      const fatalStop = !sendRes.success && isBlockOrAuthError(sendRes.error);

      const isDelivered = Boolean(sendRes.success && sendRes.messageId);
      const failureReason = isDelivered
        ? null
        : sendRes.error ||
          (shoot.broadcastId
            ? translate(lang, 'broadcast.deliveryFailedNotSaved')
            : 'Failed to send message.');

      await prisma.$transaction([
        prisma.whatsAppShootMessage.update({
          where: { id: msg.id },
          data: {
            message: personalized,
            status: isDelivered ? 'SENT' : 'FAILED',
            customVar: `greeting=${greetingStatus}|main=${isDelivered ? 'yes' : 'no'}|gap=${delaySec}s|${rewriteMode}`,
            openwaMessageId: sendRes.messageId || null,
            errorMessage: failureReason,
            sentAt: isDelivered ? new Date() : null,
          },
        }),
        prisma.whatsAppShoot.update({
          where: { id: shoot.id },
          data: {
            sentCount: { increment: isDelivered ? 1 : 0 },
            failedCount: { increment: isDelivered ? 0 : 1 },
            pendingCount: { decrement: 1 },
          },
        }),
      ]);

      return NextResponse.json({
        success: true,
        delivered: isDelivered,
        variantText,
        rewriteMode,
        error: failureReason,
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
      await import('@/lib/shootMediaCleanup').then((m) => m.cleanupShootAttachment(shoot.id)).catch(() => {});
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
      await import('@/lib/shootMediaCleanup').then((m) => m.cleanupShootAttachment(shoot.id)).catch(() => {});
      return NextResponse.json({ success: true, shoot: cancelledShoot });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/whatsapp/dashboard]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'WhatsApp action failed' }, { status: 500 });
  }
}
