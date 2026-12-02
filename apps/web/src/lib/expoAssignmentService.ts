import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import {
  ensureDefaultExpoPackages,
  hashInviteToken,
  normalizeEntitlements,
  type ExpoEntitlementsConfig,
} from '@/lib/expoEntitlements';
import { createSystemNotification } from '@/lib/notification-service';
import { sendEmail } from '@/lib/email';

function slugifyBrand(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'retailer-store';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

function generateStandeeCode(): string {
  return `st_${crypto.randomBytes(6).toString('hex')}`;
}

function getBaseSiteUrl(): string {
  return process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://www.tolee.in';
}

export async function provisionListingMicrositeAndQr(params: {
  userId: string;
  businessName: string;
  businessCategory: string;
  email: string;
  ownerName?: string;
  contactNumber?: string;
  packageId: string;
  packagePrice: number;
  expiryDate: Date;
  paymentStatus?: string;
  paymentTxnId?: string;
  assignedByEmail: string;
}) {
  // Reuse user's existing ExpoListing if they already own one for Expo; otherwise create a clean store
  let listing = await prisma.expoListing.findFirst({
    where: { userId: params.userId },
    include: { microsite: true, qrStandee: true },
    orderBy: { createdAt: 'asc' },
  });

  if (!listing) {
    const slug = slugifyBrand(params.businessName);
    listing = await prisma.expoListing.create({
      data: {
        userId: params.userId,
        packageId: params.packageId,
        status: 'APPROVED',
        brandName: params.businessName.trim(),
        slug,
        category: params.businessCategory || 'general',
        shortDescription: `${params.businessName.trim()} — Official Storefront on Tolee Expo`,
        fullDescription: `${params.businessName.trim()} showcases verified products, services, offers, and customer engagement on Tolee Expo.`,
        ownerName: params.ownerName || params.businessName.trim(),
        contactNumber: params.contactNumber || '',
        whatsappNumber: params.contactNumber || '',
        email: params.email.toLowerCase().trim(),
        city: 'India',
        state: 'India',
        country: 'India',
        productName: `${params.businessName.trim()} Featured Catalog`,
        offerLabel: 'SPECIAL OFFER',
        offerDescription: `Connect with ${params.businessName.trim()} directly on Tolee.`,
        originalPrice: 0,
        expoPrice: 0,
        discountPct: 0,
        amountPaid: params.packagePrice,
        paymentStatus: params.paymentStatus || 'MANUAL_VERIFIED',
        paymentTxnId: params.paymentTxnId || 'OFFLINE_VERIFIED',
        paymentDate: new Date(),
        packageExpiryDate: params.expiryDate,
        createdById: params.assignedByEmail,
        microsite: {
          create: {
            template: 'vcard-modern-1',
            isActive: true,
            businessHours: {
              monday: '09:30 AM - 08:30 PM',
              tuesday: '09:30 AM - 08:30 PM',
              wednesday: '09:30 AM - 08:30 PM',
              thursday: '09:30 AM - 08:30 PM',
              friday: '09:30 AM - 08:30 PM',
              saturday: '09:30 AM - 08:30 PM',
              sunday: 'Closed',
            },
            socialLinks: {},
          },
        },
        activityLogs: {
          create: {
            action: 'PACKAGE_PROVISIONED',
            performedBy: params.assignedByEmail,
            role: 'SUPER_ADMIN',
            details: { packageId: params.packageId },
          },
        },
      },
      include: { microsite: true, qrStandee: true },
    });
  } else {
    listing = await prisma.expoListing.update({
      where: { id: listing.id },
      data: {
        packageId: params.packageId,
        status: 'APPROVED',
        packageExpiryDate: params.expiryDate,
        paymentStatus: params.paymentStatus || listing.paymentStatus,
      },
      include: { microsite: true, qrStandee: true },
    });
    if (!listing.microsite) {
      await prisma.expoMicrosite.create({
        data: { listingId: listing.id, isActive: true },
      });
    } else if (!listing.microsite.isActive) {
      await prisma.expoMicrosite.update({
        where: { id: listing.microsite.id },
        data: { isActive: true },
      });
    }
  }

  // Ensure a QR Standee exists for this listing
  let qrStandee = listing.qrStandee;
  if (!qrStandee) {
    const standeeCode = generateStandeeCode();
    qrStandee = await prisma.qRStandee.create({
      data: {
        listingId: listing.id,
        ownerUserId: params.userId,
        standeeCode,
        targetUrl: `${getBaseSiteUrl()}/expo/${listing.slug}?src=qr&qrId=${standeeCode}`,
      },
    });
  }

  return { listing, qrStandee };
}

export async function syncExternalServiceTasks(params: {
  assignmentId: string;
  listingId: string;
  entitlements: ExpoEntitlementsConfig;
}) {
  const desired: Array<{
    type: 'PR_MARKETING' | 'BIO_WIKIMEDIA' | 'CHATGPT_LISTING' | 'YOUTUBE_BOOST' | 'META_BOOST';
    quota: number;
  }> = [];

  if (params.entitlements.prSitesCount > 0) {
    desired.push({ type: 'PR_MARKETING', quota: params.entitlements.prSitesCount });
  }
  if (params.entitlements.bioWikimedia) {
    desired.push({ type: 'BIO_WIKIMEDIA', quota: 1 });
  }
  if (params.entitlements.chatgptListing) {
    desired.push({ type: 'CHATGPT_LISTING', quota: 1 });
  }
  if (params.entitlements.youtubeBoostDays > 0) {
    desired.push({ type: 'YOUTUBE_BOOST', quota: params.entitlements.youtubeBoostDays });
  }
  if (params.entitlements.metaBoostDays > 0) {
    desired.push({ type: 'META_BOOST', quota: params.entitlements.metaBoostDays });
  }

  for (const item of desired) {
    await prisma.externalServiceTask.upsert({
      where: {
        assignmentId_serviceType: {
          assignmentId: params.assignmentId,
          serviceType: item.type,
        },
      },
      create: {
        assignmentId: params.assignmentId,
        listingId: params.listingId,
        serviceType: item.type,
        quotaTarget: item.quota,
      },
      update: {
        quotaTarget: item.quota,
      },
    });
  }
}

export async function assignPackageToRetailer(input: {
  retailerEmail: string;
  businessName: string;
  businessCategory: string;
  packageId: string;
  amountPaid: number;
  paymentMethod: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER';
  referenceNumber?: string;
  receiptNumber?: string;
  paymentReceivedDate?: string;
  activationDate?: string;
  expiryDate?: string;
  notes?: string;
  assignedByEmail: string;
}) {
  await ensureDefaultExpoPackages();
  const normalizedEmail = input.retailerEmail.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('Valid retailer email ID is required.');
  }
  if (!input.businessName.trim()) {
    throw new Error('Business name is required.');
  }

  const pkg = await prisma.expoPackage.findUnique({ where: { id: input.packageId } });
  if (!pkg) {
    throw new Error('Selected package not found.');
  }

  const entitlements = normalizeEntitlements(pkg.entitlements);
  const start = input.activationDate ? new Date(input.activationDate) : new Date();
  const expiry = input.expiryDate
    ? new Date(input.expiryDate)
    : new Date(start.getTime() + (pkg.durationDays || 365) * 24 * 60 * 60 * 1000);
  const graceUntil = new Date(expiry.getTime() + (pkg.gracePeriodDays || 7) * 24 * 60 * 60 * 1000);
  const paymentDate = input.paymentReceivedDate ? new Date(input.paymentReceivedDate) : new Date();
  const amount = Number.isFinite(Number(input.amountPaid)) ? Number(input.amountPaid) : pkg.price;

  // Match exact registered user by email
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, name: true, email: true, phone: true, role: true },
  });

  if (existingUser) {
    const { listing } = await provisionListingMicrositeAndQr({
      userId: existingUser.id,
      businessName: input.businessName,
      businessCategory: input.businessCategory,
      email: normalizedEmail,
      ownerName: existingUser.name,
      contactNumber: existingUser.phone || undefined,
      packageId: pkg.id,
      packagePrice: amount,
      expiryDate: expiry,
      paymentTxnId: input.referenceNumber || input.receiptNumber || 'OFFLINE_VERIFIED',
      assignedByEmail: input.assignedByEmail,
    });

    const assignment = await prisma.expoPackageAssignment.create({
      data: {
        userId: existingUser.id,
        listingId: listing.id,
        packageId: pkg.id,
        status: 'ACTIVE',
        retailerEmail: normalizedEmail,
        businessName: input.businessName.trim(),
        businessCategory: input.businessCategory || 'general',
        packageNameSnapshot: pkg.name,
        packageTierSnapshot: pkg.tier,
        amountConfigured: amount,
        entitlementsSnapshot: entitlements as any,
        activationDate: start,
        expiryDate: expiry,
        graceUntil,
        notes: input.notes?.trim() || null,
        assignedByEmail: input.assignedByEmail,
        payments: {
          create: {
            amount,
            paymentMethod: input.paymentMethod,
            referenceNumber: input.referenceNumber?.trim() || null,
            receiptNumber: input.receiptNumber?.trim() || null,
            receivedDate: paymentDate,
            recordedByEmail: input.assignedByEmail,
            notes: input.notes?.trim() || null,
          },
        },
        auditLogs: {
          create: {
            action: 'CREATED',
            actorEmailOrId: input.assignedByEmail,
            afterState: {
              packageId: pkg.id,
              packageName: pkg.name,
              amount,
              paymentMethod: input.paymentMethod,
              status: 'ACTIVE',
              activationDate: start.toISOString(),
              expiryDate: expiry.toISOString(),
            },
            note: input.notes?.trim() || `Assigned ${pkg.name} to ${normalizedEmail}`,
          },
        },
      },
      include: {
        package: true,
        payments: true,
        listing: true,
      },
    });

    await syncExternalServiceTasks({
      assignmentId: assignment.id,
      listingId: listing.id,
      entitlements,
    });

    if (existingUser.role === 'USER') {
      await prisma.user.update({
        where: { id: existingUser.id },
        data: { role: 'RETAILER' },
      });
    }

    await createSystemNotification({
      userId: existingUser.id,
      type: 'expo_package_activated',
      title: `${pkg.name} Activated for ${input.businessName.trim()}`,
      body: `Your Tolee Expo retailer package is active until ${expiry.toLocaleDateString('en-IN')}. Open your Retailer Dashboard to manage your micro-website, QR standee, shoots & scratch cards.`,
      link: '/expo/dashboard',
    }).catch(() => {});

    await sendEmail({
      to: normalizedEmail,
      subject: `Tolee Expo ${pkg.name} Activated — ${input.businessName.trim()}`,
      html: `<p>Hello ${existingUser.name || 'Retailer'},</p><p>Your <b>${pkg.name}</b> for <b>${input.businessName.trim()}</b> has been activated.</p><p><b>Validity:</b> ${start.toDateString()} to ${expiry.toDateString()}</p><p><a href="${getBaseSiteUrl()}/expo/dashboard">Open Retailer Dashboard</a></p>`,
    }).catch(() => {});

    return { mode: 'ACTIVATED_EXISTING_USER' as const, assignment };
  }

  // Unregistered email: create pending assignment + secure invite token
  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashInviteToken(rawToken);
  const inviteExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  const assignment = await prisma.expoPackageAssignment.create({
    data: {
      userId: null,
      listingId: null,
      packageId: pkg.id,
      status: 'PENDING_CLAIM',
      retailerEmail: normalizedEmail,
      businessName: input.businessName.trim(),
      businessCategory: input.businessCategory || 'general',
      packageNameSnapshot: pkg.name,
      packageTierSnapshot: pkg.tier,
      amountConfigured: amount,
      entitlementsSnapshot: entitlements as any,
      activationDate: input.activationDate ? start : null,
      expiryDate: input.expiryDate ? expiry : null,
      notes: input.notes?.trim() || null,
      assignedByEmail: input.assignedByEmail,
      payments: {
        create: {
          amount,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber?.trim() || null,
          receiptNumber: input.receiptNumber?.trim() || null,
          receivedDate: paymentDate,
          recordedByEmail: input.assignedByEmail,
          notes: input.notes?.trim() || null,
        },
      },
      pendingInvite: {
        create: {
          email: normalizedEmail,
          tokenHash,
          expiresAt: inviteExpiresAt,
        },
      },
      auditLogs: {
        create: {
          action: 'INVITE_SENT',
          actorEmailOrId: input.assignedByEmail,
          afterState: {
            packageId: pkg.id,
            packageName: pkg.name,
            amount,
            retailerEmail: normalizedEmail,
            status: 'PENDING_CLAIM',
            inviteExpiresAt: inviteExpiresAt.toISOString(),
          },
          note: `Pending retailer invite created for unregistered email ${normalizedEmail}`,
        },
      },
    },
    include: {
      package: true,
      payments: true,
      pendingInvite: true,
    },
  });

  const inviteUrl = `${getBaseSiteUrl()}/invite/expo/${rawToken}`;
  await sendEmail({
    to: normalizedEmail,
    subject: `Complete Your Tolee Registration to Activate ${pkg.name}`,
    html: `<p>Welcome to Tolee Expo!</p><p>Your <b>${pkg.name}</b> for <b>${input.businessName.trim()}</b> has been prepared.</p><p>Register and verify your email using this secure invite link to activate your Retailer Dashboard:</p><p><a href="${inviteUrl}">${inviteUrl}</a></p><p>This link expires on ${inviteExpiresAt.toDateString()}.</p>`,
  }).catch(() => {});

  return { mode: 'PENDING_INVITE_CREATED' as const, assignment, inviteUrl };
}

