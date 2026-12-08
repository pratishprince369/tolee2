import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { generateQuotationPdfBase64 } from '@/lib/quotationEngine';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const { searchParams } = new URL(req.url);
    const token = searchParams.get('token');

    const quotation = await prisma.expoQuotation.findUnique({
      where: { id: params.id },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!quotation) {
      return NextResponse.json({ success: false, error: 'Quotation not found' }, { status: 404 });
    }

    if (!token || token !== quotation.pdfToken) {
      const access = await verifyExpoListingAccess(quotation.listingId);
      if (!access.allowed) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
      }
    }

    const base64 = await generateQuotationPdfBase64(quotation);
    const pdfBuffer = Buffer.from(base64, 'base64');
    const safeName = `${quotation.quotationNumber.replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${safeName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    console.error('[GET /api/expo/quotations/[id]/pdf]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to generate quotation PDF. Please try again.' }, { status: 500 });
  }
}
