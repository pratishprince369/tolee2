import { prisma } from '@/lib/prisma';
import { isConnectedAppsGmailEnabled, isRetailAiMemoryEnabled } from '@/lib/expoFlags';
import { searchShopGmail, sendShopGmail } from '@/lib/gmailConnectedService';
import { getWhatsAppStatus, sendWhatsAppMessage } from '@/lib/whatsappConnection';
import {
  buildNextInvoiceNumber,
  buildUpiPayLink,
  calculateGstInvoice,
  generateGstInvoicePdfBase64,
  gstinChecksumOk,
} from '@/lib/gstBillingEngine';
import crypto from 'crypto';

export const READ_ONLY_TOOLS = new Set([
  'get_shop_overview',
  'list_products',
  'list_gallery',
  'list_customers_and_leads',
  'get_qr_and_analytics',
  'get_gst_invoices',
  'save_shop_memory',
  'list_shop_memory',
  'delete_shop_memory',
  'search_shop_gmail',
]);

export const MUTATING_TOOLS = new Set([
  'add_product',
  'update_product_price',
  'delete_product',
  'manage_gallery',
  'update_offer_or_pricing',
  'send_whatsapp_message',
  'issue_and_send_scratch_card',
  'create_and_send_gst_bill',
  'send_shop_gmail',
]);

export const RETAIL_AI_MEMORY_TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'save_shop_memory',
      description: 'Save or update a shop preference, rule, or fact (e.g. delivery rule, timings, return policy) for this shop.',
      parameters: {
        type: 'object',
        properties: {
          factKey: { type: 'string', description: 'Short snake_case key, e.g. delivery_rule or shop_timings' },
          factValue: { type: 'string', description: 'The shop rule or preference to remember' },
        },
        required: ['factKey', 'factValue'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_shop_memory',
      description: 'List all saved shop memories/preferences for this shop.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_shop_memory',
      description: 'Delete a saved shop memory by factKey.',
      parameters: {
        type: 'object',
        properties: {
          factKey: { type: 'string' },
        },
        required: ['factKey'],
      },
    },
  },
];

export const CONNECTED_GMAIL_TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'search_shop_gmail',
      description: 'Search the shop owner connected Gmail inbox for bills, orders, or customer emails.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Gmail search query, e.g. invoice, order, or sender email' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_shop_gmail',
      description: 'Draft and send an email from the shop connected Gmail (always requires Approval Card before sending).',
      parameters: {
        type: 'object',
        properties: {
          to: { type: 'string', description: 'Recipient email address' },
          subject: { type: 'string', description: 'Email subject line' },
          body: { type: 'string', description: 'Email body text' },
        },
        required: ['to', 'subject', 'body'],
      },
    },
  },
];

