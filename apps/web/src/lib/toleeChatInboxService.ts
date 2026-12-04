import { prisma } from '@/lib/prisma';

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
