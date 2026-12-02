import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';
import { cookies } from 'next/headers';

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
      message,
      preferredMethod,
      qrStandeeCode,
    } = body;

    if (!listingId || !customerName?.trim() || !mobileNumber?.trim()) {
      return NextResponse.json(
        { success: false, error: 'Listing ID, Customer Name, and Mobile Number are required.' },
        { status: 400 }
      );
    }

    // Verify listing existence & fetch owner
    const listing = await prisma.expoListing.findUnique({
      where: { id: listingId },
      select: { id: true, userId: true, brandName: true, status: true, slug: true }
    });

    if (!listing || listing.status !== 'APPROVED') {
      return NextResponse.json(
        { success: false, error: 'This Expo listing is currently unavailable for enquiries.' },
        { status: 404 }
      );
    }

    // Create lead in database linked to listing and owner
    const enquiry = await prisma.expoEnquiry.create({
      data: {
        listingId: listing.id,
        ownerUserId: listing.userId,
        customerName: customerName.trim(),
        mobileNumber: mobileNumber.trim(),
        emailAddress: emailAddress?.trim() || null,
        productInterest: productInterest?.trim() || null,
        message: message?.trim() || 'Interested in Expo product/offer.',
        preferredMethod: preferredMethod || 'whatsapp',
        status: 'NEW'
      }
    });

    // Sync into Retailer Customer Management (CRM) isolated per listing
    const cleanMobile = mobileNumber.trim();
    const existingCust = await prisma.retailerCustomer.findFirst({
      where: { listingId: listing.id, phone: cleanMobile },
      select: { id: true },
    });
    if (existingCust) {
      await prisma.retailerCustomer.update({
        where: { id: existingCust.id },
        data: {
          name: customerName.trim(),
          email: emailAddress?.trim() || undefined,
          lastInteractionAt: new Date(),
        },
      }).catch(() => {});
    } else {
      await prisma.retailerCustomer.create({
        data: {
          listingId: listing.id,
          ownerUserId: listing.userId,
          name: customerName.trim(),
          phone: cleanMobile,
          email: emailAddress?.trim() || null,
          source: qrStandeeCode ? 'QR_FOLLOW' : 'ENQUIRY',
        },
      }).catch(() => {});
    }

    // QR Standee attribution if arrived from QR scan
    if (qrStandeeCode) {
      await prisma.qRStandee.updateMany({
        where: { standeeCode: String(qrStandeeCode), listingId: listing.id },
        data: { attributedEnquiries: { increment: 1 } },
      }).catch(() => {});
    }

    // Analytics Event if visitor session cookie exists
    const sessionId = cookies().get('tolee_session_id')?.value;
    if (sessionId) {
      await prisma.analyticsEvent.create({
        data: {
          sessionId,
          eventType: 'enquiry_submit',
          path: `/expo/${listing.slug}`,
          expoListingId: listing.id,
          details: JSON.stringify({ enquiryId: enquiry.id, preferredMethod: preferredMethod || 'whatsapp' }),
        },
      }).catch(() => {});
    }

    // Notify the listing owner in-app
    await prisma.notification.create({
      data: {
        userId: listing.userId,
        type: 'expo_enquiry',
        message: `New Expo Lead from ${customerName.trim()} for ${listing.brandName}: "${productInterest || 'General Offer'}". Mobile: ${mobileNumber.trim()}`,
        link: `/expo/dashboard?section=enquiries`
      }
    }).catch((e) => console.error('Failed to create enquiry notification:', e));

    return NextResponse.json({
      success: true,
      message: 'Enquiry submitted successfully.',
      enquiryId: enquiry.id
    });
  } catch (err: any) {
    console.error('Expo enquiry API error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error processing enquiry.' },
      { status: 500 }
    );
  }
}
