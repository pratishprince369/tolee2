import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '@/lib/prisma';
import {
  DEFAULT_RETAILER_PACKAGES,
  decryptSecret,
  encryptSecret,
  ensureDefaultExpoPackages,
  normalizeEntitlements,
} from '@/lib/expoEntitlements';

export const EXPO_DEMO_COOKIE = 'expo_demo_session';
export const DEMO_PRIMARY_EMAIL = 'demo.retailer@tolee.in';
export const DEMO_FALLBACK_EMAIL = 'expo.demo.retailer@tolee.in';
export const DEMO_STORE_SLUG = 'demo-fashion-store';
export const DEMO_QR_STANDEE_CODE = 'DEMO-FASHION-QR';

function getDemoJwtKey(): string {
  return (
    process.env.SUPER_ADMIN_JWT_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    ['tolee', 'expo', 'demo', 'jwt', 'key'].join('-')
  );
}

export function generateSecureDemoPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(10);
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `Tolee@${suffix}`;
}

export interface DemoSessionTokenPayload {
  type: 'expo_demo_session';
  demoUserId: string;
  demoListingId: string;
  demoSessionId: string;
  salespersonId?: string | null;
}

export function signExpoDemoSessionToken(payload: Omit<DemoSessionTokenPayload, 'type'>): string {
  return jwt.sign(
    {
      type: 'expo_demo_session',
      demoUserId: payload.demoUserId,
      demoListingId: payload.demoListingId,
      demoSessionId: payload.demoSessionId,
      salespersonId: payload.salespersonId || null,
    },
    getDemoJwtKey(),
    { expiresIn: '6h' }
  );
}

