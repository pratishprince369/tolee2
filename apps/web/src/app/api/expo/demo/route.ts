import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { ensureDefaultExpoPackages, normalizeEntitlements } from '@/lib/expoEntitlements';
import {
  EXPO_DEMO_COOKIE,
  ensureExpoDemoProvisioned,
  signExpoDemoSessionToken,
  switchDemoPackageTier,
  verifyExpoDemoSessionToken,
} from '@/lib/expoDemoService';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';
import { decryptSecret } from '@/lib/expoEntitlements';

export const dynamic = 'force-dynamic';

// GET /api/expo/demo — Non-sensitive demo status + active package metadata.
// Passwords are only returned when called by an authenticated Super Admin session.
export async function GET() {
  try {
    await ensureDefaultExpoPackages();
    const demo = await ensureExpoDemoProvisioned();
    const cookieStore = cookies();
    const saToken = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
    const isSuperAdmin = Boolean(saToken && verifySuperAdminToken(saToken));
    const demoToken = verifyExpoDemoSessionToken(cookieStore.get(EXPO_DEMO_COOKIE)?.value);

    const packages = await prisma.expoPackage.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
    });

    const activePkg =
      packages.find((p) => p.id === demo.config?.demoPackageId) ||
      packages.find((p) => p.id === demo.listing.packageId) ||
      packages[0] ||
      null;

    return NextResponse.json({
      success: true,
      isEnabled: demo.config?.isEnabled ?? true,
      demoEmail: demo.user.email,
      demoListingSlug: demo.listing.slug,
      demoBusinessName: demo.listing.brandName,
      activePackage: activePkg
        ? {
            id: activePkg.id,
            slug: activePkg.slug,
            name: activePkg.name,
            tier: activePkg.tier,
            price: activePkg.price,
          }
        : null,
      hasActiveDemoSession: Boolean(demoToken),
      isSuperAdmin,
      // Authorized Super Admin only: never expose demo credentials to unauthenticated callers
      ...(isSuperAdmin
        ? {
            authorizedCredentials: {
              email: demo.user.email,
              password: decryptSecret(demo.config?.encryptedPassword) || null,
            },
          }
        : {}),
      packages: packages.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        tier: p.tier,
        description: p.description,
        price: p.price,
        renewalPrice: p.renewalPrice,
        durationDays: p.durationDays,
        features: p.features,
        entitlements: normalizeEntitlements(p.entitlements),
      })),
    });
  } catch (err: any) {
    console.error('[GET /api/expo/demo]:', err);
    return NextResponse.json({ success: false, error: 'Failed to load demo configuration.' }, { status: 500 });
  }
}

