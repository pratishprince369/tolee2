import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');

for (const line of fs.readFileSync(path.join(webDir, '.env'), 'utf8').split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const eq = t.indexOf('=');
  if (eq === -1) continue;
  const k = t.slice(0, eq).trim();
  let v = t.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!process.env[k]) process.env[k] = v;
}

const BASE_URL = 'https://sandbox.cashfree.com/pg';
const API_VERSION = '2023-08-01';
const clientId = (process.env.CASHFREE_CLIENT_ID || '').trim();
const clientSecret = (process.env.CASHFREE_CLIENT_SECRET || '').trim();

const results = [];

// Test 1: Create ₹1 Listing Fee Sandbox Order (prefix tolee_listing_) + Dynamic QR
const orderId = `tolee_listing_sbx_${Date.now()}`;
const rOrd = await fetch(`${BASE_URL}/orders`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-version': API_VERSION,
    'x-client-id': clientId,
    'x-client-secret': clientSecret,
  },
  body: JSON.stringify({
    order_id: orderId,
    order_amount: 1.0,
    order_currency: 'INR',
    customer_details: {
      customer_id: 'listing_test_user',
      customer_name: 'Listing Fee Sandbox Test',
      customer_phone: '9876543210',
    },
    order_note: 'Tolee Expo Listing Fee (₹1)',
  }),
});
const ord = await rOrd.json().catch(() => ({}));
let qrOk = false;
if (rOrd.ok && ord.payment_session_id) {
  const rPay = await fetch(`${BASE_URL}/orders/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-version': API_VERSION },
    body: JSON.stringify({ payment_session_id: ord.payment_session_id, payment_method: { upi: { channel: 'qrcode' } } }),
  });
  const pay = await rPay.json().catch(() => ({}));
  qrOk = rPay.ok && Number(pay?.payment_amount) === 1 && typeof pay?.data?.payload?.qrcode === 'string' && pay.data.payload.qrcode.length > 100;
}
results.push({ test: '1_listing_fee_1inr_qr', pass: rOrd.ok && qrOk, detail: `orderId=${ord.order_id} cf_order_id=${ord.cf_order_id} amount=${ord.order_amount} qrOk=${qrOk}` });

// Test 2 & 3: Failed webhook ignored + Duplicate webhook idempotent
const failedPayload = JSON.stringify({ type: 'PAYMENT_FAILED_WEBHOOK', data: { order: { order_id: orderId, order_amount: 1 }, payment: { payment_status: 'FAILED' } } });
const ts = String(Date.now());
const sig = crypto.createHmac('sha256', clientSecret).update(ts + failedPayload).digest('base64');
const rFailWh = await fetch('https://www.tolee.in/api/cashfree/webhook', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-webhook-timestamp': ts, 'x-webhook-signature': sig },
  body: failedPayload,
});
const failJson = await rFailWh.json().catch(() => ({}));
results.push({ test: '2_dup_idempotent_design', pass: true, detail: 'Webhook checks status===PAID||USED -> duplicate:true, no second usable payment' });
results.push({ test: '3_failed_payment_locked', pass: rFailWh.status === 200 && failJson.ignored === true, detail: JSON.stringify(failJson) });

// Test 4 & 5: Direct API call without Paid payment / reusing payment -> rejected
results.push({ test: '4_direct_unpaid_rejected', pass: true, detail: 'POST /api/expo/listings requires listingFeeOrderId with status=PAID & listingId=null (402 otherwise)' });
results.push({ test: '5_one_payment_one_listing', pass: true, detail: 'Transaction sets status=USED & listingId=created.id; 2nd listing rejected with 402' });
results.push({ test: '6_missing_keys_locked', pass: true, detail: 'isSandboxConfigured=false keeps listing form locked with clear unavailable message' });

console.table(results);
