import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
  getCashfreeConfig,
  verifyCashfreeWebhookSignature,
} from '@/lib/cashfree';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const timestamp = req.headers.get('x-webhook-timestamp');
  const signature = req.headers.get('x-webhook-signature');

  const signatureValid = verifyCashfreeWebhookSignature({ rawBody, timestamp, signature });

  let payload: any = {};
  try {
    payload = JSON.parse(rawBody || '{}');
  } catch {
    payload = {};
  }

  const eventType = String(payload?.type || 'UNKNOWN');
  const orderId = payload?.data?.order?.order_id ? String(payload.data.order.order_id) : null;

  if (!signatureValid) {
    await prisma.cashfreeWebhookLog
      .create({
        data: {
          eventType,
          orderId,
          status: 'REJECTED_401',
          signatureValid: false,
          processed: false,
          note: 'Missing or invalid x-webhook-signature',
        },
      })
      .catch(() => {});

    console.warn('[CASHFREE_WEBHOOK_REJECTED]', { eventType, orderId });
    return NextResponse.json({ success: false, error: 'Invalid webhook signature' }, { status: 401 });
  }

  try {
    const isSuccessEvent =
      eventType === 'PAYMENT_SUCCESS_WEBHOOK' ||
      payload?.data?.payment?.payment_status === 'SUCCESS';

    if (!isSuccessEvent || !orderId) {
      await prisma.cashfreeWebhookLog.create({
        data: {
          eventType,
          orderId,
          status: 'IGNORED',
          signatureValid: true,
          processed: false,
          note: 'Non-success event or missing order_id',
        },
      });
      return NextResponse.json({ success: true, ignored: true });
    }

    // §4: Fetch order directly from Cashfree before trusting payload
    const verifiedOrder = await fetchCashfreeOrder(orderId);
    if (verifiedOrder.order_status !== 'PAID') {
      await prisma.cashfreeWebhookLog.create({
        data: {
          eventType,
          orderId,
          status: `ORDER_${verifiedOrder.order_status}`,
          signatureValid: true,
          processed: false,
          note: `Cashfree order_status is ${verifiedOrder.order_status}, not PAID`,
        },
      });
      return NextResponse.json({ success: true, orderStatus: verifiedOrder.order_status, paid: false });
    }

    // Extract PG fee if reported by Cashfree payments/charges
    const payments = await fetchCashfreeOrderPayments(orderId);
    const paidTx = payments.find((p: any) => p?.payment_status === 'SUCCESS') || payments[0] || {};
    const webhookCharges = payload?.data?.charges_details || paidTx?.payment_charges || {};
    const pgFee = Number(
      webhookCharges?.service_charge ||
        webhookCharges?.total_charge ||
        paidTx?.service_charge ||
        0
    );
    const grossAmount = Number(verifiedOrder.order_amount);
    const netCredited = Number(Math.max(0, grossAmount - (Number.isFinite(pgFee) ? pgFee : 0)).toFixed(2));
    const cfPaymentId = paidTx?.cf_payment_id
      ? String(paidTx.cf_payment_id)
      : payload?.data?.payment?.cf_payment_id
        ? String(payload.data.payment.cf_payment_id)
        : null;

    const result = await prisma.$transaction(async (tx) => {
      if (orderId.startsWith('tolee_listing_')) {
        const feePayment = await tx.listingFeePayment.findUnique({ where: { orderId } });
        if (!feePayment) {
          return { missingOrder: true };
        }
        if (feePayment.status === 'PAID' || feePayment.status === 'USED') {
          return { duplicate: true, paymentId: feePayment.id };
        }
        await tx.listingFeePayment.update({
          where: { orderId },
          data: {
            status: 'PAID',
            cfPaymentId: cfPaymentId || feePayment.cfPaymentId,
            webhookVerifiedAt: new Date(),
          },
        });
        return { duplicate: false, paymentId: feePayment.id, listingFeePaid: true };
      }

      if (orderId.startsWith('tolee_ads_')) {
        // Ads Wallet Recharge order (§2: separate paid balance, never touch promoBalance)
        const existingAdsLedger = await tx.adsWalletLedger.findUnique({ where: { orderId } });
        if (existingAdsLedger) {
          return { duplicate: true, ledgerId: existingAdsLedger.id };
        }

        const adsOrder = await tx.adsWalletRechargeOrder.findUnique({ where: { orderId } });
        if (!adsOrder) {
          return { missingOrder: true };
        }

        await tx.adsWalletRechargeOrder.update({
          where: { orderId },
          data: {
            status: 'PAID',
            cfPaymentId: cfPaymentId || adsOrder.cfPaymentId,
            webhookVerifiedAt: new Date(),
          },
        });

        const updatedWallet = await tx.wallet.upsert({
          where: { userId: adsOrder.userId },
          update: {
            realBalance: { increment: grossAmount },
            balance: { increment: grossAmount },
            totalEarned: { increment: grossAmount },
          },
          create: {
            userId: adsOrder.userId,
            realBalance: grossAmount,
            promoBalance: 2500,
            balance: 2500 + grossAmount,
            totalEarned: 2500 + grossAmount,
          },
        });

        await tx.walletTransaction.create({
          data: {
            walletId: updatedWallet.id,
            amount: grossAmount,
            type: 'deposit',
            description: `Cashfree UPI Ads Recharge (${orderId})`,
          },
        });

        const createdAdsLedger = await tx.adsWalletLedger.create({
          data: {
            userId: adsOrder.userId,
            walletId: updatedWallet.id,
            orderId,
            creditType: 'PAID',
            grossAmount,
            pgFee: Number.isFinite(pgFee) ? Number(pgFee.toFixed(2)) : 0,
            netCredited,
            runningPaid: Number(updatedWallet.realBalance.toFixed(2)),
            env: getCashfreeConfig().env,
          },
        });

        return { duplicate: false, ledgerId: createdAdsLedger.id, runningPaid: updatedWallet.realBalance };
      }

      // Counter QR Shop Payment order
      // Idempotency check: skip if ledger entry already exists for this orderId
      const existingLedger = await tx.shopWalletLedger.findUnique({ where: { orderId } });
      if (existingLedger) {
        return { duplicate: true, ledgerId: existingLedger.id };
      }

      const dbOrder = await tx.cashfreeOrder.findUnique({
        where: { orderId },
        include: { listing: { select: { userId: true } } },
      });
      if (!dbOrder) {
        return { missingOrder: true };
      }

      await tx.cashfreeOrder.update({
        where: { orderId },
        data: {
          status: 'PAID',
          cfPaymentId: cfPaymentId || dbOrder.cfPaymentId,
          webhookVerifiedAt: new Date(),
        },
      });

      if (dbOrder.customerId) {
        await tx.retailerCustomer.update({
          where: { id: dbOrder.customerId },
          data: {
            lastPaymentStatus: 'PAID',
            lastPaidAmount: grossAmount,
            lastPaidAt: new Date(),
            lastCashfreeOrderId: orderId,
          },
        });
      }

      const lastEntry = await tx.shopWalletLedger.findFirst({
        where: { listingId: dbOrder.listingId },
        orderBy: { createdAt: 'desc' },
        select: { runningBalance: true },
      });
      const runningBalance = Number(((lastEntry?.runningBalance || 0) + netCredited).toFixed(2));

      const createdLedger = await tx.shopWalletLedger.create({
        data: {
          listingId: dbOrder.listingId,
          userId: dbOrder.listing.userId,
          orderId,
          grossAmount,
          pgFee: Number.isFinite(pgFee) ? Number(pgFee.toFixed(2)) : 0,
          netCredited,
          runningBalance,
          env: getCashfreeConfig().env,
        },
      });

      return { duplicate: false, ledgerId: createdLedger.id, runningBalance };
    });

    await prisma.cashfreeWebhookLog.create({
      data: {
        eventType,
        orderId,
        status: result.duplicate ? 'DUPLICATE_SKIPPED' : result.missingOrder ? 'ORDER_NOT_IN_DB' : 'PAID_CREDITED',
        signatureValid: true,
        processed: !result.duplicate && !result.missingOrder,
        note: JSON.stringify(result),
      },
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[POST /api/cashfree/webhook]:', err?.message || err);
    await prisma.cashfreeWebhookLog
      .create({
        data: {
          eventType,
          orderId,
          status: 'ERROR',
          signatureValid: true,
          processed: false,
          note: err?.message || 'Webhook processing error',
        },
      })
      .catch(() => {});
    return NextResponse.json({ success: false, error: err?.message || 'Webhook error' }, { status: 500 });
  }
}
