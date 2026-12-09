import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/expoEntitlements';

export const dynamic = 'force-dynamic';

const ALLOWED_DURATIONS = new Set([1, 3, 6, 12]);

async function getActiveSalesActor() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!user?.id || user.role !== 'SALES') return null;

  const profile = await prisma.salesProfile.findUnique({
    where: { userId: user.id },
  });
  if (!profile || !profile.isActive) return null;
  return { userId: user.id as string, profile };
}

export async function GET() {
  const actor = await getActiveSalesActor();
  if (!actor) {
    return NextResponse.json({ success: false, error: 'Sales access required' }, { status: 403 });
  }

  const [links, customers] = await Promise.all([
    prisma.salesPaymentLink.findMany({
      where: { salesUserId: actor.userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        token: true,
        customerEmail: true,
        businessLink: true,
        durationMonths: true,
        amount: true,
        status: true,
        isRenewal: true,
        createdListingId: true,
        tempPasswordEncrypted: true,
        expiresAt: true,
        paidAt: true,
        createdAt: true,
      },
    }),
    prisma.salesCustomer.findMany({
      where: { salesUserId: actor.userId },
      orderBy: { expiryDate: 'asc' },
      take: 200,
    }),
  ]);

  const sanitizedLinks = links.map(({ tempPasswordEncrypted, ...rest }) => ({
    ...rest,
    hasOneTimeCreds: Boolean(tempPasswordEncrypted),
  }));

  const totalSales = customers.reduce((sum, c) => sum + Number(c.totalPaid || 0), 0);

  return NextResponse.json({
    success: true,
    profile: actor.profile,
    links: sanitizedLinks,
    customers,
    stats: {
      customerCount: customers.length,
      totalSales,
    },
  });
}

export async function POST(req: NextRequest) {
  const actor = await getActiveSalesActor();
  if (!actor) {
    return NextResponse.json({ success: false, error: 'Sales access required' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const action = String(body.action || 'CREATE_LINK');

  if (action === 'REVEAL_CREDS') {
    const linkId = String(body.linkId || '').trim();
    if (!linkId) {
      return NextResponse.json({ success: false, error: 'linkId required' }, { status: 400 });
    }
    const link = await prisma.salesPaymentLink.findFirst({
      where: { id: linkId, salesUserId: actor.userId, status: 'PAID' },
    });
    if (!link || !link.tempPasswordEncrypted) {
      return NextResponse.json(
        { success: false, error: 'Credentials already viewed or unavailable (customer received email).' },
        { status: 404 }
      );
    }
    const tempPassword = decryptSecret(link.tempPasswordEncrypted);
    await prisma.salesPaymentLink.update({
      where: { id: link.id },
      data: { tempPasswordEncrypted: null },
    });
    return NextResponse.json({
      success: true,
      email: link.customerEmail,
      tempPassword,
    });
  }

  const customerEmail = String(body.customerEmail || '').trim().toLowerCase();
  const businessLinkRaw = String(body.businessLink || '').trim();
  const durationMonths = Number(body.durationMonths);
  const amount = Number(body.amount);
  const isRenewal = Boolean(body.isRenewal);
  const targetListingId = body.targetListingId ? String(body.targetListingId).trim() : null;

  if (!customerEmail || !customerEmail.includes('@')) {
    return NextResponse.json({ success: false, error: 'Valid customer email is required.' }, { status: 400 });
  }
  if (!ALLOWED_DURATIONS.has(durationMonths)) {
    return NextResponse.json({ success: false, error: 'Duration must be 1, 3, 6, or 12 months.' }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount < 1) {
    return NextResponse.json({ success: false, error: 'Enter a valid amount (>= ₹1).' }, { status: 400 });
  }
  if (businessLinkRaw && !/^https?:\/\//i.test(businessLinkRaw)) {
    return NextResponse.json({ success: false, error: 'Business link must start with http:// or https://' }, { status: 400 });
  }

  const token = crypto.randomBytes(20).toString('hex');
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);

  const created = await prisma.salesPaymentLink.create({
    data: {
      token,
      salesUserId: actor.userId,
      customerEmail,
      businessLink: businessLinkRaw || null,
      durationMonths,
      amount: Number(amount.toFixed(2)),
      isRenewal,
      targetListingId,
      expiresAt,
    },
  });

  const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');
  return NextResponse.json({
    success: true,
    link: {
      id: created.id,
      token: created.token,
      customerEmail: created.customerEmail,
      durationMonths: created.durationMonths,
      amount: created.amount,
      expiresAt: created.expiresAt,
    },
    paymentUrl: `${origin}/pay/sales/${created.token}`,
  });
}
