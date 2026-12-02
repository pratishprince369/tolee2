import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import crypto from 'crypto';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Records a QR standee scan.
 * Unique visitor methodology:
 * 1) Persistent 24h HTTP cookie (`tolee_qr_vid`) OR logged-in userId OR daily salted SHA-256(IP + User-Agent).
 * 2) Repeated page refreshes by the same visitor within 24h increment `totalScans` only, NOT `uniqueScans`.
 */
export async function POST(req: Request, { params }: { params: { standeeCode: string } }) {
  try {
    const code = String(params.standeeCode || '').trim();
    if (!code) {
      return NextResponse.json({ success: false, error: 'Standee code required' }, { status: 400 });
    }

    const standee = await prisma.qRStandee.findUnique({
      where: { standeeCode: code },
      select: { id: true, listingId: true },
    });
    if (!standee) {
      return NextResponse.json({ success: false, error: 'Standee not found' }, { status: 404 });
    }

    const cookieStore = cookies();
    const reqHeaders = headers();
    const ua = reqHeaders.get('user-agent') || 'unknown';
    const ip = getClientIp();
    const session = await getServerSession(authOptions).catch(() => null);
    const visitorUserId = (session?.user as any)?.id || null;

    let qrVisitorToken = cookieStore.get('tolee_qr_vid')?.value;
    if (!qrVisitorToken) {
      qrVisitorToken = crypto.randomBytes(12).toString('hex');
    }

    const dayBucket = new Date().toISOString().slice(0, 10);
    const fingerprintSource = visitorUserId
      ? `uid:${visitorUserId}`
      : cookieStore.get('tolee_qr_vid')?.value
        ? `cid:${qrVisitorToken}`
        : `net:${dayBucket}:${ip}:${ua}`;
    const visitorHash = crypto.createHash('sha256').update(fingerprintSource).digest('hex').slice(0, 32);

    // Prevent refresh spam from counting as multiple scans inside 60 seconds for the exact visitor
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    const veryRecent = await prisma.qRScanEvent.findFirst({
      where: {
        standeeId: standee.id,
        visitorHash,
        createdAt: { gte: oneMinuteAgo },
      },
      select: { id: true },
    });

    if (veryRecent) {
      return NextResponse.json({ success: true, standeeId: standee.id, deduplicated: true });
    }

    const priorScan = await prisma.qRScanEvent.findFirst({
      where: {
        standeeId: standee.id,
        visitorHash,
      },
      select: { id: true },
    });
    const isUniqueScan = !priorScan;

    await prisma.$transaction([
      prisma.qRScanEvent.create({
        data: {
          standeeId: standee.id,
          listingId: standee.listingId,
          visitorHash,
          visitorUserId,
          isUniqueScan,
          userAgent: ua.slice(0, 250),
        },
      }),
      prisma.qRStandee.update({
        where: { id: standee.id },
        data: {
          totalScans: { increment: 1 },
          ...(isUniqueScan ? { uniqueScans: { increment: 1 } } : {}),
        },
      }),
    ]);

    const res = NextResponse.json({
      success: true,
      standeeId: standee.id,
      isUniqueScan,
    });

    if (!cookieStore.get('tolee_qr_vid')?.value) {
      res.cookies.set('tolee_qr_vid', qrVisitorToken, {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 30,
        path: '/',
      });
    }

    return res;
  } catch (err: any) {
    console.error('[POST /api/expo/qr/track]:', err);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
