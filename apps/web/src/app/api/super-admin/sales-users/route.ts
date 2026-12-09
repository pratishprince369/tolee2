import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { SUPER_ADMIN_COOKIE, verifySuperAdminToken } from '@/lib/superAdminAuth';

export const dynamic = 'force-dynamic';

function requireSuperAdmin() {
  const token = cookies().get(SUPER_ADMIN_COOKIE)?.value;
  return Boolean(token && verifySuperAdminToken(token));
}

export async function GET(req: NextRequest) {
  if (!requireSuperAdmin()) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const lookupEmail = String(req.nextUrl.searchParams.get('lookupEmail') || '').trim().toLowerCase();
  if (lookupEmail) {
    const user = await prisma.user.findUnique({
      where: { email: lookupEmail },
      select: { id: true, name: true, email: true, role: true },
    });
    const profile = user
      ? await prisma.salesProfile.findUnique({ where: { userId: user.id } })
      : null;
    return NextResponse.json({ success: true, user, profile });
  }

  const [profiles, customers, links] = await Promise.all([
    prisma.salesProfile.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.salesCustomer.findMany({ orderBy: { createdAt: 'desc' }, take: 500 }),
    prisma.salesPaymentLink.findMany({
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: {
        id: true,
        token: true,
        salesUserId: true,
        customerEmail: true,
        durationMonths: true,
        amount: true,
        status: true,
        isRenewal: true,
        paidAt: true,
        createdAt: true,
      },
    }),
  ]);

  const enriched = profiles.map((p) => {
    const myCustomers = customers.filter((c) => c.salesUserId === p.userId);
    const totalSales = myCustomers.reduce((s, c) => s + Number(c.totalPaid || 0), 0);
    const commissionEarned = Number(((totalSales * Number(p.commissionPct || 0)) / 100).toFixed(2));
    return {
      ...p,
      customerCount: myCustomers.length,
      totalSales,
      commissionEarned,
    };
  });

  return NextResponse.json({
    success: true,
    salesUsers: enriched,
    customers,
    links,
  });
}

export async function POST(req: NextRequest) {
  if (!requireSuperAdmin()) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const commissionPct = Math.max(0, Math.min(100, Number(body.commissionPct ?? 10)));
    const grantExisting = Boolean(body.grantExisting);
    const keepExistingPassword = Boolean(body.keepExistingPassword);

    if (!email || !email.includes('@')) {
      return NextResponse.json({ success: false, error: 'Valid email is required.' }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, role: true, email_verified: true, passwordHash: true },
    });

    if (existing) {
      if (!grantExisting) {
        return NextResponse.json(
          {
            success: false,
            userExists: true,
            existingUser: { name: existing.name, email: existing.email, role: existing.role },
            error: 'A user with this email already exists. Use "Give Sales Access to Existing User" below.',
          },
          { status: 409 }
        );
      }

      if (!keepExistingPassword && password.length < 6) {
        return NextResponse.json(
          { success: false, error: 'Enter a new password (min 6 chars) or check "Keep existing password".' },
          { status: 400 }
        );
      }
      if (keepExistingPassword && !existing.passwordHash) {
        return NextResponse.json(
          { success: false, error: 'This existing user has no password set (e.g. Google login). Please set a password (min 6 chars).' },
          { status: 400 }
        );
      }

      const newHash = !keepExistingPassword && password.length >= 6 ? await bcrypt.hash(password, 10) : null;
      const finalName = name || existing.name || email.split('@')[0];

      const granted = await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: existing.id },
          data: {
            role: 'SALES',
            isSuspended: false,
            email_verified: existing.email_verified || new Date(),
            ...(name ? { name } : {}),
            ...(newHash ? { passwordHash: newHash } : {}),
          },
        });
        return tx.salesProfile.upsert({
          where: { userId: existing.id },
          update: { name: finalName, email, commissionPct, isActive: true },
          create: {
            userId: existing.id,
            name: finalName,
            email,
            commissionPct,
            isActive: true,
            createdByAdminId: 'SUPER_ADMIN',
          },
        });
      });

      return NextResponse.json({ success: true, salesUser: granted, grantedExisting: true });
    }

    if (!name || password.length < 6) {
      return NextResponse.json(
        { success: false, error: 'Name, valid email, and password (min 6 chars) are required.' },
        { status: 400 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          username: `sales_${email.split('@')[0].replace(/[^a-z0-9]/gi, '').slice(0, 14)}_${Date.now().toString(36).slice(-4)}`,
          passwordHash,
          role: 'SALES',
          email_verified: new Date(),
        },
        select: { id: true, name: true, email: true, role: true },
      });

      const profile = await tx.salesProfile.create({
        data: {
          userId: user.id,
          name,
          email,
          commissionPct,
          isActive: true,
          createdByAdminId: 'SUPER_ADMIN',
        },
      });
      return profile;
    });

    return NextResponse.json({ success: true, salesUser: created });
  } catch (err: any) {
    console.error('[POST /api/super-admin/sales-users]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to create sales user.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!requireSuperAdmin()) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Sales user id required.' }, { status: 400 });
    }

    const profile = await prisma.salesProfile.findUnique({ where: { id } });
    if (!profile) {
      return NextResponse.json({ success: false, error: 'Sales user not found.' }, { status: 404 });
    }

    const nextActive = typeof body.isActive === 'boolean' ? body.isActive : profile.isActive;
    const nextCommission =
      body.commissionPct !== undefined
        ? Math.max(0, Math.min(100, Number(body.commissionPct)))
        : profile.commissionPct;

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.salesProfile.update({
        where: { id },
        data: { isActive: nextActive, commissionPct: nextCommission },
      });
      await tx.user.update({
        where: { id: profile.userId },
        data: { isSuspended: !nextActive },
      });
      return p;
    });

    return NextResponse.json({ success: true, salesUser: updated });
  } catch (err: any) {
    console.error('[PATCH /api/super-admin/sales-users]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to update sales user.' }, { status: 500 });
  }
}
