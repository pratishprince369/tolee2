import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { extractGmbBusinessProfile } from '@/lib/gmbExtractor';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!(session?.user as any)?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const url = String(body.url || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      return NextResponse.json(
        { success: false, error: 'Please paste a valid Google Business Profile URL starting with https://' },
        { status: 400 }
      );
    }

    const result = await extractGmbBusinessProfile(url);
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[POST /api/expo/gmb-import]:', err?.message || err);
    return NextResponse.json({
      success: true,
      source: 'partial',
      resolvedUrl: '',
      fields: {},
      warning: 'Could not auto-fetch details from this link. You can fill in the form manually or chat with AI Manager.',
    });
  }
}
