import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { createSystemNotification } from '@/lib/notification-service';
export { SHOW_PACKAGES } from './expoFlags';

export interface ExpoEntitlementsConfig {
  microWebsite: boolean;
  qrStandee: boolean;
  customerDashboard: boolean;
  toleeShoot: boolean;
  whatsappShoot: boolean;
  whatsappEnquiry: boolean;
  scratchCard: boolean;
  aiManager: boolean;
  monthlyReport: boolean;
  bioWikimedia: boolean;
  chatgptListing: boolean;
  sponsoredAdsMonths: number;
  prSitesCount: number;
  youtubeBoostDays: number;
  metaBoostDays: number;
  monthlyToleeShootLimit: number;
  monthlyWhatsappLimit: number;
  monthlyScratchCardLimit: number;
  maxProducts: number;
  maxGalleryItems: number;
  creativesLimit: number;
}

export const EMPTY_ENTITLEMENTS: ExpoEntitlementsConfig = {
  microWebsite: false,
  qrStandee: false,
  customerDashboard: false,
  toleeShoot: false,
  whatsappShoot: false,
  whatsappEnquiry: false,
  scratchCard: false,
  aiManager: false,
  monthlyReport: false,
  bioWikimedia: false,
  chatgptListing: false,
  sponsoredAdsMonths: 0,
  prSitesCount: 0,
  youtubeBoostDays: 0,
  metaBoostDays: 0,
  monthlyToleeShootLimit: 0,
  monthlyWhatsappLimit: 0,
  monthlyScratchCardLimit: 0,
  maxProducts: 10,
  maxGalleryItems: 10,
  creativesLimit: 0,
};

export function normalizeEntitlements(raw: unknown): ExpoEntitlementsConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (k: keyof ExpoEntitlementsConfig, def: number) => {
    const v = Number(src[k]);
    return Number.isFinite(v) && v >= 0 ? v : def;
  };
  return {
    microWebsite: Boolean(src.microWebsite),
    qrStandee: Boolean(src.qrStandee),
    customerDashboard: Boolean(src.customerDashboard),
    toleeShoot: Boolean(src.toleeShoot),
    whatsappShoot: Boolean(src.whatsappShoot),
    whatsappEnquiry: Boolean(src.whatsappEnquiry),
    scratchCard: Boolean(src.scratchCard),
    aiManager: Boolean(src.aiManager),
    monthlyReport: Boolean(src.monthlyReport),
    bioWikimedia: Boolean(src.bioWikimedia),
    chatgptListing: Boolean(src.chatgptListing),
    sponsoredAdsMonths: num('sponsoredAdsMonths', 0),
    prSitesCount: num('prSitesCount', 0),
    youtubeBoostDays: num('youtubeBoostDays', 0),
    metaBoostDays: num('metaBoostDays', 0),
    monthlyToleeShootLimit: num('monthlyToleeShootLimit', 200),
    monthlyWhatsappLimit: num('monthlyWhatsappLimit', 500),
    monthlyScratchCardLimit: num('monthlyScratchCardLimit', 250),
    maxProducts: num('maxProducts', 50),
    maxGalleryItems: num('maxGalleryItems', 40),
    creativesLimit: num('creativesLimit', 5),
  };
}

