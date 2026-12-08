import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { getWhatsAppStatus, sendWhatsAppMessage } from '@/lib/whatsappConnection';
import {
  DEFAULT_QUOTATION_TERMS,
  buildNextQuotationNumber,
  calculateQuotation,
  deriveQuotationPrefix,
  generateQuotationPdfBase64,
} from '@/lib/quotationEngine';

export const dynamic = 'force-dynamic';

function normalizeIndian10(raw: string): string | null {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = String(searchParams.get('listingId') || '').trim();
    if (!listingId) {
      return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });
    }

    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const [listing, crmCustomers, leads, products, quotations, waStatus] = await Promise.all([
      prisma.expoListing.findUnique({
        where: { id: listingId },
        select: {
          id: true,
          brandName: true,
          address: true,
          city: true,
          state: true,
          contactNumber: true,
          whatsappNumber: true,
          email: true,
          websiteUrl: true,
          gstin: true,
          logoUrl: true,
          quotationPrefix: true,
          quotationBankName: true,
          quotationBankAccount: true,
          quotationBankIfsc: true,
          quotationProprietor: true,
          quotationTerms: true,
        },
      }),
      prisma.retailerCustomer.findMany({
        where: { listingId },
        orderBy: { lastInteractionAt: 'desc' },
        take: 200,
        select: { id: true, name: true, phone: true },
      }),
      prisma.expoEnquiry.findMany({
        where: { listingId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { id: true, customerName: true, mobileNumber: true },
      }),
      prisma.expoMicrositeProduct.findMany({
        where: { microsite: { listingId } },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, name: true, price: true, description: true, category: true },
      }),
      prisma.expoQuotation.findMany({
        where: { listingId },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      getWhatsAppStatus({ kind: 'retailer', listingId }),
    ]);

    if (!listing) {
      return NextResponse.json({ success: false, error: 'Shop listing not found' }, { status: 404 });
    }

    const seenPhones = new Set<string>();
    const customers: Array<{ id: string; name: string; phone: string }> = [];
    for (const c of crmCustomers) {
      const phone = String(c.phone || '').trim();
      const key = normalizeIndian10(phone) || `${c.name}:${phone}`;
      if (seenPhones.has(key)) continue;
      seenPhones.add(key);
      customers.push({ id: c.id, name: c.name, phone });
    }
    for (const l of leads) {
      const phone = String(l.mobileNumber || '').trim();
      const key = normalizeIndian10(phone) || `${l.customerName}:${phone}`;
      if (seenPhones.has(key)) continue;
      seenPhones.add(key);
      customers.push({ id: `enq_${l.id}`, name: l.customerName, phone });
    }

    const prefix = deriveQuotationPrefix(listing.brandName, listing.quotationPrefix);
    const nextQuotationNumber = buildNextQuotationNumber(
      prefix,
      quotations.map((q) => q.quotationNumber)
    );

    return NextResponse.json({
      success: true,
      listing: {
        ...listing,
        quotationPrefix: prefix,
        quotationTerms: listing.quotationTerms || DEFAULT_QUOTATION_TERMS,
      },
      customers,
      products,
      quotations,
      waStatus,
      nextQuotationNumber,
    });
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/quotations]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load quotations' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '').trim();
    const listingId = String(body.listingId || '').trim();

    if (!listingId) {
      return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });
    }

    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    if (action === 'SAVE_SETTINGS') {
      const prefix = body.quotationPrefix
        ? String(body.quotationPrefix).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
        : null;
      const updated = await prisma.expoListing.update({
        where: { id: listingId },
        data: {
          quotationPrefix: prefix,
          quotationBankName: body.quotationBankName ? String(body.quotationBankName).trim() : null,
          quotationBankAccount: body.quotationBankAccount ? String(body.quotationBankAccount).trim() : null,
          quotationBankIfsc: body.quotationBankIfsc ? String(body.quotationBankIfsc).trim().toUpperCase() : null,
          quotationProprietor: body.quotationProprietor ? String(body.quotationProprietor).trim() : null,
          quotationTerms: body.quotationTerms ? String(body.quotationTerms).trim() : null,
        },
        select: {
          quotationPrefix: true,
          quotationBankName: true,
          quotationBankAccount: true,
          quotationBankIfsc: true,
          quotationProprietor: true,
          quotationTerms: true,
        },
      });
      return NextResponse.json({ success: true, settings: updated });
    }

    if (action === 'CREATE_QUOTATION') {
      const listing = await prisma.expoListing.findUnique({
        where: { id: listingId },
        select: {
          id: true,
          ownerUserId: true,
          brandName: true,
          address: true,
          city: true,
          state: true,
          contactNumber: true,
          whatsappNumber: true,
          email: true,
          websiteUrl: true,
          gstin: true,
          logoUrl: true,
          quotationPrefix: true,
          quotationBankName: true,
          quotationBankAccount: true,
          quotationBankIfsc: true,
          quotationProprietor: true,
          quotationTerms: true,
        },
      });
      if (!listing) {
        return NextResponse.json({ success: false, error: 'Shop listing not found' }, { status: 404 });
      }

      const billToName = String(body.billToName || '').trim();
      const billToAddress = String(body.billToAddress || '').trim() || null;
      const rawPhone = String(body.billToPhone || '').trim();
      const digits10 = normalizeIndian10(rawPhone);
      if (!billToName) {
        return NextResponse.json({ success: false, error: 'Customer name (Bill To) is required.' }, { status: 400 });
      }
      if (!digits10) {
        return NextResponse.json({ success: false, error: 'Valid 10-digit customer mobile number is required.' }, { status: 400 });
      }

      const calc = calculateQuotation(Array.isArray(body.items) ? body.items : []);
      if (calc.items.length === 0) {
        return NextResponse.json({ success: false, error: 'Add at least one product or service item.' }, { status: 400 });
      }

      const existing = await prisma.expoQuotation.findMany({
        where: { listingId },
        select: { quotationNumber: true },
      });
      const prefix = deriveQuotationPrefix(listing.brandName, listing.quotationPrefix);
      const quotationNumber = buildNextQuotationNumber(
        prefix,
        existing.map((e) => e.quotationNumber)
      );

      const sellerAddress =
        [listing.address, listing.city, listing.state].filter(Boolean).join(', ') || null;

      const quotation = await prisma.expoQuotation.create({
        data: {
          listingId,
          ownerUserId: listing.ownerUserId,
          quotationNumber,
          quotationDate: new Date(),
          sellerName: listing.brandName,
          sellerAddress,
          sellerPhone: listing.contactNumber || listing.whatsappNumber || null,
          sellerEmail: listing.email || null,
          sellerWebsite: listing.websiteUrl || null,
          sellerGstin: listing.gstin || null,
          sellerLogoUrl: listing.logoUrl || null,
          billToName,
          billToAddress,
          billToPhone: digits10,
          shipToName: String(body.shipToName || '').trim() || billToName,
          shipToPhone: String(body.shipToPhone || '').trim() || digits10,
          subtotal: calc.subtotal,
          grandTotal: calc.grandTotal,
          amountInWords: calc.amountInWords,
          pleaseNote: String(body.pleaseNote || listing.quotationTerms || DEFAULT_QUOTATION_TERMS).trim(),
          bankName: String(body.bankName || listing.quotationBankName || '').trim() || null,
          bankAccount: String(body.bankAccount || listing.quotationBankAccount || '').trim() || null,
          bankIfsc: String(body.bankIfsc || listing.quotationBankIfsc || '').trim().toUpperCase() || null,
          proprietorName: String(body.proprietorName || listing.quotationProprietor || '').trim() || null,
          items: {
            create: calc.items.map((it) => ({
              sortOrder: it.sortOrder,
              name: it.name,
              description: it.description,
              quantity: it.quantity,
              unit: it.unit,
              rate: it.rate,
              amount: it.amount,
            })),
          },
        },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });

      const nextQuotationNumber = buildNextQuotationNumber(prefix, [
        ...existing.map((e) => e.quotationNumber),
        quotationNumber,
      ]);

      return NextResponse.json({ success: true, quotation, nextQuotationNumber });
    }

    if (action === 'SEND_WHATSAPP') {
      const quotationId = String(body.quotationId || '').trim();
      const quotation = await prisma.expoQuotation.findFirst({
        where: { id: quotationId, listingId },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!quotation) {
        return NextResponse.json({ success: false, error: 'Quotation not found for this shop.' }, { status: 404 });
      }

      const wa = await getWhatsAppStatus({ kind: 'retailer', listingId });
      if (!wa.connected) {
        return NextResponse.json(
          { success: false, notConnected: true, error: wa.error || 'Connect WhatsApp first to send quotations.' },
          { status: 400 }
        );
      }

      const digits10 = normalizeIndian10(String(body.toPhone || quotation.billToPhone));
      if (!digits10) {
        return NextResponse.json({ success: false, error: 'Invalid customer mobile number.' }, { status: 400 });
      }

      const safeFileName = `QUOTATION_${quotation.quotationNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      const caption = `Quotation from ${quotation.sellerName} (${quotation.quotationNumber}) — ₹${quotation.grandTotal.toLocaleString('en-IN')}.\nPlease find your quotation PDF attached.`;
      const baseSite = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.tolee.in').replace(/\/+$/, '');
      const signedPdfUrl = `${baseSite}/api/expo/quotations/${quotation.id}/pdf?token=${quotation.pdfToken}`;

      let sendRes = await sendWhatsAppMessage({
        owner: { kind: 'retailer', listingId },
        toPhone: `91${digits10}`,
        media: {
          urlOrBase64: signedPdfUrl,
          type: 'document',
          caption,
          fileName: safeFileName,
        },
      });

      if (!sendRes.success && !sendRes.notConnected) {
        const pdfBase64 = await generateQuotationPdfBase64(quotation);
        sendRes = await sendWhatsAppMessage({
          owner: { kind: 'retailer', listingId },
          toPhone: `91${digits10}`,
          media: {
            urlOrBase64: pdfBase64,
            type: 'document',
            caption,
            fileName: safeFileName,
          },
        });
      }

      if (!sendRes.success || !sendRes.messageId) {
        const errText = sendRes.error || 'WhatsApp PDF send failed.';
        await prisma.expoQuotation.update({
          where: { id: quotation.id },
          data: { whatsappStatus: 'FAILED', whatsappError: errText },
        });
        return NextResponse.json({ success: false, error: errText }, { status: 502 });
      }

      const updated = await prisma.expoQuotation.update({
        where: { id: quotation.id },
        data: {
          whatsappStatus: 'SENT',
          whatsappSentAt: new Date(),
          whatsappMessageId: sendRes.messageId,
          whatsappError: null,
        },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });

      return NextResponse.json({ success: true, quotation: updated, messageId: sendRes.messageId });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/quotations]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Quotation operation failed' }, { status: 500 });
  }
}
