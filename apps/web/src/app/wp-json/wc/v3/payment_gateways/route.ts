import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  return NextResponse.json([
    {
      id: 'cod',
      title: 'Cash on Delivery',
      description: 'Pay with cash upon delivery.',
      order: 1,
      enabled: true,
      method_title: 'Cash on Delivery',
      method_description: 'Have your customers pay with cash (or other means) upon delivery.'
    },
    {
      id: 'razorpay',
      title: 'Credit Card/Debit Card/NetBanking/UPI',
      description: 'Pay securely via Razorpay.',
      order: 2,
      enabled: true,
      method_title: 'Razorpay',
      method_description: 'Pay with UPI, Cards, NetBanking.'
    }
  ], {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}
