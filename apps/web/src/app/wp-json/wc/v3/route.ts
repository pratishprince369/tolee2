import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  const host = req.headers.get('host') || 'tolee.in';
  const protocol = host.includes('localhost') ? 'http' : 'https';
  const baseUrl = `${protocol}://${host}`;

  return NextResponse.json({
    namespace: 'wc/v3',
    routes: {
      '/wc/v3': {
        namespace: 'wc/v3',
        methods: ['GET']
      },
      '/wc/v3/products': {
        namespace: 'wc/v3',
        methods: ['GET', 'POST']
      },
      '/wc/v3/orders': {
        namespace: 'wc/v3',
        methods: ['GET', 'POST']
      },
      '/wc/v3/system_status': {
        namespace: 'wc/v3',
        methods: ['GET']
      },
      '/wc/v3/webhooks': {
        namespace: 'wc/v3',
        methods: ['GET', 'POST']
      },
      '/wc/v3/payment_gateways': {
        namespace: 'wc/v3',
        methods: ['GET']
      }
    },
    _links: {
      self: [{ href: `${baseUrl}/wp-json/wc/v3` }]
    }
  }, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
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
