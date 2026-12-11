import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';
import { cookies } from 'next/headers';
import { normalizeIndianMobileInput, validateLeadName } from '@/lib/standeeLeadValidation';
import { fireAiTriggerEvent } from '@/lib/aiTriggersService';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const ip = getClientIp();
    if (apiRateLimiter.isRateLimited(`expo_enquiry_${ip}`)) {
      return createRateLimitResponse(60);
    }

    const body = await req.json();
    const {
      listingId,
      customerName,
      mobileNumber,
      emailAddress,
      productInterest,
      serviceCategory,
      serviceName,
      message,
      preferredMethod,
      qrStandeeCode,
      source,
    } = body;

    if (!listingId) {
      return NextResponse.json({ success: false, error: 'Listing ID is required.' }, { status: 400 });
    }

    const nameCheck = validateLeadName(customerName);
    if (!nameCheck.valid) {
      return NextResponse.json({ success: false, error: nameCheck.error }, { status: 400 });
    }

    const phoneCheck = normalizeIndianMobileInput(mobileNumber);
    if (!phoneCheck.valid || !phoneCheck.digits10 || !phoneCheck.fullPlus91) {
      return NextResponse.json({ success: false, error: phoneCheck.error }, { status: 400 });
    }

    const leadSource = source ? String(source).trim() : qrStandeeCode ? 'Standee QR scan' : 'ENQUIRY';

    // Verify listing existence & fetch owner
    const listing = await prisma.expoListing.findUnique({
      where: { id: listingId },
      select: { id: true, userId: true, brandName: true, status: true, slug: true },
    });

    if (!listing || listing.status !== 'APPROVED') {
      return NextResponse.json(
        { success: false, error: 'This Expo listing is currently unavailable for enquiries.' },
        { status: 404 }
      );
    }

    const cleanServiceCategory = typeof serviceCategory === 'string' ? serviceCategory.trim() : '';
    const cleanServiceName = typeof serviceName === 'string' ? serviceName.trim() : '';
    const formattedService =
      cleanServiceCategory && cleanServiceName
        ? `${cleanServiceCategory} — ${cleanServiceName}`
        : null;

    if (
      listing.slug === 'she-and-he-family-salon' &&
      leadSource === 'Standee QR scan' &&
      !formattedService
    ) {
      return NextResponse.json(
        { success: false, error: 'Please select a service' },
        { status: 400 }
      );
    }

    const resolvedProductInterest =
      formattedService || (typeof productInterest === 'string' ? productInterest.trim() : '');

    // Dedupe ExpoEnquiry per shop (listingId) + normalized phone (either +91XXXXXXXXXX or 10-digit)
    const existingEnquiry = await prisma.expoEnquiry.findFirst({
      where: {
        listingId: listing.id,
        OR: [{ mobileNumber: phoneCheck.fullPlus91 }, { mobileNumber: phoneCheck.digits10 }],
      },
      select: { id: true },
    });

    let enquiryId: string;
    let deduped = false;
    if (existingEnquiry) {
      const updated = await prisma.expoEnquiry.update({
        where: { id: existingEnquiry.id },
        data: {
          customerName: nameCheck.name,
          mobileNumber: phoneCheck.fullPlus91,
          source: leadSource,
          ...(emailAddress?.trim() ? { emailAddress: emailAddress.trim() } : {}),
          ...(resolvedProductInterest ? { productInterest: resolvedProductInterest } : {}),
          ...(message?.trim() ? { message: message.trim() } : {}),
          updatedAt: new Date(),
        },
        select: { id: true },
      });
      enquiryId = updated.id;
      deduped = true;
    } else {
      const created = await prisma.expoEnquiry.create({
        data: {
          listingId: listing.id,
          ownerUserId: listing.userId,
          customerName: nameCheck.name,
          mobileNumber: phoneCheck.fullPlus91,
          emailAddress: emailAddress?.trim() || null,
          productInterest: resolvedProductInterest || 'Offers & Updates',
          message: message?.trim() || 'Standee QR scan follow & offers subscription.',
          preferredMethod: preferredMethod || 'whatsapp',
          source: leadSource,
          status: 'NEW',
        },
        select: { id: true },
      });
      enquiryId = created.id;
    }

    // Sync into RetailerCustomer (CRM + WhatsApp Shoot recipient pool) isolated strictly per listingId
    const existingCust = await prisma.retailerCustomer.findFirst({
      where: {
        listingId: listing.id,
        OR: [{ phone: phoneCheck.fullPlus91 }, { phone: phoneCheck.digits10 }],
      },
      select: { id: true, notes: true },
    });

    const serviceNote = formattedService ? `Service: ${formattedService}` : null;

    if (existingCust) {
      const nextNotes = serviceNote
        ? existingCust.notes?.includes(serviceNote)
          ? existingCust.notes
          : existingCust.notes?.trim()
            ? `${serviceNote}\n${existingCust.notes.trim()}`
            : serviceNote
        : undefined;

      await prisma.retailerCustomer.update({
        where: { id: existingCust.id },
        data: {
          name: nameCheck.name,
          phone: phoneCheck.fullPlus91,
          source: leadSource,
          whatsappOptIn: true,
          toleeShootOptIn: true,
          lastInteractionAt: new Date(),
          ...(emailAddress?.trim() ? { email: emailAddress.trim() } : {}),
          ...(nextNotes !== undefined ? { notes: nextNotes } : {}),
        },
      });
    } else {
      await prisma.retailerCustomer.create({
        data: {
          listingId: listing.id,
          ownerUserId: listing.userId,
          name: nameCheck.name,
          phone: phoneCheck.fullPlus91,
          email: emailAddress?.trim() || null,
          source: leadSource,
          whatsappOptIn: true,
          toleeShootOptIn: true,
          ...(serviceNote ? { notes: serviceNote } : {}),
        },
      });
    }

    // Auto-follow for logged-in Tolee visitors too (reuse existing Follow model)
    const session = await getServerSession(authOptions).catch(() => null);
    const visitorUserId = (session?.user as any)?.id;
    if (visitorUserId && visitorUserId !== listing.userId) {
      await prisma.follow
        .upsert({
          where: {
            followerId_followingId: { followerId: visitorUserId, followingId: listing.userId },
          },
          create: {
            followerId: visitorUserId,
            followingId: listing.userId,
            status: 'approved',
          },
          update: { status: 'approved' },
        })
        .catch(() => {});
    }

    // QR Standee attribution if arrived from QR scan
    if (qrStandeeCode) {
      await prisma.qRStandee
        .updateMany({
          where: { standeeCode: String(qrStandeeCode), listingId: listing.id },
          data: { attributedEnquiries: { increment: 1 }, attributedFollows: { increment: 1 } },
        })
        .catch(() => {});
    }

    const sessionId = cookies().get('tolee_session_id')?.value;
    if (sessionId) {
      await prisma.analyticsEvent
        .create({
          data: {
            sessionId,
            eventType: 'enquiry_submit',
            path: `/expo/${listing.slug}`,
            expoListingId: listing.id,
            details: JSON.stringify({ enquiryId, source: leadSource, deduped }),
          },
        })
        .catch(() => {});
    }

    await prisma.notification
      .create({
        data: {
          userId: listing.userId,
          type: 'expo_enquiry',
          message: `New ${leadSource} Lead from ${nameCheck.name} for ${listing.brandName}. Mobile: ${phoneCheck.fullPlus91}${formattedService ? ` | Service: ${formattedService}` : ''}`,
          link: `/expo/dashboard?section=enquiries`,
        },
      })
      .catch(() => {});

    fireAiTriggerEvent({
      listingId: listing.id,
      triggerType: 'NEW_CUSTOMER_WELCOME',
      eventData: { customerName: nameCheck.name, customerPhone: phoneCheck.digits10 },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      message: 'Lead saved and microsite followed.',
      enquiryId,
      deduped,
      phone: phoneCheck.fullPlus91,
      source: leadSource,
    });
  } catch (err: any) {
    console.error('Expo enquiry API error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error processing enquiry.' },
      { status: 500 }
    );
  }
}
