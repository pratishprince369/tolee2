import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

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
  // Read-only status check: PAID is set ONLY by verified webhook (§4 & §8)
  return NextResponse.json({ success: true, order });
}
