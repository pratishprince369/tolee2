import { prisma } from '@/lib/prisma';
import { createSystemNotification } from '@/lib/notification-service';

export interface ToleeChatSummary {
  chatId: string;
  peerName: string;
  peerUsername: string | null;
  lastMessage: string;
  lastMessageDate: string;
  lastMessageAtISO: string;
  lastSenderName: string;
  unreadCount: number;
}

export interface ToleeChatInboxResult {
  success: boolean;
  totalChats: number;
  totalUnreadChats: number;
  totalUnreadMessages: number;
  chats: ToleeChatSummary[];
  error?: string;
}

function formatShortDate(d: Date): string {
  try {
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Reads the user's real Personal Tolee Chats from PostgreSQL (same source as https://www.tolee.in/chat).
 * Strictly isolated per userId. Never touches WhatsApp or Evolution API.
 */
export async function getToleeChatInbox(
  userId: string,
  options?: { limit?: number }
): Promise<ToleeChatInboxResult> {
  try {
    const limit = Math.min(Math.max(1, options?.limit ?? 15), 50);

    const dms = await prisma.chat.findMany({
      where: {
        isGroupChat: false,
        participants: { some: { userId } },
      },
      include: {
        participants: true,
        messages: {
          where: { isDeletedForEveryone: false },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: {
            sender: { select: { id: true, name: true, username: true } },
          },
        },
      },
    });

    const peerIds = Array.from(
      new Set(
        dms
          .map((dm) => dm.participants.find((p) => p.userId !== userId)?.userId)
          .filter((id): id is string => Boolean(id))
      )
    );
    const peerUsers = peerIds.length
      ? await prisma.user.findMany({
          where: { id: { in: peerIds } },
          select: { id: true, name: true, username: true },
        })
      : [];
    const peerMap = new Map(peerUsers.map((u) => [u.id, u]));

    const chatIds = dms.map((d) => d.id);
    const unreadGroups = chatIds.length
      ? await prisma.message.groupBy({
          by: ['chatId'],
          where: {
            chatId: { in: chatIds },
            senderId: { not: userId },
            isRead: false,
            isDeletedForEveryone: false,
          },
          _count: { _all: true },
        })
      : [];

    const unreadMap = new Map<string, number>();
    for (const g of unreadGroups) {
      unreadMap.set(g.chatId, g._count._all);
    }

    const mapped: Array<ToleeChatSummary & { sortTs: number }> = [];
    for (const dm of dms) {
      const peerId = dm.participants.find((p) => p.userId !== userId)?.userId;
      const peer = peerId ? peerMap.get(peerId) : undefined;
      const peerName = peer?.name || peer?.username || 'Tolee User';
      const lastMsg = dm.messages[0];
      const msgDate = lastMsg?.createdAt ? new Date(lastMsg.createdAt) : new Date(dm.updatedAt || dm.createdAt);
      const preview = lastMsg?.content
        ? String(lastMsg.content).replace(/\s+/g, ' ').trim()
        : lastMsg?.mediaUrl
          ? '[Media attachment]'
          : 'No messages yet';

      mapped.push({
        chatId: dm.id,
        peerName,
        peerUsername: peer?.username || null,
        lastMessage: preview.slice(0, 120),
        lastMessageDate: formatShortDate(msgDate),
        lastMessageAtISO: msgDate.toISOString(),
        lastSenderName: lastMsg?.sender?.name || lastMsg?.sender?.username || peerName,
        unreadCount: unreadMap.get(dm.id) || 0,
        sortTs: msgDate.getTime(),
      });
    }

    mapped.sort((a, b) => b.sortTs - a.sortTs);

    const totalUnreadChats = mapped.filter((c) => c.unreadCount > 0).length;
    const totalUnreadMessages = mapped.reduce((acc, c) => acc + c.unreadCount, 0);

    return {
      success: true,
      totalChats: mapped.length,
      totalUnreadChats,
      totalUnreadMessages,
      chats: mapped.slice(0, limit).map(({ sortTs: _ignore, ...rest }) => rest),
    };
  } catch (err: any) {
    console.error('[TOLEE_CHAT_INBOX_ERROR]', err?.message || err);
    return {
      success: false,
      totalChats: 0,
      totalUnreadChats: 0,
      totalUnreadMessages: 0,
      chats: [],
      error: err?.message || 'Database error',
    };
  }
}

export interface ToleeChatSendReceipt {
  success: boolean;
  messageId?: string;
  chatId?: string;
  peerId?: string;
  peerName?: string;
  sentAtISO?: string;
  sentAtLabel?: string;
  link?: string;
  error?: string;
}

/**
 * Resolves a peer user by name/username (preferring existing DM peers first).
 */
export async function resolveToleeChatPeer(
  userId: string,
  recipientQuery: string
): Promise<{ peerId: string; peerName: string; chatId?: string } | null> {
  const q = String(recipientQuery || '').trim();
  if (!q) return null;

  // 1. Check existing DM peers first
  const dms = await prisma.chat.findMany({
    where: { isGroupChat: false, participants: { some: { userId } } },
    include: { participants: true },
  });
  const dmPeerIds = Array.from(
    new Set(
      dms
        .map((dm) => dm.participants.find((p) => p.userId !== userId)?.userId)
        .filter((id): id is string => Boolean(id))
    )
  );
  if (dmPeerIds.length > 0) {
    const matchedDmUser = await prisma.user.findFirst({
      where: {
        id: { in: dmPeerIds },
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { username: { contains: q, mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, username: true },
    });
    if (matchedDmUser) {
      const dm = dms.find((d) => d.participants.some((p) => p.userId === matchedDmUser.id));
      return {
        peerId: matchedDmUser.id,
        peerName: matchedDmUser.name || matchedDmUser.username || q,
        chatId: dm?.id,
      };
    }
  }

  // 2. Fallback to global user search
  const userMatch = await prisma.user.findFirst({
    where: {
      id: { not: userId },
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { username: { contains: q, mode: 'insensitive' } },
      ],
    },
    select: { id: true, name: true, username: true },
  });
  if (!userMatch) return null;

  return {
    peerId: userMatch.id,
    peerName: userMatch.name || userMatch.username || q,
  };
}

/**
 * Sends a REAL Tolee Chat DM message and returns a DB-backed delivery receipt.
 */
export async function sendToleeChatMessage(params: {
  userId: string;
  recipientQuery: string;
  messageText: string;
}): Promise<ToleeChatSendReceipt> {
  try {
    const text = String(params.messageText || '').trim();
    if (!text) {
      return { success: false, error: 'Message text empty hai.' };
    }

    const peer = await resolveToleeChatPeer(params.userId, params.recipientQuery);
    if (!peer) {
      return { success: false, error: `"${params.recipientQuery}" naam ka user Tolee Chat par nahi mila.` };
    }

    let chatId = peer.chatId;
    if (!chatId) {
      const existing = await prisma.chat.findFirst({
        where: {
          isGroupChat: false,
          AND: [
            { participants: { some: { userId: params.userId } } },
            { participants: { some: { userId: peer.peerId } } },
          ],
        },
        select: { id: true },
      });
      if (existing) {
        chatId = existing.id;
      } else {
        const created = await prisma.chat.create({
          data: {
            isGroupChat: false,
            status: 'accepted',
            participants: {
              create: [{ userId: params.userId }, { userId: peer.peerId }],
            },
          },
          select: { id: true },
        });
        chatId = created.id;
      }
    }

    const msg = await prisma.message.create({
      data: {
        chatId,
        senderId: params.userId,
        content: text,
        isRead: false,
      },
      select: { id: true, createdAt: true },
    });

    // Notify recipient (in-app notification + FCM push), matching chat.ts
    try {
      const sender = await prisma.user.findUnique({
        where: { id: params.userId },
        select: { name: true, username: true },
      });
      const senderName = sender?.name || sender?.username || 'Someone';
      const previewText = `"${text.substring(0, 30)}${text.length > 30 ? '...' : ''}"`;
      await createSystemNotification({
        userId: peer.peerId,
        type: 'chat',
        message: `${senderName} sent you a message: ${previewText}`,
        link: `/chat?chatId=${chatId}&msgId=${msg.id}`,
        data: {
          type: 'chat',
          target_type: 'message',
          target_id: msg.id,
          chat_id: chatId,
          message_id: msg.id,
        },
      });
    } catch (notifErr: any) {
      console.warn('[TOLEE_CHAT_NOTIFY_WARN]', notifErr?.message || notifErr);
    }

    console.info('[TOLEE_CHAT_SEND_RECEIPT]', {
      userId: params.userId,
      chatId,
      messageId: msg.id,
      at: msg.createdAt.toISOString(),
    });

    return {
      success: true,
      messageId: msg.id,
      chatId,
      peerId: peer.peerId,
      peerName: peer.peerName,
      sentAtISO: msg.createdAt.toISOString(),
      sentAtLabel: msg.createdAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      link: `/chat?chatId=${chatId}`,
    };
  } catch (err: any) {
    console.error('[TOLEE_CHAT_SEND_ERROR]', err?.message || err);
    return { success: false, error: err?.message || 'Database write failed' };
  }
}
