import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';

export const dynamic = 'force-dynamic';

// POST: Add gallery item
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    if (!access.isSuperAdmin) {
      const resolved = await resolveRetailerEntitlements({ listingId: params.id });
      if (resolved.hasAssignment && !resolved.canEditMicrosite) {
        return NextResponse.json({ success: false, error: 'Package expired or suspended. Renew to upload gallery media.' }, { status: 403 });
      }
      if (resolved.hasAssignment && resolved.usage.galleryCount >= resolved.entitlements.maxGalleryItems) {
        return NextResponse.json({ success: false, error: `Gallery limit (${resolved.entitlements.maxGalleryItems}) reached.` }, { status: 403 });
      }
    }

    const body = await req.json();
    const { title, mediaType, mediaUrl, isFeatured } = body;

    if (!mediaUrl) {
      return NextResponse.json({ success: false, error: 'Media URL is required' }, { status: 400 });
    }

    let microsite = await prisma.expoMicrosite.findUnique({
      where: { listingId: params.id }
    });

    if (!microsite) {
      microsite = await prisma.expoMicrosite.create({
        data: { listingId: params.id }
      });
    }

    const item = await prisma.expoMicrositeGallery.create({
      data: {
        micrositeId: microsite.id,
        title: title?.trim() || null,
        mediaType: mediaType || 'image',
        mediaUrl,
        isFeatured: Boolean(isFeatured)
      }
    });

    return NextResponse.json({ success: true, item });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// DELETE: Remove gallery item (scoped strictly to params.id listing)
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const itemId = searchParams.get('itemId');

    if (!itemId) {
      return NextResponse.json({ success: false, error: 'Gallery Item ID required' }, { status: 400 });
    }

    const deleted = await prisma.expoMicrositeGallery.deleteMany({
      where: { id: itemId, microsite: { listingId: params.id } },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ success: false, error: 'Gallery item not found for this listing' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Item removed' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
