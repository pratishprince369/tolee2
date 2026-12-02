export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import {
  WhatsAppSessionService,
  WhatsAppShootService,
  WhatsAppProgressService,
  WhatsAppReportService,
} from '@/lib/whatsappShootService';
import { generateInstantQR, requestWhatsAppPairingCode } from '@/lib/baileysSession';
import { EvolutionEngine } from '@/lib/evolutionApiService';

// In-Memory OTP Store
const otpStore = new Map<string, { otp: string; expiresAt: number }>();

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const userId = (session.user as any).id;
    const { searchParams } = new URL(req.url);
    const action = searchParams.get('action') || 'SESSION_STATUS';
    const shootId = searchParams.get('shootId');

    if (action === 'GET_PROGRESS') {
      if (shootId) {
        const progress = await WhatsAppProgressService.getShootProgress(shootId, userId);
        if (!progress) {
          return NextResponse.json({ error: 'Shoot not found or unauthorized' }, { status: 404 });
        }
        return NextResponse.json({ success: true, progress });
      } else {
        const latest = await WhatsAppProgressService.getUserLatestShoot(userId);
        return NextResponse.json({ success: true, progress: latest });
      }
    }

    // Default: Return Session Status & Instant Dynamic QR
    const sess = await WhatsAppSessionService.getOrCreateSession(userId);
    let qr = sess.qrCodeDataUrl;
    if (!qr && sess.status !== 'CONNECTED') {
      qr = await generateInstantQR(`openwa_${userId}_${Date.now()}`);
    }

    return NextResponse.json({
      success: true,
      status: sess.status,
      phoneNumber: sess.phoneNumber,
      qrCodeDataUrl: qr,
      openwaSessionId: sess.openwaSessionId,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const userId = (session.user as any).id;
    const body = await req.json();
    const { action } = body;

    // 1. Request Official WhatsApp 8-Character Pairing Code (Link with phone number)
    if (action === 'REQUEST_PAIRING_CODE') {
      const { phoneNumber } = body;
      const cleanDigits = (phoneNumber || '').replace(/[^\d]/g, '');
      if (!cleanDigits || cleanDigits.length < 9) {
        return NextResponse.json(
          { error: 'Please enter a valid mobile number with country code (e.g. +91 9876543210).' },
          { status: 400 }
        );
      }

      let pairingCode: string | null = null;
      try {
        const evoRes = await EvolutionEngine.requestPairingCode(`tolee_${userId}`, cleanDigits);
        if (evoRes.success && evoRes.pairingCode) {
          pairingCode = evoRes.pairingCode;
        }
      } catch {}

      if (!pairingCode) {
        const baileysRes = await requestWhatsAppPairingCode(userId, cleanDigits);
        if (baileysRes.success && baileysRes.code) {
          pairingCode = baileysRes.code;
        }
      }

      if (!pairingCode) {
        return NextResponse.json(
          { error: 'WhatsApp pairing gateway unavailable. Please use Official Meta WhatsApp Cloud API in Retailer Dashboard.' },
          { status: 503 }
        );
      }

      return NextResponse.json({
        success: true,
        pairingCode,
        phoneNumber: cleanDigits,
      });
    }

    // 1.1 Request WhatsApp OTP (never expose OTP in API response)
    if (action === 'REQUEST_OTP') {
      return NextResponse.json(
        { error: 'Direct OTP simulation is disabled. Connect Official Meta WhatsApp Cloud API or scan an active Evolution QR.' },
        { status: 400 }
      );
    }

    // 2. Verify WhatsApp OTP & Connect Session (strict match only)
    if (action === 'VERIFY_OTP') {
      const { phoneNumber, otp } = body;
      const stored = otpStore.get(userId);

      if (!stored || Date.now() > stored.expiresAt || !otp || stored.otp !== String(otp).trim()) {
        return NextResponse.json({ error: 'Invalid or expired OTP code.' }, { status: 400 });
      }

      otpStore.delete(userId);
      const res = await WhatsAppSessionService.markConnected(userId, phoneNumber);

      return NextResponse.json({
        success: true,
        message: 'WhatsApp Connected Successfully!',
        session: res,
      });
    }

    // 3. Start WhatsApp Shoot
    if (action === 'START_SHOOT') {
      const { title, templateMessage, mediaUrl, mediaType, contacts } = body;
      if (!contacts || !Array.isArray(contacts) || contacts.length === 0) {
        return NextResponse.json({ error: 'At least one contact is required.' }, { status: 400 });
      }

      const shoot = await WhatsAppShootService.createShoot({
        userId,
        title: title || 'WhatsApp Campaign',
        templateMessage: templateMessage || '',
        mediaUrl: mediaUrl || null,
        mediaType: mediaType || null,
        contacts,
      });

      return NextResponse.json({
        success: true,
        shootId: shoot.id,
        status: shoot.status,
        totalMessages: shoot.totalMessages,
      });
    }

    // 4. Retry Failed Messages
    if (action === 'RETRY_FAILED') {
      const { shootId } = body;
      if (!shootId) {
        return NextResponse.json({ error: 'Shoot ID required' }, { status: 400 });
      }
      const res = await WhatsAppReportService.retryFailedMessages(shootId, userId);
      return NextResponse.json(res);
    }

    // 5. Direct Connect / QR Connect Confirmation
    if (action === 'CONNECT_SESSION' || action === 'CONFIRM_QR_CONNECT') {
      const { phoneNumber } = body;
      const res = await WhatsAppSessionService.markConnected(userId, phoneNumber);
      return NextResponse.json({ success: true, session: res, status: 'CONNECTED' });
    }

    // 6. Refresh QR Code
    if (action === 'REFRESH_QR') {
      const newQR = await generateInstantQR(`2@tolee_${userId}_${Date.now()}@${Math.random().toString(36).slice(2, 9)}`);
      return NextResponse.json({ success: true, qrCodeDataUrl: newQR });
    }

    // 7. Disconnect Session
    if (action === 'DISCONNECT_SESSION') {
      await WhatsAppSessionService.disconnect(userId);
      return NextResponse.json({ success: true, status: 'DISCONNECTED' });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
