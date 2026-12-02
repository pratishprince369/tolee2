import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import { EXPO_DEMO_COOKIE, verifyExpoDemoSessionToken } from '@/lib/expoDemoService';

export interface ExpoRetailerActor {
  userId: string | null;
  isDemoActor: boolean;
  demoListingId: string | null;
  demoSessionId: string | null;
  demoDisabled: boolean;
}

/**
 * Resolves the active Expo Retailer Dashboard actor from either NextAuth session
 * or an authorized signed controlled demo session cookie (`expo_demo_session`).
 * Demo actors are strictly sandboxed to `listing.isDemo === true`.
 */
export async function getExpoRetailerActor(options?: {
  preferDemo?: boolean;
  requestedListingId?: string | null;
}): Promise<ExpoRetailerActor> {
  const cookieStore = cookies();
  const demoTokenRaw = cookieStore.get(EXPO_DEMO_COOKIE)?.value;
  const demoToken = verifyExpoDemoSessionToken(demoTokenRaw);

  const session = await getServerSession(authOptions).catch(() => null);
  const sessionUserId = (session?.user as any)?.id || null;

  let sessionUserIsDemo = false;
  if (sessionUserId) {
    const dbUser = await prisma.user.findUnique({
      where: { id: sessionUserId },
      select: { isDemoAccount: true },
    }).catch(() => null);
    sessionUserIsDemo = Boolean(dbUser?.isDemoAccount);
  }

  const wantsDemo =
    sessionUserIsDemo ||
    (Boolean(demoToken) &&
      (Boolean(options?.preferDemo) ||
        !sessionUserId ||
        Boolean(options?.requestedListingId && options.requestedListingId === demoToken?.demoListingId)));

  if (wantsDemo) {
    const cfg = await prisma.expoDemoConfig.findUnique({
      where: { id: 'default' },
      select: { isEnabled: true, demoUserId: true, demoListingId: true },
    }).catch(() => null);

    if (cfg && !cfg.isEnabled) {
      return {
        userId: null,
        isDemoActor: true,
        demoListingId: cfg.demoListingId || null,
        demoSessionId: demoToken?.demoSessionId || null,
        demoDisabled: true,
      };
    }

    const demoUserId = sessionUserIsDemo ? sessionUserId : demoToken?.demoUserId || cfg?.demoUserId || null;
    return {
      userId: demoUserId,
      isDemoActor: true,
      demoListingId: demoToken?.demoListingId || cfg?.demoListingId || null,
      demoSessionId: demoToken?.demoSessionId || null,
      demoDisabled: false,
    };
  }

  return {
    userId: sessionUserId,
    isDemoActor: false,
    demoListingId: null,
    demoSessionId: null,
    demoDisabled: false,
  };
}

export async function verifyExpoListingAccess(listingId: string): Promise<{
  allowed: boolean;
  isSuperAdmin: boolean;
  isDemoActor: boolean;
  userId: string | null;
  listing: { id: string; userId: string; isDemo: boolean } | null;
}> {
  const cookieStore = cookies();
  const saToken = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  const saAdmin = saToken ? verifySuperAdminToken(saToken) : null;

  const listing = await prisma.expoListing.findUnique({
    where: { id: listingId },
    select: { id: true, userId: true, isDemo: true },
  });

  if (!listing) {
    return { allowed: false, isSuperAdmin: Boolean(saAdmin), isDemoActor: false, userId: null, listing: null };
  }

  if (saAdmin) {
    return { allowed: true, isSuperAdmin: true, isDemoActor: Boolean(listing.isDemo), userId: null, listing };
  }

  const actor = await getExpoRetailerActor({ requestedListingId: listingId });
  if (!actor.userId || actor.demoDisabled) {
    return { allowed: false, isSuperAdmin: false, isDemoActor: actor.isDemoActor, userId: null, listing };
  }

  // Strict tenant + demo sandbox separation
  if (actor.isDemoActor) {
    return {
      allowed: Boolean(listing.isDemo && listing.userId === actor.userId),
      isSuperAdmin: false,
      isDemoActor: true,
      userId: actor.userId,
      listing,
    };
  }

  return {
    allowed: Boolean(!listing.isDemo && listing.userId === actor.userId),
    isSuperAdmin: false,
    isDemoActor: false,
    userId: actor.userId,
    listing,
  };
}
