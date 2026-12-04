import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getToleeChatInbox } from '@/lib/toleeChatInboxService';
import { getUserUnreadSummary } from '@/lib/whatsappInboxService';

export const dynamic = 'force-dynamic';

function isISTQuietHours(now = new Date()): boolean {
  const istHour = Number(
    new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }).format(now)
  );
  return istHour >= 23 || istHour < 7;
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const [toleeInbox, waUnread, notifications] = await Promise.all([
      getToleeChatInbox(userId, { limit: 6 }).catch(() => null),
      getUserUnreadSummary(userId, false).catch(() => null),
      prisma.notification
        .findMany({
          where: { userId, isRead: false },
          orderBy: { createdAt: 'desc' },
          take: 6,
          select: { id: true, type: true, title: true, message: true, link: true, createdAt: true },
        })
        .catch(() => []),
    ]);

    const items: Array<{ id: string; kind: string; text: string; link: string }> = [];

    if (toleeInbox?.success) {
      for (const c of toleeInbox.chats.filter((x) => x.unreadCount > 0).slice(0, 3)) {
        items.push({
          id: `tolee_${c.chatId}_${c.lastMessageAtISO}`,
          kind: 'tolee_chat',
          text: `**${c.peerName}** (Tolee Chat, ${c.unreadCount} unread): "${c.lastMessage}"`,
          link: `/chat?chatId=${c.chatId}`,
        });
      }
    }

    if (waUnread && waUnread.totalUnread > 0) {
      for (const c of waUnread.chats.slice(0, 3)) {
        items.push({
          id: `wa_${c.chatId}_${c.unreadCount}`,
          kind: 'whatsapp',
          text: `**${c.name}** (WhatsApp, ${c.unreadCount} unread): "${c.preview}"`,
          link: '/whatsapp-dashboard',
        });
      }
    }

    for (const n of notifications) {
      items.push({
        id: `notif_${n.id}`,
        kind: n.type || 'notification',
        text: `${n.title ? `**${n.title}**: ` : ''}${n.message}`,
        link: n.link || '/notifications',
      });
    }

    return NextResponse.json(
      {
        success: true,
        isQuietHours: isISTQuietHours(),
        count: items.length,
        items,
      },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err: any) {
    console.error('[GET /api/ai-manager/briefing]:', err?.message || err);
    return NextResponse.json({ success: false, items: [], error: 'Briefing unavailable' }, { status: 500 });
  }
}
