import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';

export const dynamic = 'force-dynamic';

const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  source: true,
  tags: true,
  whatsappOptIn: true,
  notes: true,
  lastInteractionAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

// GET /api/expo/retailer/whatsapp-crm?listingId=...&q=...
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const q = (searchParams.get('q') || '').trim();

    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (
      !resolved.listing ||
      resolved.listing.userId !== userId ||
      Boolean(resolved.listing.isDemo) !== actor.isDemoActor
    ) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    if (resolved.hasAssignment && !resolved.canUseFeature('customerDashboard') && !resolved.isInGracePeriod) {
      return NextResponse.json(
        { success: false, error: 'WhatsApp CRM is locked for your current package state.' },
        { status: 403 }
      );
    }

    const where: Record<string, unknown> = {
      listingId: resolved.listing.id,
      ownerUserId: userId,
    };

    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { notes: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [customers, whatsappConfig] = await Promise.all([
      prisma.retailerCustomer.findMany({
        where,
        orderBy: [{ lastInteractionAt: 'desc' }, { updatedAt: 'desc' }],
        take: 200,
        select: CUSTOMER_SELECT,
      }),
      prisma.retailerWhatsappConfig.findUnique({
        where: { listingId: resolved.listing.id },
        select: {
          connectionStatus: true,
          displayPhone: true,
          mode: true,
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      customers,
      whatsappStatus: whatsappConfig
        ? {
            connectionStatus: whatsappConfig.connectionStatus,
            displayPhone: whatsappConfig.displayPhone,
            mode: whatsappConfig.mode,
          }
        : {
            connectionStatus: 'DISCONNECTED',
            displayPhone: null,
            mode: null,
          },
    });
  } catch (err: unknown) {
    console.error('[whatsapp-crm GET]', err);
    return NextResponse.json({ success: false, error: 'Failed to load WhatsApp CRM data' }, { status: 500 });
  }
}

// PATCH /api/expo/retailer/whatsapp-crm
export async function PATCH(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const listingId = typeof body?.listingId === 'string' ? body.listingId : null;
    const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';

    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!customerId) {
      return NextResponse.json({ success: false, error: 'customerId is required' }, { status: 400 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (
      !resolved.listing ||
      resolved.listing.userId !== userId ||
      Boolean(resolved.listing.isDemo) !== actor.isDemoActor
    ) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    if (resolved.hasAssignment && !resolved.canUseFeature('customerDashboard') && !resolved.isInGracePeriod) {
      return NextResponse.json(
        { success: false, error: 'WhatsApp CRM is locked for your current package state.' },
        { status: 403 }
      );
    }

    // Strict tenant check: customer must belong to this retailer's listingId + ownerUserId
    const existing = await prisma.retailerCustomer.findFirst({
      where: {
        id: customerId,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 });
    }

    const rawNotes = typeof body?.notes === 'string' ? body.notes.trim() : '';
    const normalizedNotes = rawNotes ? rawNotes.slice(0, 4000) : null;

    await prisma.retailerCustomer.updateMany({
      where: {
        id: customerId,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      data: {
        notes: normalizedNotes,
      },
    });

    const updated = await prisma.retailerCustomer.findFirst({
      where: {
        id: customerId,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      select: CUSTOMER_SELECT,
    });

    return NextResponse.json({ success: true, customer: updated });
  } catch (err: unknown) {
    console.error('[whatsapp-crm PATCH]', err);
    return NextResponse.json({ success: false, error: 'Failed to update customer note' }, { status: 500 });
  }
}
