import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  LISTING_FEE_AMOUNT,
  createCashfreeOrder,
  fetchCashfreeOrder,
  getCashfreeConfig,
  isCashfreeConfigured,
  resolveCashfreeCustomerPhone,
} from '@/lib/cashfree';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id;
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const orderId = String(req.nextUrl.searchParams.get('orderId') || '').trim();
  if (orderId) {
    const payment = await prisma.listingFeePayment.findFirst({
      where: { orderId, userId },
      select: { orderId: true, status: true, amount: true, listingId: true, webhookVerifiedAt: true },
    });
    if (!payment) {
      return NextResponse.json({ success: false, error: 'Payment not found' }, { status: 404 });
    }
    let pgOrderStatus: string | null = null;
    if (payment.status !== 'PAID' && isCashfreeConfigured()) {
      const cfOrder = await fetchCashfreeOrder(orderId).catch(() => null);
      pgOrderStatus = cfOrder?.order_status || null;
    }
    return NextResponse.json({ success: true, payment, pgOrderStatus });
  }

  // Persisted unused PAID payment for this user (unlocks form if user leaves & returns)
  const paidPayment = await prisma.listingFeePayment.findFirst({
    where: { userId, status: 'PAID', listingId: null },
    orderBy: { webhookVerifiedAt: 'desc' },
    select: { orderId: true, status: true, amount: true, webhookVerifiedAt: true },
  });

  return NextResponse.json({
    success: true,
    isSandboxConfigured: isCashfreeConfigured(),
    feeAmount: LISTING_FEE_AMOUNT,
    paidPayment: paidPayment || null,
  });
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!isCashfreeConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Listing fee payment is currently unavailable.' },
        { status: 503 }
      );
    }

    // Reuse existing unused PAID payment if user already paid for this draft
    const existingPaid = await prisma.listingFeePayment.findFirst({
      where: { userId, status: 'PAID', listingId: null },
      orderBy: { webhookVerifiedAt: 'desc' },
    });
    if (existingPaid) {
      return NextResponse.json({
        success: true,
        alreadyPaid: true,
        orderId: existingPaid.orderId,
        amount: existingPaid.amount,
      });
    }

    const body = await req.json().catch(() => ({}));
    const channel: 'qrcode' | 'link' = body.channel === 'link' ? 'link' : 'qrcode';

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, phone: true, email: true },
    });
    const customerPhone = resolveCashfreeCustomerPhone(user?.phone, userId);
    const customerEmail = user?.email?.trim() || undefined;
    const customerName = (user?.name || 'Tolee Business Owner').trim();

    const orderId = `tolee_listing_${userId.slice(-8)}_${Date.now()}`;
    const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');

    const order = await createCashfreeOrder({
      orderId,
      amount: LISTING_FEE_AMOUNT,
      customerId: userId,
      customerName,
      customerPhone,
      customerEmail,
      returnUrl: `${origin}/expo/my-listings/create?order_id=${orderId}`,
      notifyUrl: `${origin}/api/cashfree/webhook`,
      orderNote: `Tolee Expo Listing Fee (₹${LISTING_FEE_AMOUNT})`,
    });

    const cfg = getCashfreeConfig();
    await prisma.listingFeePayment.create({
      data: {
        orderId: order.order_id,
        userId,
        amount: LISTING_FEE_AMOUNT,
        currency: 'INR',
        paymentSessionId: order.payment_session_id,
        cfOrderId: order.cf_order_id ? String(order.cf_order_id) : null,
        cfPaymentId: null,
        status: order.order_status || 'ACTIVE',
        env: cfg.env,
      },
    });

    return NextResponse.json({
      success: true,
      orderId: order.order_id,
      paymentSessionId: order.payment_session_id,
      cashfreeEnv: cfg.env,
      amount: LISTING_FEE_AMOUNT,
    });
  } catch (err: any) {
    console.error('[POST /api/cashfree/listing-fee]:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Could not start listing fee payment. Please try again.' },
      { status: 500 }
    );
  }
}