/**
 * Safely links any pending package assignments once a user completes registration & email verification.
 */
export async function claimPendingExpoInvitesForUser(userId: string, email: string | null | undefined) {
  if (!userId || !email) return [];
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, phone: true, role: true, email_verified: true, emailVerified: true },
  });
  if (!user || user.email.toLowerCase() !== normalizedEmail) return [];
  if (!user.email_verified && !user.emailVerified) return [];

  const pendingAssignments = await prisma.expoPackageAssignment.findMany({
    where: {
      retailerEmail: normalizedEmail,
      status: 'PENDING_CLAIM',
      userId: null,
    },
    include: { package: true, pendingInvite: true },
  });

  const claimed: any[] = [];
  for (const assignment of pendingAssignments) {
    if (assignment.pendingInvite && new Date() > new Date(assignment.pendingInvite.expiresAt)) {
      continue;
    }

    const start = assignment.activationDate ? new Date(assignment.activationDate) : new Date();
    const durationDays = assignment.package?.durationDays || 365;
    const expiry = assignment.expiryDate
      ? new Date(assignment.expiryDate)
      : new Date(start.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const graceDays = assignment.package?.gracePeriodDays || 7;
    const graceUntil = new Date(expiry.getTime() + graceDays * 24 * 60 * 60 * 1000);

    const { listing } = await provisionListingMicrositeAndQr({
      userId: user.id,
      businessName: assignment.businessName,
      businessCategory: assignment.businessCategory,
      email: normalizedEmail,
      ownerName: user.name,
      contactNumber: user.phone || undefined,
      packageId: assignment.packageId,
      packagePrice: assignment.amountConfigured,
      expiryDate: expiry,
      assignedByEmail: assignment.assignedByEmail,
    });

    const entitlements = normalizeEntitlements(assignment.entitlementsSnapshot);

    const updated = await prisma.expoPackageAssignment.update({
      where: { id: assignment.id },
      data: {
        userId: user.id,
        listingId: listing.id,
        status: 'ACTIVE',
        activationDate: start,
        expiryDate: expiry,
        graceUntil,
      },
    });

    if (assignment.pendingInvite) {
      await prisma.expoPendingInvite.update({
        where: { id: assignment.pendingInvite.id },
        data: { claimedByUserId: user.id, claimedAt: new Date() },
      });
    }

    await prisma.expoAssignmentAuditLog.create({
      data: {
        assignmentId: assignment.id,
        action: 'CLAIMED',
        actorEmailOrId: user.id,
        beforeState: { status: 'PENDING_CLAIM' },
        afterState: { status: 'ACTIVE', userId: user.id, listingId: listing.id, expiryDate: expiry.toISOString() },
        note: `Verified user ${normalizedEmail} claimed pending invite`,
      },
    });

    await syncExternalServiceTasks({
      assignmentId: assignment.id,
      listingId: listing.id,
      entitlements,
    });

    if (user.role === 'USER') {
      await prisma.user.update({ where: { id: user.id }, data: { role: 'RETAILER' } });
    }

    await createSystemNotification({
      userId: user.id,
      type: 'expo_package_activated',
      title: `${assignment.packageNameSnapshot} Activated!`,
      body: `Your pre-assigned Tolee Expo package for ${assignment.businessName} is now active.`,
      link: '/expo/dashboard',
    }).catch(() => {});

    claimed.push(updated);
  }

  return claimed;
}
