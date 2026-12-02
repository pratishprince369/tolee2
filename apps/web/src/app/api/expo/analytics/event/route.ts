import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import crypto from 'crypto';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const ALLOWED_EVENTS = new Set([
  'microsite_view',
  'product_view',
  'gallery_view',
  'whatsapp_click',
]);

// POST /api/expo/analytics/event
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const eventType = String(body.eventType || '');
    const listingId = String(body.listingId || '').trim();
    const micrositeId = body.micrositeId ? String(body.micrositeId) : null;
    const qrStandeeId = body.qrStandeeId ? String(body.qrStandeeId) : null;
    const path = String(body.path || '/expo');

    if (!ALLOWED_EVENTS.has(eventType) || !listingId) {
      return NextResponse.json({ success: false, error: 'Invalid analytics event payload' }, { status: 400 });
    }

    const cookieStore = cookies();
    let sessionId = cookieStore.get('tolee_session_id')?.value;
    if (!sessionId) {
      sessionId = `expo_${crypto.randomBytes(12).toString('hex')}`;
    }

    const session = await getServerSession(authOptions).catch(() => null);
    const userId = (session?.user as any)?.id || null;
    const reqHeaders = headers();
    const ua = reqHeaders.get('user-agent') || 'unknown';
    const ip = getClientIp();
    const referer = reqHeaders.get('referer') || 'Direct';

    const device = /mobile|android|iphone/i.test(ua) ? 'Mobile' : /ipad|tablet/i.test(ua) ? 'Tablet' : 'Desktop';
    const os = /windows/i.test(ua) ? 'Windows' : /android/i.test(ua) ? 'Android' : /iphone|ipad|ios/i.test(ua) ? 'iOS' : /mac/i.test(ua) ? 'macOS' : 'Linux';
    const browser = /edg/i.test(ua) ? 'Edge' : /chrome/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : /firefox/i.test(ua) ? 'Firefox' : 'Other';

    await prisma.visitorSession.upsert({
      where: { sessionId },
      create: {
        sessionId,
        userId,
        ipAddress: ip,
        userAgent: ua.slice(0, 300),
        device,
        os,
        browser,
        referrer: String(body.utmSource || referer).slice(0, 200),
        utmSource: body.utmSource ? String(body.utmSource).slice(0, 100) : null,
        expoListingId: listingId,
        expoMicrositeId: micrositeId,
        qrStandeeId,
      },
      update: {
        ...(userId ? { userId } : {}),
        expoListingId: listingId,
        ...(micrositeId ? { expoMicrositeId: micrositeId } : {}),
        ...(qrStandeeId ? { qrStandeeId } : {}),
      },
    });

    await prisma.analyticsEvent.create({
      data: {
        sessionId,
        eventType,
        path: path.slice(0, 250),
        expoListingId: listingId,
        expoMicrositeId: micrositeId,
        qrStandeeId,
        details: JSON.stringify(body.details && typeof body.details === 'object' ? body.details : {}),
      },
    });

    const res = NextResponse.json({ success: true });
    if (!cookieStore.get('tolee_session_id')?.value) {
      res.cookies.set('tolee_session_id', sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 365,
        path: '/',
      });
    }
    return res;
  } catch (err: any) {
    console.error('[POST /api/expo/analytics/event]:', err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
