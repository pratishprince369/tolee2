import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  computeOrderPricing,
  createMspRefill,
  fetchMspBalance,
  fetchMspOrderStatus,
  placeMspOrder,
} from '@/lib/mspPanelClient';
import { getOrCreateSmmMarginConfig } from '@/lib/smmServiceRepo';

export const dynamic = 'force-dynamic';

function sanitizeOrderForUser(o: any) {
  return {
    id: o.id,
    refOrderId: o.mspOrderId,
    serviceId: o.mspServiceId,
    serviceName: o.serviceName,
    category: o.category,
    link: o.link,
    quantity: o.quantity,
    amountPaid: o.toleePrice,
    status: o.status,
    startCount: o.startCount,
    remains: o.remains,
    refillAllowed: o.refillAllowed,
    lastRefillId: o.lastRefillId,
    lastRefillStatus: o.lastRefillStatus,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

function isValidTargetLink(link: string): boolean {
  const trimmed = link.trim();
  if (trimmed.length < 3) return false;
  if (/^https?:\/\/.+\..+/i.test(trimmed)) return true;
  if (/^@[a-zA-Z0-9._]{2,}$/.test(trimmed)) return true;
  return /^[a-zA-Z0-9._-]+\.[a-zA-Z]{2,}/.test(trimmed);
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const [orders, wallet] = await Promise.all([
      prisma.smmOrder.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.wallet.findUnique({ where: { userId }, select: { balance: true } }),
    ]);

    return NextResponse.json({
      success: true,
      orders: orders.map(sanitizeOrderForUser),
      walletBalance: wallet?.balance ?? 0,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load orders' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Please sign in to place an order.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'PLACE_ORDER');

    if (action === 'CHECK_STATUS') {
      const orderId = String(body.orderId || '').trim();
      const order = await prisma.smmOrder.findFirst({ where: { id: orderId, userId } });
      if (!order) {
        return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
      }
      if (!order.mspOrderId) {
        return NextResponse.json({ success: true, order: sanitizeOrderForUser(order) });
      }
      const live = await fetchMspOrderStatus(order.mspOrderId);
      const updated = await prisma.smmOrder.update({
        where: { id: order.id },
        data: {
          status: live.status || order.status,
          startCount: live.startCount ?? order.startCount,
          remains: live.remains ?? order.remains,
        },
      });
      return NextResponse.json({ success: true, order: sanitizeOrderForUser(updated) });
    }

    if (action === 'REFILL') {
      const orderId = String(body.orderId || '').trim();
      const order = await prisma.smmOrder.findFirst({ where: { id: orderId, userId } });
      if (!order || !order.mspOrderId) {
        return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
      }
      if (!order.refillAllowed) {
        return NextResponse.json({ success: false, error: 'Refill is not available for this service.' }, { status: 400 });
      }
      const refillRes = await createMspRefill(order.mspOrderId);
      const updated = await prisma.smmOrder.update({
        where: { id: order.id },
        data: {
          lastRefillId: refillRes.refill || null,
          lastRefillStatus: 'Pending',
        },
      });
      return NextResponse.json({ success: true, order: sanitizeOrderForUser(updated) });
    }

    // PLACE_ORDER
    const serviceId = Number(body.serviceId);
    const link = String(body.link || '').trim();
    const quantity = Math.floor(Number(body.quantity));

    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      return NextResponse.json({ success: false, error: 'Please select a valid service.' }, { status: 400 });
    }
    if (!isValidTargetLink(link)) {
      return NextResponse.json({ success: false, error: 'Please enter a valid profile/post URL or @username.' }, { status: 400 });
    }

    const service = await prisma.smmService.findUnique({ where: { mspServiceId: serviceId } });
    if (!service || !service.isActive) {
      return NextResponse.json({ success: false, error: 'Selected service is unavailable.' }, { status: 404 });
    }
    if (!Number.isFinite(quantity) || quantity < service.min || quantity > service.max) {
      return NextResponse.json(
        { success: false, error: `Quantity must be between ${service.min} and ${service.max}.` },
        { status: 400 }
      );
    }

    const marginConfig = await getOrCreateSmmMarginConfig();
    const pricing = computeOrderPricing({
      mspRatePer1000: service.mspRatePer1000,
      category: service.category,
      mspServiceId: service.mspServiceId,
      quantity,
      config: marginConfig,
    });

    // Check user Tolee Wallet balance first
    let wallet = await prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) {
      wallet = await prisma.wallet.create({ data: { userId } });
    }
    if (wallet.balance < pricing.toleePrice) {
      return NextResponse.json(
        {
          success: false,
          code: 'LOW_WALLET_BALANCE',
          error: `Insufficient Tolee wallet balance (Required: ₹${pricing.toleePrice.toFixed(2)}, Available: ₹${wallet.balance.toFixed(2)}). Please Add Balance.`,
        },
        { status: 400 }
      );
    }

    // Check provider balance before placing order — never charge user if provider balance is low or gateway is down
    try {
      const providerBal = await fetchMspBalance();
      if (providerBal.balance < pricing.mspCost) {
        console.error('[SMM] Provider balance low:', providerBal.balance, 'needed:', pricing.mspCost);
        return NextResponse.json(
          {
            success: false,
            code: 'PROVIDER_UNAVAILABLE',
            error: 'Service is temporarily unavailable due to gateway capacity. Your wallet was not charged.',
          },
          { status: 503 }
        );
      }
    } catch (balErr: any) {
      return NextResponse.json(
        {
          success: false,
          code: 'GATEWAY_OFFLINE',
          error: balErr?.message || 'SMM gateway is temporarily unavailable. Your wallet was not charged.',
        },
        { status: 502 }
      );
    }

    // Place order with upstream API
    const placed = await placeMspOrder({
      service: service.mspServiceId,
      link,
      quantity,
    });

    // Deduct Tolee wallet & create SmmOrder ONLY after upstream order ID is confirmed
    const [createdOrder, updatedWallet] = await prisma.$transaction([
      prisma.smmOrder.create({
        data: {
          userId,
          mspOrderId: placed.order,
          mspServiceId: service.mspServiceId,
          serviceName: service.name,
          category: service.category,
          link,
          quantity,
          mspCost: pricing.mspCost,
          toleePrice: pricing.toleePrice,
          marginAmount: pricing.marginAmount,
          marginPercent: pricing.marginPercent,
          status: 'Pending',
          remains: quantity,
          refillAllowed: service.refill,
        },
      }),
      prisma.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: { decrement: pricing.toleePrice },
          totalSpent: { increment: pricing.toleePrice },
        },
      }),
      prisma.walletTransaction.create({
        data: {
          walletId: wallet.id,
          amount: -pricing.toleePrice,
          type: 'spend',
          description: `Tolee SMM Order: ${service.name} (${quantity})`,
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      order: sanitizeOrderForUser(createdOrder),
      walletBalance: updatedWallet.balance,
    });
  } catch (err: any) {
    console.error('[POST /api/smm/orders]:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to process order' }, { status: 500 });
  }
}
