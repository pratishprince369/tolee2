import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';

export const dynamic = 'force-dynamic';

// GET: Fetch leads for a specific listing
export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const enquiries = await prisma.expoEnquiry.findMany({
      where: { listingId: params.id },
      orderBy: { createdAt: 'desc' }
    });

    return NextResponse.json({ success: true, enquiries });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// PATCH: Update lead status & internal notes (scoped strictly to params.id listing)
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await req.json();
    const { enquiryId, status, internalNotes } = body;

    if (!enquiryId) {
      return NextResponse.json({ success: false, error: 'Enquiry ID required' }, { status: 400 });
    }

    const existing = await prisma.expoEnquiry.findFirst({
      where: { id: enquiryId, listingId: params.id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Enquiry not found for this listing' }, { status: 404 });
    }

    const updated = await prisma.expoEnquiry.update({
      where: { id: existing.id },
      data: {
        ...(status && { status }),
        ...(internalNotes !== undefined && { internalNotes })
      }
    });

    return NextResponse.json({ success: true, enquiry: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
