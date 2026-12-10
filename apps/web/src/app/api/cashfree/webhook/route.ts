import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import {
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
  getCashfreeConfig,
  verifyCashfreeWebhookSignature,
} from '@/lib/cashfree';
import { encryptSecret } from '@/lib/expoEntitlements';
import { extractGmbBusinessProfile } from '@/lib/gmbExtractor';
import { sendEmail } from '@/lib/email';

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
      if (salesEmailPayload) {
      const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');
      const payloadEmail = salesEmailPayload as { to: string; tempPassword: string | null; durationMonths: number };
      const html = payloadEmail.tempPassword
        ? `<p>Welcome to Tolee! Your CRM & Micro-Website (${payloadEmail.durationMonths} months) is active.</p><p><strong>Login URL:</strong> <a href="${origin}/auth/signin">${origin}/auth/signin</a><br/><strong>Email:</strong> ${payloadEmail.to}<br/><strong>Temporary Password:</strong> ${payloadEmail.tempPassword}</p><p>Please change your password after signing in.</p>`
        : `<p>Your Tolee CRM subscription (${payloadEmail.durationMonths} months) has been activated/renewed. Sign in at <a href="${origin}/expo/dashboard">${origin}/expo/dashboard</a>.</p>`;
      await sendEmail(payloadEmail.to, 'Your Tolee CRM Account is Active', html, 'sales_onboarding').catch(() => {});
    }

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
      if (salesEmailPayload) {
      const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');
      const payloadEmail = salesEmailPayload as { to: string; tempPassword: string | null; durationMonths: number };
      const html = payloadEmail.tempPassword
        ? `<p>Welcome to Tolee! Your CRM & Micro-Website (${payloadEmail.durationMonths} months) is active.</p><p><strong>Login URL:</strong> <a href="${origin}/auth/signin">${origin}/auth/signin</a><br/><strong>Email:</strong> ${payloadEmail.to}<br/><strong>Temporary Password:</strong> ${payloadEmail.tempPassword}</p><p>Please change your password after signing in.</p>`
        : `<p>Your Tolee CRM subscription (${payloadEmail.durationMonths} months) has been activated/renewed. Sign in at <a href="${origin}/expo/dashboard">${origin}/expo/dashboard</a>.</p>`;
      await sendEmail(payloadEmail.to, 'Your Tolee CRM Account is Active', html, 'sales_onboarding').catch(() => {});
    }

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

    let prefilledGmb: Awaited<ReturnType<typeof extractGmbBusinessProfile>> | null = null;
    let salesEmailPayload: { to: string; tempPassword: string | null; durationMonths: number } | null = null;
    if (orderId.startsWith('tolee_sales_')) {
      const pendingLink = await prisma.salesPaymentLink.findUnique({ where: { orderId } });
      if (pendingLink?.businessLink && pendingLink.status !== 'PAID') {
        prefilledGmb = await extractGmbBusinessProfile(pendingLink.businessLink).catch(() => null);
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      if (orderId.startsWith('tolee_sales_')) {
        const salesLink = await tx.salesPaymentLink.findUnique({ where: { orderId } });
        if (!salesLink) {
          return { missingOrder: true };
        }
        if (salesLink.status === 'PAID') {
          return { duplicate: true, salesLinkId: salesLink.id };
        }

        const now = new Date();
        const expiryDate = new Date(now);
        expiryDate.setMonth(expiryDate.getMonth() + salesLink.durationMonths);

        let retailerUser = await tx.user.findUnique({
          where: { email: salesLink.customerEmail },
          select: { id: true, name: true, email: true, role: true },
        });
        let generatedPassword: string | null = null;
        if (!retailerUser) {
          generatedPassword = crypto.randomBytes(6).toString('base64url');
          const passwordHash = await bcrypt.hash(generatedPassword, 10);
          const cleanName = prefilledGmb?.fields?.brandName || salesLink.customerEmail.split('@')[0] || 'Tolee Store';
          retailerUser = await tx.user.create({
            data: {
              name: cleanName,
              email: salesLink.customerEmail,
              username: `store_${salesLink.customerEmail.split('@')[0].replace(/[^a-z0-9]/gi, '').slice(0, 12)}_${Date.now().toString(36).slice(-4)}`,
              passwordHash,
              role: 'RETAILER',
              email_verified: now,
            },
            select: { id: true, name: true, email: true, role: true },
          });
        }

        let listingId = salesLink.targetListingId || null;
        if (!listingId) {
          const existingListing = await tx.expoListing.findFirst({
            where: { userId: retailerUser.id },
            select: { id: true },
          });
          listingId = existingListing?.id || null;
        }

        const defaultPkg = await tx.expoPackage.findFirst({
          where: { isActive: true },
          orderBy: { price: 'asc' },
        });

        if (!listingId) {
          const f = prefilledGmb?.fields || {};
          const brandName = f.brandName || retailerUser.name || 'Tolee Business';
          const baseSlug =
            f.customSlug ||
            brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
            'tolee-store';
          let uniqueSlug = baseSlug;
          let counter = 1;
          while (await tx.expoListing.findUnique({ where: { slug: uniqueSlug } })) {
            uniqueSlug = `${baseSlug}-${counter++}`;
          }

          const createdListing = await tx.expoListing.create({
            data: {
              userId: retailerUser.id,
              packageId: defaultPkg?.id || null,
              status: 'APPROVED',
              brandName,
              slug: uniqueSlug,
              category: f.category || 'general',
              subcategory: f.subcategory || null,
              shortDescription: f.shortDescription || `${brandName} on Tolee`,
              fullDescription: f.fullDescription || `${brandName} official digital storefront & CRM.`,
              ownerName: retailerUser.name || brandName,
              contactNumber: f.contactNumber || '',
              whatsappNumber: f.whatsappNumber || '',
              email: salesLink.customerEmail,
              websiteUrl: f.websiteUrl || null,
              address: f.address || null,
              city: f.city || 'India',
              state: f.state || null,
              googleMapsUrl: f.googleMapsUrl || salesLink.businessLink || null,
              coverUrl: f.coverUrl || null,
              productName: `${brandName} Featured Offer`,
              offerLabel: 'SPECIAL OFFER',
              offerDescription: f.shortDescription || `Explore ${brandName}`,
              originalPrice: 0,
              expoPrice: 0,
              amountPaid: grossAmount,
              paymentStatus: 'COMPLETED',
              microsite: {
                create: {
                  template: 'boutique-79bakers',
                  aboutText: f.fullDescription || `${brandName} official digital storefront.`,
                },
              },
            },
            select: { id: true },
          });
          listingId = createdListing.id;
        }

        if (defaultPkg && listingId) {
          const existingAssign = await tx.expoPackageAssignment.findFirst({
            where: { listingId },
          });
          if (existingAssign) {
            const baseStart =
              existingAssign.expiryDate && existingAssign.expiryDate.getTime() > now.getTime()
                ? new Date(existingAssign.expiryDate)
                : new Date(now);
            baseStart.setMonth(baseStart.getMonth() + salesLink.durationMonths);
            await tx.expoPackageAssignment.update({
              where: { id: existingAssign.id },
              data: { status: 'ACTIVE', expiryDate: baseStart },
            });
          } else {
            await tx.expoPackageAssignment.create({
              data: {
                userId: retailerUser.id,
                listingId,
                packageId: defaultPkg.id,
                status: 'ACTIVE',
                retailerEmail: salesLink.customerEmail,
                businessName: prefilledGmb?.fields?.brandName || retailerUser.name || 'Tolee Store',
                businessCategory: prefilledGmb?.fields?.category || 'general',
                packageNameSnapshot: defaultPkg.name,
                packageTierSnapshot: defaultPkg.tier,
                amountConfigured: grossAmount,
                entitlementsSnapshot: (defaultPkg.entitlements as any) || {},
                activationDate: now,
                expiryDate,
                assignedByEmail: 'SALES_CHECKOUT',
              },
            });
          }
        }

        await tx.salesPaymentLink.update({
          where: { id: salesLink.id },
          data: {
            status: 'PAID',
            paidAt: now,
            createdListingId: listingId,
            tempPasswordEncrypted: generatedPassword ? encryptSecret(generatedPassword) : null,
          },
        });

        await tx.salesCustomer.upsert({
          where: { customerUserId: retailerUser.id },
          update: {
            listingId,
            durationMonths: salesLink.durationMonths,
            totalPaid: { increment: grossAmount },
            expiryDate,
            status: 'ACTIVE',
          },
          create: {
            salesUserId: salesLink.salesUserId,
            customerUserId: retailerUser.id,
            listingId,
            customerEmail: salesLink.customerEmail,
            durationMonths: salesLink.durationMonths,
            totalPaid: grossAmount,
            startDate: now,
            expiryDate,
            status: 'ACTIVE',
          },
        });

        salesEmailPayload = {
          to: salesLink.customerEmail,
          tempPassword: generatedPassword,
          durationMonths: salesLink.durationMonths,
        };
        return { duplicate: false, salesLinkId: salesLink.id, listingId };
      }

      if (orderId.startsWith('tolee_listing_')) {
        const feePayment = await tx.listingFeePayment.findUnique({ where: { orderId } });
        if (!feePayment) {
          return { missingOrder: true };
        }
        if (feePayment.status === 'PAID' || feePayment.status === 'USED') {
          return { duplicate: true, paymentId: feePayment.id };
        }
        const now = new Date();
        await tx.listingFeePayment.update({
          where: { orderId },
          data: {
            status: 'PAID',
            cfPaymentId: cfPaymentId || feePayment.cfPaymentId,
            webhookVerifiedAt: now,
          },
        });

        const months = feePayment.planType === 'YEARLY' ? 12 : 1;
        let targetListing = feePayment.targetListingId
          ? await tx.expoListing.findUnique({
              where: { id: feePayment.targetListingId },
              select: { id: true, userId: true, brandName: true, category: true, email: true },
            })
          : null;
        if (!targetListing) {
          targetListing = await tx.expoListing.findFirst({
            where: { userId: feePayment.userId, isDemo: false },
            orderBy: { createdAt: 'desc' },
            select: { id: true, userId: true, brandName: true, category: true, email: true },
          });
        }

        if (targetListing) {
          const existingAssign = await tx.expoPackageAssignment.findFirst({
            where: { listingId: targetListing.id },
          });
          const baseDate =
            existingAssign &&
            existingAssign.assignedByEmail !== 'FREE_TRIAL' &&
            existingAssign.expiryDate &&
            existingAssign.expiryDate.getTime() > now.getTime()
              ? new Date(existingAssign.expiryDate)
              : new Date(now);
          baseDate.setMonth(baseDate.getMonth() + months);

          await tx.expoListing.update({
            where: { id: targetListing.id },
            data: {
              paymentStatus: 'PAID',
              amountPaid: grossAmount || feePayment.amount,
              paymentTxnId: cfPaymentId || orderId,
              paymentDate: now,
              packageExpiryDate: baseDate,
              trialEndsAt: null,
            },
          });

          const defaultPkg = await tx.expoPackage.findFirst({
            where: { isActive: true },
            orderBy: { price: 'asc' },
          });

          if (existingAssign) {
            await tx.expoPackageAssignment.update({
              where: { id: existingAssign.id },
              data: {
                status: 'ACTIVE',
                expiryDate: baseDate,
                graceUntil: null,
                amountConfigured: grossAmount || feePayment.amount,
                packageNameSnapshot: months === 12 ? 'Yearly Plan (₹12,000/yr)' : 'Monthly Plan (₹999/mo)',
                assignedByEmail: 'CASHFREE_SUBSCRIPTION',
                reminderSentDays: [],
                ...(defaultPkg ? { entitlementsSnapshot: (defaultPkg.entitlements as any) || {} } : {}),
              },
            });
          } else if (defaultPkg) {
            await tx.expoPackageAssignment.create({
              data: {
                userId: targetListing.userId,
                listingId: targetListing.id,
                packageId: defaultPkg.id,
                status: 'ACTIVE',
                retailerEmail: targetListing.email || '',
                businessName: targetListing.brandName,
                businessCategory: targetListing.category || 'general',
                packageNameSnapshot: months === 12 ? 'Yearly Plan (₹12,000/yr)' : 'Monthly Plan (₹999/mo)',
                packageTierSnapshot: defaultPkg.tier,
                amountConfigured: grossAmount || feePayment.amount,
                entitlementsSnapshot: (defaultPkg.entitlements as any) || {},
                activationDate: now,
                expiryDate: baseDate,
                assignedByEmail: 'CASHFREE_SUBSCRIPTION',
              },
            });
          }
        }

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

    if (salesEmailPayload) {
      const origin = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in').replace(/\/+$/, '');
      const payloadEmail = salesEmailPayload as { to: string; tempPassword: string | null; durationMonths: number };
      const html = payloadEmail.tempPassword
        ? `<p>Welcome to Tolee! Your CRM & Micro-Website (${payloadEmail.durationMonths} months) is active.</p><p><strong>Login URL:</strong> <a href="${origin}/auth/signin">${origin}/auth/signin</a><br/><strong>Email:</strong> ${payloadEmail.to}<br/><strong>Temporary Password:</strong> ${payloadEmail.tempPassword}</p><p>Please change your password after signing in.</p>`
        : `<p>Your Tolee CRM subscription (${payloadEmail.durationMonths} months) has been activated/renewed. Sign in at <a href="${origin}/expo/dashboard">${origin}/expo/dashboard</a>.</p>`;
      await sendEmail(payloadEmail.to, 'Your Tolee CRM Account is Active', html, 'sales_onboarding').catch(() => {});
    }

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
