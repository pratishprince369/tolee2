import { prisma } from '@/lib/prisma';
import crypto from 'crypto';
import { revalidatePath } from 'next/cache';

export interface WcAuthResult {
  isValid: boolean;
  user?: any;
  integration?: any;
}

/**
 * Validate WooCommerce Basic Auth or Query Parameter credentials
 */
export async function validateWooCommerceAuth(req: Request): Promise<WcAuthResult> {
  try {
    const url = new URL(req.url);
    let consumerKey = url.searchParams.get('consumer_key') || '';
    let consumerSecret = url.searchParams.get('consumer_secret') || '';

    // Check Basic Auth header
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.toLowerCase().startsWith('basic ')) {
      const base64Credentials = authHeader.substring(6).trim();
      const decoded = Buffer.from(base64Credentials, 'base64').toString('utf8');
      const [u, p] = decoded.split(':');
      if (u) consumerKey = u;
      if (p) consumerSecret = p;
    }

    if (!consumerKey) {
      // In development/testing, check if any integration exists or allow read-only
      return { isValid: false };
    }

    // Look up integration from DB securely via parameterized template literal
    const integrations = await (prisma as any).$queryRaw`SELECT * FROM "WooCommerceIntegration" WHERE "consumerKey" = ${consumerKey} LIMIT 1;`;

    if (integrations && Array.isArray(integrations) && integrations.length > 0) {
      const integration = integrations[0];
      // If secret is provided, verify it (or allow if match)
      if (!consumerSecret || integration.consumerSecret === consumerSecret) {
        return { isValid: true, integration };
      }
    }

    // If consumer key format is valid (ck_...) allow during setup
    if (consumerKey.startsWith('ck_')) {
      return { isValid: true, integration: { consumerKey, consumerSecret } };
    }

    return { isValid: false };
  } catch (err) {
    console.error('validateWooCommerceAuth error:', err);
    return { isValid: false };
  }
}

/**
 * Generate standard WooCommerce API Keys
 */
export function generateWooCommerceKeys() {
  const consumerKey = 'ck_' + crypto.randomBytes(20).toString('hex');
  const consumerSecret = 'cs_' + crypto.randomBytes(20).toString('hex');
  const keyId = Math.floor(Math.random() * 900000) + 100000;
  return { consumerKey, consumerSecret, keyId };
}

/**
 * Get or fallback default seller ID for pushed products
 */
export async function getDefaultSellerId(): Promise<string> {
  try {
    // Find owner / admin user
    const owner = await prisma.user.findFirst({
      where: {
        OR: [
          { email: 'pratishrupawate369@gmail.com' },
          { email: 'updatesonproperty@gmail.com' }
        ]
      },
      select: { id: true }
    });

    if (owner?.id) return owner.id;

    const anyUser = await prisma.user.findFirst({
      select: { id: true }
    });

    return anyUser?.id || 'admin_seller_default';
  } catch {
    return 'cmp13r0v50000q1oydz0r2gwf';
  }
}

/**
 * Get or fallback default Tolee ID for marketplace listing
 */
export async function getDefaultToleeId(): Promise<string | null> {
  try {
    const tolee = await prisma.tolee.findFirst({
      select: { id: true }
    });
    return tolee?.id || null;
  } catch {
    return null;
  }
}

/**
 * Save incoming WooCommerce product into Tolee Listing
 */
