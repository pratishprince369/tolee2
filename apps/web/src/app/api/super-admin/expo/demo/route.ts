import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { decryptSecret } from '@/lib/expoEntitlements';
import {
  ensureExpoDemoProvisioned,
  resetDemoPassword,
  switchDemoPackageTier,
} from '@/lib/expoDemoService';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function checkSuperAdmin() {
  const cookieStore = cookies();
  const token = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  if (!token) return null;
  return verifySuperAdminToken(token);
}

// GET /api/super-admin/expo/demo — Full Super Admin Demo overview, credentials, sessions & sales leads
export async function GET() {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const demo = await ensureExpoDemoProvisioned({ adminEmail: admin.email });
    const [listing, sessions, salesLeads, loginActivity, packages] = await Promise.all([
      prisma.expoListing.findUnique({
        where: { id: demo.listing.id },
        include: {
          package: true,
          qrStandee: true,
          microsite: {
            include: {
              products: { orderBy: { sortOrder: 'asc' } },
              _count: { select: { products: true, gallery: true } },
            },
          },
          _count: {
            select: { enquiries: true, customers: true, scratchCards: true },
          },
        },
      }),
      prisma.expoDemoSession.findMany({
        orderBy: { startedAt: 'desc' },
        take: 40,
      }),
      prisma.expoDemoSalesLead.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      prisma.user.findUnique({
        where: { id: demo.user.id },
        select: {
          lastLoginAt: true,
          lastLoginIp: true,
          lastLoginDevice: true,
        },
      }),
      prisma.expoPackage.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
        select: { id: true, slug: true, name: true, tier: true, price: true },
      }),
    ]);

    return NextResponse.json({
      success: true,
      config: {
        isEnabled: demo.config?.isEnabled ?? true,
        demoEmail: demo.user.email,
        demoPassword: decryptSecret(demo.config?.encryptedPassword) || null,
        demoPackageId: demo.config?.demoPackageId || listing?.packageId || null,
        lastResetAt: demo.config?.lastResetAt || null,
        lastPasswordResetAt: demo.config?.lastPasswordResetAt || null,
        updatedByAdmin: demo.config?.updatedByAdmin || null,
      },
      loginActivity,
      listing,
      packages,
      sessions,
      salesLeads,
    });
  } catch (err: any) {
    console.error('[GET /api/super-admin/expo/demo]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/super-admin/expo/demo — Super Admin Demo management actions
export async function POST(req: Request) {
  try {
    const ip = getClientIp();
    if (apiRateLimiter.isRateLimited(`sa_demo_${ip}`)) {
      return createRateLimitResponse(60);
    }

    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body.action || '');
    const demo = await ensureExpoDemoProvisioned({ adminEmail: admin.email });

    if (action === 'RESET_DEMO_DATA') {
      const result = await ensureExpoDemoProvisioned({
        forceReset: true,
        packageSlug: body.packageSlug ? String(body.packageSlug) : undefined,
        adminEmail: admin.email,
      });

      await prisma.expoActivityLog.create({
        data: {
          listingId: result.listing.id,
          action: 'DEMO_DATA_RESET',
          performedBy: admin.email || 'SUPER_ADMIN',
          role: 'SUPER_ADMIN',
          details: { resetAt: new Date().toISOString() },
        },
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        message: 'Demo data restored to pristine sample state without touching production records.',
        listingId: result.listing.id,
      });
    }

    if (action === 'RESET_PASSWORD') {
      const updated = await resetDemoPassword(admin.email || 'SUPER_ADMIN');
      await prisma.expoActivityLog.create({
        data: {
          listingId: demo.listing.id,
          action: 'DEMO_PASSWORD_RESET',
          performedBy: admin.email || 'SUPER_ADMIN',
          role: 'SUPER_ADMIN',
          details: { resetAt: new Date().toISOString() },
        },
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        email: updated.email,
        plainPassword: updated.plainPassword,
        lastPasswordResetAt: updated.lastPasswordResetAt,
      });
    }

    if (action === 'TOGGLE_ENABLED') {
      const isEnabled = Boolean(body.isEnabled);
      const updated = await prisma.expoDemoConfig.update({
        where: { id: 'default' },
        data: { isEnabled, updatedByAdmin: admin.email || 'SUPER_ADMIN' },
      });
      await prisma.expoActivityLog.create({
        data: {
          listingId: demo.listing.id,
          action: isEnabled ? 'DEMO_ENABLED' : 'DEMO_DISABLED',
          performedBy: admin.email || 'SUPER_ADMIN',
          role: 'SUPER_ADMIN',
        },
      }).catch(() => {});

      return NextResponse.json({ success: true, isEnabled: updated.isEnabled });
    }

    if (action === 'SET_PACKAGE') {
      const packageSlug = String(body.packageSlug || '').trim();
      if (!packageSlug) {
        return NextResponse.json({ success: false, error: 'Package is required' }, { status: 400 });
      }
      const pkg = await switchDemoPackageTier(packageSlug, admin.email || 'SUPER_ADMIN');
      return NextResponse.json({ success: true, package: pkg });
    }

    if (action === 'UPDATE_SAMPLE_BUSINESS') {
      const updated = await prisma.expoListing.update({
        where: { id: demo.listing.id },
        data: {
          ...(body.brandName && { brandName: String(body.brandName).trim() }),
          ...(body.shortDescription && { shortDescription: String(body.shortDescription).trim() }),
          ...(body.city && { city: String(body.city).trim() }),
          ...(body.state && { state: String(body.state).trim() }),
          ...(body.offerLabel && { offerLabel: String(body.offerLabel).trim() }),
        },
      });
      return NextResponse.json({ success: true, listing: updated });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/super-admin/expo/demo]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
