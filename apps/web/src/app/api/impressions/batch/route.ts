import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { recordImpressionBatch, type ImpressionEventInput } from '@/lib/freshnessEngine';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

// POST /api/impressions/batch — Idempotent, rate-limited viewport/watch impression ingestion
export async function POST(req: Request) {
  try {
    const ip = getClientIp();
    if (apiRateLimiter.isRateLimited(`impr_batch_${ip}`)) {
      return createRateLimitResponse(30);
    }

    const session = await getServerSession(authOptions).catch(() => null);
    const userId = (session?.user as any)?.id || null;

    const body = await req.json().catch(() => ({}));
    const fingerprint = typeof body?.fingerprint === 'string' ? body.fingerprint.trim() : null;
    const rawEvents = Array.isArray(body?.events) ? body.events : [];

    const validTypes = new Set(['post', 'reel', 'screen', 'news', 'video']);
    const validStages = new Set(['rendered', 'seen', 'watched', 'skipped', 'interacted', 'not_interested']);

    const events: ImpressionEventInput[] = rawEvents
      .filter((e: any) => e && e.contentId && validTypes.has(e.contentType) && validStages.has(e.stage))
      .slice(0, 60)
      .map((e: any) => ({
        contentId: String(e.contentId),
        contentType: e.contentType,
        stage: e.stage,
        watchSeconds: e.watchSeconds !== undefined ? Number(e.watchSeconds) : undefined,
        pctWatched: e.pctWatched !== undefined ? Number(e.pctWatched) : undefined,
        completed: Boolean(e.completed),
        sessionId: e.sessionId ? String(e.sessionId) : undefined,
      }));

    if (events.length === 0) {
      return NextResponse.json({ success: true, processed: 0 });
    }

    const result = await recordImpressionBatch({
      userId,
      fingerprint,
      events,
    });

    return NextResponse.json({
      success: true,
      processed: result.processed,
      skippedInvalid: result.skippedInvalid,
    });
  } catch (err: any) {
    console.error('[POST /api/impressions/batch]:', err);
    return NextResponse.json({ success: false, error: 'Failed to record impressions' }, { status: 500 });
  }
}
