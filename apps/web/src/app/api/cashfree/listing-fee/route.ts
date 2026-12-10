import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  MONTHLY_PLAN_AMOUNT,
  SubscriptionPlanType,
  YEARLY_PLAN_AMOUNT,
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
      select: {
        orderId: true,
        status: true,
        amount: true,
        planType: true,
        targetListingId: true,
        listingId: true,
        webhookVerifiedAt: true,
      },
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

  return NextResponse.json({
    success: true,
    isSandboxConfigured: isCashfreeConfigured(),
    monthlyAmount: MONTHLY_PLAN_AMOUNT,
    yearlyAmount: YEARLY_PLAN_AMOUNT,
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
        { success: false, error: 'Payment gateway is currently unavailable.' },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const planType: SubscriptionPlanType = body.planType === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
    const amount = planType === 'YEARLY' ? YEARLY_PLAN_AMOUNT : MONTHLY_PLAN_AMOUNT;
    const requestedListingId = typeof body.listingId === 'string' ? body.listingId.trim() : null;

    if (requestedListingId) {
      const owned = await prisma.expoListing.findFirst({
        where: { id: requestedListingId, userId },
        select: { id: true },
      });
      if (!owned) {
        return NextResponse.json({ success: false, error: 'Listing not found' }, { status: 404 });
      }
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, phone: true, email: true },
    });
    const customerPhone = resolveCashfreeCustomerPhone(user?.phone, userId);
    const customerEmail = user?.email?.trim() || undefined;
    const customerName = (user?.name || 'Tolee Business Owner').trim();

    const orderId = `tolee_listing_${userId.slice(-8)}_${Date.now()}`;
    const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');
    const returnUrl = requestedListingId
      ? `${origin}/expo/dashboard?listingId=${encodeURIComponent(requestedListingId)}&order_id=${orderId}`
      : `${origin}/expo/dashboard?order_id=${orderId}`;

    const order = await createCashfreeOrder({
      orderId,
      amount,
      customerId: userId,
      customerName,
      customerPhone,
      customerEmail,
      returnUrl,
      notifyUrl: `${origin}/api/cashfree/webhook`,
      orderNote:
        planType === 'YEARLY'
          ? `Tolee Retail CRM Yearly Subscription (₹${amount}/year)`
          : `Tolee Retail CRM Monthly Subscription (₹${amount}/month)`,
    });

    const cfg = getCashfreeConfig();
    await prisma.listingFeePayment.create({
      data: {
        orderId: order.order_id,
        userId,
        amount,
        currency: 'INR',
        planType,
        targetListingId: requestedListingId,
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
      amount,
      planType,
    });
  } catch (err: any) {
    console.error('[POST /api/cashfree/listing-fee]:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Could not start subscription payment. Please try again.' },
      { status: 500 }
    );
  }
}