// Initial editable defaults (Super Admin can update price, validity, quotas & features anytime)
export const DEFAULT_RETAILER_PACKAGES = [
  {
    name: 'Silver Package',
    slug: 'silver',
    tier: 'SILVER' as const,
    description: 'Smart Digital Marketing Package for Retailers, Shops & Local Businesses',
    price: 4999,
    renewalPrice: 4999,
    durationDays: 365,
    sortOrder: 1,
    defaultPriority: 40,
    gracePeriodDays: 7,
    expiryMode: 'READ_ONLY',
    features: [
      '1 Month Free Sponsored Ads on Tolee',
      'QR Code Standee',
      'Customer Management Dashboard',
      'Customer WhatsApp Shoot',
      'Micro Website on Tolee',
      'PR Marketing on 10 News Sites',
      'WhatsApp Enquiry Integration',
      'Monthly Performance Report',
      'Scratch Code for Customer',
      'Tolee Shoot',
      'Tolee AI Manager',
    ],
    entitlements: {
      microWebsite: true,
      qrStandee: true,
      customerDashboard: true,
      toleeShoot: true,
      whatsappShoot: true,
      whatsappEnquiry: true,
      scratchCard: true,
      aiManager: true,
      monthlyReport: true,
      bioWikimedia: false,
      chatgptListing: false,
      sponsoredAdsMonths: 1,
      prSitesCount: 10,
      youtubeBoostDays: 0,
      metaBoostDays: 0,
      monthlyToleeShootLimit: 300,
      monthlyWhatsappLimit: 500,
      monthlyScratchCardLimit: 250,
      maxProducts: 50,
      maxGalleryItems: 30,
      creativesLimit: 5,
    },
  },
  {
    name: 'Gold Package',
    slug: 'gold',
    tier: 'GOLD' as const,
    description: 'Complete Digital Marketing Package with Bio Wikimedia & Social Boost',
    price: 11999,
    renewalPrice: 11999,
    durationDays: 365,
    sortOrder: 2,
    defaultPriority: 30,
    gracePeriodDays: 7,
    expiryMode: 'READ_ONLY',
    features: [
      '3 Months Sponsored Ads FREE on Tolee',
      'QR Code Standee',
      'Customer Management Dashboard',
      'Customer WhatsApp Shoot',
      'Micro Website on Tolee',
      'PR Marketing on 20 News Sites',
      'WhatsApp Enquiry Integration',
      'Monthly Performance Report',
      'Scratch Code for Customer',
      'Tolee Shoot',
      'Tolee AI Manager',
      'Bio Wikimedia Profile Page on Google',
      '5 Days YouTube Boost',
      '5 Days Meta Boost',
    ],
    entitlements: {
      microWebsite: true,
      qrStandee: true,
      customerDashboard: true,
      toleeShoot: true,
      whatsappShoot: true,
      whatsappEnquiry: true,
      scratchCard: true,
      aiManager: true,
      monthlyReport: true,
      bioWikimedia: true,
      chatgptListing: false,
      sponsoredAdsMonths: 3,
      prSitesCount: 20,
      youtubeBoostDays: 5,
      metaBoostDays: 5,
      monthlyToleeShootLimit: 1000,
      monthlyWhatsappLimit: 1500,
      monthlyScratchCardLimit: 750,
      maxProducts: 100,
      maxGalleryItems: 60,
      creativesLimit: 12,
    },
  },
  {
    name: 'Platinum Package',
    slug: 'platinum',
    tier: 'PLATINUM' as const,
    description: 'High-Growth Retailer Package with ChatGPT Listing & Extended Boosts',
    price: 21999,
    renewalPrice: 21999,
    durationDays: 365,
    sortOrder: 3,
    defaultPriority: 20,
    gracePeriodDays: 7,
    expiryMode: 'READ_ONLY',
    features: [
      '6 Months Sponsored Ads FREE on Tolee',
      'QR Code Standee',
      'Customer Management Dashboard',
      'Customer WhatsApp Shoot',
      'Micro Website on Tolee',
      'PR Marketing on 35 News Sites',
      'WhatsApp Enquiry Integration',
      'Monthly Performance Report',
      'Scratch Code for Customer',
      'Tolee Shoot',
      'Tolee AI Manager',
      'Bio Wikimedia Profile Page on Google',
      'ChatGPT Business Listing',
      '10 Days YouTube Boost',
      '10 Days Meta Boost',
    ],
    entitlements: {
      microWebsite: true,
      qrStandee: true,
      customerDashboard: true,
      toleeShoot: true,
      whatsappShoot: true,
      whatsappEnquiry: true,
      scratchCard: true,
      aiManager: true,
      monthlyReport: true,
      bioWikimedia: true,
      chatgptListing: true,
      sponsoredAdsMonths: 6,
      prSitesCount: 35,
      youtubeBoostDays: 10,
      metaBoostDays: 10,
      monthlyToleeShootLimit: 3000,
      monthlyWhatsappLimit: 5000,
      monthlyScratchCardLimit: 2000,
      maxProducts: 250,
      maxGalleryItems: 120,
      creativesLimit: 25,
    },
  },
  {
    name: 'Diamond Package',
    slug: 'diamond',
    tier: 'DIAMOND' as const,
    description: 'Year-Round Flagship Retailer Growth Package with Maximum Reach',
    price: 39999,
    renewalPrice: 39999,
    durationDays: 365,
    sortOrder: 4,
    defaultPriority: 10,
    gracePeriodDays: 7,
    expiryMode: 'READ_ONLY',
    features: [
      '12 Months Sponsored Ads FREE on Tolee',
      'QR Code Standee',
      'Customer Management Dashboard',
      'Customer WhatsApp Shoot',
      'Micro Website on Tolee',
      'PR Marketing on 50 News Sites',
      'WhatsApp Enquiry Integration',
      'Monthly Performance Report',
      'Scratch Code for Customer',
      'Tolee Shoot',
      'Tolee AI Manager',
      'Bio Wikimedia Profile Page on Google',
      'ChatGPT Business Listing',
      '15 Days YouTube Boost',
      '15 Days Meta Boost',
    ],
    entitlements: {
      microWebsite: true,
      qrStandee: true,
      customerDashboard: true,
      toleeShoot: true,
      whatsappShoot: true,
      whatsappEnquiry: true,
      scratchCard: true,
      aiManager: true,
      monthlyReport: true,
      bioWikimedia: true,
      chatgptListing: true,
      sponsoredAdsMonths: 12,
      prSitesCount: 50,
      youtubeBoostDays: 15,
      metaBoostDays: 15,
      monthlyToleeShootLimit: 10000,
      monthlyWhatsappLimit: 15000,
      monthlyScratchCardLimit: 10000,
      maxProducts: 1000,
      maxGalleryItems: 300,
      creativesLimit: 60,
    },
  },
];

