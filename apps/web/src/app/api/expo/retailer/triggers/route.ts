import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { isTriggersEnabled } from '@/lib/expoFlags';
import { runTriggerById, TRIGGER_TYPES } from '@/lib/aiTriggersService';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const listingId = new URL(req.url).searchParams.get('listingId')?.trim() || '';
    if (!listingId) {
      return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });
    }
    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }
    const enabled = isTriggersEnabled(listingId);
    if (!enabled) {
      return NextResponse.json({ success: true, enabled: false, triggers: [], triggerTypes: TRIGGER_TYPES });
    }

    const triggers = await prisma.aiTrigger.findMany({
      where: { listingId },
      orderBy: { createdAt: 'desc' },
      include: {
        runs: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
    });

    return NextResponse.json({ success: true, enabled: true, triggers, triggerTypes: TRIGGER_TYPES });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/triggers]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to load triggers' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const listingId = String(body?.listingId || '').trim();
    if (!listingId) {
      return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });
    }
    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }
    if (!isTriggersEnabled(listingId)) {
      return NextResponse.json({ success: false, error: 'Triggers feature is disabled for this shop' }, { status: 403 });
    }

    if (body?.action === 'RUN_DRAFT_NOW') {
      const triggerId = String(body?.triggerId || '').trim();
      const owns = await prisma.aiTrigger.findFirst({ where: { id: triggerId, listingId }, select: { id: true } });
      if (!owns) {
        return NextResponse.json({ success: false, error: 'Trigger not found' }, { status: 404 });
      }
      const res = await runTriggerById({ triggerId, bypassQuietHours: Boolean(body?.bypassQuietHours) });
      return NextResponse.json({ success: res.ok, run: res.run, error: res.error });
    }

    const triggerType = String(body?.triggerType || '').trim();
    const meta = TRIGGER_TYPES.find((t) => t.value === triggerType);
    if (!meta) {
      return NextResponse.json({ success: false, error: 'Invalid triggerType' }, { status: 400 });
    }

    const created = await prisma.aiTrigger.create({
      data: {
        listingId,
        ownerUserId: access.userId,
        scope: 'RETAIL',
        kind: meta.kind,
        triggerType: meta.value,
        title: String(body?.title || meta.label).trim().slice(0, 120),
        enabled: body?.enabled !== false,
        scheduleTimeIst: body?.scheduleTimeIst ? String(body.scheduleTimeIst).slice(0, 5) : '09:00',
        templateText: body?.templateText ? String(body.templateText).trim() : null,
        quietStartIst: 22,
        quietEndIst: 8,
      },
      include: { runs: true },
    });

    return NextResponse.json({ success: true, trigger: created });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/triggers]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to create trigger' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const listingId = String(body?.listingId || '').trim();
    const triggerId = String(body?.triggerId || '').trim();
    if (!listingId || !triggerId) {
      return NextResponse.json({ success: false, error: 'listingId and triggerId required' }, { status: 400 });
    }
    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }
    if (!isTriggersEnabled(listingId)) {
      return NextResponse.json({ success: false, error: 'Triggers feature is disabled' }, { status: 403 });
    }

    const existing = await prisma.aiTrigger.findFirst({ where: { id: triggerId, listingId }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Trigger not found' }, { status: 404 });
    }

    const updated = await prisma.aiTrigger.update({
      where: { id: triggerId },
      data: {
        ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
        ...(typeof body.title === 'string' && body.title.trim() ? { title: body.title.trim().slice(0, 120) } : {}),
        ...(typeof body.scheduleTimeIst === 'string' && body.scheduleTimeIst.trim()
          ? { scheduleTimeIst: body.scheduleTimeIst.trim().slice(0, 5) }
          : {}),
        ...(body.templateText !== undefined
          ? { templateText: body.templateText ? String(body.templateText).trim() : null }
          : {}),
      },
      include: { runs: { orderBy: { createdAt: 'desc' }, take: 5 } },
    });

    return NextResponse.json({ success: true, trigger: updated });
  } catch (err: any) {
    console.error('[PATCH /api/expo/retailer/triggers]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to update trigger' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const listingId = url.searchParams.get('listingId')?.trim() || '';
    const triggerId = url.searchParams.get('triggerId')?.trim() || '';
    if (!listingId || !triggerId) {
      return NextResponse.json({ success: false, error: 'listingId and triggerId required' }, { status: 400 });
    }
    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }
    if (!isTriggersEnabled(listingId)) {
      return NextResponse.json({ success: false, error: 'Triggers feature is disabled' }, { status: 403 });
    }

    await prisma.aiTrigger.deleteMany({ where: { id: triggerId, listingId } });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('[DELETE /api/expo/retailer/triggers]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to delete trigger' }, { status: 500 });
  }
}
