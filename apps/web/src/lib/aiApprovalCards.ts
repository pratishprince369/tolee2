import { prisma } from '@/lib/prisma';

export const APPROVAL_CARD_TTL_MS = 30 * 60 * 1000; // 30 minutes

export async function createApprovalCard(params: {
  scope?: 'RETAIL' | 'TOLEE';
  listingId?: string | null;
  userId: string;
  toolName: string;
  summary: string;
  payload: Record<string, any>;
}) {
  const expiresAt = new Date(Date.now() + APPROVAL_CARD_TTL_MS);
  return prisma.aiApprovalCard.create({
    data: {
      scope: params.scope || 'RETAIL',
      listingId: params.listingId || null,
      userId: params.userId,
      toolName: params.toolName,
      summary: params.summary,
      payload: params.payload as any,
      status: 'PENDING',
      expiresAt,
    },
  });
}

export async function lockAndExecuteApprovalCard<T extends Record<string, any>>(params: {
  cardId: string;
  userId: string;
  listingId?: string | null;
  executor: (card: { id: string; toolName: string; listingId: string | null; payload: any }) => Promise<T>;
}): Promise<
  | { ok: true; card: any; result: T }
  | { ok: false; status: number; error: string }
> {
  const now = new Date();
  const card = await prisma.aiApprovalCard.findFirst({
    where: {
      id: params.cardId,
      userId: params.userId,
      ...(params.listingId ? { listingId: params.listingId } : {}),
    },
  });

  if (!card) {
    return { ok: false, status: 404, error: 'Approval card not found.' };
  }

  if (card.status === 'PENDING' && card.expiresAt <= now) {
    await prisma.aiApprovalCard.updateMany({
      where: { id: card.id, status: 'PENDING' },
      data: { status: 'EXPIRED' },
    });
    return {
      ok: false,
      status: 410,
      error: 'Approval card expired (30 min limit). Please ask AI again.',
    };
  }

  // Atomic one-time lock: prevents double-tap & replay
  const locked = await prisma.aiApprovalCard.updateMany({
    where: {
      id: card.id,
      userId: params.userId,
      ...(params.listingId ? { listingId: params.listingId } : {}),
      status: 'PENDING',
      expiresAt: { gt: now },
    },
    data: {
      status: 'APPROVED',
      approvedAt: now,
    },
  });

  if (locked.count === 0) {
    return {
      ok: false,
      status: 409,
      error: 'This approval card has already been processed or expired.',
    };
  }

  try {
    const result = await params.executor({
      id: card.id,
      toolName: card.toolName,
      listingId: card.listingId,
      payload: card.payload,
    });
    const finalStatus = result?.success === false ? 'FAILED' : 'EXECUTED';
    const updated = await prisma.aiApprovalCard.update({
      where: { id: card.id },
      data: {
        status: finalStatus,
        executedAt: new Date(),
        receipt: result as any,
      },
    });
    return { ok: true, card: updated, result };
  } catch (err: any) {
    await prisma.aiApprovalCard.update({
      where: { id: card.id },
      data: {
        status: 'FAILED',
        executedAt: new Date(),
        receipt: { success: false, error: err?.message || 'Execution failed' } as any,
      },
    });
    return { ok: false, status: 500, error: 'Action execution failed.' };
  }
}

export async function denyApprovalCard(params: {
  cardId: string;
  userId: string;
  listingId?: string | null;
  reason?: string;
}) {
  const now = new Date();
  const reason = String(params.reason || '').trim().slice(0, 500) || 'Denied by owner';
  const res = await prisma.aiApprovalCard.updateMany({
    where: {
      id: params.cardId,
      userId: params.userId,
      ...(params.listingId ? { listingId: params.listingId } : {}),
      status: 'PENDING',
    },
    data: {
      status: 'DENIED',
      denyReason: reason,
      deniedAt: now,
    },
  });
  if (res.count === 0) {
    return { ok: false as const, status: 409, error: 'Approval card already processed or not found.' };
  }
  return { ok: true as const, denyReason: reason };
}

export async function editApprovalCard(params: {
  cardId: string;
  userId: string;
  listingId?: string | null;
  editedText?: string;
  editedAmount?: number;
}) {
  const now = new Date();
  const card = await prisma.aiApprovalCard.findFirst({
    where: {
      id: params.cardId,
      userId: params.userId,
      ...(params.listingId ? { listingId: params.listingId } : {}),
      status: 'PENDING',
      expiresAt: { gt: now },
    },
  });
  if (!card) {
    return { ok: false as const, status: 409, error: 'Pending approval card not found or expired.' };
  }

  const payload = ((card.payload as Record<string, any>) || {});
  const args = { ...(payload.args || {}) };
  if (typeof params.editedText === 'string' && params.editedText.trim()) {
    const txt = params.editedText.trim().slice(0, 2000);
    if ('message' in args) args.message = txt;
    else if ('offerLabel' in args) args.offerLabel = txt;
    else if ('name' in args) args.name = txt;
    else args.message = txt;
  }
  if (typeof params.editedAmount === 'number' && Number.isFinite(params.editedAmount) && params.editedAmount >= 0) {
    if ('newPrice' in args) args.newPrice = params.editedAmount;
    else if ('price' in args) args.price = params.editedAmount;
    else if ('expoPrice' in args) args.expoPrice = params.editedAmount;
  }

  const nextSummary =
    typeof params.editedText === 'string' && params.editedText.trim()
      ? `${card.toolName}: "${params.editedText.trim().slice(0, 200)}"${
          typeof params.editedAmount === 'number' ? ` (₹${params.editedAmount})` : ''
        }`
      : card.summary;

  const nextExpiresAt = new Date(Date.now() + APPROVAL_CARD_TTL_MS);
  const updated = await prisma.aiApprovalCard.update({
    where: { id: card.id },
    data: {
      payload: { ...payload, args } as any,
      summary: nextSummary,
      expiresAt: nextExpiresAt,
    },
  });

  return { ok: true as const, card: updated };
}

export async function listApprovalCardAudit(params: {
  userId: string;
  listingId?: string | null;
  limit?: number;
}) {
  const now = new Date();
  await prisma.aiApprovalCard.updateMany({
    where: {
      userId: params.userId,
      ...(params.listingId ? { listingId: params.listingId } : {}),
      status: 'PENDING',
      expiresAt: { lte: now },
    },
    data: { status: 'EXPIRED' },
  });

  return prisma.aiApprovalCard.findMany({
    where: {
      userId: params.userId,
      ...(params.listingId ? { listingId: params.listingId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(50, Math.max(1, params.limit || 25)),
  });
}
