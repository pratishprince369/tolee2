import { NextRequest, NextResponse } from 'next/server';
import { runScheduledAiTriggers } from '@/lib/aiTriggersService';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = req.headers.get('authorization');
      if (auth !== `Bearer ${secret}`) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
      }
    }
    const results = await runScheduledAiTriggers();
    return NextResponse.json({ success: true, processed: results.length, results });
  } catch (err: any) {
    console.error('[GET /api/cron/ai-triggers]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Cron failed' }, { status: 500 });
  }
}
