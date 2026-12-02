import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { ensureIndianCreatorNetworkProvisioned, runDueCreatorPublishJobs } from '@/lib/indianCreatorService';

export const dynamic = 'force-dynamic';

function isAuthorizedCronOrAdmin(req: NextRequest): boolean {
  const saToken = cookies().get(SUPER_ADMIN_COOKIE)?.value;
  if (saToken && verifySuperAdminToken(saToken)) return true;

  const envSecret = process.env.CRON_SECRET;
  if (!envSecret && process.env.NODE_ENV !== 'production') return true;
  if (!envSecret) return false;

  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerSecret = req.headers.get('x-cron-secret') || '';
  const querySecret = req.nextUrl.searchParams.get('secret') || '';

  return bearer === envSecret || headerSecret === envSecret || querySecret === envSecret;
}

export async function GET(req: NextRequest) {
  if (!isAuthorizedCronOrAdmin(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  await ensureIndianCreatorNetworkProvisioned();
  const result = await runDueCreatorPublishJobs();
  return NextResponse.json({ success: true, ...result });
}

export async function POST(req: NextRequest) {
  return GET(req);
}
