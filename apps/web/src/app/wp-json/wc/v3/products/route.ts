import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  validateWooCommerceAuth,
  saveProductFromWooCommerce,
  formatListingAsWooCommerce
} from '@/lib/woocommerce';

export async function GET(req: Request) {
  try {
    const auth = await validateWooCommerceAuth(req);
    // Allow reading products
    const url = new URL(req.url);
    const page = parseInt(url.searchParams.get('page') || '1', 10);
    const perPage = parseInt(url.searchParams.get('per_page') || '10', 10);
    const search = url.searchParams.get('search') || '';

    const whereClause: any = {
      status: { in: ['active', 'sold'] }
    };

    if (search) {
      whereClause.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { category: { contains: search, mode: 'insensitive' } }
      ];
    }

    const [total, listings] = await Promise.all([
      prisma.listing.count({ where: whereClause }),
      prisma.listing.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * perPage,
        take: perPage
      })
    ]);

    const formatted = listings.map(l => formatListingAsWooCommerce(l));

    return NextResponse.json(formatted, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source',
        'X-WP-Total': total.toString(),
        'X-WP-TotalPages': Math.ceil(total / perPage).toString()
      }
    });
  } catch (err: any) {
    console.error('GET /wp-json/wc/v3/products error:', err);
    return NextResponse.json({ code: 'woocommerce_rest_cannot_view', message: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    if (!body || (!body.name && !body.title)) {
      return NextResponse.json({
        code: 'woocommerce_rest_missing_product_name',
        message: 'Product name is required.'
      }, { status: 400 });
    }

    const createdProduct = await saveProductFromWooCommerce(body);

    return NextResponse.json(createdProduct, {
      status: 201,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
      }
    });
  } catch (err: any) {
    console.error('POST /wp-json/wc/v3/products error:', err);
    return NextResponse.json({
      code: 'woocommerce_rest_cannot_create',
      message: err?.message || 'Failed to save product on Tolee'
    }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}
