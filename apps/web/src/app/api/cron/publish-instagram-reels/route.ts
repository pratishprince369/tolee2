import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { publishSocialScrapedReelsBatch } from '@/lib/apifyInstagramAutoPublisher';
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

    const limitParam = parseInt(searchParams.get('limit') || '2', 10);
    const maxPerAccount = Math.min(Math.max(limitParam, 1), 5);

    const result = await publishSocialScrapedReelsBatch(maxPerAccount, 5);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[publish-instagram-reels Cron Error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
