import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { pollWhatsAppQrStatus, requestWhatsAppQr } from '@/lib/whatsappConnection';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const isPoll = searchParams.get('poll') === '1';
    const res = isPoll
      ? await pollWhatsAppQrStatus({ kind: 'user', userId })
      : await requestWhatsAppQr({ kind: 'user', userId });

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || 'Unable to generate WhatsApp QR code.' },
        { status: 502, headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
      );
    }

    return NextResponse.json(
      {
        success: true,
        status: res.status,
        connected: res.connected,
        phoneNumber: res.phoneNumber,
        profileName: res.profileName,
        qrImage: res.qrDataUrl,
        expiresInSeconds: res.qrDataUrl ? 45 : 0,
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/whatsapp/qr]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load QR' }, { status: 500 });
  }
}
