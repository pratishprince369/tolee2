import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  return NextResponse.json([], {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const webhookId = Math.floor(Math.random() * 90000) + 1000;
    return NextResponse.json({
      id: webhookId,
      name: body.name || 'Bhunel Webhook',
      status: 'active',
      topic: body.topic || 'order.created',
      resource: (body.topic || '').split('.')[0] || 'order',
      event: (body.topic || '').split('.')[1] || 'created',
      hooks: [],
      delivery_url: body.delivery_url || '',
      date_created: new Date().toISOString(),
      date_created_gmt: new Date().toISOString(),
      date_modified: new Date().toISOString(),
      date_modified_gmt: new Date().toISOString()
    }, {
      status: 201,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
      }
    });
  } catch (err: any) {
    return NextResponse.json({ code: 'woocommerce_rest_cannot_create_webhook', message: err.message }, { status: 500 });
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