export function verifyExpoDemoSessionToken(token: string | null | undefined): DemoSessionTokenPayload | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, getDemoJwtKey()) as any;
    if (decoded?.type === 'expo_demo_session' && decoded?.demoUserId && decoded?.demoListingId) {
      return {
        type: 'expo_demo_session',
        demoUserId: String(decoded.demoUserId),
        demoListingId: String(decoded.demoListingId),
        demoSessionId: String(decoded.demoSessionId || ''),
        salespersonId: decoded.salespersonId ? String(decoded.salespersonId) : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

const DEMO_PRODUCTS = [
  {
    name: 'Festive Silk Kurta Set',
    description: 'Handcrafted Banarasi-blend silk kurta paired with tailored palazzo for festive occasions.',
    price: 2499,
    originalPrice: 3499,
    discountPct: 29,
    category: 'Ethnic Wear',
    isFeatured: true,
    imageUrl: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=700&q=80',
  },
  {
    name: 'Handloom Cotton Kurti',
    description: 'Breathable pure cotton everyday kurti with minimalist block-print border.',
    price: 1199,
    originalPrice: 1699,
    discountPct: 29,
    category: 'Casual Wear',
    isFeatured: true,
    imageUrl: 'https://images.unsplash.com/photo-1583391733956-6c78276477e2?auto=format&fit=crop&w=700&q=80',
  },
  {
    name: 'Designer Indo-Western Gown',
    description: 'Flowy pleated evening gown with metallic zari belt — popular bridal shower pick.',
    price: 4299,
    originalPrice: 5999,
    discountPct: 28,
    category: 'Party Wear',
    isFeatured: true,
    imageUrl: 'https://images.unsplash.com/photo-1595777457583-95e059d581b8?auto=format&fit=crop&w=700&q=80',
  },
  {
    name: 'Classic Linen Summer Shirt',
    description: 'Pre-washed 100% linen slim-fit shirt designed for coastal humidity.',
    price: 1599,
    originalPrice: 2199,
    discountPct: 27,
    category: 'Menswear',
    isFeatured: false,
    imageUrl: 'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=700&q=80',
  },
  {
    name: 'Embroidered Organza Dupatta',
    description: 'Lightweight scalloped organza dupatta with delicate floral threadwork.',
    price: 999,
    originalPrice: 1499,
    discountPct: 33,
    category: 'Accessories',
    isFeatured: false,
    imageUrl: 'https://images.unsplash.com/photo-1601924994987-69e26d50dc26?auto=format&fit=crop&w=700&q=80',
  },
  {
    name: 'Tailored Denim Overshirt Jacket',
    description: 'Structured indigo denim layering jacket with brass snap buttons.',
    price: 2199,
    originalPrice: 2999,
    discountPct: 27,
    category: 'Outerwear',
    isFeatured: false,
    imageUrl: 'https://images.unsplash.com/photo-1551537482-f2075a1d41f2?auto=format&fit=crop&w=700&q=80',
  },
];

const DEMO_CUSTOMERS = [
  { name: 'Aarav Sharma (Sample)', phone: '+91 90000 10001', email: 'aarav.sample@demo.tolee.internal', source: 'QR_FOLLOW', tags: ['VIP', 'Menswear'], toleeShootOptIn: true, whatsappOptIn: true, daysAgo: 1 },
  { name: 'Priya Deshmukh (Sample)', phone: '+91 90000 10002', email: 'priya.sample@demo.tolee.internal', source: 'ENQUIRY', tags: ['Ethnic', 'Festive'], toleeShootOptIn: true, whatsappOptIn: true, daysAgo: 2 },
  { name: 'Rohan Mehta (Sample)', phone: '+91 90000 10003', email: 'rohan.sample@demo.tolee.internal', source: 'SCRATCH_CARD', tags: ['Repeat Shopper'], toleeShootOptIn: true, whatsappOptIn: true, daysAgo: 3 },
  { name: 'Sneha Nair (Sample)', phone: '+91 90000 10004', email: 'sneha.sample@demo.tolee.internal', source: 'QR_FOLLOW', tags: ['Party Wear'], toleeShootOptIn: true, whatsappOptIn: false, daysAgo: 4 },
  { name: 'Karan Verma (Sample)', phone: '+91 90000 10005', email: 'karan.sample@demo.tolee.internal', source: 'MANUAL', tags: ['Walk-In'], toleeShootOptIn: true, whatsappOptIn: true, daysAgo: 6 },
  { name: 'Ananya Iyer (Sample)', phone: '+91 90000 10006', email: 'ananya.sample@demo.tolee.internal', source: 'ENQUIRY', tags: ['Boutique'], toleeShootOptIn: false, whatsappOptIn: true, daysAgo: 8 },
  { name: 'Vikram Joshi (Sample)', phone: '+91 90000 10007', email: 'vikram.sample@demo.tolee.internal', source: 'SCRATCH_CARD', tags: ['Weekend Offer'], toleeShootOptIn: true, whatsappOptIn: true, daysAgo: 10 },
  { name: 'Meera Kapoor (Sample)', phone: '+91 90000 10008', email: 'meera.sample@demo.tolee.internal', source: 'QR_FOLLOW', tags: ['Bridal'], toleeShootOptIn: true, whatsappOptIn: true, daysAgo: 12 },
];

async function resolveOrCreateDemoUser(preferredEmail?: string) {
  let existingConfig = await prisma.expoDemoConfig.findUnique({ where: { id: 'default' } }).catch(() => null);
  let user = existingConfig?.demoUserId
    ? await prisma.user.findUnique({ where: { id: existingConfig.demoUserId } })
    : null;

  if (!user) {
    const candidateEmails = Array.from(
      new Set([preferredEmail, existingConfig?.demoEmail, DEMO_PRIMARY_EMAIL, DEMO_FALLBACK_EMAIL].filter(Boolean) as string[])
    );

    let chosenEmail = DEMO_PRIMARY_EMAIL;
    for (const candidate of candidateEmails) {
      const existingUser = await prisma.user.findUnique({
        where: { email: candidate },
        select: { id: true, isDemoAccount: true, email: true },
      });
      if (!existingUser) {
        chosenEmail = candidate;
        break;
      }
      if (existingUser.isDemoAccount) {
        user = await prisma.user.findUnique({ where: { id: existingUser.id } });
        chosenEmail = existingUser.email;
        break;
      }
    }

    if (!user) {
      const initialPassword = generateSecureDemoPassword();
      const hashed = await bcrypt.hash(initialPassword, 10);
      const existingUsername = await prisma.user.findUnique({ where: { username: 'demofashionstore' }, select: { id: true } });
      user = await prisma.user.create({
        data: {
          email: chosenEmail,
          name: 'Demo Fashion Store Owner',
          username: existingUsername ? `demofashion_${Date.now().toString(36)}` : 'demofashionstore',
          passwordHash: hashed,
          email_verified: true,
          emailVerified: new Date(),
          phoneVerified: true,
          isVerified: true,
          isDemoAccount: true,
          location: 'Mumbai, Maharashtra, India',
          bio: 'Official Tolee Expo Sales Demonstration Storefront Account (Sample Data Only)',
        },
      });

      existingConfig = await prisma.expoDemoConfig.upsert({
        where: { id: 'default' },
        create: {
          id: 'default',
          demoUserId: user.id,
          demoEmail: user.email,
          encryptedPassword: encryptSecret(initialPassword),
          isEnabled: true,
        },
        update: {
          demoUserId: user.id,
          demoEmail: user.email,
          encryptedPassword: encryptSecret(initialPassword),
        },
      });
    }
  }

  return { user, config: existingConfig };
}

async function cleanupDemoTenantRecords(demoUserId: string) {
  const demoListings = await prisma.expoListing.findMany({
    where: { OR: [{ userId: demoUserId, isDemo: true }, { slug: DEMO_STORE_SLUG, isDemo: true }] },
    select: { id: true },
  });
  const listingIds = demoListings.map((l) => l.id);

  if (listingIds.length > 0) {
    await Promise.all([
      prisma.analyticsEvent.deleteMany({ where: { expoListingId: { in: listingIds } } }),
      prisma.visitorSession.deleteMany({ where: { expoListingId: { in: listingIds } } }),
      prisma.qRScanEvent.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.scratchCard.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.retailerWhatsappConfig.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.expoEnquiry.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.externalServiceTask.deleteMany({ where: { listingId: { in: listingIds } } }),
    ]);
    await Promise.all([
      prisma.qRStandee.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.scratchCardCampaign.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.retailerCustomer.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.expoPackageAssignment.deleteMany({ where: { listingId: { in: listingIds } } }),
    ]);
    await prisma.expoListing.deleteMany({ where: { id: { in: listingIds }, isDemo: true } });
  }

  await Promise.all([
    prisma.whatsAppShoot.deleteMany({ where: { userId: demoUserId } }),
    prisma.toleeShoot.deleteMany({ where: { senderId: demoUserId } }),
  ]);
}

export async function seedDemoStorefront(params: {
  demoUserId: string;
  demoEmail: string;
  packageSlug?: string;
  adminEmail?: string;
}) {
  await ensureDefaultExpoPackages();
  const packages = await prisma.expoPackage.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
  });

  const targetPkg =
    packages.find((p) => p.slug === params.packageSlug) ||
    packages.find((p) => p.slug === 'platinum') ||
    packages.find((p) => p.slug === 'gold') ||
    packages[0] ||
    null;

  await cleanupDemoTenantRecords(params.demoUserId);

  const now = new Date();
  const activationDate = new Date(now.getTime() - 18 * 24 * 60 * 60 * 1000);
  const expiryDate = new Date(activationDate.getTime() + (targetPkg?.durationDays || 365) * 24 * 60 * 60 * 1000);
  const graceUntil = new Date(expiryDate.getTime() + (targetPkg?.gracePeriodDays || 7) * 24 * 60 * 60 * 1000);

  // Guard against a conflicting non-demo slug cleanly
  const conflictingSlug = await prisma.expoListing.findUnique({
    where: { slug: DEMO_STORE_SLUG },
    select: { id: true, isDemo: true },
  });
  const finalSlug = conflictingSlug && !conflictingSlug.isDemo ? `${DEMO_STORE_SLUG}-official` : DEMO_STORE_SLUG;

  const listing = await prisma.expoListing.create({
    data: {
      userId: params.demoUserId,
      packageId: targetPkg?.id || null,
      status: 'APPROVED',
      isDemo: true,
      brandName: 'Demo Fashion Store',
      slug: finalSlug,
      category: 'fashion',
      subcategory: 'Ethnic, Casual & Occasion Wear',
      shortDescription: 'Curated ethnic silk sets, handloom kurtis & modern occasion wear in Bandra West, Mumbai (Sample Demo Store).',
      fullDescription:
        'Demo Fashion Store is a sample Tolee Expo retail storefront demonstrating how your local shop can showcase products, festive offers, QR standees, WhatsApp enquiry routing, and customer loyalty scratch cards from one unified business page.',
      ownerName: 'Aarav Patel (Demo Owner)',
      contactNumber: '+91 90000 00000',
      whatsappNumber: '919000000000',
      email: params.demoEmail,
      websiteUrl: 'https://www.tolee.in/expo/demo-fashion-store',
      address: 'Shop 14, Linking Road Plaza, Bandra West',
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      logoUrl: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=300&q=80',
      coverUrl: 'https://images.unsplash.com/photo-1483985988635-f67771448c89?auto=format&fit=crop&w=1200&q=80',
      bannerUrl: 'https://images.unsplash.com/photo-1441984904996-e0b6ba687e04?auto=format&fit=crop&w=1200&q=80',
      primaryColor: '#0D9488',
      secondaryColor: '#0F172A',
      productName: 'Festive Silk Kurta Set',
      offerLabel: 'FLAT 30% OFF • SAMPLE EXPO OFFER',
      offerDescription: 'Sample Festive Collection Offer — Visit our Bandra storefront or scan QR standee for demo reward.',
      originalPrice: 3499,
      expoPrice: 2499,
      discountPct: 29,
      couponCode: 'DEMO30',
      offerValidity: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
      tags: ['demo', 'fashion', 'mumbai', 'ethnic wear', 'boutique'],
      features: ['Sample Storefront Preview', 'Instant WhatsApp Enquiry', 'QR Standee Ready', 'Customer Scratch Rewards'],
      thumbnailUrl: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=700&q=80',
      isVerified: true,
      paymentStatus: 'MANUAL_VERIFIED',
      paymentTxnId: 'DEMO_SAMPLE_ACCOUNT',
      paymentDate: activationDate,
      packageExpiryDate: expiryDate,
    },
  });

  const microsite = await prisma.expoMicrosite.create({
    data: {
      listingId: listing.id,
      template: 'vcard-modern-1',
      viewsCount: 1248,
      isActive: true,
      businessHours: {
        monday: '10:00 AM - 09:30 PM',
        saturday: '10:00 AM - 10:00 PM',
        sunday: '11:00 AM - 08:30 PM',
      },
      socialLinks: {
        instagram: 'https://instagram.com/toleeapp',
        facebook: 'https://facebook.com/toleeapp',
        youtube: 'https://youtube.com/@toleeapp',
      },
    },
  });

  await Promise.all([
    prisma.expoMicrositeProduct.createMany({
      data: DEMO_PRODUCTS.map((p, idx) => ({
        micrositeId: microsite.id,
        name: p.name,
        description: p.description,
        price: p.price,
        originalPrice: p.originalPrice,
        discountPct: p.discountPct,
        category: p.category,
        isFeatured: p.isFeatured,
        imageUrl: p.imageUrl,
        sortOrder: idx + 1,
      })),
    }),
    prisma.expoMicrositeGallery.createMany({
      data: [
        {
          micrositeId: microsite.id,
          title: 'Storefront Display — Bandra West (Sample)',
          mediaType: 'image',
          mediaUrl: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=900&q=80',
          sortOrder: 1,
          isFeatured: true,
        },
        {
          micrositeId: microsite.id,
          title: 'Festive Silk Rack (Sample)',
          mediaType: 'image',
          mediaUrl: 'https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=900&q=80',
          sortOrder: 2,
        },
        {
          micrositeId: microsite.id,
          title: 'Boutique Trial Lounge (Sample)',
          mediaType: 'image',
          mediaUrl: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=900&q=80',
          sortOrder: 3,
        },
        {
          micrositeId: microsite.id,
          title: 'Handcrafted Accessories Corner (Sample)',
          mediaType: 'image',
          mediaUrl: 'https://images.unsplash.com/photo-1483985988635-f67771448c89?auto=format&fit=crop&w=900&q=80',
          sortOrder: 4,
        },
      ],
    }),
    prisma.expoMicrositeSection.createMany({
      data: [
        {
          micrositeId: microsite.id,
          title: 'Custom Alteration & Express Stitching',
          content: 'Complimentary same-day fitting on ethnic sets and bridal ensembles (Sample Service).',
          sectionType: 'services',
          sortOrder: 1,
        },
        {
          micrositeId: microsite.id,
          title: 'Personal Wardrobe Styling',
          content: 'In-store & video-call styling consultations for festive and family functions (Sample Service).',
          sectionType: 'services',
          sortOrder: 2,
        },
      ],
    }),
  ]);

  // Assign active demo package snapshot
  if (targetPkg) {
    const ent = normalizeEntitlements(targetPkg.entitlements);
    const assignment = await prisma.expoPackageAssignment.create({
      data: {
        userId: params.demoUserId,
        listingId: listing.id,
        packageId: targetPkg.id,
        status: 'ACTIVE',
        retailerEmail: params.demoEmail,
        businessName: listing.brandName,
        businessCategory: 'fashion',
        packageNameSnapshot: `${targetPkg.name} (Demo)`,
        packageTierSnapshot: targetPkg.tier,
        amountConfigured: targetPkg.price,
        entitlementsSnapshot: ent as any,
        activationDate,
        expiryDate,
        graceUntil,
        notes: 'DEMO MODE PACKAGE ASSIGNMENT — SAMPLE DATA ONLY',
        assignedByEmail: params.adminEmail || 'demo-system@tolee.in',
      },
    });

    await prisma.externalServiceTask.createMany({
      data: [
        {
          assignmentId: assignment.id,
          listingId: listing.id,
          serviceType: 'PR_MARKETING',
          quotaTarget: ent.prSitesCount || 35,
          completedCount: ent.prSitesCount || 35,
          status: 'COMPLETED',
          proofUrls: ['https://www.tolee.in/expo/demo'],
          adminNotes: 'Sample PR deliverable preview',
        },
        {
          assignmentId: assignment.id,
          listingId: listing.id,
          serviceType: 'BIO_WIKIMEDIA',
          quotaTarget: 1,
          completedCount: 1,
          status: 'COMPLETED',
          adminNotes: 'Sample Bio Wikimedia Google profile deliverable',
        },
        {
          assignmentId: assignment.id,
          listingId: listing.id,
          serviceType: 'CHATGPT_LISTING',
          quotaTarget: 1,
          completedCount: 1,
          status: 'COMPLETED',
          adminNotes: 'Sample ChatGPT Business Listing deliverable',
        },
        {
          assignmentId: assignment.id,
          listingId: listing.id,
          serviceType: 'YOUTUBE_BOOST',
          quotaTarget: ent.youtubeBoostDays || 10,
          completedCount: ent.youtubeBoostDays || 10,
          status: 'COMPLETED',
          adminNotes: 'Sample YouTube campaign milestone',
        },
        {
          assignmentId: assignment.id,
          listingId: listing.id,
          serviceType: 'META_BOOST',
          quotaTarget: ent.metaBoostDays || 10,
          completedCount: 5,
          status: 'IN_PROGRESS',
          adminNotes: 'Sample Meta boost preview',
        },
      ],
    });
  }

  // Fictional CRM customers (batch insert for fast serverless reset)
  await prisma.retailerCustomer.createMany({
    data: DEMO_CUSTOMERS.map((c) => ({
      listingId: listing.id,
      ownerUserId: params.demoUserId,
      linkedUserId: null,
      name: c.name,
      phone: c.phone,
      email: c.email,
      source: c.source,
      tags: c.tags,
      toleeShootOptIn: c.toleeShootOptIn,
      whatsappOptIn: c.whatsappOptIn,
      notes: 'Fictional demo customer record for sales demonstration.',
      createdAt: new Date(now.getTime() - c.daysAgo * 24 * 60 * 60 * 1000),
    })),
  });
  const createdCustomers = await prisma.retailerCustomer.findMany({
    where: { listingId: listing.id },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });

  // Sample Enquiries
  await prisma.expoEnquiry.createMany({
    data: [
      {
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerName: 'Priya Deshmukh (Sample)',
        mobileNumber: '+91 90000 10002',
        emailAddress: 'priya.sample@demo.tolee.internal',
        productInterest: 'Festive Silk Kurta Set',
        message: 'Is size M available in emerald green for weekend pickup? (Sample Enquiry)',
        preferredMethod: 'whatsapp',
        status: 'NEW',
        createdAt: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
      },
      {
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerName: 'Aarav Sharma (Sample)',
        mobileNumber: '+91 90000 10001',
        productInterest: 'Classic Linen Summer Shirt',
        message: 'Looking for 3 shirts for an upcoming family event. (Sample Enquiry)',
        preferredMethod: 'whatsapp',
        status: 'CONTACTED',
        createdAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
      {
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerName: 'Meera Kapoor (Sample)',
        mobileNumber: '+91 90000 10008',
        productInterest: 'Designer Indo-Western Gown',
        message: 'Can you share custom fitting timeline and store timings? (Sample Enquiry)',
        preferredMethod: 'call',
        status: 'FOLLOW_UP',
        createdAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
      },
      {
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerName: 'Ananya Iyer (Sample)',
        mobileNumber: '+91 90000 10006',
        productInterest: 'Handloom Cotton Kurti',
        message: 'Bulk enquiry for 5 gifting kurtis. (Sample Enquiry)',
        preferredMethod: 'whatsapp',
        status: 'CONVERTED',
        createdAt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
      },
      {
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerName: 'Karan Verma (Sample)',
        mobileNumber: '+91 90000 10005',
        productInterest: 'Tailored Denim Overshirt Jacket',
        message: 'Checking XL stock availability at Bandra store. (Sample Enquiry)',
        preferredMethod: 'whatsapp',
        status: 'CONVERTED',
        createdAt: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
      },
    ],
  });

  // Dedicated Demo QR Standee + Sample Shoots + Disconnected WA Config (parallelized)
  const [standee] = await Promise.all([
    prisma.qRStandee.create({
      data: {
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        standeeCode: DEMO_QR_STANDEE_CODE,
        targetUrl: `https://www.tolee.in/expo/${finalSlug}?src=qr&qrId=${DEMO_QR_STANDEE_CODE}`,
        totalScans: 42,
        uniqueScans: 31,
        attributedFollows: 14,
        attributedEnquiries: 9,
      },
    }),
    prisma.toleeShoot.createMany({
      data: [
        {
          senderId: params.demoUserId,
          title: '[DEMO] Weekend Ethnic Collection — Flat 30% Off',
          content: 'New Bandhani & Silk Kurta drops now live on Demo Fashion Store!',
          targetingType: 'RETAILER_CUSTOMERS',
          targetGroups: JSON.stringify([listing.id]),
          contentType: 'STORE',
          contentId: listing.id,
          deliveredCount: 145,
          seenCount: 108,
          clickCount: 37,
          status: 'demo_simulated',
          createdAt: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000),
        },
        {
          senderId: params.demoUserId,
          title: '[DEMO] End of Month Clearance Preview',
          content: 'Special member-only previews at our Bandra West boutique.',
          targetingType: 'RETAILER_CUSTOMERS',
          targetGroups: JSON.stringify([listing.id]),
          contentType: 'STORE',
          contentId: listing.id,
          deliveredCount: 118,
          seenCount: 84,
          clickCount: 24,
          status: 'demo_simulated',
          createdAt: new Date(now.getTime() - 9 * 24 * 60 * 60 * 1000),
        },
      ],
    }),
    prisma.retailerWhatsappConfig.create({
      data: {
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        mode: 'CLOUD_API',
        connectionStatus: 'DISCONNECTED',
      },
    }),
    prisma.whatsAppShoot.createMany({
      data: [
        {
          userId: params.demoUserId,
          title: '[DEMO] Festive Lookbook Broadcast (Simulated)',
          templateMessage: 'Hi {{name}}, explore our festive silk collection with DEMO30 offer!',
          totalMessages: 8,
          sentCount: 8,
          failedCount: 0,
          pendingCount: 0,
          status: 'DEMO_SIMULATED',
          startedAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
          completedAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
          createdAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
        },
        {
          userId: params.demoUserId,
          title: '[DEMO] Loyal Shopper VIP Invite (Simulated)',
          templateMessage: 'Hello {{name}}, visit Demo Fashion Store this weekend for early access!',
          totalMessages: 6,
          sentCount: 6,
          failedCount: 0,
          pendingCount: 0,
          status: 'DEMO_SIMULATED',
          startedAt: new Date(now.getTime() - 11 * 24 * 60 * 60 * 1000),
          completedAt: new Date(now.getTime() - 11 * 24 * 60 * 60 * 1000),
          createdAt: new Date(now.getTime() - 11 * 24 * 60 * 60 * 1000),
        },
      ],
    }),
  ]);

  const qrEventRows = Array.from({ length: 24 }, (_, idx) => ({
    standeeId: standee.id,
    listingId: listing.id,
    visitorHash: `demo_qr_visitor_${(idx % 16) + 1}`,
    isUniqueScan: idx < 16,
    convertedFollow: idx % 3 === 0,
    convertedEnquiry: idx % 4 === 0,
    userAgent: 'Demo Mobile Scanner Sample',
    createdAt: new Date(now.getTime() - (idx % 14) * 24 * 60 * 60 * 1000),
  }));
  await prisma.qRScanEvent.createMany({ data: qrEventRows });

  // Sample Scratch Card Campaigns & Demo Cards (prefixed DEMO- so never confused with production codes)
  const scCamp1 = await prisma.scratchCardCampaign.create({
    data: {
      listingId: listing.id,
      ownerUserId: params.demoUserId,
      name: 'Demo Festive Loyalty Reward',
      rewardType: 'DISCOUNT_PCT',
      rewardValue: '20',
      rewardTitle: '20% Off Next Purchase (DEMO ONLY)',
      rulesText: 'DEMO REWARD — NOT VALID FOR REAL PURCHASES.',
      validFrom: activationDate,
      validUntil: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
      totalAvailable: 100,
      issuedCount: 4,
      scratchedCount: 3,
      redeemedCount: 2,
      maxPerCustomer: 3,
      status: 'ACTIVE',
    },
  });

  const scCamp2 = await prisma.scratchCardCampaign.create({
    data: {
      listingId: listing.id,
      ownerUserId: params.demoUserId,
      name: 'Weekend Boutique Gift Bonus (Demo)',
      rewardType: 'GIFT',
      rewardValue: 'Silk Pocket Square',
      rewardTitle: 'Free Accessory Gift (DEMO ONLY)',
      rulesText: 'DEMO REWARD — NOT VALID FOR REAL PURCHASES.',
      validFrom: activationDate,
      validUntil: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
      totalAvailable: 50,
      issuedCount: 2,
      scratchedCount: 1,
      redeemedCount: 0,
      maxPerCustomer: 3,
      status: 'ACTIVE',
    },
  });

  await prisma.scratchCard.createMany({
    data: [
      {
        campaignId: scCamp1.id,
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerId: createdCustomers[0]?.id || null,
        customerPhone: '+91 90000 10001',
        customerName: 'Aarav Sharma (Sample)',
        cardToken: 'demo_scratch_aarav_redeemed',
        claimCode: 'DEMO-8F21A9',
        rewardSnapshot: { type: 'DISCOUNT_PCT', value: '20', title: '20% Off Next Purchase (DEMO ONLY)', rules: 'DEMO REWARD — NOT VALID FOR REAL PURCHASES.', isDemo: true },
        status: 'REDEEMED',
        issuedAt: new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000),
        scratchedAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
        redeemedAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(now.getTime() + 50 * 24 * 60 * 60 * 1000),
        deliveryChannel: 'DEMO_PREVIEW',
      },
      {
        campaignId: scCamp1.id,
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerId: createdCustomers[1]?.id || null,
        customerPhone: '+91 90000 10002',
        customerName: 'Priya Deshmukh (Sample)',
        cardToken: 'demo_scratch_priya_scratched',
        claimCode: 'DEMO-4C93B2',
        rewardSnapshot: { type: 'DISCOUNT_PCT', value: '20', title: '20% Off Next Purchase (DEMO ONLY)', rules: 'DEMO REWARD — NOT VALID FOR REAL PURCHASES.', isDemo: true },
        status: 'SCRATCHED',
        issuedAt: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000),
        scratchedAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(now.getTime() + 50 * 24 * 60 * 60 * 1000),
        deliveryChannel: 'DEMO_PREVIEW',
      },
      {
        campaignId: scCamp1.id,
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerId: createdCustomers[2]?.id || null,
        customerPhone: '+91 90000 10003',
        customerName: 'Rohan Mehta (Sample)',
        cardToken: 'demo_scratch_rohan_redeemed',
        claimCode: 'DEMO-7E10D4',
        rewardSnapshot: { type: 'DISCOUNT_PCT', value: '20', title: '20% Off Next Purchase (DEMO ONLY)', rules: 'DEMO REWARD — NOT VALID FOR REAL PURCHASES.', isDemo: true },
        status: 'REDEEMED',
        issuedAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
        scratchedAt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
        redeemedAt: new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(now.getTime() + 50 * 24 * 60 * 60 * 1000),
        deliveryChannel: 'DEMO_PREVIEW',
      },
      {
        campaignId: scCamp2.id,
        listingId: listing.id,
        ownerUserId: params.demoUserId,
        customerId: createdCustomers[3]?.id || null,
        customerPhone: '+91 90000 10004',
        customerName: 'Sneha Nair (Sample)',
        cardToken: 'demo_scratch_sneha_issued',
        claimCode: 'DEMO-9B55C1',
        rewardSnapshot: { type: 'GIFT', value: 'Silk Pocket Square', title: 'Free Accessory Gift (DEMO ONLY)', rules: 'DEMO REWARD — NOT VALID FOR REAL PURCHASES.', isDemo: true },
        status: 'ISSUED',
        issuedAt: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(now.getTime() + 50 * 24 * 60 * 60 * 1000),
        deliveryChannel: 'DEMO_PREVIEW',
      },
    ],
  });

  // Sample 14-day analytics events & visitor sessions for realistic time-series charts
  const visitorSources = ['Direct', 'qr_standee', 'Tolee Expo', 'WhatsApp Share'];
  const visitorRows = [];
  const analyticsRows = [];
  for (let dayOffset = 13; dayOffset >= 0; dayOffset--) {
    const dayTime = new Date(now.getTime() - dayOffset * 24 * 60 * 60 * 1000);
    const visitsThatDay = 4 + ((13 - dayOffset) % 5);
    for (let v = 0; v < visitsThatDay; v++) {
      const sid = `demo_vs_${dayOffset}_${v}`;
      const src = visitorSources[(dayOffset + v) % visitorSources.length];
      visitorRows.push({
        sessionId: sid,
        ipAddress: '127.0.0.1',
        userAgent: 'Demo Analytics Sample Browser',
        device: v % 2 === 0 ? 'Mobile' : 'Desktop',
        os: v % 2 === 0 ? 'Android' : 'Windows',
        browser: 'Chrome',
        referrer: src,
        utmSource: src === 'qr_standee' ? 'qr_standee' : src === 'Direct' ? null : src,
        expoListingId: listing.id,
        expoMicrositeId: microsite.id,
        qrStandeeId: src === 'qr_standee' ? standee.id : null,
        createdAt: dayTime,
        updatedAt: dayTime,
      });

      analyticsRows.push({
        sessionId: sid,
        eventType: 'microsite_view',
        path: `/expo/${finalSlug}`,
        expoListingId: listing.id,
        expoMicrositeId: microsite.id,
        qrStandeeId: src === 'qr_standee' ? standee.id : null,
        details: JSON.stringify({ sample: true }),
        createdAt: dayTime,
      });
      analyticsRows.push({
        sessionId: sid,
        eventType: 'product_view',
        path: `/expo/${finalSlug}`,
        expoListingId: listing.id,
        expoMicrositeId: microsite.id,
        details: JSON.stringify({ sample: true }),
        createdAt: dayTime,
      });
      if (v % 2 === 0) {
        analyticsRows.push({
          sessionId: sid,
          eventType: 'gallery_view',
          path: `/expo/${finalSlug}`,
          expoListingId: listing.id,
          expoMicrositeId: microsite.id,
          details: JSON.stringify({ sample: true }),
          createdAt: dayTime,
        });
      }
      if (v % 3 === 0) {
        analyticsRows.push({
          sessionId: sid,
          eventType: 'whatsapp_click',
          path: `/expo/${finalSlug}`,
          expoListingId: listing.id,
          expoMicrositeId: microsite.id,
          details: JSON.stringify({ sample: true }),
          createdAt: dayTime,
        });
      }
    }
  }

  await prisma.visitorSession.createMany({ data: visitorRows, skipDuplicates: true });
  await prisma.analyticsEvent.createMany({ data: analyticsRows });

  const updatedConfig = await prisma.expoDemoConfig.upsert({
    where: { id: 'default' },
    create: {
      id: 'default',
      demoUserId: params.demoUserId,
      demoListingId: listing.id,
      demoEmail: params.demoEmail,
      demoPackageId: targetPkg?.id || null,
      isEnabled: true,
      lastResetAt: now,
      updatedByAdmin: params.adminEmail || 'system',
    },
    update: {
      demoUserId: params.demoUserId,
      demoListingId: listing.id,
      demoEmail: params.demoEmail,
      demoPackageId: targetPkg?.id || null,
      lastResetAt: now,
      updatedByAdmin: params.adminEmail || 'system',
    },
  });

  return { listing, config: updatedConfig, package: targetPkg };
}

