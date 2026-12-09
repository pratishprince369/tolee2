import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  createCashfreeOrder,
  fetchCashfreeOrder,
  getCashfreeConfig,
  isCashfreeConfigured,
  resolveCashfreeCustomerPhone,
} from '@/lib/cashfree';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const token = String(req.nextUrl.searchParams.get('token') || '').trim();
  if (!token) {
    return NextResponse.json({ success: false, error: 'Payment token required.' }, { status: 400 });
  }

  const link = await prisma.salesPaymentLink.findUnique({
    where: { token },
    select: {
      id: true,
      customerEmail: true,
      durationMonths: true,
      amount: true,
      orderId: true,
      status: true,
      expiresAt: true,
      paidAt: true,
      salesUserId: true,
    },
  });
  if (!link) {
    return NextResponse.json({ success: false, error: 'Payment link not found.' }, { status: 404 });
  }

  const salesProfile = await prisma.salesProfile.findUnique({
    where: { userId: link.salesUserId },
    select: { name: true },
  });

  let pgOrderStatus: string | null = null;
  if (link.status !== 'PAID' && link.orderId && isCashfreeConfigured()) {
    const cf = await fetchCashfreeOrder(link.orderId).catch(() => null);
    pgOrderStatus = cf?.order_status || null;
  }

  const isExpired = link.status === 'PENDING' && link.expiresAt.getTime() < Date.now();
  return NextResponse.json({
    success: true,
    isConfigured: isCashfreeConfigured(),
    pgOrderStatus,
    link: {
      customerEmail: link.customerEmail,
      durationMonths: link.durationMonths,
      amount: link.amount,
      orderId: link.orderId,
      status: isExpired ? 'EXPIRED' : link.status,
      expiresAt: link.expiresAt,
      paidAt: link.paidAt,
      salesPersonName: salesProfile?.name || 'Tolee Representative',
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    if (!isCashfreeConfigured()) {
      return NextResponse.json({ success: false, error: 'Payment gateway is currently unavailable.' }, { status: 503 });
    }

    const body = await req.json().catch(() => ({}));
    const token = String(body.token || '').trim();
    if (!token) {
      return NextResponse.json({ success: false, error: 'Payment token required.' }, { status: 400 });
    }

    const link = await prisma.salesPaymentLink.findUnique({ where: { token } });
    if (!link) {
      return NextResponse.json({ success: false, error: 'Invalid payment link.' }, { status: 404 });
    }
    if (link.status === 'PAID') {
      return NextResponse.json({ success: false, error: 'This payment link has already been paid.' }, { status: 400 });
    }
    if (link.expiresAt.getTime() < Date.now()) {
      return NextResponse.json({ success: false, error: 'This payment link has expired.' }, { status: 400 });
    }

    const orderId = `tolee_sales_${link.id.slice(-8)}_${Date.now()}`;
    const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');
    const cfg = getCashfreeConfig();

    const order = await createCashfreeOrder({
      orderId,
      amount: link.amount,
      customerId: `sales_${link.id.slice(-10)}`,
      customerName: link.customerEmail.split('@')[0] || 'Tolee Retailer',
      customerPhone: resolveCashfreeCustomerPhone(null, link.customerEmail),
      customerEmail: link.customerEmail,
      returnUrl: `${origin}/pay/sales/${token}?order_id=${orderId}`,
      notifyUrl: `${origin}/api/cashfree/webhook`,
      orderNote: `Tolee CRM Plan (${link.durationMonths} months)`,
    });

    await prisma.salesPaymentLink.update({
      where: { id: link.id },
      data: { orderId: order.order_id },
    });

    return NextResponse.json({
      success: true,
      orderId: order.order_id,
      paymentSessionId: order.payment_session_id,
      cashfreeEnv: cfg.env,
      amount: link.amount,
    });
  } catch (err: any) {
    console.error('[POST /api/sales/checkout]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Could not start payment checkout. Please try again.' }, { status: 500 });
  }
}
