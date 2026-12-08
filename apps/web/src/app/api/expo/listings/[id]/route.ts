import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { normalizeEntitlements, resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { syncExternalServiceTasks } from '@/lib/expoAssignmentService';

export const dynamic = 'force-dynamic';

// GET: Fetch listing details with microsite, products, gallery, enquiries
export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized or listing not found' }, { status: 403 });
    }

    const listing = await prisma.expoListing.findUnique({
      where: { id: params.id },
      include: {
        package: true,
        microsite: {
          include: {
            products: { orderBy: { sortOrder: 'asc' } },
            gallery: { orderBy: { sortOrder: 'asc' } },
            sections: { orderBy: { sortOrder: 'asc' } }
          }
        },
        enquiries: { orderBy: { createdAt: 'desc' } },
        activityLogs: { orderBy: { createdAt: 'desc' }, take: 20 }
      }
    });

    if (!listing) {
      return NextResponse.json({ success: false, error: 'Listing not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, listing });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// PATCH: Update listing / microsite
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    if (!access.isSuperAdmin) {
      const resolved = await resolveRetailerEntitlements({ listingId: params.id });
      if (resolved.hasAssignment && !resolved.canEditMicrosite) {
        return NextResponse.json(
          { success: false, error: 'Your retailer package is expired or suspended. Micro-website is read-only until renewed.' },
          { status: 403 }
        );
      }
    }

    const body = await req.json();
    const {
      brandName,
      category,
      subcategory,
      shortDescription,
      fullDescription,
      ownerName,
      contactNumber,
      whatsappNumber,
      email,
      websiteUrl,
      address,
      city,
      state,
      googleMapsUrl,
      logoUrl,
      coverUrl,
      bannerUrl,
      primaryColor,
      secondaryColor,
      productName,
      offerLabel,
      offerDescription,
      originalPrice,
      expoPrice,
      discountPct,
      couponCode,
      features,
      tags,
      // Microsite specifics
      businessHours,
      socialLinks,
      customCss,
      // Super admin approval / priority / package / billing fields
      status,
      rejectionReason,
      displayOrder,
      isFeatured,
      isPinned,
      isVerified,
      packageId,
      amountPaid,
      paymentStatus,
      paymentTxnId,
      packageExpiryDate,
      syncAssignment,
    } = body;

    // Normal users cannot directly approve or change display priority
    const updateData: any = {
      ...(brandName && { brandName: brandName.trim() }),
      ...(category && { category: category.toLowerCase() }),
      ...(subcategory !== undefined && { subcategory }),
      ...(shortDescription && { shortDescription: shortDescription.trim() }),
      ...(fullDescription && { fullDescription: fullDescription.trim() }),
      ...(ownerName && { ownerName }),
      ...(contactNumber && { contactNumber }),
      ...(whatsappNumber && { whatsappNumber }),
      ...(email && { email }),
      ...(websiteUrl !== undefined && { websiteUrl }),
      ...(address !== undefined && { address }),
      ...(city && { city }),
      ...(state && { state }),
      ...(googleMapsUrl !== undefined && { googleMapsUrl }),
      ...(logoUrl !== undefined && { logoUrl }),
      ...(coverUrl !== undefined && { coverUrl }),
      ...(bannerUrl !== undefined && { bannerUrl }),
      ...(primaryColor && { primaryColor }),
      ...(secondaryColor && { secondaryColor }),
      ...(productName && { productName }),
      ...(offerLabel && { offerLabel }),
      ...(offerDescription && { offerDescription }),
      ...(originalPrice !== undefined && { originalPrice: Number(originalPrice) }),
      ...(expoPrice !== undefined && { expoPrice: Number(expoPrice) }),
      ...(discountPct !== undefined && { discountPct: Number(discountPct) }),
      ...(couponCode !== undefined && { couponCode }),
      ...(features && { features }),
      ...(tags && { tags }),
    };

    // If Super Admin, allow status change, displayOrder, isFeatured, isPinned, and package/payment changes
    let targetPackage: any = null;
    if (access.isSuperAdmin) {
      if (status) updateData.status = status;
      if (rejectionReason !== undefined) updateData.rejectionReason = rejectionReason;
      if (displayOrder !== undefined) updateData.displayOrder = Number(displayOrder);
      if (isFeatured !== undefined) updateData.isFeatured = Boolean(isFeatured);
      if (isPinned !== undefined) updateData.isPinned = Boolean(isPinned);
      if (isVerified !== undefined) updateData.isVerified = Boolean(isVerified);
      if (amountPaid !== undefined && Number.isFinite(Number(amountPaid))) {
        updateData.amountPaid = Math.max(0, Number(amountPaid));
      }
      if (paymentStatus) updateData.paymentStatus = String(paymentStatus);
      if (paymentTxnId !== undefined) updateData.paymentTxnId = paymentTxnId ? String(paymentTxnId) : null;
      if (packageId) {
        targetPackage = await prisma.expoPackage.findUnique({ where: { id: String(packageId) } });
        if (!targetPackage) {
          return NextResponse.json({ success: false, error: 'Selected package not found.' }, { status: 404 });
        }
        updateData.packageId = targetPackage.id;
        updateData.packageExpiryDate = packageExpiryDate
          ? new Date(packageExpiryDate)
          : new Date(Date.now() + (targetPackage.durationDays || 365) * 24 * 60 * 60 * 1000);
      } else if (packageExpiryDate) {
        updateData.packageExpiryDate = new Date(packageExpiryDate);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const listing = await tx.expoListing.update({
        where: { id: params.id },
        data: updateData
      });

      // Update microsite if provided
      if (businessHours || socialLinks || customCss !== undefined) {
        await tx.expoMicrosite.upsert({
          where: { listingId: params.id },
          create: {
            listingId: params.id,
            businessHours: businessHours || {},
            socialLinks: socialLinks || {},
            customCss: customCss || null
          },
          update: {
            ...(businessHours && { businessHours }),
            ...(socialLinks && { socialLinks }),
            ...(customCss !== undefined && { customCss })
          }
        });
      }

      // Sync or create ExpoPackageAssignment so Retailer Dashboard entitlements reflect Super Admin plan change immediately
      if (access.isSuperAdmin && targetPackage && syncAssignment !== false) {
        const nextEnt = normalizeEntitlements(targetPackage.entitlements);
        const now = new Date();
        const expiryDate = listing.packageExpiryDate || new Date(now.getTime() + (targetPackage.durationDays || 365) * 24 * 60 * 60 * 1000);
        const graceUntil = new Date(expiryDate.getTime() + (targetPackage.gracePeriodDays ?? 7) * 24 * 60 * 60 * 1000);

        const existingAssignment = await tx.expoPackageAssignment.findFirst({
          where: { listingId: params.id, status: { not: 'CANCELLED' } },
          orderBy: { createdAt: 'desc' },
        });

        let syncedAssignmentId: string;
        if (existingAssignment) {
          const updatedAssign = await tx.expoPackageAssignment.update({
            where: { id: existingAssignment.id },
            data: {
              packageId: targetPackage.id,
              packageNameSnapshot: targetPackage.name,
              packageTierSnapshot: targetPackage.tier,
              entitlementsSnapshot: nextEnt as any,
              amountConfigured: updateData.amountPaid ?? targetPackage.price,
              businessName: listing.brandName,
              businessCategory: listing.category,
              expiryDate,
              graceUntil,
            },
          });
          syncedAssignmentId = updatedAssign.id;
          await tx.expoAssignmentAuditLog.create({
            data: {
              assignmentId: existingAssignment.id,
              action: existingAssignment.packageId !== targetPackage.id ? 'PACKAGE_CHANGED' : 'UPDATED',
              actorEmailOrId: 'SUPER_ADMIN',
              beforeState: { packageId: existingAssignment.packageId, packageName: existingAssignment.packageNameSnapshot },
              afterState: { packageId: targetPackage.id, packageName: targetPackage.name },
              note: 'Updated via Super Admin Expo listing editor',
            },
          });
        } else {
          const createdAssign = await tx.expoPackageAssignment.create({
            data: {
              userId: listing.userId,
              listingId: listing.id,
              packageId: targetPackage.id,
              status: 'ACTIVE',
              retailerEmail: listing.email,
              businessName: listing.brandName,
              businessCategory: listing.category,
              packageNameSnapshot: targetPackage.name,
              packageTierSnapshot: targetPackage.tier,
              amountConfigured: updateData.amountPaid ?? targetPackage.price,
              entitlementsSnapshot: nextEnt as any,
              activationDate: now,
              expiryDate,
              graceUntil,
              assignedByEmail: 'SUPER_ADMIN',
              notes: 'Provisioned/upgraded via Super Admin Expo listing editor',
            },
          });
          syncedAssignmentId = createdAssign.id;
          await tx.expoAssignmentAuditLog.create({
            data: {
              assignmentId: createdAssign.id,
              action: 'CREATED',
              actorEmailOrId: 'SUPER_ADMIN',
              afterState: { packageId: targetPackage.id, packageName: targetPackage.name },
              note: 'Created via Super Admin Expo listing editor',
            },
          });
        }

        // Attach syncedAssignmentId onto returned object outside tx for external task sync
        (listing as any)._syncedAssignmentId = syncedAssignmentId;
      }

      // Log activity
      await tx.expoActivityLog.create({
        data: {
          listingId: params.id,
          action: access.isSuperAdmin && status ? `STATUS_${status}` : targetPackage ? 'PACKAGE_AND_BUSINESS_EDITED' : 'EDITED',
          performedBy: access.isSuperAdmin ? 'SUPER_ADMIN' : access.userId!,
          role: access.isSuperAdmin ? 'SUPER_ADMIN' : 'OWNER',
          details: { updatedFields: Object.keys(body), ...(targetPackage ? { packageName: targetPackage.name } : {}) }
        }
      });

      return listing;
    });

    if (access.isSuperAdmin && targetPackage && (updated as any)._syncedAssignmentId) {
      await syncExternalServiceTasks({
        assignmentId: (updated as any)._syncedAssignmentId,
        listingId: updated.id,
        entitlements: normalizeEntitlements(targetPackage.entitlements),
      }).catch(() => {});
    }

    if (updated?.slug) {
      revalidatePath(`/expo/${updated.slug}`);
      revalidatePath(`/expo/${updated.slug}/offers`);
    }

    return NextResponse.json({ success: true, listing: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// DELETE: Remove listing
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const access = await verifyExpoListingAccess(params.id);
    if (!access.allowed) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    await prisma.expoListing.delete({
      where: { id: params.id }
    });

    return NextResponse.json({ success: true, message: 'Listing deleted successfully' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