export async function ensureExpoDemoProvisioned(options?: {
  forceReset?: boolean;
  packageSlug?: string;
  adminEmail?: string;
}) {
  const { user, config } = await resolveOrCreateDemoUser();

  let listing = config?.demoListingId
    ? await prisma.expoListing.findUnique({ where: { id: config.demoListingId } })
    : null;

  if (!listing) {
    listing = await prisma.expoListing.findFirst({
      where: { userId: user.id, isDemo: true },
    });
  }

  if (!listing || options?.forceReset) {
    const selectedSlug = options?.packageSlug || (config?.demoPackageId
      ? (await prisma.expoPackage.findUnique({ where: { id: config.demoPackageId }, select: { slug: true } }))?.slug
      : undefined);

    const seeded = await seedDemoStorefront({
      demoUserId: user.id,
      demoEmail: user.email,
      packageSlug: selectedSlug,
      adminEmail: options?.adminEmail,
    });
    return {
      user,
      listing: seeded.listing,
      config: seeded.config,
      plainPassword: decryptSecret(seeded.config.encryptedPassword || config?.encryptedPassword),
    };
  }

  return {
    user,
    listing,
    config: config || (await prisma.expoDemoConfig.findUnique({ where: { id: 'default' } })),
    plainPassword: decryptSecret(config?.encryptedPassword),
  };
}