// POST /api/expo/demo — Controlled demo session lifecycle, telemetry & consented sales lead capture
export async function POST(req: Request) {
  try {
    const ip = getClientIp();
    if (apiRateLimiter.isRateLimited(`expo_demo_${ip}`)) {
      return createRateLimitResponse(60);
    }

    const body = await req.json();
    const action = String(body.action || '');
    const demo = await ensureExpoDemoProvisioned();

    if (action === 'EXIT_DEMO_SESSION') {
      const token = verifyExpoDemoSessionToken(cookies().get(EXPO_DEMO_COOKIE)?.value);
      if (token?.demoSessionId) {
        await prisma.expoDemoSession.updateMany({
          where: { id: token.demoSessionId },
          data: { status: 'COMPLETED', endedAt: new Date(), lastActivityAt: new Date() },
        }).catch(() => {});
      }
      const res = NextResponse.json({ success: true });
      res.cookies.delete(EXPO_DEMO_COOKIE);
      return res;
    }

    if (!demo.config?.isEnabled) {
      return NextResponse.json(
        { success: false, error: 'Live Demo mode is currently disabled by Super Admin.' },
        { status: 403 }
      );
    }

    if (action === 'START_DEMO_SESSION') {
      const salespersonName = body.salespersonName ? String(body.salespersonName).trim().slice(0, 80) : null;
      const salespersonId = body.salespersonId ? String(body.salespersonId).trim().slice(0, 60) : null;
      const entryMode = body.entryMode === 'DEMO_CREDENTIALS' ? 'DEMO_CREDENTIALS' : 'CONTROLLED_SESSION';

      if (body.packageSlug) {
        await switchDemoPackageTier(String(body.packageSlug), salespersonId || 'sales-demo');
      }

      const activePkg = demo.config?.demoPackageId
        ? await prisma.expoPackage.findUnique({ where: { id: demo.config.demoPackageId }, select: { slug: true } })
        : null;

      const demoSession = await prisma.expoDemoSession.create({
        data: {
          salespersonId,
          salespersonName,
          visitorIp: ip,
          entryMode,
          packageViewed: String(body.packageSlug || activePkg?.slug || 'platinum'),
          sectionsVisited: ['overview'],
          status: 'ACTIVE',
        },
      });

      const signedToken = signExpoDemoSessionToken({
        demoUserId: demo.user.id,
        demoListingId: demo.listing.id,
        demoSessionId: demoSession.id,
        salespersonId,
      });

      const res = NextResponse.json({
        success: true,
        sessionId: demoSession.id,
        redirectUrl: `/expo/dashboard?demo=1${body.tour ? '&tour=1' : ''}`,
      });
      res.cookies.set(EXPO_DEMO_COOKIE, signedToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 6 * 60 * 60,
        path: '/',
      });
      return res;
    }

    if (action === 'TRACK_EVENT') {
      const token = verifyExpoDemoSessionToken(cookies().get(EXPO_DEMO_COOKIE)?.value);
      const sessionId = String(body.sessionId || token?.demoSessionId || '').trim();
      if (!sessionId) {
        return NextResponse.json({ success: true, tracked: false });
      }

      const existing = await prisma.expoDemoSession.findUnique({
        where: { id: sessionId },
        select: { sectionsVisited: true },
      });
      if (!existing) {
        return NextResponse.json({ success: true, tracked: false });
      }

      const nextSections = body.section
        ? Array.from(new Set([...(existing.sectionsVisited || []), String(body.section).slice(0, 50)]))
        : existing.sectionsVisited;

      await prisma.expoDemoSession.update({
        where: { id: sessionId },
        data: {
          sectionsVisited: nextSections,
          ...(body.packageViewed && { packageViewed: String(body.packageViewed).slice(0, 40) }),
          ...(body.openedMicrosite ? { openedMicrosite: true } : {}),
          ...(body.status === 'COMPLETED' || body.status === 'ABANDONED'
            ? { status: body.status, endedAt: new Date() }
            : {}),
          lastActivityAt: new Date(),
        },
      });

      return NextResponse.json({ success: true, tracked: true });
    }

    if (action === 'SWITCH_PACKAGE') {
      const token = verifyExpoDemoSessionToken(cookies().get(EXPO_DEMO_COOKIE)?.value);
      if (!token) {
        return NextResponse.json({ success: false, error: 'Active demo session required.' }, { status: 401 });
      }
      const packageSlug = String(body.packageSlug || '').trim();
      if (!packageSlug) {
        return NextResponse.json({ success: false, error: 'Package slug is required.' }, { status: 400 });
      }
      const pkg = await switchDemoPackageTier(packageSlug, token.salespersonId || 'sales-demo');
      if (token.demoSessionId) {
        await prisma.expoDemoSession.updateMany({
          where: { id: token.demoSessionId },
          data: { packageViewed: pkg.slug, lastActivityAt: new Date() },
        }).catch(() => {});
      }
      return NextResponse.json({ success: true, package: { id: pkg.id, slug: pkg.slug, name: pkg.name, tier: pkg.tier } });
    }

    if (action === 'CAPTURE_SALES_LEAD') {
      const shopName = String(body.shopName || '').trim();
      const ownerName = String(body.ownerName || '').trim();
      const phone = String(body.phone || '').trim();
      const city = String(body.city || '').trim();
      const consentGiven = Boolean(body.consentGiven);

      if (!shopName || !ownerName || !phone || !city) {
        return NextResponse.json(
          { success: false, error: 'Shop Name, Owner Name, Mobile Number, and City are required.' },
          { status: 400 }
        );
      }
      if (!consentGiven) {
        return NextResponse.json(
          { success: false, error: 'Shop owner consent is required before saving follow-up contact.' },
          { status: 400 }
        );
      }

      const token = verifyExpoDemoSessionToken(cookies().get(EXPO_DEMO_COOKIE)?.value);
      const lead = await prisma.expoDemoSalesLead.create({
        data: {
          sessionId: token?.demoSessionId || null,
          salespersonId: body.salespersonId ? String(body.salespersonId).trim() : token?.salespersonId || null,
          salespersonName: body.salespersonName ? String(body.salespersonName).trim() : null,
          shopName,
          ownerName,
          phone,
          email: body.email ? String(body.email).trim().toLowerCase() : null,
          city,
          interestedPackage: body.interestedPackage ? String(body.interestedPackage).trim() : null,
          consentGiven: true,
          notes: body.notes ? String(body.notes).trim() : null,
        },
      });

      if (token?.demoSessionId) {
        await prisma.expoDemoSession.updateMany({
          where: { id: token.demoSessionId },
          data: { leadCaptured: true, lastActivityAt: new Date() },
        }).catch(() => {});
      }

      return NextResponse.json({ success: true, lead }, { status: 201 });
    }

    return NextResponse.json({ success: false, error: 'Unsupported demo action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/expo/demo]:', err);
    return NextResponse.json({ success: false, error: err.message || 'Demo operation failed.' }, { status: 500 });
  }
}