export const RETAILER_AI_TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_shop_overview',
      description: 'Get shop profile, GSTIN status, microsite URL, counts of products/gallery/leads, and WhatsApp connection status.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_products',
      description: 'List all products and services of this shop with IDs, names, prices, and categories.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_gallery',
      description: 'List all gallery photos/videos of this shop.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_customers_and_leads',
      description: 'Search or list customers and enquiries/leads of this shop by name or phone number.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional name or mobile number search query' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_qr_and_analytics',
      description: 'Get real QR code scan counts (today & lifetime), microsite views, enquiries count, and WhatsApp campaign reports for this shop.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_gst_invoices',
      description: 'List recent GST invoices created for this shop.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_product',
      description: 'Add a new product or service to Products & Services and publish it on the shop microsite.',
      parameters: {
        type: 'object',
        required: ['name', 'price'],
        properties: {
          name: { type: 'string' },
          price: { type: 'number' },
          description: { type: 'string' },
          category: { type: 'string' },
          imageUrl: { type: 'string', description: 'Attached image URL if available' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_product_price',
      description: 'Update price (and optionally name/description) of an existing product in Products & Services and microsite.',
      parameters: {
        type: 'object',
        required: ['newPrice'],
        properties: {
          productId: { type: 'string' },
          productName: { type: 'string', description: 'Product name to match if productId is not known' },
          newPrice: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_product',
      description: 'Remove a product from Products & Services and microsite.',
      parameters: {
        type: 'object',
        properties: {
          productId: { type: 'string' },
          productName: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_gallery',
      description: 'Add a photo to or remove a photo from the shop Gallery (§4).',
      parameters: {
        type: 'object',
        required: ['mode'],
        properties: {
          mode: { type: 'string', enum: ['add', 'remove'] },
          mediaUrl: { type: 'string' },
          title: { type: 'string' },
          galleryId: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_offer_or_pricing',
      description: 'Update the shop microsite main offer label, discount %, or featured pricing (§5).',
      parameters: {
        type: 'object',
        properties: {
          offerLabel: { type: 'string' },
          offerDescription: { type: 'string' },
          discountPct: { type: 'number' },
          expoPrice: { type: 'number' },
          originalPrice: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_whatsapp_message',
      description: 'Send a WhatsApp message (e.g., discount offer) from this shop connected WhatsApp number to one customer or all customers.',
      parameters: {
        type: 'object',
        required: ['message', 'target'],
        properties: {
          target: { type: 'string', enum: ['single', 'all_customers'] },
          customerName: { type: 'string' },
          customerPhone: { type: 'string' },
          message: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'issue_and_send_scratch_card',
      description: 'Issue a Scratch Card and send it on WhatsApp to one customer or all customers (§10).',
      parameters: {
        type: 'object',
        required: ['target'],
        properties: {
          target: { type: 'string', enum: ['single', 'all_customers'] },
          customerName: { type: 'string' },
          customerPhone: { type: 'string' },
          campaignId: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_and_send_gst_bill',
      description: 'Create a GST Tax Invoice for a customer and send the PDF bill on WhatsApp from the shop number.',
      parameters: {
        type: 'object',
        required: ['customerName', 'customerPhone', 'items'],
        properties: {
          customerName: { type: 'string' },
          customerPhone: { type: 'string' },
          customerGstin: { type: 'string' },
          customerState: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name', 'quantity', 'rate'],
              properties: {
                name: { type: 'string' },
                hsnSac: { type: 'string' },
                quantity: { type: 'number' },
                rate: { type: 'number' },
                taxPercent: { type: 'number' },
              },
            },
          },
        },
      },
    },
  },
];

function getBaseSiteUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://www.tolee.in').replace(/\/+$/, '');
}

function normalizeIndian10(raw: string): string | null {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

async function ensureMicrosite(listingId: string) {
  const existing = await prisma.expoMicrosite.findUnique({ where: { listingId } });
  if (existing) return existing;
  return prisma.expoMicrosite.create({ data: { listingId } });
}

export async function executeRetailerAiTool(
  listingId: string,
  toolName: string,
  args: any = {}
): Promise<Record<string, any>> {
  const listing = await prisma.expoListing.findUnique({
    where: { id: listingId },
    include: {
      microsite: {
        include: {
          products: { orderBy: { sortOrder: 'asc' } },
          gallery: { orderBy: { sortOrder: 'asc' } },
        },
      },
      qrStandee: true,
    },
  });
  if (!listing) return { success: false, error: 'Shop listing not found.' };

  const micrositeUrl = `${getBaseSiteUrl()}/expo/${listing.slug}`;

  if (toolName === 'get_shop_overview') {
    const [enquiriesCount, customersCount, invoicesCount, wa] = await Promise.all([
      prisma.expoEnquiry.count({ where: { listingId } }),
      prisma.retailerCustomer.count({ where: { listingId } }),
      prisma.gstInvoice.count({ where: { listingId } }),
      getWhatsAppStatus({ kind: 'retailer', listingId }).catch(() => ({ connected: false, phoneNumber: null })),
    ]);
    return {
      success: true,
      brandName: listing.brandName,
      slug: listing.slug,
      micrositeUrl,
      gstin: listing.gstin || null,
      state: listing.state,
      upiId: listing.upiId || null,
      offerLabel: listing.offerLabel,
      expoPrice: listing.expoPrice,
      originalPrice: listing.originalPrice,
      discountPct: listing.discountPct,
      productsCount: listing.microsite?.products.length || 0,
      galleryCount: listing.microsite?.gallery.length || 0,
      enquiriesCount,
      customersCount,
      invoicesCount,
      whatsappConnected: Boolean(wa.connected),
      whatsappNumber: wa.phoneNumber || null,
    };
  }

  if (toolName === 'list_products') {
    const products = listing.microsite?.products || [];
    return {
      success: true,
      count: products.length,
      micrositeUrl,
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        originalPrice: p.originalPrice,
        category: p.category,
        imageUrl: p.imageUrl,
      })),
    };
  }

  if (toolName === 'list_gallery') {
    const gallery = listing.microsite?.gallery || [];
    return {
      success: true,
      count: gallery.length,
      gallery: gallery.map((g) => ({ id: g.id, title: g.title, mediaType: g.mediaType, mediaUrl: g.mediaUrl })),
    };
  }

  if (toolName === 'list_customers_and_leads') {
    const q = String(args.query || '').trim().toLowerCase();
    const [enquiries, crm] = await Promise.all([
      prisma.expoEnquiry.findMany({ where: { listingId }, orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.retailerCustomer.findMany({ where: { listingId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const byPhone = new Map<string, { name: string; phone: string; source: string; createdAt: Date }>();
    for (const e of enquiries) {
      const d10 = normalizeIndian10(e.mobileNumber);
      if (d10) byPhone.set(d10, { name: e.customerName, phone: `+91${d10}`, source: e.source || 'ENQUIRY', createdAt: e.createdAt });
    }
    for (const c of crm) {
      const d10 = normalizeIndian10(c.phoneNumber);
      if (d10 && !byPhone.has(d10)) byPhone.set(d10, { name: c.customerName, phone: `+91${d10}`, source: c.source || 'CRM', createdAt: c.createdAt });
    }
    let list = Array.from(byPhone.values());
    if (q) {
      list = list.filter((x) => x.name.toLowerCase().includes(q) || x.phone.includes(q));
    }
    return { success: true, count: list.length, customers: list.slice(0, 50) };
  }

  if (toolName === 'get_qr_and_analytics') {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const [todayQrScans, totalViews, totalEnquiries, campaigns] = await Promise.all([
      prisma.qRScanEvent.count({
        where: { listingId, createdAt: { gte: todayStart } },
      }),
      prisma.analyticsEvent.count({ where: { expoListingId: listingId, eventType: 'microsite_view' } }),
      prisma.expoEnquiry.count({ where: { listingId } }),
      prisma.whatsAppShoot.findMany({
        where: { userId: listing.userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, title: true, sentCount: true, failedCount: true, status: true, createdAt: true },
      }),
    ]);
    return {
      success: true,
      todayQrScans,
      lifetimeTotalQrScans: listing.qrStandee?.totalScans || 0,
      lifetimeUniqueQrScans: listing.qrStandee?.uniqueScans || 0,
      micrositeViews: totalViews,
      totalEnquiries,
      recentCampaigns: campaigns,
    };
  }

  if (toolName === 'get_gst_invoices') {
    const invoices = await prisma.gstInvoice.findMany({
      where: { listingId },
      orderBy: { invoiceDate: 'desc' },
      take: 25,
      select: {
        id: true,
        invoiceNumber: true,
        customerName: true,
        customerPhone: true,
        grandTotal: true,
        whatsappStatus: true,
        whatsappMessageId: true,
        invoiceDate: true,
      },
    });
    return { success: true, count: invoices.length, invoices };
  }

  // --- MUTATING TOOLS ---

  if (toolName === 'add_product') {
    const name = String(args.name || '').trim();
    const price = Number(args.price);
    if (!name || !Number.isFinite(price) || price < 0) {
      return { success: false, error: 'Valid product name and price (>= 0) are required.' };
    }
    const microsite = await ensureMicrosite(listingId);
    const created = await prisma.expoMicrositeProduct.create({
      data: {
        micrositeId: microsite.id,
        name,
        price,
        description: args.description ? String(args.description).trim() : null,
        category: args.category ? String(args.category).trim() : listing.category,
        imageUrl: args.imageUrl ? String(args.imageUrl).trim() : null,
      },
    });
    return {
      success: true,
      productId: created.id,
      name: created.name,
      price: created.price,
      imageUrl: created.imageUrl,
      micrositeUrl,
      section: 'products-services',
    };
  }

  if (toolName === 'update_product_price') {
    const newPrice = Number(args.newPrice);
    if (!Number.isFinite(newPrice) || newPrice < 0) {
      return { success: false, error: 'Valid newPrice required.' };
    }
    const products = listing.microsite?.products || [];
    const target = args.productId
      ? products.find((p) => p.id === args.productId)
      : products.find((p) => p.name.toLowerCase().includes(String(args.productName || '').trim().toLowerCase()));
    if (!target) {
      return { success: false, error: `Product "${args.productName || args.productId}" not found in this shop.` };
    }
    const oldPrice = target.price;
    const updated = await prisma.expoMicrositeProduct.update({
      where: { id: target.id },
      data: { price: newPrice },
    });
    return {
      success: true,
      productId: updated.id,
      name: updated.name,
      oldPrice,
      newPrice: updated.price,
      micrositeUrl,
      section: 'products-services',
    };
  }

  if (toolName === 'delete_product') {
    const products = listing.microsite?.products || [];
    const target = args.productId
      ? products.find((p) => p.id === args.productId)
      : products.find((p) => p.name.toLowerCase().includes(String(args.productName || '').trim().toLowerCase()));
    if (!target) {
      return { success: false, error: 'Product not found in this shop.' };
    }
    await prisma.expoMicrositeProduct.delete({ where: { id: target.id } });
    return { success: true, deletedProductId: target.id, name: target.name, micrositeUrl };
  }

  if (toolName === 'manage_gallery') {
    const microsite = await ensureMicrosite(listingId);
    if (args.mode === 'add') {
      const mediaUrl = String(args.mediaUrl || '').trim();
      if (!mediaUrl) return { success: false, error: 'Photo URL is required to add to Gallery.' };
      const item = await prisma.expoMicrositeGallery.create({
        data: {
          micrositeId: microsite.id,
          mediaUrl,
          mediaType: 'image',
          title: args.title ? String(args.title).trim() : null,
        },
      });
      return { success: true, galleryId: item.id, mediaUrl: item.mediaUrl, micrositeUrl, section: 'gallery' };
    }
    if (args.mode === 'remove') {
      const existing = await prisma.expoMicrositeGallery.findFirst({
        where: { id: String(args.galleryId || ''), micrositeId: microsite.id },
      });
      if (!existing) return { success: false, error: 'Gallery item not found.' };
      await prisma.expoMicrositeGallery.delete({ where: { id: existing.id } });
      return { success: true, removedGalleryId: existing.id, micrositeUrl };
    }
    return { success: false, error: 'Invalid gallery mode.' };
  }

  if (toolName === 'update_offer_or_pricing') {
    const data: Record<string, any> = {};
    if (args.offerLabel !== undefined) data.offerLabel = String(args.offerLabel).trim();
    if (args.offerDescription !== undefined) data.offerDescription = String(args.offerDescription).trim();
    if (args.discountPct !== undefined) data.discountPct = Number(args.discountPct);
    if (args.expoPrice !== undefined) data.expoPrice = Number(args.expoPrice);
    if (args.originalPrice !== undefined) data.originalPrice = Number(args.originalPrice);
    const updated = await prisma.expoListing.update({ where: { id: listingId }, data });
    return {
      success: true,
      offerLabel: updated.offerLabel,
      discountPct: updated.discountPct,
      expoPrice: updated.expoPrice,
      micrositeUrl,
      section: 'offers',
    };
  }

  if (toolName === 'send_whatsapp_message') {
    const wa = await getWhatsAppStatus({ kind: 'retailer', listingId });
    if (!wa.connected) {
      return { success: false, notConnected: true, error: wa.error || 'Please connect WhatsApp first — scan the QR code in Section 8.' };
    }
    const msgText = String(args.message || '').trim();
    if (!msgText) return { success: false, error: 'Message text is required.' };

    if (args.target === 'all_customers') {
      const customers = await prisma.retailerCustomer.findMany({ where: { listingId }, take: 50 });
      if (customers.length === 0) return { success: false, error: 'No customers found in this shop CRM.' };
      let sent = 0;
      let failed = 0;
      const messageIds: string[] = [];
      for (const c of customers) {
        const d10 = normalizeIndian10(c.phoneNumber);
        if (!d10) {
          failed++;
          continue;
        }
        const personalized = msgText.replace(/\{\{name\}\}/gi, c.customerName || 'Friend');
        const res = await sendWhatsAppMessage({ owner: { kind: 'retailer', listingId }, toPhone: `91${d10}`, text: personalized });
        if (res.success && res.messageId) {
          sent++;
          messageIds.push(res.messageId);
        } else failed++;
      }
      return { success: sent > 0, sent, failed, messageIds: messageIds.slice(0, 10), section: 'whatsapp-shoot' };
    }

    const d10 = normalizeIndian10(String(args.customerPhone || ''));
    if (!d10) return { success: false, error: 'Valid 10-digit customer mobile number required.' };
    const personalized = msgText.replace(/\{\{name\}\}/gi, String(args.customerName || 'Friend'));
    const sendRes = await sendWhatsAppMessage({ owner: { kind: 'retailer', listingId }, toPhone: `91${d10}`, text: personalized });
    if (!sendRes.success || !sendRes.messageId) {
      return { success: false, error: sendRes.error || 'WhatsApp send failed.' };
    }
    return {
      success: true,
      recipient: `+91${d10}`,
      messageId: sendRes.messageId,
      section: 'whatsapp-shoot',
    };
  }

  if (toolName === 'issue_and_send_scratch_card') {
    const wa = await getWhatsAppStatus({ kind: 'retailer', listingId });
    if (!wa.connected) {
      return { success: false, notConnected: true, error: wa.error || 'Please connect WhatsApp first — scan the QR code in Section 8.' };
    }
    const campaign = args.campaignId
      ? await prisma.scratchCardCampaign.findFirst({ where: { id: String(args.campaignId), listingId } })
      : await prisma.scratchCardCampaign.findFirst({ where: { listingId, isActive: true }, orderBy: { createdAt: 'desc' } });
    if (!campaign) {
      return { success: false, error: 'No active Scratch Card campaign found. Create one in §10 Scratch Card Mgmt first.' };
    }

    const recipients: Array<{ name: string; d10: string }> = [];
    if (args.target === 'all_customers') {
      const crm = await prisma.retailerCustomer.findMany({ where: { listingId }, take: 50 });
      for (const c of crm) {
        const d10 = normalizeIndian10(c.phoneNumber);
        if (d10) recipients.push({ name: c.customerName || 'Friend', d10 });
      }
    } else {
      const d10 = normalizeIndian10(String(args.customerPhone || ''));
      if (!d10) return { success: false, error: 'Valid 10-digit mobile number required.' };
      recipients.push({ name: String(args.customerName || 'Friend'), d10 });
    }
    if (recipients.length === 0) return { success: false, error: 'No valid recipients found.' };

    const results: Array<{ phone: string; claimCode: string; messageId?: string; error?: string }> = [];
    for (const r of recipients) {
      const cardToken = crypto.randomBytes(12).toString('hex');
      const claimCode = `TL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const card = await prisma.scratchCard.create({
        data: {
          campaignId: campaign.id,
          listingId,
          customerPhone: `+91${r.d10}`,
          customerName: r.name,
          cardToken,
          claimCode,
        },
      });
      const shareUrl = `${getBaseSiteUrl()}/scratch/${card.cardToken}`;
      const text = `🎁 You received a Scratch Card from *${listing.brandName}*!\nOffer: *${campaign.name} (${campaign.rewardTitle})*\nLink: ${shareUrl}\nCode: *${claimCode}*`;
      const sendRes = await sendWhatsAppMessage({ owner: { kind: 'retailer', listingId }, toPhone: `91${r.d10}`, text });
      if (sendRes.success && sendRes.messageId) {
        await prisma.scratchCard.update({
          where: { id: card.id },
          data: { whatsappSentAt: new Date(), whatsappMessageId: sendRes.messageId, deliveryChannel: 'WHATSAPP_EVOLUTION' },
        });
        results.push({ phone: `+91${r.d10}`, claimCode, messageId: sendRes.messageId });
      } else {
        results.push({ phone: `+91${r.d10}`, claimCode, error: sendRes.error || 'WhatsApp send failed' });
      }
    }
    const sentCount = results.filter((x) => x.messageId).length;
    return {
      success: sentCount > 0,
      sentCount,
      total: results.length,
      results: results.slice(0, 10),
      section: 'scratch-cards',
    };
  }

  if (toolName === 'create_and_send_gst_bill') {
    const isWithoutGst = (listing as any).gstMode === 'WITHOUT_GST';
    if (!isWithoutGst && (!listing.gstin || !gstinChecksumOk(listing.gstin))) {
      return { success: false, missingGstin: true, error: 'Please enter your GSTIN in Section 11 (GST Billing) settings first.' };
    }
    const wa = await getWhatsAppStatus({ kind: 'retailer', listingId });
    if (!wa.connected) {
      return { success: false, notConnected: true, error: 'Please connect WhatsApp first — scan the QR code in Section 8.' };
    }
    const d10 = normalizeIndian10(String(args.customerPhone || ''));
    if (!d10) return { success: false, error: 'Valid 10-digit customer mobile number required.' };
    const rawItems = Array.isArray(args.items) ? args.items : [];
    if (rawItems.length === 0) return { success: false, error: 'At least 1 item is required for GST bill.' };

    const customerState = String(args.customerState || listing.state || 'Maharashtra');
    const calc = calculateGstInvoice({
      sellerGstin: listing.gstin || '',
      sellerState: listing.state,
      customerGstin: isWithoutGst ? null : (args.customerGstin || null),
      customerState,
      items: rawItems.map((it: any) => ({
        name: String(it.name || 'Item'),
        hsnSac: String(it.hsnSac || ''),
        quantity: Number(it.quantity || 1),
        rate: Number(it.rate || 0),
        taxPercent: isWithoutGst ? 0 : Number(it.taxPercent ?? 18),
      })),
      withoutGst: isWithoutGst,
    });

    const existingNums = await prisma.gstInvoice.findMany({ where: { listingId }, select: { invoiceNumber: true } });
    const invoiceNumber = buildNextInvoiceNumber(existingNums.map((x) => x.invoiceNumber), new Date());
    const created = await prisma.gstInvoice.create({
      data: {
        listingId,
        ownerUserId: listing.userId,
        invoiceNumber,
        invoiceDate: new Date(),
        invoiceType: isWithoutGst ? 'bill-of-supply' : 'tax-invoice',
        gstMode: isWithoutGst ? 'WITHOUT_GST' : 'GST_ENABLED',
        isB2B: !isWithoutGst && Boolean(args.customerGstin),
        sellerName: listing.brandName,
        sellerGstin: isWithoutGst ? '' : (listing.gstin || ''),
        sellerState: listing.state,
        sellerStateCode: calc.sellerStateCode,
        sellerAddress: [listing.address, listing.city].filter(Boolean).join(', ') || null,
        sellerPhone: listing.contactNumber,
        sellerLogoUrl: listing.logoUrl,
        sellerUpiId: listing.upiId,
        customerName: String(args.customerName || 'Customer'),
        customerPhone: `+91${d10}`,
        customerGstin: args.customerGstin || null,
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
        terms: listing.gstInvoiceTerms || 'Thank you for your business!',
        items: {
          create: calc.items.map((it, idx) => ({
            sortOrder: idx,
            name: it.name,
            hsnSac: it.hsnSac,
            quantity: it.quantity,
            unit: it.unit,
            rate: it.rate,
            discount: it.discount,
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

    const safeFileName = `${created.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
    const signedPdfUrl = `${getBaseSiteUrl()}/api/expo/gst-invoices/${created.id}/pdf?token=${created.pdfToken}`;
    const payLink = buildUpiPayLink(created);
    const caption = payLink
      ? `Your bill from ${created.sellerName} — ₹${created.grandTotal.toFixed(2)} (${created.invoiceNumber}).\nPay Now: ${payLink}\nUPI ID: ${String(created.sellerUpiId).trim()} (or scan the QR in the PDF)`
      : `Your bill from ${created.sellerName} — ₹${created.grandTotal.toFixed(2)} (${created.invoiceNumber}).\nYour GST bill PDF is attached.`;
    let sendRes = await sendWhatsAppMessage({
      owner: { kind: 'retailer', listingId },
      toPhone: `91${d10}`,
      media: { urlOrBase64: signedPdfUrl, type: 'document', caption, fileName: safeFileName },
    });
    if (!sendRes.success && !sendRes.notConnected) {
      const pdfBase64 = await generateGstInvoicePdfBase64(created);
      sendRes = await sendWhatsAppMessage({
        owner: { kind: 'retailer', listingId },
        toPhone: `91${d10}`,
        media: { urlOrBase64: pdfBase64, type: 'document', caption, fileName: safeFileName },
      });
    }

    if (!sendRes.success || !sendRes.messageId) {
      await prisma.gstInvoice.update({
        where: { id: created.id },
        data: { whatsappStatus: 'FAILED', whatsappError: sendRes.error || 'PDF send failed' },
      });
      return {
        success: false,
        invoiceNumber: created.invoiceNumber,
        error: sendRes.error || 'Invoice created, but WhatsApp PDF send failed.',
        section: 'gst-billing',
      };
    }

    await prisma.gstInvoice.update({
      where: { id: created.id },
      data: { whatsappStatus: 'SENT', whatsappSentAt: new Date(), whatsappMessageId: sendRes.messageId },
    });
    return {
      success: true,
      invoiceNumber: created.invoiceNumber,
      grandTotal: created.grandTotal,
      messageId: sendRes.messageId,
      pdfUrl: `${getBaseSiteUrl()}/api/expo/gst-invoices/${created.id}/pdf?token=${created.pdfToken}`,
      section: 'gst-billing',
    };
  }

  if (toolName === 'save_shop_memory' || toolName === 'list_shop_memory' || toolName === 'delete_shop_memory') {
    if (!isRetailAiMemoryEnabled(listingId)) {
      return { success: false, error: 'Shop memory feature is not enabled for this shop.' };
    }
    if (toolName === 'list_shop_memory') {
      const items = await prisma.retailerAiMemory.findMany({
        where: { listingId },
        orderBy: { updatedAt: 'desc' },
        take: 25,
        select: { factKey: true, factValue: true, updatedAt: true },
      });
      return { success: true, memories: items };
    }
    if (toolName === 'delete_shop_memory') {
      const key = String(args?.factKey || '').trim().toLowerCase().slice(0, 80);
      if (!key) return { success: false, error: 'factKey is required.' };
      await prisma.retailerAiMemory.deleteMany({ where: { listingId, factKey: key } });
      return { success: true, deletedKey: key };
    }
    const factKey = String(args?.factKey || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80);
    const factValue = String(args?.factValue || '').trim().slice(0, 1000);
    if (!factKey || !factValue) {
      return { success: false, error: 'factKey and factValue are required.' };
    }
    const saved = await prisma.retailerAiMemory.upsert({
      where: { listingId_factKey: { listingId, factKey } },
      create: { listingId, userId: listing.userId, factKey, factValue },
      update: { factValue },
      select: { factKey: true, factValue: true },
    });
    return { success: true, memory: saved };
  }

  if (toolName === 'search_shop_gmail') {
    if (!isConnectedAppsGmailEnabled(listingId)) {
      return { success: false, error: 'Gmail integration is not enabled for this shop.' };
    }
    return searchShopGmail(listingId, String(args?.query || 'in:inbox'));
  }

  if (toolName === 'send_shop_gmail') {
    if (!isConnectedAppsGmailEnabled(listingId)) {
      return { success: false, error: 'Gmail integration is not enabled for this shop.' };
    }
    return sendShopGmail(listingId, {
      to: String(args?.to || ''),
      subject: String(args?.subject || ''),
      body: String(args?.body || ''),
    });
  }

  return { success: false, error: `Unknown tool: ${toolName}` };
}
