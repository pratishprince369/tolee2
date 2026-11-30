import crypto from "crypto";
import { prisma } from "@/lib/prisma";

export function generateConsumerKey(): string {
  // WooCommerce format: ck_ + 40 hex chars
  return "ck_" + crypto.randomBytes(20).toString("hex");
}

export function generateConsumerSecret(): string {
  // WooCommerce format: cs_ + 40 hex chars
  return "cs_" + crypto.randomBytes(20).toString("hex");
}

export function hashSecret(secret: string): string {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export type WcAuth = { consumerKey: string; consumerSecret: string } | null;

/**
 * WooCommerce auth: Bhunel sends EITHER
 *  Authorization: Basic base64(consumer_key:consumer_secret)
 * OR query: ?consumer_key=ck_...&consumer_secret=cs_...
 */
export function parseWcAuth(req: Request): WcAuth {
  const url = new URL(req.url);

  const qKey = url.searchParams.get("consumer_key");
  const qSecret = url.searchParams.get("consumer_secret");
  if (qKey && qSecret) return { consumerKey: qKey, consumerSecret: qSecret };

  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(auth.slice(6), "base64").toString("utf-8");
      const idx = decoded.indexOf(":");
      if (idx > 0) {
        return {
          consumerKey: decoded.slice(0, idx),
          consumerSecret: decoded.slice(idx + 1),
        };
      }
    } catch { /* fall through */ }
  }
  return null;
}

export function wcError(code: string, message: string, status: number) {
  return Response.json({ code, message, data: { status } }, { status });
}

export const WC_VERSION = "8.5.2";
export const WP_VERSION = "6.5.3";

export function formatListingAsWooCommerce(l: any) {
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
    sku: l.bhunelSku || l.bhunelProductId || "",
    price: String(l.price || ""),
    regular_price: String(l.regularPrice || l.price || ""),
    sale_price: "",
    manage_stock: false,
    stock_status: "instock",
    categories: [{ id: 1, name: l.category || "General", slug: (l.category || "general").toLowerCase() }],
    images,
  };
}

/**
 * Default Seller ID for Tolee Marketplace relation
 */
export async function getDefaultSellerId(): Promise<string> {
  try {
    const owner = await prisma.user.findFirst({
      where: {
        OR: [
          { email: "pratishrupawate369@gmail.com" },
          { email: "updatesonproperty@gmail.com" }
        ]
      },
      select: { id: true }
    });
    if (owner?.id) return owner.id;

    const anyUser = await prisma.user.findFirst({ select: { id: true } });
    return anyUser?.id || "cmp13r0v50000q1oydz0r2gwf";
  } catch {
    return "cmp13r0v50000q1oydz0r2gwf";
  }
}

/**
 * Default Tolee ID for Tolee Marketplace relation
 */
export async function getDefaultToleeId(): Promise<string | null> {
  try {
    const tolee = await prisma.tolee.findFirst({ select: { id: true } });
    return tolee?.id || null;
  } catch {
    return null;
  }
}
