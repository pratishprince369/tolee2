import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { createSystemNotification } from '@/lib/notification-service';

export const dynamic = 'force-dynamic';

function checkSuperAdmin() {
  const cookieStore = cookies();
  const token = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  if (!token) return null;
  return verifySuperAdminToken(token);
}

// GET /api/super-admin/expo/fulfilment
export async function GET(req: Request) {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');

    const tasks = await prisma.externalServiceTask.findMany({
      where: status && status !== 'ALL' ? { status: status as any } : {},
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      include: {
        listing: { select: { id: true, brandName: true, slug: true, email: true, userId: true } },
        assignment: { select: { id: true, packageNameSnapshot: true, retailerEmail: true, status: true } },
      },
      take: 150,
    });

    return NextResponse.json({ success: true, tasks });
  } catch (err: any) {
    console.error('[GET /api/super-admin/expo/fulfilment]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// PATCH /api/super-admin/expo/fulfilment
export async function PATCH(req: Request) {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Task ID is required.' }, { status: 400 });
    }

    const existing = await prisma.externalServiceTask.findUnique({
      where: { id },
      include: { listing: { select: { userId: true, brandName: true } } },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Fulfilment task not found.' }, { status: 404 });
    }

    const validStatuses = ['PENDING', 'IN_PROGRESS', 'LIVE', 'COMPLETED'] as const;
    const status = validStatuses.includes(body.status) ? body.status : existing.status;
    const completedCount =
      body.completedCount !== undefined
        ? Math.max(0, Math.round(Number(body.completedCount) || 0))
        : existing.completedCount;
    const proofUrls = Array.isArray(body.proofUrls)
      ? body.proofUrls.map((u: unknown) => String(u).trim()).filter(Boolean)
      : existing.proofUrls;

    const updated = await prisma.externalServiceTask.update({
      where: { id },
      data: {
        status,
        completedCount,
        proofUrls: proofUrls as any,
        adminNotes: body.adminNotes !== undefined ? (body.adminNotes ? String(body.adminNotes) : null) : existing.adminNotes,
      },
    });

    if (existing.listing?.userId && (status === 'LIVE' || status === 'COMPLETED')) {
      await createSystemNotification({
        userId: existing.listing.userId,
        type: 'expo_service_update',
        title: `${existing.serviceType.replace(/_/g, ' ')} Update`,
        body: `Your ${existing.listing.brandName} service status is now ${status} (${completedCount}/${existing.quotaTarget}).`,
        link: '/expo/dashboard?section=package-details',
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, task: updated });
  } catch (err: any) {
    console.error('[PATCH /api/super-admin/expo/fulfilment]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
