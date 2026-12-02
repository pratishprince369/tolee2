import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

// GET /api/expo/retailer/customers?listingId=...&source=...&q=...
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const source = searchParams.get('source');
    const q = (searchParams.get('q') || '').trim();

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (!resolved.listing || resolved.listing.userId !== userId || Boolean(resolved.listing.isDemo) !== actor.isDemoActor) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    if (resolved.hasAssignment && !resolved.canUseFeature('customerDashboard') && !resolved.isInGracePeriod) {
      return NextResponse.json({ success: false, error: 'Customer Management is locked for your current package state.' }, { status: 403 });
    }

    const where: any = {
      listingId: resolved.listing.id,
      ownerUserId: userId, // Strict tenant isolation
    };
    if (source && source !== 'ALL') {
      where.source = source;
    }
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
        { email: { contains: q, mode: 'insensitive' } },
      ];
    }

    const customers = await prisma.retailerCustomer.findMany({
      where,
      orderBy: { lastInteractionAt: 'desc' },
      include: {
        scratchCards: {
          select: { id: true, status: true, claimCode: true, issuedAt: true, redeemedAt: true },
          orderBy: { issuedAt: 'desc' },
          take: 5,
        },
        linkedUser: {
          select: { id: true, name: true, username: true },
        },
      },
      take: 300,
    });

    return NextResponse.json({ success: true, customers });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/customers]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/expo/retailer/customers — Add customer record manually with explicit consent flag
export async function POST(req: Request) {
  try {
    if (apiRateLimiter.isRateLimited(`retailer_cust_post_${getClientIp()}`)) {
      return createRateLimitResponse(60);
    }
    const body = await req.json();
    const actor = await getExpoRetailerActor({ requestedListingId: body.listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const name = String(body.name || '').trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    if (!name) {
      return NextResponse.json({ success: false, error: 'Customer name is required.' }, { status: 400 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId: body.listingId });
    if (!resolved.listing || resolved.listing.userId !== userId || Boolean(resolved.listing.isDemo) !== actor.isDemoActor) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }
    if (!resolved.canUseFeature('customerDashboard')) {
      return NextResponse.json({ success: false, error: 'Upgrade or renew package to add customers.' }, { status: 403 });
    }

    if (phone) {
      const dup = await prisma.retailerCustomer.findFirst({
        where: { listingId: resolved.listing.id, ownerUserId: userId, phone },
        select: { id: true },
      });
      if (dup) {
        return NextResponse.json({ success: false, error: 'A customer with this phone already exists in your CRM.' }, { status: 409 });
      }
    }

    const tags = Array.isArray(body.tags)
      ? body.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
      : [];

    const customer = await prisma.retailerCustomer.create({
      data: {
        listingId: resolved.listing.id,
        ownerUserId: userId,
        name,
        phone,
        email,
        source: 'MANUAL',
        tags,
        toleeShootOptIn: body.toleeShootOptIn !== false,
        whatsappOptIn: body.whatsappOptIn !== false,
        notes: body.notes ? String(body.notes).trim() : null,
      },
    });

    return NextResponse.json({ success: true, customer }, { status: 201 });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/customers]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// PATCH /api/expo/retailer/customers — Update tags, notes, or opt-in/opt-out consent
export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const actor = await getExpoRetailerActor({ requestedListingId: body.listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const customerId = String(body.customerId || '').trim();
    if (!customerId) {
      return NextResponse.json({ success: false, error: 'Customer ID is required.' }, { status: 400 });
    }

    const existing = await prisma.retailerCustomer.findFirst({
      where: { id: customerId, ownerUserId: userId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Customer record not found.' }, { status: 404 });
    }

    const nextToleeOptIn = body.toleeShootOptIn !== undefined ? Boolean(body.toleeShootOptIn) : existing.toleeShootOptIn;
    const nextWaOptIn = body.whatsappOptIn !== undefined ? Boolean(body.whatsappOptIn) : existing.whatsappOptIn;
    const optedOutAt = !nextToleeOptIn && !nextWaOptIn ? new Date() : nextToleeOptIn || nextWaOptIn ? null : existing.optedOutAt;

    const updated = await prisma.retailerCustomer.update({
      where: { id: existing.id },
      data: {
        ...(body.name && { name: String(body.name).trim() }),
        ...(body.notes !== undefined && { notes: body.notes ? String(body.notes).trim() : null }),
        ...(Array.isArray(body.tags) && { tags: body.tags.map((t: unknown) => String(t).trim()).filter(Boolean) }),
        toleeShootOptIn: nextToleeOptIn,
        whatsappOptIn: nextWaOptIn,
        optedOutAt,
      },
    });

    return NextResponse.json({ success: true, customer: updated });
  } catch (err: any) {
    console.error('[PATCH /api/expo/retailer/customers]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
