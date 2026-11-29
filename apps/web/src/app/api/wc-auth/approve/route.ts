import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { generateWooCommerceKeys } from '@/lib/woocommerce';
import { writeLimiter, getClientIp } from '@/lib/rate-limit';
import crypto from 'crypto';

export async function POST(req: Request) {
  try {
    const ip = getClientIp();
    if (writeLimiter.isRateLimited(ip)) {
      return NextResponse.json({ success: false, error: 'Too many requests. Please wait.' }, { status: 429 });
    }

    const body = await req.json();
    const { app_name, user_id, return_url, callback_url, scope } = body;

    const { consumerKey, consumerSecret, keyId } = generateWooCommerceKeys();
    const integrationId = 'wc_' + crypto.randomUUID();

    // 1. Save in Database using secure parameterized template tag
    try {
      await (prisma as any).$executeRaw`
        INSERT INTO "WooCommerceIntegration" (id, "consumerKey", "consumerSecret", "appName", "userId", permissions, "callbackUrl")
        VALUES (${integrationId}, ${consumerKey}, ${consumerSecret}, ${app_name || 'Bhunel'}, ${String(user_id || '')}, ${scope || 'read_write'}, ${callbackUrl || ''});
      `;
    } catch (dbErr) {
      console.error('Failed to save WooCommerceIntegration in DB:', dbErr);
    }

    // 2. Post keys to Bhunel callback_url if provided
    let callbackSuccess = false;
    if (callback_url && callback_url.startsWith('http')) {
      try {
        const payload = {
          key_id: keyId,
          user_id: user_id || '1',
          consumer_key: consumerKey,
          consumer_secret: consumerSecret,
          key_permissions: scope || 'read_write'
        };

        const cbRes = await fetch(callback_url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'WooCommerce/8.5.0 (Tolee Store)'
          },
          body: JSON.stringify(payload)
        });

        callbackSuccess = cbRes.ok;
      } catch (cbErr) {
        console.warn('Callback POST failed:', cbErr);
      }
    }

    // Build return redirect URL with success params
    let redirectUrl = return_url || 'https://bhunel.com/reseller/woocommerce';
    if (redirectUrl.includes('?')) {
      redirectUrl += `&success=1&user_id=${encodeURIComponent(user_id || '')}`;
    } else {
      redirectUrl += `?success=1&user_id=${encodeURIComponent(user_id || '')}`;
    }

    return NextResponse.json({
      success: true,
      redirectUrl,
      callbackSuccess,
      consumerKey,
      consumerSecret
    });
  } catch (err: any) {
    console.error('wc-auth approve error:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
