import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';

export const dynamic = 'force-dynamic';

// POST: Add new product to listing's microsite
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    if (!access.isSuperAdmin) {
      const resolved = await resolveRetailerEntitlements({ listingId: params.id });
      if (resolved.hasAssignment && !resolved.canEditMicrosite) {
        return NextResponse.json({ success: false, error: 'Package expired or suspended. Renew to add products.' }, { status: 403 });
      }
      if (resolved.hasAssignment && resolved.usage.productsCount >= resolved.entitlements.maxProducts) {
        return NextResponse.json({ success: false, error: `Product limit (${resolved.entitlements.maxProducts}) reached for your package.` }, { status: 403 });
      }
    }

    const body = await req.json();
    const { name, description, price, originalPrice, discountPct, imageUrl, productUrl, category, isFeatured } = body;

    if (!name?.trim() || price === undefined) {
      return NextResponse.json({ success: false, error: 'Product name and price are required' }, { status: 400 });
    }

    // Ensure microsite exists
    let microsite = await prisma.expoMicrosite.findUnique({
      where: { listingId: params.id }
    });

    if (!microsite) {
      microsite = await prisma.expoMicrosite.create({
        data: { listingId: params.id }
      });
    }

    const product = await prisma.expoMicrositeProduct.create({
      data: {
        micrositeId: microsite.id,
        name: name.trim(),
        description: description?.trim() || null,
        price: Number(price),
        originalPrice: originalPrice ? Number(originalPrice) : null,
        discountPct: discountPct ? Number(discountPct) : null,
        imageUrl: imageUrl || null,
        productUrl: productUrl || null,
        category: category || null,
        isFeatured: Boolean(isFeatured)
      }
    });

    return NextResponse.json({ success: true, product });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// PATCH: Edit existing product (scoped strictly to params.id listing)
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await req.json();
    const { productId, name, description, price, originalPrice, discountPct, imageUrl, productUrl, category, isFeatured } = body;

    if (!productId) {
      return NextResponse.json({ success: false, error: 'Product ID is required' }, { status: 400 });
    }

    const ownedProduct = await prisma.expoMicrositeProduct.findFirst({
      where: { id: productId, microsite: { listingId: params.id } },
      select: { id: true },
    });
    if (!ownedProduct) {
      return NextResponse.json({ success: false, error: 'Product not found for this listing' }, { status: 404 });
    }

    const updated = await prisma.expoMicrositeProduct.update({
      where: { id: ownedProduct.id },
      data: {
        ...(name && { name: name.trim() }),
        ...(description !== undefined && { description }),
        ...(price !== undefined && { price: Number(price) }),
        ...(originalPrice !== undefined && { originalPrice: Number(originalPrice) }),
        ...(discountPct !== undefined && { discountPct: Number(discountPct) }),
        ...(imageUrl !== undefined && { imageUrl }),
        ...(productUrl !== undefined && { productUrl }),
        ...(category !== undefined && { category }),
        ...(isFeatured !== undefined && { isFeatured: Boolean(isFeatured) }),
      }
    });

    return NextResponse.json({ success: true, product: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// DELETE: Remove product (scoped strictly to params.id listing)
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const productId = searchParams.get('productId');

    if (!productId) {
      return NextResponse.json({ success: false, error: 'Product ID required' }, { status: 400 });
    }

    const deleted = await prisma.expoMicrositeProduct.deleteMany({
      where: { id: productId, microsite: { listingId: params.id } },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ success: false, error: 'Product not found for this listing' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Product removed' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
