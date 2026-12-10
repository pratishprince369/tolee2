import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { isAiApprovalCardsEnabled } from '@/lib/expoFlags';
import { executeRetailerAiTool } from '@/lib/retailerAiTools';
import {
  denyApprovalCard,
  editApprovalCard,
  listApprovalCardAudit,
  lockAndExecuteApprovalCard,
} from '@/lib/aiApprovalCards';

export const dynamic = 'force-dynamic';

async function resolveActor(listingId: string | null) {
  if (listingId) {
    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) return null;
    const effectiveUserId = access.userId || (access.isSuperAdmin ? access.listing.userId : null);
    if (!effectiveUserId) return null;
    return { userId: effectiveUserId, listingId };
  }
  const session = await getServerSession(authOptions);
  const userId = (session?.user as any)?.id || null;
  if (!userId) return null;
  return { userId, listingId: null };
}

export async function GET(req: NextRequest) {
  try {
    const listingId = req.nextUrl.searchParams.get('listingId')?.trim() || null;
    const actor = await resolveActor(listingId);
    if (!actor) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const enabled = isAiApprovalCardsEnabled(actor.listingId);
    const cards = enabled
      ? await listApprovalCardAudit({ userId: actor.userId, listingId: actor.listingId, limit: 30 })
      : [];
    return NextResponse.json({ success: true, enabled, cards });
  } catch (err: any) {
    console.error('[GET /api/ai/approval-cards]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to load approval history' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const listingId = typeof body?.listingId === 'string' ? body.listingId.trim() || null : null;
    const cardId = typeof body?.cardId === 'string' ? body.cardId.trim() : '';
    const action = String(body?.action || '').toUpperCase();

    if (!cardId || !['ALLOW', 'DENY', 'EDIT'].includes(action)) {
      return NextResponse.json({ success: false, error: 'cardId and valid action are required' }, { status: 400 });
    }

    const actor = await resolveActor(listingId);
    if (!actor) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!isAiApprovalCardsEnabled(actor.listingId)) {
      return NextResponse.json({ success: false, error: 'Approval cards not enabled' }, { status: 403 });
    }

    if (action === 'DENY') {
      const denied = await denyApprovalCard({
        cardId,
        userId: actor.userId,
        listingId: actor.listingId,
        reason: typeof body?.reason === 'string' ? body.reason : undefined,
      });
      if (!denied.ok) {
        return NextResponse.json({ success: false, error: denied.error }, { status: denied.status });
      }
      if (actor.listingId) {
        await prisma.retailerAiMessage.create({
          data: {
            listing: { connect: { id: actor.listingId } },
            userId: actor.userId,
            role: 'assistant',
            content: `Action denied (${denied.denyReason}). No changes were made.`,
          },
        }).catch(() => {});
      }
      return NextResponse.json({ success: true, status: 'DENIED', denyReason: denied.denyReason });
    }

    if (action === 'EDIT') {
      const edited = await editApprovalCard({
        cardId,
        userId: actor.userId,
        listingId: actor.listingId,
        editedText: typeof body?.editedText === 'string' ? body.editedText : undefined,
        editedAmount: body?.editedAmount !== undefined ? Number(body.editedAmount) : undefined,
      });
      if (!edited.ok) {
        return NextResponse.json({ success: false, error: edited.error }, { status: edited.status });
      }
      return NextResponse.json({ success: true, card: edited.card });
    }

    // ALLOW: atomic one-time server-side execution
    const exec = await lockAndExecuteApprovalCard({
      cardId,
      userId: actor.userId,
      listingId: actor.listingId,
      executor: async (card) => {
        if (!card.listingId) {
          return { success: true, note: 'Draft approved' };
        }
        const args = (card.payload as any)?.args || {};
        return executeRetailerAiTool(card.listingId, card.toolName, args);
      },
    });

    if (!exec.ok) {
      return NextResponse.json({ success: false, error: exec.error }, { status: exec.status });
    }

    let receiptMessage: any = null;
    if (actor.listingId) {
      await prisma.retailerAiMessage.updateMany({
        where: { listingId: actor.listingId, pendingAction: { path: ['approvalCardId'], equals: cardId } },
        data: { actionConfirmed: true, pendingAction: null as any },
      }).catch(() => {});

      const summaryLine = exec.result?.success
        ? `Approved & Executed ✓ (${exec.card.toolName})`
        : `Approved, but execution failed: ${exec.result?.error || 'Unknown error'}`;

      receiptMessage = await prisma.retailerAiMessage.create({
        data: {
          listing: { connect: { id: actor.listingId } },
          userId: actor.userId,
          role: 'assistant',
          content: summaryLine,
          toolCalls: [{ name: exec.card.toolName, args: (exec.card.payload as any)?.args || {}, receipt: exec.result }],
        },
      }).catch(() => null);
    }

    return NextResponse.json({
      success: true,
      card: exec.card,
      receipt: exec.result,
      mutated: Boolean(exec.result?.success),
      section: exec.result?.section,
      message: receiptMessage,
    });
  } catch (err: any) {
    console.error('[PATCH /api/ai/approval-cards]:', err?.message || err);
    return NextResponse.json({ success: false, error: 'Failed to process approval card' }, { status: 500 });
  }
}
