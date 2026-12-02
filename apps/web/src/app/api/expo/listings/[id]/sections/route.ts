import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';

export const dynamic = 'force-dynamic';

// POST /api/expo/listings/[id]/sections — Add service / about / testimonial / offer section
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await req.json();
    const title = String(body.title || '').trim();
    if (!title) {
      return NextResponse.json({ success: false, error: 'Section title is required' }, { status: 400 });
    }

    let microsite = await prisma.expoMicrosite.findUnique({ where: { listingId: params.id } });
    if (!microsite) {
      microsite = await prisma.expoMicrosite.create({ data: { listingId: params.id } });
    }

    const section = await prisma.expoMicrositeSection.create({
      data: {
        micrositeId: microsite.id,
        title,
        content: body.content ? String(body.content).trim() : null,
        sectionType: String(body.sectionType || 'services'),
        sortOrder: Math.round(Number(body.sortOrder) || 0),
        isVisible: body.isVisible !== false,
        metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : undefined,
      },
    });

    return NextResponse.json({ success: true, section });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// PATCH /api/expo/listings/[id]/sections
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await req.json();
    const sectionId = String(body.sectionId || '').trim();
    if (!sectionId) {
      return NextResponse.json({ success: false, error: 'Section ID is required' }, { status: 400 });
    }

    const owned = await prisma.expoMicrositeSection.findFirst({
      where: { id: sectionId, microsite: { listingId: params.id } },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ success: false, error: 'Section not found' }, { status: 404 });
    }

    const section = await prisma.expoMicrositeSection.update({
      where: { id: owned.id },
      data: {
        ...(body.title && { title: String(body.title).trim() }),
        ...(body.content !== undefined && { content: body.content ? String(body.content).trim() : null }),
        ...(body.sectionType && { sectionType: String(body.sectionType) }),
        ...(body.isVisible !== undefined && { isVisible: Boolean(body.isVisible) }),
        ...(body.sortOrder !== undefined && { sortOrder: Math.round(Number(body.sortOrder) || 0) }),
      },
    });

    return NextResponse.json({ success: true, section });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// DELETE /api/expo/listings/[id]/sections?sectionId=...
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const sectionId = searchParams.get('sectionId');
    if (!sectionId) {
      return NextResponse.json({ success: false, error: 'Section ID required' }, { status: 400 });
    }

    const deleted = await prisma.expoMicrositeSection.deleteMany({
      where: { id: sectionId, microsite: { listingId: params.id } },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ success: false, error: 'Section not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
