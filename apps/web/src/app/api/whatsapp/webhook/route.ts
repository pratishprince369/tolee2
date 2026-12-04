import { NextResponse } from 'next/server';
import { ingestEvolutionWebhook } from '@/lib/whatsappInboxService';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const secret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim();
    if (secret) {
      const provided = req.headers.get('x-webhook-secret') || req.headers.get('apikey') || '';
      if (provided !== secret) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
      }
    }

    const payload = await req.json().catch(() => null);
    if (!payload) {
      return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
    }

    const result = await ingestEvolutionWebhook(payload);
    return NextResponse.json({ success: true, processed: result.processed });
  } catch (err: any) {
    console.error('[POST /api/whatsapp/webhook]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Webhook error' }, { status: 500 });
  }
}
