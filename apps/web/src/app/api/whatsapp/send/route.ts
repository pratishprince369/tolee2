import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { sendSingleWhatsAppMessage } from '@/lib/whatsappInboxService';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const recipientPhone = String(body.phone || body.recipient || '').trim();
    const messageText = String(body.message || '').trim();
    const recipientName = body.name ? String(body.name).trim() : undefined;

    if (!recipientPhone || !messageText) {
      return NextResponse.json({ success: false, error: 'Phone number and message are required.' }, { status: 400 });
    }

    const res = await sendSingleWhatsAppMessage({
      userId,
      recipientPhone,
      messageText,
      recipientName,
    });

    if (!res.success) {
      return NextResponse.json({ success: false, ...res }, { status: 400 });
    }

    return NextResponse.json(res);
  } catch (err: any) {
    console.error('[POST /api/whatsapp/send]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Send failed' }, { status: 500 });
  }
}
