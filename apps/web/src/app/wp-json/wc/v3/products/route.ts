import { prisma } from "@/lib/prisma";
import {
  parseWcAuth,
  hashSecret,
  timingSafeEqual,
  wcError,
  getDefaultSellerId,
  getDefaultToleeId
} from "@/lib/woocommerce";

export const dynamic = "force-dynamic";

async function requireAuth(req: Request) {
  const auth = parseWcAuth(req);
  if (!auth) return null;
  const row = await prisma.wooCommerceIntegration.findUnique({
    where: { consumerKey: auth.consumerKey },
  });
  if (!row) return null;
  if (!timingSafeEqual(row.consumerSecretHash, hashSecret(auth.consumerSecret))) return null;
  return row;
}

function toWcProduct(l: any) {
  let images: any[] = [];
  if (Array.isArray(l.images)) {
    images = l.images;
  } else if (typeof l.images === "string") {
    images = l.images.split(",").filter(Boolean).map((src: string, i: number) => ({
      id: i + 1,
      src: src.trim(),
      alt: l.title || "",
    }));
  }

  return {
    id: l.id,
    name: l.title,
    slug: (l.title || "product").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""),
    permalink: `https://tolee.in/marketplace/listing/${l.id}`,
    date_created: l.createdAt?.toISOString?.() || new Date().toISOString(),
    date_modified: l.updatedAt?.toISOString?.() || new Date().toISOString(),
    type: "simple",
    status: "publish",
    featured: false,
    catalog_visibility: "visible",
    description: l.description || "",
    short_description: l.shortDescription || l.description || "",
    price: String(l.price || ""),
    regular_price: String(l.regularPrice || l.price || ""),
    sale_price: "",
    on_sale: false,
    purchasable: true,
    images: images.map((img: any, i: number) => ({
      id: i + 1,
      src: typeof img === "string" ? img : img.src,
      alt: typeof img === "string" ? "" : img.alt || "",
    })),
    categories: [{ id: 1, name: l.category || "General", slug: (l.category || "General").toLowerCase() }],
  };
}

export async function GET(req: Request) {
  const authed = await requireAuth(req);
  if (!authed) return wcError("woocommerce_rest_cannot_view", "Sorry, you cannot list resources.", 401);

  const listings = await prisma.listing.findMany({
    where: { source: "bhunel" },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return Response.json(listings.map(toWcProduct), {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    },
  });
}

export async function POST(req: Request) {
  const authed = await requireAuth(req);
  if (!authed) return wcError("woocommerce_rest_cannot_view", "Sorry, you cannot create resources.", 401);

  const body = await req.json().catch(() => ({}));
  const name = String(body.name || body.title || "").trim();
  const rawPrice = String(body.regular_price || body.price || "").trim();
  if (!name) return wcError("woocommerce_rest_invalid_product", "Product name is required.", 400);

  const parsedPrice = parseFloat(rawPrice) || 0;

  const rawImages = Array.isArray(body.images)
    ? body.images
        .map((im: any) => ({ src: typeof im === "string" ? im : im.src, alt: typeof im === "string" ? "" : im.alt || "" }))
        .filter((x: any) => x.src)
    : [];

  const imagesString = rawImages.map((x: any) => x.src).join(",");
  const category = body.categories?.[0]?.name || body.category || "General";
  const bhunelId = String(body.id || body.sku || body.meta_data?.find?.((m: any) => m.key === "bhunel_product_id")?.value || "");

  const sellerId = await getDefaultSellerId();
  const defaultToleeId = await getDefaultToleeId();

  // Dedupe: same Bhunel product pushed twice = update, not duplicate listing
  const existing = bhunelId
    ? await prisma.listing.findUnique({ where: { bhunelProductId: bhunelId } }).catch(() => null)
    : null;

  const data: any = {
    title: name.slice(0, 100),
    description: String(body.description || name).slice(0, 3000),
    price: parsedPrice,
    regularPrice: parsedPrice,
    currency: "INR",
    images: imagesString || null,
    category: category.slice(0, 50),
    condition: "New",
    availability: "In Stock",
    deliveryMethod: "All India Delivery (Bhunel Dropshipping)",
    locationText: "All India",
    source: "bhunel",
    bhunelProductId: bhunelId || null,
    bhunelSku: String(body.sku || ""),
    status: "active", // active ensures instant display on tolee.in/marketplace
    sellerId,
  };

  let listing: any;
  if (existing) {
    listing = await prisma.listing.update({ where: { id: existing.id }, data });
  } else {
    listing = await prisma.listing.create({ data });

    // Connect to general default Tolee if available
    if (defaultToleeId) {
      try {
        await prisma.listingTolee.create({
          data: {
            listingId: listing.id,
            toleeId: defaultToleeId,
          },
        });
      } catch (err) {
        // Safe ignore duplicate relation
      }
    }
  }

  // Marketplace reads from the SAME Listing table, so it is live instantly.
  return Response.json(toWcProduct(listing), {
    status: 201,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    },
  });
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    },
  });
}
