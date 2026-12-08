import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { fetchCashfreeOrder, isCashfreeConfigured } from '@/lib/cashfree';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const orderId = String(req.nextUrl.searchParams.get('orderId') || '').trim();
  if (!orderId) {
    return NextResponse.json({ success: false, error: 'orderId required' }, { status: 400 });
  }
  const order = await prisma.cashfreeOrder.findUnique({
    where: { orderId },
    select: {
      orderId: true,
      status: true,
      amount: true,
      webhookVerifiedAt: true,
    },
  });
  if (!order) {
    return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
  }
  let pgOrderStatus: string | null = null;
  if (order.status !== 'PAID' && isCashfreeConfigured()) {
    const cfOrder = await fetchCashfreeOrder(orderId).catch(() => null);
    pgOrderStatus = cfOrder?.order_status || null;
  }
  // Read-only status check: PAID is set ONLY by verified webhook (§4 & §8)
  return NextResponse.json({ success: true, order, pgOrderStatus });
}