export async function resetDemoPassword(adminEmail: string) {
  const { user } = await ensureExpoDemoProvisioned();
  const nextPassword = generateSecureDemoPassword();
  const hashed = await bcrypt.hash(nextPassword, 10);

  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: hashed, email_verified: true },
  });

  const config = await prisma.expoDemoConfig.update({
    where: { id: 'default' },
    data: {
      encryptedPassword: encryptSecret(nextPassword),
      lastPasswordResetAt: new Date(),
      updatedByAdmin: adminEmail,
    },
  });

  return {
    email: user.email,
    plainPassword: nextPassword,
    lastPasswordResetAt: config.lastPasswordResetAt,
  };
}

export async function switchDemoPackageTier(packageSlug: string, actorLabel = 'demo-session') {
  await ensureDefaultExpoPackages();
  const pkg = await prisma.expoPackage.findFirst({
    where: { OR: [{ slug: packageSlug }, { id: packageSlug }], isActive: true },
  });
  if (!pkg) {
    throw new Error(`Expo package "${packageSlug}" not found.`);
  }

  const demo = await ensureExpoDemoProvisioned();
  const ent = normalizeEntitlements(pkg.entitlements);

  const assignment = await prisma.expoPackageAssignment.findFirst({
    where: { listingId: demo.listing.id, status: { not: 'CANCELLED' } },
    orderBy: { createdAt: 'desc' },
  });

  if (assignment) {
    await prisma.expoPackageAssignment.update({
      where: { id: assignment.id },
      data: {
        packageId: pkg.id,
        packageNameSnapshot: `${pkg.name} (Demo)`,
        packageTierSnapshot: pkg.tier,
        amountConfigured: pkg.price,
        entitlementsSnapshot: ent as any,
      },
    });
  } else {
    await prisma.expoPackageAssignment.create({
      data: {
        userId: demo.user.id,
        listingId: demo.listing.id,
        packageId: pkg.id,
        status: 'ACTIVE',
        retailerEmail: demo.user.email,
        businessName: demo.listing.brandName,
        businessCategory: demo.listing.category,
        packageNameSnapshot: `${pkg.name} (Demo)`,
        packageTierSnapshot: pkg.tier,
        amountConfigured: pkg.price,
        entitlementsSnapshot: ent as any,
        activationDate: new Date(),
        expiryDate: new Date(Date.now() + pkg.durationDays * 24 * 60 * 60 * 1000),
        graceUntil: new Date(Date.now() + (pkg.durationDays + pkg.gracePeriodDays) * 24 * 60 * 60 * 1000),
        assignedByEmail: actorLabel,
      },
    });
  }

  await prisma.expoListing.update({
    where: { id: demo.listing.id },
    data: { packageId: pkg.id },
  });

  await prisma.expoDemoConfig.update({
    where: { id: 'default' },
    data: { demoPackageId: pkg.id, updatedByAdmin: actorLabel },
  });

  return pkg;
}

export { DEFAULT_RETAILER_PACKAGES };
