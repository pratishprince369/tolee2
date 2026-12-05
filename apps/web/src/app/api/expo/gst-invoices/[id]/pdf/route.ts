import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { generateGstInvoicePdfBase64 } from '@/lib/gstBillingEngine';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const { searchParams } = new URL(req.url);
    const token = searchParams.get('token');

    const invoice = await prisma.gstInvoice.findUnique({
      where: { id: params.id },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!invoice) {
      return NextResponse.json({ success: false, error: 'Invoice not found' }, { status: 404 });
    }

    if (!token || token !== invoice.pdfToken) {
      const access = await verifyExpoListingAccess(invoice.listingId);
      if (!access.allowed) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
      }
    }

    const base64 = await generateGstInvoicePdfBase64(invoice);
    const pdfBuffer = Buffer.from(base64, 'base64');
    const safeName = `${invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${safeName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    console.error('[GET /api/expo/gst-invoices/[id]/pdf]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to generate PDF' }, { status: 500 });
  }
}