let packagesSeededThisProcess = false;

/**
 * Idempotently seeds Silver, Gold, Platinum, Diamond packages ONLY when missing.
 * Super Admin price/feature modifications are never overwritten.
 */
export async function ensureDefaultExpoPackages(): Promise<void> {
  if (packagesSeededThisProcess) return;
  try {
    for (const pkg of DEFAULT_RETAILER_PACKAGES) {
      await prisma.expoPackage.upsert({
        where: { slug: pkg.slug },
        create: {
          name: pkg.name,
          slug: pkg.slug,
          tier: pkg.tier,
          description: pkg.description,
          price: pkg.price,
          renewalPrice: pkg.renewalPrice,
          durationDays: pkg.durationDays,
          features: pkg.features,
          entitlements: pkg.entitlements,
          gracePeriodDays: pkg.gracePeriodDays,
          expiryMode: pkg.expiryMode,
          sortOrder: pkg.sortOrder,
          defaultPriority: pkg.defaultPriority,
          isActive: true,
        },
        update: {},
      });
    }
    packagesSeededThisProcess = true;
  } catch (err) {
    console.warn('[expoEntitlements] ensureDefaultExpoPackages notice:', err);
  }
}

export type BooleanEntitlementKey =
  | 'microWebsite'
  | 'qrStandee'
  | 'customerDashboard'
  | 'toleeShoot'
  | 'whatsappShoot'
  | 'whatsappEnquiry'
  | 'scratchCard'
  | 'aiManager'
  | 'monthlyReport'
  | 'bioWikimedia'
  | 'chatgptListing';

export interface ResolvedRetailerEntitlements {
  hasAssignment: boolean;
  isActive: boolean;
  isTrial: boolean;
  isFrozen: boolean;
  trialEndsAt: Date | null;
  renewalSoon: boolean;
  isInGracePeriod: boolean;
  isExpired: boolean;
  isSuspended: boolean;
  isCancelled: boolean;
  daysRemaining: number | null;
  expiryMode: 'READ_ONLY' | 'HIDDEN';
  assignment: any | null;
  listing: any | null;
  entitlements: ExpoEntitlementsConfig;
  usage: {
    toleeShootsThisMonth: number;
    whatsappMessagesThisMonth: number;
    scratchCardsThisMonth: number;
    productsCount: number;
    galleryCount: number;
  };
  canEditMicrosite: boolean;
  canUseFeature: (key: BooleanEntitlementKey) => boolean;
}

const REMINDER_MILESTONES = [30, 15, 7, 3, 1];