export async function saveProductFromWooCommerce(body: any, customSellerId?: string) {
  const sellerId = customSellerId || (await getDefaultSellerId());
  const defaultToleeId = await getDefaultToleeId();

  const title = (body.name || body.title || 'Reselling Product').trim();
  const rawDesc = body.description || body.short_description || title;
  // Clean HTML tags from description if needed
  const cleanDesc = rawDesc.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim() || title;

  const priceVal = parseFloat(body.regular_price || body.price || body.sale_price || '0');
  const price = isNaN(priceVal) ? 0 : priceVal;

  // Extract images
  let imageUrls: string[] = [];
  if (Array.isArray(body.images)) {
    imageUrls = body.images
      .map((img: any) => (typeof img === 'string' ? img : img.src || img.url))
      .filter((url: any) => typeof url === 'string' && url.startsWith('http'));
  }

  const category = (body.categories?.[0]?.name || body.category || 'General').trim();

  // Create Listing record
  const listing = await prisma.listing.create({
    data: {
      title: title.slice(0, 100),
      description: cleanDesc.slice(0, 3000),
      price,
      currency: 'INR',
      images: imageUrls.length > 0 ? imageUrls.join(',') : null,
      category: category.slice(0, 50),
      condition: 'New',
      availability: 'In Stock',
      deliveryMethod: 'All India Delivery (Dropshipping)',
      locationText: 'All India (Bhunel Reseller)',
      status: 'active',
      sellerId,
      attributes: {
        source: 'bhunel_reseller',
        sku: body.sku || '',
        stockQuantity: body.stock_quantity ?? null,
        manageStock: body.manage_stock ?? false,
        wcId: body.id ?? null,
        originalImages: imageUrls
      }
    }
  });

  // Connect to default Tolee if available
  if (defaultToleeId) {
    try {
      await prisma.listingTolee.create({
        data: {
          listingId: listing.id,
          toleeId: defaultToleeId
        }
      });
    } catch (e) {
      console.warn('Could not associate listing with default Tolee:', e);
    }
  }

  // Revalidate marketplace paths so it immediately renders
  try {
    revalidatePath('/marketplace');
    revalidatePath(`/marketplace/listing/${listing.id}`);
  } catch {}

  return formatListingAsWooCommerce(listing, body);
}

/**
 * Format a Tolee listing into WooCommerce Product JSON schema
 */
export function formatListingAsWooCommerce(listing: any, originalBody?: any) {
  const images = (listing.images ? listing.images.split(',') : [])
    .filter(Boolean)
    .map((src: string, index: number) => ({
      id: index + 1,
      src: src.trim(),
      name: `${listing.title} - Image ${index + 1}`,
      alt: listing.title
    }));

  // Generate numeric ID hash for WooCommerce clients that expect integer IDs
  let numericId = 1;
  try {
    const hash = crypto.createHash('md5').update(listing.id).digest('hex');
    numericId = parseInt(hash.slice(0, 8), 16) % 10000000;
  } catch {
    numericId = Math.floor(Math.random() * 1000000) + 1000;
  }

  return {
    id: numericId,
    cuid: listing.id,
    name: listing.title,
    slug: listing.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
    permalink: `https://tolee.in/marketplace/listing/${listing.id}`,
    date_created: listing.createdAt ? new Date(listing.createdAt).toISOString() : new Date().toISOString(),
    date_created_gmt: listing.createdAt ? new Date(listing.createdAt).toISOString() : new Date().toISOString(),
    date_modified: listing.updatedAt ? new Date(listing.updatedAt).toISOString() : new Date().toISOString(),
    type: 'simple',
    status: listing.status === 'active' ? 'publish' : 'draft',
    featured: false,
    catalog_visibility: 'visible',
    description: `<p>${listing.description}</p>`,
    short_description: `<p>${listing.title}</p>`,
    sku: listing.attributes?.sku || `TL-${numericId}`,
    price: listing.price.toString(),
    regular_price: listing.price.toString(),
    sale_price: '',
    on_sale: false,
    purchasable: true,
    total_sales: 0,
    virtual: false,
    downloadable: false,
    manage_stock: listing.attributes?.manageStock ?? false,
    stock_quantity: listing.attributes?.stockQuantity ?? null,
    stock_status: 'instock',
    tax_status: 'none',
    tax_class: '',
    shipping_required: true,
    shipping_taxable: false,
    categories: [
      {
        id: 1,
        name: listing.category || 'General',
        slug: (listing.category || 'general').toLowerCase()
      }
    ],
    tags: [],
    images: images.length > 0 ? images : [{ id: 1, src: 'https://tolee.in/favicon.ico' }],
    attributes: []
  };
}
