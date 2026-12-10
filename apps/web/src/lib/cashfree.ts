import crypto from 'node:crypto';

export const CASHFREE_API_VERSION = '2023-08-01';
export const CASHFREE_SANDBOX_BASE_URL = 'https://sandbox.cashfree.com/pg';
export const CASHFREE_PRODUCTION_BASE_URL = 'https://api.cashfree.com/pg';
// Single source of truth for Expo Subscription Plans
export const FREE_TRIAL_HOURS = 24;
export const MONTHLY_PLAN_AMOUNT = 999;
export const YEARLY_PLAN_AMOUNT = 12000;
export const LISTING_FEE_AMOUNT = MONTHLY_PLAN_AMOUNT;
export type SubscriptionPlanType = 'MONTHLY' | 'YEARLY';

export function resolveCashfreeCustomerPhone(rawPhone?: string | null, seed?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '').slice(-10);
  if (/^[6-9]\d{9}$/.test(digits) && digits !== '9999999999') {
    return digits;
  }
  const hash = crypto.createHash('sha256').update(String(seed || 'tolee-user')).digest();
  let suffix = '';
  for (let i = 0; i < 9; i++) {
    suffix += String(hash[i] % 10);
  }
  if (suffix === '999999999') suffix = '888888888';
  return `9${suffix}`;
}

export function getCashfreeConfig() {
  const clientId = (process.env.CASHFREE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.CASHFREE_CLIENT_SECRET || '').trim();
  const rawEnv = (process.env.CASHFREE_ENV || '').trim().toLowerCase();

  const isProduction = rawEnv === 'production' || rawEnv === 'prod';
  const isSandbox = rawEnv === 'sandbox';
  const configured = Boolean(clientId && clientSecret && (isSandbox || isProduction));
  const env = isProduction ? 'production' : isSandbox ? 'sandbox' : 'unconfigured';

  return {
    configured,
    env,
    clientId,
    clientSecret,
    baseUrl: isProduction ? CASHFREE_PRODUCTION_BASE_URL : CASHFREE_SANDBOX_BASE_URL,
  };
}

export function isCashfreeConfigured(): boolean {
  return getCashfreeConfig().configured;
}

function getHeaders(includeAuth = true): Record<string, string> {
  const cfg = getCashfreeConfig();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-api-version': CASHFREE_API_VERSION,
  };
  if (includeAuth) {
    headers['x-client-id'] = cfg.clientId;
    headers['x-client-secret'] = cfg.clientSecret;
  }
  return headers;
}

export async function createCashfreeOrder(params: {
  orderId: string;
  amount: number;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  returnUrl?: string;
  notifyUrl?: string;
  orderNote?: string;
}) {
  const cfg = getCashfreeConfig();
  if (!cfg.configured) {
    throw new Error('Cashfree payment gateway is not configured.');
  }

  const res = await fetch(`${cfg.baseUrl}/orders`, {
    method: 'POST',
    headers: getHeaders(true),
    body: JSON.stringify({
      order_id: params.orderId,
      order_amount: Number(params.amount.toFixed(2)),
      order_currency: 'INR',
      customer_details: {
        customer_id: params.customerId,
        customer_name: params.customerName,
        customer_phone: params.customerPhone,
        ...(params.customerEmail ? { customer_email: params.customerEmail } : {}),
      },
      order_meta: {
        ...(params.returnUrl ? { return_url: params.returnUrl } : {}),
        ...(params.notifyUrl ? { notify_url: params.notifyUrl } : {}),
      },
      ...(params.orderNote ? { order_note: params.orderNote } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[Cashfree] Create Order failed:', res.status, data?.message);
    throw new Error('Unable to create payment order. Please try again.');
  }
  return data as {
    cf_order_id?: string | number;
    order_id: string;
    order_amount: number;
    order_currency: string;
    order_status: string;
    payment_session_id: string;
  };
}

export async function fetchCashfreeOrder(orderId: string) {
  const cfg = getCashfreeConfig();
  if (!cfg.configured) {
    throw new Error('Cashfree payment gateway is not configured.');
  }

  const res = await fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
    method: 'GET',
    headers: getHeaders(true),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Cashfree Get Order failed (${res.status})`);
  }
  return data as {
    cf_order_id?: string | number;
    order_id: string;
    order_amount: number;
    order_status: string;
  };
}

export async function fetchCashfreeOrderPayments(orderId: string) {
  const cfg = getCashfreeConfig();
  if (!cfg.configured) return [];
  try {
    const res = await fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, {
      method: 'GET',
      headers: getHeaders(true),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => []);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function verifyCashfreeWebhookSignature(params: {
  rawBody: string;
  timestamp: string | null;
  signature: string | null;
}): boolean {
  const cfg = getCashfreeConfig();
  if (!cfg.clientSecret || !params.timestamp || !params.signature || !params.rawBody) {
    return false;
  }
  const signedPayload = `${params.timestamp}${params.rawBody}`;
  const expected = crypto
    .createHmac('sha256', cfg.clientSecret)
    .update(signedPayload)
    .digest('base64');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(params.signature.trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}