export async function resolveRetailerEntitlements(params: {
  userId?: string | null;
  listingId?: string | null;
}): Promise<ResolvedRetailerEntitlements> {
  const { userId, listingId } = params;
  if (!userId && !listingId) {
    return {
      hasAssignment: false,
      isActive: false,
      isTrial: false,
      isFrozen: false,
      trialEndsAt: null,
      renewalSoon: false,
      isInGracePeriod: false,
      isExpired: false,
      isSuspended: false,
      isCancelled: false,
      daysRemaining: null,
      expiryMode: 'READ_ONLY',
      assignment: null,
      listing: null,
      entitlements: { ...EMPTY_ENTITLEMENTS },
      usage: {
        toleeShootsThisMonth: 0,
        whatsappMessagesThisMonth: 0,
        scratchCardsThisMonth: 0,
        productsCount: 0,
        galleryCount: 0,
      },
      canEditMicrosite: false,
      canUseFeature: () => false,
    };
  }

  const assignment = await prisma.expoPackageAssignment.findFirst({
    where: {
      ...(listingId ? { listingId } : { userId: userId! }),
      status: { not: 'PENDING_CLAIM' },
    },
    include: {
      package: true,
      listing: {
        include: {
          microsite: {
            include: {
              _count: { select: { products: true, gallery: true } },
            },
          },
          qrStandee: true,
        },
      },
      externalServices: true,
      payments: { orderBy: { receivedDate: 'desc' } },
    },
    orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
  });

  if (!assignment) {
    // Fallback: locate user's listing even before package assignment so historical data stays accessible
    const fallbackListing = listingId
      ? await prisma.expoListing.findUnique({
          where: { id: listingId },
          include: {
            microsite: { include: { _count: { select: { products: true, gallery: true } } } },
            qrStandee: true,
          },
        })
      : userId
        ? await prisma.expoListing.findFirst({
            where: { userId },
            include: {
              microsite: { include: { _count: { select: { products: true, gallery: true } } } },
              qrStandee: true,
            },
            orderBy: { createdAt: 'desc' },
          })
        : null;

    const now = new Date();
    const trialEndsAt = fallbackListing?.trialEndsAt ? new Date(fallbackListing.trialEndsAt) : null;
    const isDemoListing = Boolean(fallbackListing?.isDemo);
    const isLegacyPaid = Boolean(
      fallbackListing &&
        ['PAID', 'MANUAL_VERIFIED', 'COMPLETED'].includes(String(fallbackListing.paymentStatus || '')) &&
        (!fallbackListing.packageExpiryDate || new Date(fallbackListing.packageExpiryDate) > now)
    );
    const isActiveTrial = Boolean(!isDemoListing && trialEndsAt && trialEndsAt > now);
    const isTrialExpired = Boolean(!isDemoListing && !isLegacyPaid && trialEndsAt && trialEndsAt <= now);
    const isTrialExhausted = Boolean(!isDemoListing && !isLegacyPaid && fallbackListing?.paymentStatus === 'TRIAL_EXHAUSTED');
    const isFrozen = Boolean(isTrialExpired || isTrialExhausted);
    const isActive = Boolean(isDemoListing || isLegacyPaid || isActiveTrial);
    const fallbackEnts = isActive ? normalizeEntitlements({ microWebsite: true, qrStandee: true, customerDashboard: true, toleeShoot: true, whatsappShoot: true, whatsappEnquiry: true, scratchCard: true, aiManager: true, monthlyReport: true }) : { ...EMPTY_ENTITLEMENTS };

    return {
      hasAssignment: false,
      isActive,
      isTrial: isActiveTrial,
      isFrozen,
      trialEndsAt,
      renewalSoon: false,
      isInGracePeriod: false,
      isExpired: isFrozen,
      isSuspended: false,
      isCancelled: false,
      daysRemaining: trialEndsAt ? Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))) : null,
      expiryMode: 'READ_ONLY',
      assignment: null,
      listing: fallbackListing,
      entitlements: fallbackEnts,
      usage: {
        toleeShootsThisMonth: 0,
        whatsappMessagesThisMonth: 0,
        scratchCardsThisMonth: 0,
        productsCount: fallbackListing?.microsite?._count?.products || 0,
        galleryCount: fallbackListing?.microsite?._count?.gallery || 0,
      },
      canEditMicrosite: Boolean(fallbackListing && !isFrozen),
      canUseFeature: (key) => Boolean(isActive && fallbackEnts[key]),
    };
  }

  const now = new Date();
  const isTrialAssignment = assignment.assignedByEmail === 'FREE_TRIAL';
  const expiryDate = assignment.expiryDate ? new Date(assignment.expiryDate) : null;
  const graceDays = isTrialAssignment ? 0 : (assignment.package?.gracePeriodDays ?? 7);
  const graceUntil = isTrialAssignment
    ? expiryDate
    : assignment.graceUntil
      ? new Date(assignment.graceUntil)
      : expiryDate
        ? new Date(expiryDate.getTime() + graceDays * 24 * 60 * 60 * 1000)
        : null;

  const isSuspended = assignment.status === 'SUSPENDED';
  const isCancelled = assignment.status === 'CANCELLED';
  const pastExpiry = Boolean(expiryDate && now > expiryDate);
  const pastGrace = Boolean(graceUntil && now > graceUntil);
  const isInGracePeriod = !isTrialAssignment && !isSuspended && !isCancelled && pastExpiry && !pastGrace;
  const isExpired = assignment.status === 'EXPIRED' || (!isSuspended && !isCancelled && pastGrace);
  const isActive = assignment.status === 'ACTIVE' && !pastExpiry && !isSuspended && !isCancelled;
  const isDemoListing = Boolean(assignment.listing?.isDemo);
  const isTrial = Boolean(isTrialAssignment && isActive);
  const isFrozen = Boolean(!isDemoListing && (isSuspended || isCancelled || (isExpired && !isInGracePeriod)));

  const daysRemaining = expiryDate
    ? Math.ceil((expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    : null;
  const renewalSoon = Boolean(!isTrialAssignment && isActive && daysRemaining !== null && daysRemaining <= 3);

  // Persist EXPIRED transition + send threshold reminder once if crossing milestone
  if (isExpired && assignment.status === 'ACTIVE') {
    prisma.expoPackageAssignment
      .update({ where: { id: assignment.id }, data: { status: 'EXPIRED' } })
      .catch(() => {});
  }

  if (isActive && daysRemaining !== null && assignment.userId) {
    const dueMilestone = REMINDER_MILESTONES.find(
      (m) => daysRemaining <= m && !(assignment.reminderSentDays || []).includes(m)
    );
    if (dueMilestone !== undefined) {
      prisma.expoPackageAssignment
        .update({
          where: { id: assignment.id },
          data: { reminderSentDays: { push: dueMilestone } },
        })
        .then(() =>
          createSystemNotification({
            userId: assignment.userId!,
            type: 'expo_package_expiry',
            title: `Tolee Expo ${assignment.packageNameSnapshot} expiring soon`,
            body: `Your retailer package expires in ${Math.max(daysRemaining, 0)} day(s). Contact support or Super Admin to renew and keep your paid tools active.`,
            link: '/expo/dashboard?section=package-expiry',
          })
        )
        .catch(() => {});
    }
  }

  const entitlements = normalizeEntitlements(
    Object.keys((assignment.entitlementsSnapshot as object) || {}).length > 0
      ? assignment.entitlementsSnapshot
      : assignment.package?.entitlements
  );

  // Usage counters for current calendar month
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const effectiveOwnerId = assignment.userId || userId || '';
  const effectiveListingId = assignment.listingId || listingId || '';

  const [toleeShootsThisMonth, whatsappAgg, scratchCardsThisMonth] = await Promise.all([
    effectiveOwnerId
      ? prisma.toleeShoot.count({
          where: { senderId: effectiveOwnerId, createdAt: { gte: monthStart } },
        }).catch(() => 0)
      : Promise.resolve(0),
    effectiveOwnerId
      ? prisma.whatsAppShoot.aggregate({
          where: { userId: effectiveOwnerId, createdAt: { gte: monthStart } },
          _sum: { sentCount: true },
        }).catch(() => ({ _sum: { sentCount: 0 } }))
      : Promise.resolve({ _sum: { sentCount: 0 } }),
    effectiveListingId
      ? prisma.scratchCard.count({
          where: { listingId: effectiveListingId, issuedAt: { gte: monthStart } },
        }).catch(() => 0)
      : Promise.resolve(0),
  ]);

  const expiryMode = (assignment.package?.expiryMode === 'HIDDEN' ? 'HIDDEN' : 'READ_ONLY') as
    | 'READ_ONLY'
    | 'HIDDEN';

  const canUseFeature = (key: BooleanEntitlementKey): boolean => {
    if (isSuspended || isCancelled || isExpired) return false;
    // During grace period, allow read-only dashboard + microsite/enquiries, lock paid bulk creation
    if (isInGracePeriod && !['microWebsite', 'customerDashboard', 'monthlyReport'].includes(key)) {
      return false;
    }
    return Boolean(entitlements[key]);
  };

  return {
    hasAssignment: true,
    isActive,
    isTrial,
    isFrozen,
    trialEndsAt: isTrialAssignment ? expiryDate : null,
    renewalSoon,
    isInGracePeriod,
    isExpired,
    isSuspended,
    isCancelled,
    daysRemaining,
    expiryMode,
    assignment,
    listing: assignment.listing || null,
    entitlements,
    usage: {
      toleeShootsThisMonth,
      whatsappMessagesThisMonth: whatsappAgg?._sum?.sentCount || 0,
      scratchCardsThisMonth,
      productsCount: assignment.listing?.microsite?._count?.products || 0,
      galleryCount: assignment.listing?.microsite?._count?.gallery || 0,
    },
    canEditMicrosite: !isSuspended && !isCancelled && !isExpired && Boolean(entitlements.microWebsite),
    canUseFeature,
  };
}

function getSecretKeyBuffer(): Buffer {
  const secret =
    process.env.SUPER_ADMIN_JWT_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    'tolee-expo-dev-encryption-key-2026';
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptSecret(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecretKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string | null | undefined): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSecretKeyBuffer(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}
