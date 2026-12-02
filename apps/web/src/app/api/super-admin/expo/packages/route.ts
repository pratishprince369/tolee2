import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { ensureDefaultExpoPackages, normalizeEntitlements } from '@/lib/expoEntitlements';

export const dynamic = 'force-dynamic';

function checkSuperAdmin() {
  const cookieStore = cookies();
  const token = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  if (!token) return null;
  return verifySuperAdminToken(token);
}

// GET /api/super-admin/expo/packages
export async function GET() {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    await ensureDefaultExpoPackages();

    const packages = await prisma.expoPackage.findMany({
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
      include: {
        _count: {
          select: {
            assignments: true,
            listings: true,
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      packages: packages.map((p) => ({
        ...p,
        entitlements: normalizeEntitlements(p.entitlements),
      })),
    });
  } catch (err: any) {
    console.error('[GET /api/super-admin/expo/packages]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/super-admin/expo/packages
export async function POST(req: Request) {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    if (!name) {
      return NextResponse.json({ success: false, error: 'Package name is required.' }, { status: 400 });
    }

    const slug = (
      String(body.slug || name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || `pkg-${Date.now()}`
    );

    const existing = await prisma.expoPackage.findUnique({ where: { slug } });
    if (existing) {
      return NextResponse.json({ success: false, error: `Package slug "${slug}" already exists.` }, { status: 409 });
    }

    const validTiers = ['VIP', 'PLATINUM', 'DIAMOND', 'GOLD', 'SILVER', 'STANDARD'] as const;
    const tier = validTiers.includes(body.tier) ? body.tier : 'STANDARD';
    const price = Math.max(0, Number(body.price) || 0);
    const renewalPrice =
      body.renewalPrice !== undefined && body.renewalPrice !== null && body.renewalPrice !== ''
        ? Math.max(0, Number(body.renewalPrice) || 0)
        : price;
    const durationDays = Math.max(1, Math.round(Number(body.durationDays) || 365));
    const entitlements = normalizeEntitlements(body.entitlements);
    const features = Array.isArray(body.features)
      ? body.features.map((f: unknown) => String(f).trim()).filter(Boolean)
      : [];

    const created = await prisma.expoPackage.create({
      data: {
        name,
        slug,
        tier,
        description: body.description ? String(body.description).trim() : null,
        price,
        renewalPrice,
        durationDays,
        gracePeriodDays: Math.max(0, Math.round(Number(body.gracePeriodDays ?? 7))),
        expiryMode: body.expiryMode === 'HIDDEN' ? 'HIDDEN' : 'READ_ONLY',
        sortOrder: Math.round(Number(body.sortOrder ?? 10)),
        defaultPriority: Math.round(Number(body.defaultPriority ?? 50)),
        isActive: body.isActive !== false,
        features,
        entitlements: entitlements as any,
      },
    });

    return NextResponse.json({ success: true, package: created }, { status: 201 });
  } catch (err: any) {
    console.error('[POST /api/super-admin/expo/packages]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// PATCH /api/super-admin/expo/packages — Dynamic Pricing, Validity & Entitlement Editor
export async function PATCH(req: Request) {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Package ID is required.' }, { status: 400 });
    }

    const existing = await prisma.expoPackage.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Package not found.' }, { status: 404 });
    }

    const validTiers = ['VIP', 'PLATINUM', 'DIAMOND', 'GOLD', 'SILVER', 'STANDARD'] as const;
    const updateData: any = {};

    if (body.name !== undefined) updateData.name = String(body.name).trim() || existing.name;
    if (body.description !== undefined) updateData.description = body.description ? String(body.description).trim() : null;
    if (body.tier !== undefined && validTiers.includes(body.tier)) updateData.tier = body.tier;
    if (body.price !== undefined) updateData.price = Math.max(0, Number(body.price));
    if (body.renewalPrice !== undefined) {
      updateData.renewalPrice =
        body.renewalPrice === null || body.renewalPrice === ''
          ? null
          : Math.max(0, Number(body.renewalPrice));
    }
    if (body.durationDays !== undefined) updateData.durationDays = Math.max(1, Math.round(Number(body.durationDays) || 365));
    if (body.gracePeriodDays !== undefined) updateData.gracePeriodDays = Math.max(0, Math.round(Number(body.gracePeriodDays) || 0));
    if (body.expiryMode !== undefined) updateData.expiryMode = body.expiryMode === 'HIDDEN' ? 'HIDDEN' : 'READ_ONLY';
    if (body.sortOrder !== undefined) updateData.sortOrder = Math.round(Number(body.sortOrder) || 0);
    if (body.defaultPriority !== undefined) updateData.defaultPriority = Math.round(Number(body.defaultPriority) || 50);
    if (body.isActive !== undefined) updateData.isActive = Boolean(body.isActive);
    if (Array.isArray(body.features)) {
      updateData.features = body.features.map((f: unknown) => String(f).trim()).filter(Boolean);
    }
    if (body.entitlements !== undefined) {
      updateData.entitlements = normalizeEntitlements(body.entitlements);
    }

    const updated = await prisma.expoPackage.update({
      where: { id },
      data: updateData,
    });

    // Optional explicit propagation to active assignments if requested by Super Admin
    if (body.syncActiveAssignments && updateData.entitlements) {
      await prisma.expoPackageAssignment.updateMany({
        where: { packageId: id, status: 'ACTIVE' },
        data: { entitlementsSnapshot: updateData.entitlements },
      });
    }

    return NextResponse.json({
      success: true,
      package: {
        ...updated,
        entitlements: normalizeEntitlements(updated.entitlements),
      },
    });
  } catch (err: any) {
    console.error('[PATCH /api/super-admin/expo/packages]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
