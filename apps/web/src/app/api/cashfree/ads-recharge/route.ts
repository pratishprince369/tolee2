import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createCashfreeOrder, getCashfreeConfig, isCashfreeConfigured, payCashfreeUpi } from '@/lib/cashfree';

export const dynamic = 'force-dynamic';
const MIN_RECHARGE_INR = 10;

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id;
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const orderId = String(req.nextUrl.searchParams.get('orderId') || '').trim();
  if (orderId) {
    const order = await prisma.adsWalletRechargeOrder.findFirst({
      where: { orderId, userId },
      select: { orderId: true, status: true, amount: true, webhookVerifiedAt: true },
    });
    if (!order) {
      return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, order });
  }

  const [orders, ledger] = await Promise.all([
    prisma.adsWalletRechargeOrder.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: { id: true, orderId: true, amount: true, status: true, createdAt: true, webhookVerifiedAt: true },
    }),
    prisma.adsWalletLedger.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 25,
    }),
  ]);

  return NextResponse.json({
    success: true,
    isSandboxConfigured: isCashfreeConfigured(),
    minAmount: MIN_RECHARGE_INR,
    orders,
    ledger,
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
        { success: false, error: 'Cashfree payments are not configured.' },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const amount = Number(body.amount);
    const channel: 'qrcode' | 'link' = body.channel === 'link' ? 'link' : 'qrcode';

    if (!Number.isFinite(amount) || amount < MIN_RECHARGE_INR) {
      return NextResponse.json(
        { success: false, error: `Minimum recharge amount is ₹${MIN_RECHARGE_INR}.` },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, phone: true },
    });
    const wallet = await prisma.wallet.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
    const digits = String(user?.phone || '').replace(/\D/g, '').slice(-10);
    const customerPhone = /^[6-9]\d{9}$/.test(digits) ? digits : '9999999999';
    const customerName = (user?.name || 'Tolee Advertiser').trim();

    const orderId = `tolee_ads_${userId.slice(-8)}_${Date.now()}`;
    const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');

    const order = await createCashfreeOrder({
      orderId,
      amount,
      customerId: userId,
      customerName,
      customerPhone,
      returnUrl: `${origin}/ads-manager?tab=wallet&order_id=${orderId}`,
      notifyUrl: `${origin}/api/cashfree/webhook`,
      orderNote: `Tolee Ads Wallet recharge for ${customerName}`,
    });

    const payRes = await payCashfreeUpi({
      paymentSessionId: order.payment_session_id,
      channel,
    });

    await prisma.adsWalletRechargeOrder.create({
      data: {
        orderId: order.order_id,
        userId,
        walletId: wallet.id,
        amount: Number(amount.toFixed(2)),
        currency: 'INR',
        paymentSessionId: order.payment_session_id,
        cfOrderId: order.cf_order_id ? String(order.cf_order_id) : null,
        cfPaymentId: payRes.cf_payment_id ? String(payRes.cf_payment_id) : null,
        status: order.order_status || 'ACTIVE',
        env: getCashfreeConfig().env,
      },
    });

    const payload = payRes?.data?.payload || {};
    return NextResponse.json({
      success: true,
      orderId: order.order_id,
      paymentSessionId: order.payment_session_id,
      amount: Number(amount.toFixed(2)),
      channel,
      qrCodeBase64: payload.qrcode || null,
      upiLinks: {
        default: payload.default || null,
        gpay: payload.gpay || null,
        phonepe: payload.phonepe || null,
        paytm: payload.paytm || null,
        bhim: payload.bhim || null,
      },
    });
  } catch (err: any) {
    console.error('[POST /api/cashfree/ads-recharge]:', err?.message || err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to initiate Ads Wallet recharge.' },
      { status: 500 }
    );
  }
}
