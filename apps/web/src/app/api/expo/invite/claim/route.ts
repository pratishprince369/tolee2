import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hashInviteToken } from '@/lib/expoEntitlements';
import { claimPendingExpoInvitesForUser } from '@/lib/expoAssignmentService';

export const dynamic = 'force-dynamic';

// GET /api/expo/invite/claim?token=...
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const token = (searchParams.get('token') || '').trim();
    if (!token) {
      return NextResponse.json({ success: false, error: 'Missing invite token.' }, { status: 400 });
    }

    const invite = await prisma.expoPendingInvite.findUnique({
      where: { tokenHash: hashInviteToken(token) },
      include: {
        assignment: {
          select: {
            id: true,
            businessName: true,
            businessCategory: true,
            packageNameSnapshot: true,
            packageTierSnapshot: true,
            status: true,
          },
        },
      },
    });

    if (!invite) {
      return NextResponse.json({ success: false, error: 'Invitation not found or invalid.' }, { status: 404 });
    }

    const isExpired = new Date() > new Date(invite.expiresAt);
    return NextResponse.json({
      success: true,
      invite: {
        email: invite.email,
        expiresAt: invite.expiresAt,
        isExpired,
        alreadyClaimed: Boolean(invite.claimedAt),
        businessName: invite.assignment.businessName,
        businessCategory: invite.assignment.businessCategory,
        packageName: invite.assignment.packageNameSnapshot,
        packageTier: invite.assignment.packageTierSnapshot,
        assignmentStatus: invite.assignment.status,
      },
    });
  } catch (err: any) {
    console.error('[GET /api/expo/invite/claim]:', err);
    return NextResponse.json({ success: false, error: 'Failed to inspect invite' }, { status: 500 });
  }
}

// POST /api/expo/invite/claim
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Please sign in first to claim your package.' }, { status: 401 });
    }

    const body = await req.json();
    const token = String(body.token || '').trim();
    if (!token) {
      return NextResponse.json({ success: false, error: 'Invite token is required.' }, { status: 400 });
    }

    const invite = await prisma.expoPendingInvite.findUnique({
      where: { tokenHash: hashInviteToken(token) },
    });
    if (!invite) {
      return NextResponse.json({ success: false, error: 'Invalid invitation token.' }, { status: 404 });
    }
    if (invite.claimedAt) {
      return NextResponse.json({ success: true, message: 'Package already claimed.' });
    }
    if (new Date() > new Date(invite.expiresAt)) {
      return NextResponse.json({ success: false, error: 'This invitation has expired. Contact Super Admin for renewal.' }, { status: 410 });
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, email_verified: true, emailVerified: true },
    });
    if (!dbUser || dbUser.email.toLowerCase() !== invite.email.toLowerCase()) {
      return NextResponse.json(
        {
          success: false,
          error: `This package is reserved for ${invite.email}. Please log in with that verified email account.`,
        },
        { status: 403 }
      );
    }

    if (!dbUser.email_verified && !dbUser.emailVerified) {
      return NextResponse.json(
        { success: false, error: 'Please verify your email address before activating your retailer package.' },
        { status: 403 }
      );
    }

    const claimed = await claimPendingExpoInvitesForUser(dbUser.id, dbUser.email);
    return NextResponse.json({ success: true, claimedCount: claimed.length });
  } catch (err: any) {
    console.error('[POST /api/expo/invite/claim]:', err);
    return NextResponse.json({ success: false, error: err.message || 'Claim failed' }, { status: 500 });
  }
}
