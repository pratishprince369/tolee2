import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { getWhatsAppStatus, sendWhatsAppMessage } from '@/lib/whatsappConnection';
import { translate } from '@/lib/i18n';
import { getUserPreferredLanguage } from '@/lib/i18n/server';
import {
  buildGstr1Json,
  buildGstr3bSummary,
  buildNextInvoiceNumber,
  buildUpiPayLink,
  calculateGstInvoice,
  cleanGstin,
  generateGstInvoicePdfBase64,
  getStateCode,
  gstinChecksumOk,
  stateNameForCode,
} from '@/lib/gstBillingEngine';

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

    const now = new Date();
    const monthParam = searchParams.get('month') || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [yrStr, moStr] = monthParam.split('-');
    const yr = Number(yrStr) || now.getFullYear();
    const mo = Number(moStr) || now.getMonth() + 1;
    const monthStart = new Date(yr, mo - 1, 1);
    const monthEnd = new Date(yr, mo, 1);
    const fp = `${String(mo).padStart(2, '0')}${yr}`;

    const [listing, leads, products, invoices, waStatus] = await Promise.all([
      prisma.expoListing.findUnique({
        where: { id: listingId },
        select: {
          id: true,
          brandName: true,
          gstin: true,
          gstMode: true,
          upiId: true,
          gstInvoiceTerms: true,
          state: true,
          address: true,
          city: true,
          contactNumber: true,
          whatsappNumber: true,
          logoUrl: true,
        },
      }),
      prisma.expoEnquiry.findMany({
        where: { listingId },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true,
          customerName: true,
          mobileNumber: true,
          source: true,
          status: true,
          internalNotes: true,
          createdAt: true,
        },
      }),
      prisma.expoMicrositeProduct.findMany({
        where: { microsite: { listingId } },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, name: true, price: true, category: true },
      }),
      prisma.gstInvoice.findMany({
        where: { listingId },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { invoiceDate: 'desc' },
        take: 150,
      }),
      getWhatsAppStatus({ kind: 'retailer', listingId }).catch(() => ({ connected: false, phoneNumber: null })),
    ]);

    if (!listing) {
      return NextResponse.json({ success: false, error: 'Listing not found' }, { status: 404 });
    }

    const monthInvoices = invoices.filter((inv) => {
      const d = new Date(inv.invoiceDate);
      return d >= monthStart && d < monthEnd;
    });

    const gstr1 =
      listing.gstMode !== 'WITHOUT_GST' && listing.gstin
        ? buildGstr1Json({ gstin: listing.gstin, fp, invoices: monthInvoices })
        : null;
    const gstr3b = buildGstr3bSummary(monthInvoices);

    return NextResponse.json(
      {
        success: true,
        shop: listing,
        leads,
        products,
        invoices,
        month: `${yr}-${String(mo).padStart(2, '0')}`,
        fp,
        gstr1,
        gstr3b,
        whatsapp: { connected: Boolean(waStatus.connected), phoneNumber: waStatus.phoneNumber || null },
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/expo/retailer/gst-billing]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load GST billing' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const action = String(body.action || '').trim();
    const listingId = String(body.listingId || '').trim();
    if (!listingId) {
      return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });
    }

    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }
    const lang = await getUserPreferredLanguage(access.userId);

    if (action === 'SAVE_GST_SETTINGS') {
      const gstMode = body.gstMode === 'WITHOUT_GST' ? 'WITHOUT_GST' : 'GST_ENABLED';
      const rawGstin = cleanGstin(body.gstin);
      if (gstMode === 'GST_ENABLED') {
        if (!rawGstin || !gstinChecksumOk(rawGstin)) {
          return NextResponse.json(
            { success: false, error: 'Valid 15-character Indian GSTIN required (e.g. 27ABCDE1234F1Z5).' },
            { status: 400 }
          );
        }
      } else if (rawGstin && !gstinChecksumOk(rawGstin)) {
        return NextResponse.json(
          { success: false, error: 'GSTIN format/checksum is invalid (leave blank for Without GST).' },
          { status: 400 }
        );
      }
      const gstin = rawGstin || null;
      const upiId = body.upiId ? String(body.upiId).trim() : null;
      const gstInvoiceTerms = body.gstInvoiceTerms ? String(body.gstInvoiceTerms).trim() : null;
      const state = body.state
        ? String(body.state).trim()
        : (gstin ? stateNameForCode(getStateCode(gstin)) : '') || access.listing.state;

      const updated = await prisma.expoListing.update({
        where: { id: listingId },
        data: { gstin, gstMode, upiId, gstInvoiceTerms, state },
        select: { id: true, gstin: true, gstMode: true, upiId: true, gstInvoiceTerms: true, state: true },
      });
      return NextResponse.json({ success: true, shop: updated });
    }

    if (action === 'ADD_MANUAL_CUSTOMER') {
      const customerName = String(body.customerName || '').trim();
      const digits10 = normalizeIndian10(String(body.mobileNumber || ''));
      if (customerName.length < 2) {
        return NextResponse.json({ success: false, error: 'Customer name (min 2 chars) required.' }, { status: 400 });
      }
      if (!digits10) {
        return NextResponse.json({ success: false, error: 'Valid 10-digit Indian mobile number required.' }, { status: 400 });
      }
      const fullPhone = `+91${digits10}`;
      const customerGstin = body.customerGstin ? cleanGstin(body.customerGstin) : null;
      const customerState = body.customerState ? String(body.customerState).trim() : null;
      if (customerGstin && !gstinChecksumOk(customerGstin)) {
        return NextResponse.json({ success: false, error: 'Customer GSTIN format/checksum is invalid.' }, { status: 400 });
      }

      const notesMeta = [customerGstin ? `GSTIN:${customerGstin}` : '', customerState ? `STATE:${customerState}` : '']
        .filter(Boolean)
        .join('|');

      const existing = await prisma.expoEnquiry.findFirst({
        where: {
          listingId,
          OR: [{ mobileNumber: fullPhone }, { mobileNumber: digits10 }, { mobileNumber: `91${digits10}` }],
        },
      });

      const lead = existing
        ? await prisma.expoEnquiry.update({
            where: { id: existing.id },
            data: {
              customerName,
              mobileNumber: fullPhone,
              ...(notesMeta ? { internalNotes: notesMeta } : {}),
            },
          })
        : await prisma.expoEnquiry.create({
            data: {
              listingId,
              ownerUserId: access.listing.userId,
              customerName,
              mobileNumber: fullPhone,
              message: 'Added in GST Billing',
              source: 'MANUAL_BILLING',
              internalNotes: notesMeta || null,
            },
          });

      await prisma.retailerCustomer.upsert({
        where: { listingId_phoneNumber: { listingId, phoneNumber: fullPhone } },
        create: {
          listingId,
          customerName,
          phoneNumber: fullPhone,
          source: 'MANUAL_BILLING',
          whatsappOptIn: true,
        },
        update: { customerName },
      });

      return NextResponse.json({ success: true, lead });
    }

    if (action === 'CREATE_INVOICE') {
      const shop = await prisma.expoListing.findUnique({
        where: { id: listingId },
        select: {
          id: true,
          userId: true,
          brandName: true,
          gstin: true,
          gstMode: true,
          upiId: true,
          gstInvoiceTerms: true,
          state: true,
          address: true,
          city: true,
          contactNumber: true,
          logoUrl: true,
        },
      });
      if (!shop) {
        return NextResponse.json({ success: false, error: 'Shop not found' }, { status: 404 });
      }
      const isWithoutGst = shop.gstMode === 'WITHOUT_GST';
      if (!isWithoutGst && (!shop.gstin || !gstinChecksumOk(shop.gstin))) {
        return NextResponse.json(
          { success: false, missingGstin: true, error: translate(lang, 'gst.missingGstin') },
          { status: 400 }
        );
      }

      const customerName = String(body.customerName || '').trim();
      const digits10 = normalizeIndian10(String(body.customerPhone || ''));
      if (customerName.length < 2 || !digits10) {
        return NextResponse.json({ success: false, error: 'Valid customer name and 10-digit mobile number required.' }, { status: 400 });
      }
      const customerPhone = `+91${digits10}`;
      const customerGstin = !isWithoutGst && body.customerGstin ? cleanGstin(body.customerGstin) : null;
      if (customerGstin && !gstinChecksumOk(customerGstin)) {
        return NextResponse.json({ success: false, error: 'Invalid customer GSTIN.' }, { status: 400 });
      }

      const rawItems = Array.isArray(body.items) ? body.items : [];
      const validItems = rawItems.filter((it: any) => String(it?.name || '').trim() && Number(it?.quantity) > 0);
      if (validItems.length === 0) {
        return NextResponse.json({ success: false, error: 'Add at least 1 item with quantity > 0.' }, { status: 400 });
      }

      const customerState = String(body.customerState || '').trim() ||
        (customerGstin ? stateNameForCode(getStateCode(customerGstin)) : '') ||
        shop.state;

      const calc = calculateGstInvoice({
        sellerGstin: shop.gstin || '',
        sellerState: shop.state,
        customerGstin,
        customerState,
        items: validItems,
        withoutGst: isWithoutGst,
      });

      const invDate = body.invoiceDate ? new Date(body.invoiceDate) : new Date();
      const existingNums = await prisma.gstInvoice.findMany({
        where: { listingId },
        select: { invoiceNumber: true },
      });
      const invoiceNumber = buildNextInvoiceNumber(
        existingNums.map((x) => x.invoiceNumber),
        invDate
      );

      const sellerAddress = [shop.address, shop.city].filter(Boolean).join(', ') || null;
      const created = await prisma.gstInvoice.create({
        data: {
          listingId,
          ownerUserId: shop.userId,
          enquiryId: body.enquiryId ? String(body.enquiryId) : null,
          invoiceNumber,
          invoiceDate: invDate,
          invoiceType: isWithoutGst ? 'bill-of-supply' : 'tax-invoice',
          gstMode: isWithoutGst ? 'WITHOUT_GST' : 'GST_ENABLED',
          isB2B: Boolean(customerGstin),
          sellerName: shop.brandName,
          sellerGstin: isWithoutGst ? '' : (shop.gstin || ''),
          sellerState: shop.state,
          sellerStateCode: calc.sellerStateCode,
          sellerAddress,
          sellerPhone: shop.contactNumber,
          sellerLogoUrl: shop.logoUrl,
          sellerUpiId: shop.upiId,
          customerName,
          customerPhone,
          customerGstin,
          customerState,
          customerStateCode: calc.customerStateCode,
          placeOfSupply: customerState,
          isInterstate: calc.isInterstate,
          isIntraUT: calc.isIntraUT,
          subtotal: calc.subtotal,
          totalDiscount: calc.totalDiscount,
          taxableAmount: calc.taxableAmount,
          cgstTotal: calc.cgstTotal,
          sgstTotal: calc.sgstTotal,
          utgstTotal: calc.utgstTotal,
          igstTotal: calc.igstTotal,
          taxTotal: calc.taxTotal,
          roundOff: calc.roundOff,
          grandTotal: calc.grandTotal,
          amountInWords: calc.amountInWords,
          terms: shop.gstInvoiceTerms || 'Thank you for your business!',
          items: {
            create: calc.items.map((it, idx) => ({
              productId: it.productId || null,
              sortOrder: idx,
              name: it.name,
              hsnSac: it.hsnSac,
              quantity: it.quantity,
              unit: it.unit,
              rate: it.rate,
              discount: it.discount,
              offerType: it.offerType,
              offerLabel: it.offerLabel,
              taxPercent: it.taxPercent,
              taxableValue: it.taxableValue,
              cgstAmount: it.cgstAmount,
              sgstAmount: it.sgstAmount,
              utgstAmount: it.utgstAmount,
              igstAmount: it.igstAmount,
              lineTotal: it.lineTotal,
            })),
          },
        },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });

      return NextResponse.json({ success: true, invoice: created });
    }

    if (action === 'SEND_WHATSAPP_BILL') {
      const invoiceId = String(body.invoiceId || '').trim();
      const invoice = await prisma.gstInvoice.findFirst({
        where: { id: invoiceId, listingId },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!invoice) {
        return NextResponse.json({ success: false, error: 'Invoice not found for this shop.' }, { status: 404 });
      }

      if (invoice.whatsappStatus === 'PAID') {
        return NextResponse.json(
          { success: false, error: 'This bill is already marked as Paid.' },
          { status: 409 }
        );
      }

      const alreadySent = invoice.whatsappStatus === 'SENT' || Boolean(invoice.whatsappMessageId);
      if (alreadySent && !body.confirmResend) {
        return NextResponse.json(
          { success: false, needsConfirm: true, error: translate(lang, 'gst.duplicateBillConfirm') },
          { status: 409 }
        );
      }

      const wa = await getWhatsAppStatus({ kind: 'retailer', listingId });
      if (!wa.connected) {
        return NextResponse.json(
          { success: false, notConnected: true, error: wa.error || translate(lang, 'gst.connectWhatsappPrompt') },
          { status: 400 }
        );
      }

      const digits10 = normalizeIndian10(invoice.customerPhone);
      if (!digits10) {
        return NextResponse.json({ success: false, error: 'Invalid customer mobile number.' }, { status: 400 });
      }

      const safeFileName = `${invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
      const payLink = buildUpiPayLink(invoice);
      const isInvoiceWithoutGst = invoice.gstMode === 'WITHOUT_GST' || !String(invoice.sellerGstin || '').trim();
      const discountNote = invoice.totalDiscount > 0 ? ` | Discount: -₹${invoice.totalDiscount.toFixed(2)}` : '';
      const taxBreakup = isInvoiceWithoutGst
        ? `Base Amount: ₹${invoice.taxableAmount.toFixed(2)}${discountNote} (GST Not Applicable)`
        : `Base Amount: ₹${invoice.taxableAmount.toFixed(2)}${discountNote} | (+) CGST (9.00%): ₹${invoice.cgstTotal.toFixed(2)} | (+) SGST (9.00%): ₹${invoice.sgstTotal.toFixed(2)}`;
      const caption = payLink
        ? `Your bill from ${invoice.sellerName} — ₹${invoice.grandTotal.toFixed(2)} (${invoice.invoiceNumber}).\n${taxBreakup}\nPay Now: ${payLink}\nUPI ID: ${String(invoice.sellerUpiId).trim()} (or scan the QR in the PDF)`
        : `Your bill from ${invoice.sellerName} — ₹${invoice.grandTotal.toFixed(2)} (${invoice.invoiceNumber}).\n${taxBreakup}\n${isInvoiceWithoutGst ? 'Your bill PDF is attached.' : 'Your GST bill PDF is attached.'}`;
      const baseSite = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.tolee.in').replace(/\/+$/, '');
      const signedPdfUrl = `${baseSite}/api/expo/gst-invoices/${invoice.id}/pdf?token=${invoice.pdfToken}`;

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
        const pdfBase64 = await generateGstInvoicePdfBase64(invoice);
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
        const errText = sendRes.error || 'Evolution Go PDF send error (document not delivered).';
        if (!invoice.whatsappMessageId) {
          await prisma.gstInvoice.update({
            where: { id: invoice.id },
            data: { whatsappStatus: 'FAILED', whatsappError: errText },
          });
        }
        return NextResponse.json({ success: false, error: errText }, { status: 502 });
      }

      const updated = await prisma.gstInvoice.update({
        where: { id: invoice.id },
        data: {
          whatsappStatus: 'SENT',
          whatsappSentAt: new Date(),
          whatsappMessageId: sendRes.messageId,
          whatsappError: null,
        },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });

      return NextResponse.json({ success: true, invoice: updated, messageId: sendRes.messageId });
    }

    if (action === 'MARK_INVOICE_PAID') {
      const invoiceId = String(body.invoiceId || '').trim();
      const invoice = await prisma.gstInvoice.findFirst({
        where: { id: invoiceId, listingId },
        select: { id: true, whatsappStatus: true },
      });
      if (!invoice) {
        return NextResponse.json({ success: false, error: 'Invoice not found for this shop.' }, { status: 404 });
      }
      const updated = await prisma.gstInvoice.update({
        where: { id: invoice.id },
        data: { whatsappStatus: 'PAID' },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      });
      return NextResponse.json({ success: true, invoice: updated });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/gst-billing]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'GST Billing error' }, { status: 500 });
  }
}
