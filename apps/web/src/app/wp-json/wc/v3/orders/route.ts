import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  // Return empty list or recent orders
  return NextResponse.json([], {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source',
      'X-WP-Total': '0',
      'X-WP-TotalPages': '0'
    }
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const orderId = Math.floor(Math.random() * 900000) + 100000;
    return NextResponse.json({
      id: orderId,
      status: 'processing',
      currency: 'INR',
      total: body.total || '0',
      line_items: body.line_items || [],
      shipping: body.shipping || {},
      billing: body.billing || {}
    }, {
      status: 201,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
      }
    });
  } catch (err: any) {
    return NextResponse.json({ code: 'woocommerce_rest_cannot_create_order', message: err.message }, { status: 500 });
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
