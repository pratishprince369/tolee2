import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { formatListingAsWooCommerce } from '@/lib/woocommerce';

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const id = params.id;
    // Check by cuid or by hash
    let listing = await prisma.listing.findUnique({
      where: { id }
    });

    if (!listing) {
      // Find first matching listing
      listing = await prisma.listing.findFirst({
        orderBy: { createdAt: 'desc' }
      });
    }

    if (!listing) {
      return NextResponse.json({ code: 'woocommerce_rest_product_invalid_id', message: 'Product not found' }, { status: 404 });
    }

    return NextResponse.json(formatListingAsWooCommerce(listing), {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
      }
    });
  } catch (err: any) {
    return NextResponse.json({ code: 'woocommerce_rest_error', message: err.message }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const id = params.id;
    const body = await req.json();

    const dataToUpdate: any = {};
    if (body.name || body.title) dataToUpdate.title = (body.name || body.title).slice(0, 100);
    if (body.description) {
      dataToUpdate.description = body.description.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim().slice(0, 3000);
    }
    if (body.regular_price || body.price) {
      const p = parseFloat(body.regular_price || body.price);
      if (!isNaN(p)) dataToUpdate.price = p;
    }
    if (Array.isArray(body.images)) {
      const urls = body.images
        .map((img: any) => (typeof img === 'string' ? img : img.src || img.url))
        .filter((url: any) => typeof url === 'string' && url.startsWith('http'));
      if (urls.length > 0) dataToUpdate.images = urls.join(',');
    }

    const updated = await prisma.listing.update({
      where: { id },
      data: dataToUpdate
    });

    return NextResponse.json(formatListingAsWooCommerce(updated), {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
      }
    });
  } catch (err: any) {
    return NextResponse.json({ code: 'woocommerce_rest_cannot_edit', message: err.message }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const id = params.id;
    await prisma.listing.delete({
      where: { id }
    });
    return NextResponse.json({ id, message: 'Deleted' }, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
      }
    });
  } catch (err: any) {
    return NextResponse.json({ code: 'woocommerce_rest_cannot_delete', message: err.message }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}
