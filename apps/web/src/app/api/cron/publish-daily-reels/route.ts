import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { publishDailyBundleReelsBatch } from '@/lib/reelsBundleAutoPublisher';
import { publishSocialScrapedReelsBatch } from '@/lib/apifyInstagramAutoPublisher';
import { validateExistingPendingReels } from '@/lib/videoValidationService';
import { ensureIndianCreatorNetworkProvisioned, runDueCreatorPublishJobs } from '@/lib/indianCreatorService';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handleBatchPublish(req);
}

export async function POST(req: NextRequest) {
  return handleBatchPublish(req);
}

async function handleBatchPublish(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const saToken = cookies().get(SUPER_ADMIN_COOKIE)?.value;
    const isSuperAdmin = Boolean(saToken && verifySuperAdminToken(saToken));
    const secret = searchParams.get('secret') || req.headers.get('x-cron-secret');
    const envSecret = process.env.CRON_SECRET;

    if (!isSuperAdmin && process.env.NODE_ENV === 'production' && (!envSecret || secret !== envSecret)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const limitParam = parseInt(searchParams.get('limit') || searchParams.get('count') || '10', 10);
    const limit = Math.min(Math.max(limitParam, 1), 50);

    // 1. Run 2-hour multi-account Google Drive bundle publisher (validated fresh content)
    const publishResult = await publishDailyBundleReelsBatch(limit);

    // 2. Stage / process authorized TikTok + Instagram Reels via Apify
    const socialResult = process.env.APIFY_API_TOKEN
      ? await publishSocialScrapedReelsBatch(2, 2)
      : { success: false, count: 0, logs: ['APIFY_API_TOKEN missing'] };

    // 3. Run scheduled jobs for the 5 Indian Creator Accounts
    await ensureIndianCreatorNetworkProvisioned();
    const indianCreatorsResult = await runDueCreatorPublishJobs();

    // 4. Validate existing pending or temporary reels in background
    const validationResult = await validateExistingPendingReels(20);
    void indianCreatorsResult;

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      publishResult,
      socialResult,
      validationResult
    });
  } catch (error: any) {
    console.error('[publish-daily-reels Cron Error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
