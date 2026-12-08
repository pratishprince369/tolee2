import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { createCashfreeOrder, getCashfreeConfig, isCashfreeConfigured, payCashfreeUpi } from '@/lib/cashfree';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const listingId = String(body.listingId || '').trim();
    const customerName = String(body.customerName || '').trim();
    const digits = String(body.customerPhone || '').replace(/\D/g, '').slice(-10);
    const amount = Number(body.amount);
    const channel: 'qrcode' | 'link' = body.channel === 'link' ? 'link' : 'qrcode';

    if (!listingId || !customerName || !/^[6-9]\d{9}$/.test(digits)) {
      return NextResponse.json({ success: false, error: 'Valid shop, name, and 10-digit mobile number are required.' }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount < 1) {
      return NextResponse.json({ success: false, error: 'Valid amount (>= ₹1) is required.' }, { status: 400 });
    }

    const listing = await prisma.expoListing.findUnique({
      where: { id: listingId },
      select: { id: true, slug: true, brandName: true, cashfreeEnabled: true },
    });
    if (!listing) {
      return NextResponse.json({ success: false, error: 'Shop not found.' }, { status: 404 });
    }

    if (!isCashfreeConfigured() || !listing.cashfreeEnabled) {
      return NextResponse.json({
        success: false,
        fallbackToDirectUpi: true,
        error: 'Cashfree is not enabled for this shop.',
      });
    }

    const customer = await prisma.retailerCustomer.findFirst({
      where: { listingId, phone: `+91${digits}` },
      select: { id: true },
    });

    const orderId = `tolee_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');
    const notifyUrl = `${origin}/api/cashfree/webhook`;
    const returnUrl = `${origin}/expo/${listing.slug}?scan=1&order_id=${orderId}`;

    const order = await createCashfreeOrder({
      orderId,
      amount,
      customerId: customer?.id || `cust_${digits}`,
      customerName,
      customerPhone: digits,
      returnUrl,
      notifyUrl,
      orderNote: `Counter QR payment for ${listing.brandName}`,
    });

    const payRes = await payCashfreeUpi({
      paymentSessionId: order.payment_session_id,
      channel,
    });

    await prisma.cashfreeOrder.create({
      data: {
        orderId: order.order_id,
        listingId,
        customerId: customer?.id || null,
        enquiryId: body.enquiryId ? String(body.enquiryId) : null,
        customerName,
        customerPhone: `+91${digits}`,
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
    console.error('[POST /api/cashfree/counter-order]:', err?.message || err);
    return NextResponse.json(
      { success: false, fallbackToDirectUpi: true, error: err?.message || 'Cashfree order creation failed.' },
      { status: 500 }
    );
  }
}
