import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  const host = req.headers.get('host') || 'tolee.in';
  const protocol = host.includes('localhost') ? 'http' : 'https';
  const baseUrl = `${protocol}://${host}`;

  const responseData = {
    name: 'Tolee Store',
    description: 'Tolee Reseller & Marketplace Store',
    url: baseUrl,
    home: baseUrl,
    gmt_offset: 5.5,
    timezone_string: 'Asia/Kolkata',
    namespaces: [
      'wp/v2',
      'wc/v3',
      'wc/v2',
      'wc/v1',
      'wc-telemetry'
    ],
    authentication: {
      oauth1: {
        version: '0.1'
      }
    },
    routes: {
      '/': {
        namespace: '',
        methods: ['GET'],
        endpoints: [{ methods: ['GET'], args: {} }],
        _links: { self: `${baseUrl}/wp-json/` }
      },
      '/wc/v3': {
        namespace: 'wc/v3',
        methods: ['GET'],
        endpoints: [{ methods: ['GET'], args: {} }]
      },
      '/wc/v3/system_status': {
        namespace: 'wc/v3',
        methods: ['GET'],
        endpoints: [{ methods: ['GET'], args: {} }]
      },
      '/wc/v3/products': {
        namespace: 'wc/v3',
        methods: ['GET', 'POST'],
        endpoints: [{ methods: ['GET', 'POST'], args: {} }]
      },
      '/wc/v3/orders': {
        namespace: 'wc/v3',
        methods: ['GET', 'POST'],
        endpoints: [{ methods: ['GET', 'POST'], args: {} }]
      },
      '/wc/v3/webhooks': {
        namespace: 'wc/v3',
        methods: ['GET', 'POST'],
        endpoints: [{ methods: ['GET', 'POST'], args: {} }]
      },
      '/wc/v3/payment_gateways': {
        namespace: 'wc/v3',
        methods: ['GET'],
        endpoints: [{ methods: ['GET'], args: {} }]
      }
    },
    _links: {
      help: [{ href: 'https://tolee.in' }]
    }
  };

  return NextResponse.json(responseData, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source',
      'Link': `<${baseUrl}/wp-json/>; rel="https://api.w.org/"`,
      'X-Robots-Tag': 'noindex'
    }
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}
