import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureDefaultExpoPackages, normalizeEntitlements } from '@/lib/expoEntitlements';

export const dynamic = 'force-dynamic';

// GET /api/expo/packages — public active packages managed by Super Admin
export async function GET() {
  try {
    await ensureDefaultExpoPackages();

    const packages = await prisma.expoPackage.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
    });

    return NextResponse.json({
      success: true,
      packages: packages.map((p) => ({
        ...p,
        entitlements: normalizeEntitlements(p.entitlements),
      })),
    });
  } catch (err: any) {
    console.error('[GET /api/expo/packages]:', err);
    return NextResponse.json({ success: false, error: 'Failed to load packages' }, { status: 500 });
  }
}
