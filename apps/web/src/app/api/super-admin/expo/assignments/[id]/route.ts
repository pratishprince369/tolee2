import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { normalizeEntitlements } from '@/lib/expoEntitlements';
import { syncExternalServiceTasks } from '@/lib/expoAssignmentService';
import { createSystemNotification } from '@/lib/notification-service';

export const dynamic = 'force-dynamic';

function checkSuperAdmin() {
  const cookieStore = cookies();
  const token = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  if (!token) return null;
  return verifySuperAdminToken(token);
}

// PATCH /api/super-admin/expo/assignments/[id]
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const assignment = await prisma.expoPackageAssignment.findUnique({
      where: { id: params.id },
      include: { package: true, listing: true },
    });

    if (!assignment) {
      return NextResponse.json({ success: false, error: 'Assignment not found.' }, { status: 404 });
    }

    const body = await req.json();
    const action = String(body.action || 'EDIT').toUpperCase();
    const actor = admin.email || 'SUPER_ADMIN';
    const note = body.note ? String(body.note).trim() : null;

    const beforeState = {
      status: assignment.status,
      packageId: assignment.packageId,
      packageName: assignment.packageNameSnapshot,
      amountConfigured: assignment.amountConfigured,
      activationDate: assignment.activationDate,
      expiryDate: assignment.expiryDate,
    };

    const updateData: any = {};

    if (action === 'ADD_PAYMENT') {
      const validMethods = ['CASH', 'BANK_TRANSFER', 'UPI', 'OTHER'] as const;
      const paymentMethod = validMethods.includes(body.paymentMethod) ? body.paymentMethod : 'CASH';
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount < 0) {
        return NextResponse.json({ success: false, error: 'Valid payment amount required.' }, { status: 400 });
      }
      await prisma.expoPaymentRecord.create({
        data: {
          assignmentId: assignment.id,
          amount,
          paymentMethod,
          referenceNumber: body.referenceNumber ? String(body.referenceNumber).trim() : null,
          receiptNumber: body.receiptNumber ? String(body.receiptNumber).trim() : null,
          receivedDate: body.receivedDate ? new Date(body.receivedDate) : new Date(),
          recordedByEmail: actor,
          notes: note,
        },
      });
    } else if (action === 'CHANGE_PACKAGE') {
      const nextPkg = await prisma.expoPackage.findUnique({ where: { id: String(body.packageId || '') } });
      if (!nextPkg) {
        return NextResponse.json({ success: false, error: 'Target package not found.' }, { status: 404 });
      }
      const nextEntitlements = normalizeEntitlements(nextPkg.entitlements);
      updateData.packageId = nextPkg.id;
      updateData.packageNameSnapshot = nextPkg.name;
      updateData.packageTierSnapshot = nextPkg.tier;
      updateData.entitlementsSnapshot = nextEntitlements as any;
      if (body.amountConfigured !== undefined) {
        updateData.amountConfigured = Math.max(0, Number(body.amountConfigured) || 0);
      }
      if (assignment.listingId) {
        await prisma.expoListing.update({
          where: { id: assignment.listingId },
          data: { packageId: nextPkg.id },
        });
        await syncExternalServiceTasks({
          assignmentId: assignment.id,
          listingId: assignment.listingId,
          entitlements: nextEntitlements,
        });
      }
    } else if (action === 'SUSPEND') {
      updateData.status = 'SUSPENDED';
      updateData.suspendedAt = new Date();
      updateData.suspensionReason = note || 'Suspended by Super Admin';
    } else if (action === 'REACTIVATE') {
      updateData.status = assignment.userId ? 'ACTIVE' : 'PENDING_CLAIM';
      updateData.suspendedAt = null;
      updateData.suspensionReason = null;
      updateData.cancelledAt = null;
    } else if (action === 'RENEW') {
      const durationDays = Number(body.durationDays) || assignment.package?.durationDays || 365;
      const baseDate = assignment.expiryDate && new Date(assignment.expiryDate) > new Date()
        ? new Date(assignment.expiryDate)
        : new Date();
      const nextExpiry = new Date(baseDate.getTime() + durationDays * 24 * 60 * 60 * 1000);
      const graceDays = assignment.package?.gracePeriodDays ?? 7;
      updateData.status = assignment.userId ? 'ACTIVE' : 'PENDING_CLAIM';
      updateData.expiryDate = nextExpiry;
      updateData.graceUntil = new Date(nextExpiry.getTime() + graceDays * 24 * 60 * 60 * 1000);
      updateData.reminderSentDays = [];

      if (body.amountPaid !== undefined && Number(body.amountPaid) >= 0) {
        const validMethods = ['CASH', 'BANK_TRANSFER', 'UPI', 'OTHER'] as const;
        await prisma.expoPaymentRecord.create({
          data: {
            assignmentId: assignment.id,
            amount: Number(body.amountPaid),
            paymentMethod: validMethods.includes(body.paymentMethod) ? body.paymentMethod : 'CASH',
            referenceNumber: body.referenceNumber ? String(body.referenceNumber).trim() : null,
            receiptNumber: body.receiptNumber ? String(body.receiptNumber).trim() : null,
            receivedDate: body.receivedDate ? new Date(body.receivedDate) : new Date(),
            recordedByEmail: actor,
            notes: note || 'Package renewal payment',
          },
        });
      }
    } else if (action === 'EXTEND_EXPIRY') {
      const nextExpiry = body.expiryDate
        ? new Date(body.expiryDate)
        : assignment.expiryDate
          ? new Date(new Date(assignment.expiryDate).getTime() + (Number(body.extraDays || 30) * 24 * 60 * 60 * 1000))
          : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const graceDays = assignment.package?.gracePeriodDays ?? 7;
      updateData.expiryDate = nextExpiry;
      updateData.graceUntil = new Date(nextExpiry.getTime() + graceDays * 24 * 60 * 60 * 1000);
      if (assignment.status === 'EXPIRED' && nextExpiry > new Date() && assignment.userId) {
        updateData.status = 'ACTIVE';
      }
    } else if (action === 'CANCEL') {
      updateData.status = 'CANCELLED';
      updateData.cancelledAt = new Date();
    } else {
      // EDIT metadata/notes/dates
      if (body.businessName !== undefined) updateData.businessName = String(body.businessName).trim();
      if (body.businessCategory !== undefined) updateData.businessCategory = String(body.businessCategory).trim();
      if (body.notes !== undefined) updateData.notes = body.notes ? String(body.notes).trim() : null;
      if (body.amountConfigured !== undefined) updateData.amountConfigured = Math.max(0, Number(body.amountConfigured) || 0);
      if (body.activationDate) updateData.activationDate = new Date(body.activationDate);
      if (body.expiryDate) {
        const exp = new Date(body.expiryDate);
        updateData.expiryDate = exp;
        updateData.graceUntil = new Date(exp.getTime() + (assignment.package?.gracePeriodDays ?? 7) * 24 * 60 * 60 * 1000);
      }
    }

    const updated = Object.keys(updateData).length > 0
      ? await prisma.expoPackageAssignment.update({
          where: { id: assignment.id },
          data: updateData,
          include: {
            package: true,
            payments: { orderBy: { receivedDate: 'desc' } },
            listing: true,
          },
        })
      : await prisma.expoPackageAssignment.findUnique({
          where: { id: assignment.id },
          include: {
            package: true,
            payments: { orderBy: { receivedDate: 'desc' } },
            listing: true,
          },
        });

    if (updateData.expiryDate && assignment.listingId) {
      await prisma.expoListing.update({
        where: { id: assignment.listingId },
        data: { packageExpiryDate: updateData.expiryDate },
      }).catch(() => {});
    }

    await prisma.expoAssignmentAuditLog.create({
      data: {
        assignmentId: assignment.id,
        action,
        actorEmailOrId: actor,
        beforeState,
        afterState: {
          status: updated?.status,
          packageId: updated?.packageId,
          packageName: updated?.packageNameSnapshot,
          amountConfigured: updated?.amountConfigured,
          activationDate: updated?.activationDate,
          expiryDate: updated?.expiryDate,
        },
        note,
      },
    });

    if (assignment.userId && ['SUSPEND', 'REACTIVATE', 'RENEW', 'EXTEND_EXPIRY', 'CHANGE_PACKAGE', 'CANCEL'].includes(action)) {
      await createSystemNotification({
        userId: assignment.userId,
        type: 'expo_package_updated',
        title: `Tolee Expo Package Updated (${action})`,
        body: `Your ${updated?.packageNameSnapshot || 'Expo'} package status is now ${updated?.status}.`,
        link: '/expo/dashboard',
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, assignment: updated });
  } catch (err: any) {
    console.error('[PATCH /api/super-admin/expo/assignments/[id]]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
