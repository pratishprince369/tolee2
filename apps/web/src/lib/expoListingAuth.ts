import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';

export async function verifyExpoListingAccess(listingId: string): Promise<{
  allowed: boolean;
  isSuperAdmin: boolean;
  userId: string | null;
  listing: { id: string; userId: string } | null;
}> {
  const cookieStore = cookies();
  const saToken = cookieStore.get(SUPER_ADMIN_COOKIE)?.value;
  const saAdmin = saToken ? verifySuperAdminToken(saToken) : null;

  const listing = await prisma.expoListing.findUnique({
    where: { id: listingId },
    select: { id: true, userId: true },
  });

  if (!listing) {
    return { allowed: false, isSuperAdmin: Boolean(saAdmin), userId: null, listing: null };
  }

  if (saAdmin) {
    return { allowed: true, isSuperAdmin: true, userId: null, listing };
  }

  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id || null;
  if (!userId) {
    return { allowed: false, isSuperAdmin: false, userId: null, listing };
  }

  return {
    allowed: listing.userId === userId,
    isSuperAdmin: false,
    userId,
    listing,
  };
}
