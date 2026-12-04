import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { EvolutionEngine } from '@/lib/evolutionApiService';

export const dynamic = 'force-dynamic';

function normalizePhone(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const title = String(body.title || 'WhatsApp Shoot').trim();
    const messageText = String(body.message || '').trim();
    const aiRewrite = Boolean(body.aiRewrite);
    const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];

    if (!messageText) {
      return NextResponse.json({ success: false, error: 'Message text is required.' }, { status: 400 });
    }

    const seen = new Set<string>();
    const validRecipients: Array<{ name: string; phone: string }> = [];
    for (const r of rawRecipients) {
      const phone = normalizePhone(String(r?.phone || ''));
      if (phone && !seen.has(phone)) {
        seen.add(phone);
        validRecipients.push({ name: String(r?.name || 'Friend').trim() || 'Friend', phone });
      }
    }

    if (validRecipients.length === 0) {
      return NextResponse.json({ success: false, error: 'At least one valid phone number is required.' }, { status: 400 });
    }

    const instanceName = `tolee_user_${userId}`;
    const instanceToken = `tolee_token_${instanceName}`;
    const live = await EvolutionEngine.getConnectionState(instanceName, instanceToken).catch(() => null);
    if (!live || live.state !== 'open' || !live.phoneNumber) {
      return NextResponse.json(
        { success: false, error: 'WhatsApp is not connected. Please scan the QR code first.' },
        { status: 400 }
      );
    }

    const shoot = await prisma.whatsAppShoot.create({
      data: {
        userId,
        title,
        templateMessage: messageText,
        totalMessages: validRecipients.length,
        pendingCount: validRecipients.length,
        status: 'RUNNING',
        startedAt: new Date(),
      },
    });

    const createdRecipients = [];
    for (let i = 0; i < validRecipients.length; i++) {
      const r = validRecipients[i];
      const msg = await prisma.whatsAppShootMessage.create({
        data: {
          shootId: shoot.id,
          messageNumber: i + 1,
          recipient: r.phone,
          recipientName: r.name,
          message: messageText,
          customVar: aiRewrite ? 'ai-rewritten|delay=0s' : 'original|delay=0s',
          status: 'PENDING',
        },
        select: { id: true, messageNumber: true, recipient: true, recipientName: true },
      });
      createdRecipients.push(msg);
    }

    return NextResponse.json({
      success: true,
      shootId: shoot.id,
      recipients: createdRecipients,
    });
  } catch (err: any) {
    console.error('[POST /api/whatsapp/shoot]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to enqueue shoot' }, { status: 500 });
  }
}
