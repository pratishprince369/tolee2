import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { assignPackageToRetailer } from '@/lib/expoAssignmentService';

export const dynamic = 'force-dynamic';

function checkSuperAdmin() {
  const cookieStore = cookies();
  const token = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  if (!token) return null;
  return verifySuperAdminToken(token);
}

// GET /api/super-admin/expo/assignments
export async function GET(req: Request) {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const status = (searchParams.get('status') || '').trim();

    const where: any = {};
    if (status && status !== 'ALL') {
      where.status = status;
    }
    if (q) {
      where.OR = [
        { retailerEmail: { contains: q, mode: 'insensitive' } },
        { businessName: { contains: q, mode: 'insensitive' } },
        { packageNameSnapshot: { contains: q, mode: 'insensitive' } },
      ];
    }

    const assignments = await prisma.expoPackageAssignment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, email: true, username: true, role: true } },
        listing: { select: { id: true, brandName: true, slug: true, status: true, packageExpiryDate: true } },
        package: { select: { id: true, name: true, slug: true, tier: true, price: true, renewalPrice: true, durationDays: true } },
        payments: { orderBy: { receivedDate: 'desc' } },
        pendingInvite: true,
        externalServices: true,
        auditLogs: { orderBy: { createdAt: 'desc' }, take: 15 },
      },
      take: 100,
    });

    return NextResponse.json({ success: true, assignments });
  } catch (err: any) {
    console.error('[GET /api/super-admin/expo/assignments]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/super-admin/expo/assignments
export async function POST(req: Request) {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const validMethods = ['CASH', 'BANK_TRANSFER', 'UPI', 'OTHER'] as const;
    const paymentMethod = validMethods.includes(body.paymentMethod) ? body.paymentMethod : 'CASH';

    const result = await assignPackageToRetailer({
      retailerEmail: String(body.retailerEmail || ''),
      businessName: String(body.businessName || ''),
      businessCategory: String(body.businessCategory || 'general'),
      packageId: String(body.packageId || ''),
      amountPaid: Number(body.amountPaid ?? 0),
      paymentMethod,
      referenceNumber: body.referenceNumber ? String(body.referenceNumber) : undefined,
      receiptNumber: body.receiptNumber ? String(body.receiptNumber) : undefined,
      paymentReceivedDate: body.paymentReceivedDate ? String(body.paymentReceivedDate) : undefined,
      activationDate: body.activationDate ? String(body.activationDate) : undefined,
      expiryDate: body.expiryDate ? String(body.expiryDate) : undefined,
      notes: body.notes ? String(body.notes) : undefined,
      assignedByEmail: admin.email || 'SUPER_ADMIN',
    });

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (err: any) {
    console.error('[POST /api/super-admin/expo/assignments]:', err);
    return NextResponse.json({ success: false, error: err.message || 'Assignment failed' }, { status: 400 });
  }
}
