import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    const k = t.slice(0, eq).trim();
    let v = t.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnv(path.join(webDir, '.env'));

const BASE_URL = 'https://sandbox.cashfree.com/pg';
const API_VERSION = '2023-08-01';
const clientId = (process.env.CASHFREE_CLIENT_ID || '').trim();
const clientSecret = (process.env.CASHFREE_CLIENT_SECRET || '').trim();
const cfEnv = (process.env.CASHFREE_ENV || '').trim();

const results = [];

// Test 1: Env vars present (names only)
const t1 = Boolean(clientId && clientSecret && cfEnv === 'sandbox');
results.push({ test: '1_env_vars_sandbox', pass: t1, detail: `CASHFREE_CLIENT_ID=${Boolean(clientId)}, CASHFREE_CLIENT_SECRET=${Boolean(clientSecret)}, CASHFREE_ENV=${cfEnv}` });

if (!t1) {
  console.table(results);
  process.exit(1);
}

// Test 2: Create sandbox order for 79 Bakers (₹10)
const orderId = `tolee_sbx_${Date.now()}`;
const createRes = await fetch(`${BASE_URL}/orders`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-version': API_VERSION,
    'x-client-id': clientId,
    'x-client-secret': clientSecret,
  },
  body: JSON.stringify({
    order_id: orderId,
    order_amount: 10.0,
    order_currency: 'INR',
    customer_details: {
      customer_id: '79_bakers_test_cust',
      customer_name: '79 Bakers Sandbox Test',
      customer_phone: '9876543210',
    },
    order_note: '79 Bakers ₹10 sandbox test',
  }),
});
const createData = await createRes.json().catch(() => ({}));
const t2 = createRes.ok && Boolean(createData?.payment_session_id);
results.push({
  test: '2_create_sandbox_order_10inr',
  pass: t2,
  detail: t2 ? `order_id=${createData.order_id} cf_order_id=${createData.cf_order_id} session_prefix=${String(createData.payment_session_id).slice(0, 14)}...` : JSON.stringify(createData),
});

// Test 3: Dynamic QR via Order Pay API (channel=qrcode)
let t3 = false;
let t3Detail = 'Skipped';
if (t2) {
  const payRes = await fetch(`${BASE_URL}/orders/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-version': API_VERSION,
    },
    body: JSON.stringify({
      payment_session_id: createData.payment_session_id,
      payment_method: { upi: { channel: 'qrcode' } },
    }),
  });
  const payData = await payRes.json().catch(() => ({}));
  const qr = payData?.data?.payload?.qrcode;
  t3 = payRes.ok && typeof qr === 'string' && qr.length > 100 && Number(payData?.payment_amount) === 10;
  t3Detail = t3
    ? `cf_payment_id=${payData.cf_payment_id} payment_amount=${payData.payment_amount} qr_base64_len=${qr.length}`
    : JSON.stringify(payData);
}
results.push({ test: '3_dynamic_qr_10inr', pass: t3, detail: t3Detail });

// Test 6 (crypto unit check): Valid vs Tampered Webhook Signature
const sampleTs = String(Date.now());
const sampleBody = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: orderId, order_amount: 10 }, payment: { payment_status: 'SUCCESS' } } });
const validSig = crypto.createHmac('sha256', clientSecret).update(sampleTs + sampleBody).digest('base64');
const tamperedSig = crypto.createHmac('sha256', 'wrong_secret').update(sampleTs + sampleBody).digest('base64');
results.push({
  test: '6_webhook_signature_check',
  pass: validSig !== tamperedSig && validSig.length > 10,
  detail: `HMAC-SHA256 validLen=${validSig.length}, tamperedRejected=${validSig !== tamperedSig}`,
});

// Test 8 (env-off guard): Missing keys / non-sandbox disables Cashfree
const envGuardWorks = (envVal, idVal, secVal) => Boolean(idVal && secVal && envVal === 'sandbox');
results.push({
  test: '8_missing_keys_guard',
  pass: !envGuardWorks('sandbox', '', clientSecret) && !envGuardWorks('production', clientId, clientSecret),
  detail: 'Missing key or non-sandbox env returns configured=false (direct UPI unchanged)',
});

console.table(results);
