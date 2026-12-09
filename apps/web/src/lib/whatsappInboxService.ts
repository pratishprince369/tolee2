import { prisma } from '@/lib/prisma';
import {
  EvolutionEngine,
  formatWhatsAppJidToPhone,
  isExternalEvolutionConfigured,
  normalizeEvolutionMessage,
} from '@/lib/evolutionApiService';
import { getWhatsAppStatus, resolveOwnerInstance, sendWhatsAppMessage } from '@/lib/whatsappConnection';

function getUserInstanceName(userId: string) {
  return `tolee_user_${userId}`;
}

function getWebhookUrl(): string | null {
  const base =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '');
  const clean = String(base || '').trim().replace(/\/+$/, '');
  return clean ? `${clean}/api/whatsapp/webhook` : null;
}

export function normalizeWhatsAppDigits(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return null;
}

/**
 * Sync chats (and optionally recent messages for top chats) from the user's connected Evolution session.
 */
export async function syncWhatsAppInboxForUser(
  userId: string,
  options?: { syncMessagesForTopChats?: number; fullSync?: boolean }
): Promise<{
  connected: boolean;
  phoneNumber: string | null;
  syncedChats: number;
  syncedMessages: number;
  partialHistoryNote: string;
}> {
  const instanceName = getUserInstanceName(userId);
  const instanceToken = `tolee_token_${instanceName}`;

  if (!isExternalEvolutionConfigured()) {
    return {
      connected: false,
      phoneNumber: null,
      syncedChats: 0,
      syncedMessages: 0,
      partialHistoryNote: 'WhatsApp server URL configured nahi hai.',
    };
  }

  const live = await getWhatsAppStatus({ kind: 'user', userId }, { syncDb: true }).catch(() => null);
  if (!live || !live.connected || !live.phoneNumber) {
    return {
      connected: false,
      phoneNumber: null,
      syncedChats: 0,
      syncedMessages: 0,
      partialHistoryNote: 'WhatsApp connected nahi hai.',
    };
  }

  const webhookUrl = getWebhookUrl();
  if (webhookUrl) {
    EvolutionEngine.setWebhook(instanceName, webhookUrl).catch(() => {});
  }

  const remoteChats = await EvolutionEngine.fetchChats(instanceName).catch(() => []);
  let syncedChats = 0;
  let syncedMessages = 0;

  const upsertedChats: Array<{ id: string; remoteJid: string }> = [];
  for (const c of remoteChats) {
    try {
      const saved = await prisma.whatsAppChat.upsert({
        where: { userId_remoteJid: { userId, remoteJid: c.remoteJid } },
        create: {
          userId,
          remoteJid: c.remoteJid,
          phoneNumber: c.phoneNumber,
          name: c.name,
          isGroup: c.isGroup,
          unreadCount: c.unreadCount,
          lastMessageText: c.lastMessageText,
          lastMessageAt: c.lastMessageAt,
          lastMessageFromMe: c.lastMessageFromMe,
        },
        update: {
          ...(c.name ? { name: c.name } : {}),
          ...(c.phoneNumber ? { phoneNumber: c.phoneNumber } : {}),
          unreadCount: c.unreadCount,
          ...(c.lastMessageText ? { lastMessageText: c.lastMessageText } : {}),
          ...(c.lastMessageAt ? { lastMessageAt: c.lastMessageAt } : {}),
          lastMessageFromMe: c.lastMessageFromMe,
        },
        select: { id: true, remoteJid: true },
      });
      syncedChats++;
      upsertedChats.push(saved);
    } catch {}
  }

  const topN = options?.fullSync
    ? Math.min(50, upsertedChats.length)
    : Math.min(options?.syncMessagesForTopChats ?? 10, upsertedChats.length);
  const perChatLimit = options?.fullSync ? 50 : 30;
  for (let i = 0; i < topN; i++) {
    const ch = upsertedChats[i];
    const msgs = await EvolutionEngine.fetchChatMessages(instanceName, ch.remoteJid, perChatLimit).catch(() => []);
    for (const m of msgs) {
      try {
        await prisma.whatsAppMessage.upsert({
          where: { userId_waMessageId: { userId, waMessageId: m.waMessageId } },
          create: {
            chatId: ch.id,
            userId,
            remoteJid: ch.remoteJid,
            waMessageId: m.waMessageId,
            fromMe: m.fromMe,
            senderName: m.senderName,
            senderPhone: m.senderPhone,
            text: m.text,
            mediaType: m.mediaType,
            timestamp: m.timestamp,
            isRead: m.fromMe,
          },
          update: {},
        });
        syncedMessages++;
      } catch {}
    }
  }

  await prisma.whatsAppSession
    .updateMany({
      where: { userId },
      data: { lastActivityAt: new Date() },
    })
    .catch(() => {});

  console.info('[WA_INBOX_SYNC]', { userId, fullSync: Boolean(options?.fullSync), syncedChats, syncedMessages, at: new Date().toISOString() });

  return {
    connected: true,
    phoneNumber: live.phoneNumber,
    syncedChats,
    syncedMessages,
    partialHistoryNote:
      'WhatsApp Web session ke zariye available chat history sync hui hai; agar purana history na dikhe to naye messages webhook se real-time me aate rahenge.',
  };
}

export async function getWhatsAppSyncStats(userId: string): Promise<{
  connected: boolean;
  phoneNumber: string | null;
  chatCount: number;
  messageCount: number;
  lastSyncAt: string | null;
  error?: string;
}> {
  const instanceName = getUserInstanceName(userId);
  const instanceToken = `tolee_token_${instanceName}`;

  const [chatCount, messageCount, dbSession, live] = await Promise.all([
    prisma.whatsAppChat.count({ where: { userId } }),
    prisma.whatsAppMessage.count({ where: { userId } }),
    prisma.whatsAppSession.findUnique({ where: { userId }, select: { lastActivityAt: true } }),
    isExternalEvolutionConfigured()
      ? getWhatsAppStatus({ kind: 'user', userId }, { syncDb: true }).catch(() => null)
      : Promise.resolve(null),
  ]);

  return {
    connected: Boolean(live && live.connected && live.phoneNumber),
    phoneNumber: live?.phoneNumber || null,
    chatCount,
    messageCount,
    lastSyncAt: dbSession?.lastActivityAt ? dbSession.lastActivityAt.toISOString() : null,
    ...(!isExternalEvolutionConfigured() ? { error: 'EVOLUTION_GO_URL configured nahi hai' } : {}),
  };
}

/**
 * List user's WhatsApp chats (syncs live if requested or empty).
 */
export async function listUserWhatsAppChats(
  userId: string,
  options?: { limit?: number; sync?: boolean }
) {
  const limit = Math.min(Math.max(1, options?.limit ?? 30), 100);
  if (options?.sync) {
    await syncWhatsAppInboxForUser(userId, { syncMessagesForTopChats: 8 }).catch(() => null);
  }

  let chats = await prisma.whatsAppChat.findMany({
    where: { userId },
    orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
    take: limit,
    select: {
      id: true,
      remoteJid: true,
      phoneNumber: true,
      name: true,
      isGroup: true,
      unreadCount: true,
      lastMessageText: true,
      lastMessageAt: true,
      lastMessageFromMe: true,
    },
  });

  if (chats.length === 0 && !options?.sync) {
    await syncWhatsAppInboxForUser(userId, { syncMessagesForTopChats: 8 }).catch(() => null);
    chats = await prisma.whatsAppChat.findMany({
      where: { userId },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      take: limit,
      select: {
        id: true,
        remoteJid: true,
        phoneNumber: true,
        name: true,
        isGroup: true,
        unreadCount: true,
        lastMessageText: true,
        lastMessageAt: true,
        lastMessageFromMe: true,
      },
    });
  }

  return chats;
}

/**
 * Get paginated messages for a chat by chatId, remoteJid, phone digits, or contact name.
 */
export async function getUserChatMessages(
  userId: string,
  chatIdOrQuery: string,
  options?: { page?: number; limit?: number; sync?: boolean }
) {
  const q = String(chatIdOrQuery || '').trim();
  const page = Math.max(1, options?.page ?? 1);
  const limit = Math.min(Math.max(1, options?.limit ?? 40), 100);

  const digits = q.replace(/\D/g, '');
  let chat = await prisma.whatsAppChat.findFirst({
    where: {
      userId,
      OR: [
        { id: q },
        { remoteJid: q },
        ...(digits.length >= 7 ? [{ phoneNumber: { contains: digits.slice(-10) } }, { remoteJid: { contains: digits.slice(-10) } }] : []),
        { name: { contains: q, mode: 'insensitive' } },
      ],
    },
    orderBy: { lastMessageAt: 'desc' },
  });

  if (!chat && options?.sync !== false) {
    await syncWhatsAppInboxForUser(userId, { syncMessagesForTopChats: 5 }).catch(() => null);
    chat = await prisma.whatsAppChat.findFirst({
      where: {
        userId,
        OR: [
          { id: q },
          { remoteJid: q },
          ...(digits.length >= 7 ? [{ phoneNumber: { contains: digits.slice(-10) } }] : []),
          { name: { contains: q, mode: 'insensitive' } },
        ],
      },
      orderBy: { lastMessageAt: 'desc' },
    });
  }

  if (!chat) {
    return { chat: null, messages: [], total: 0, page, hasMore: false };
  }

  if (options?.sync !== false && isExternalEvolutionConfigured()) {
    const instanceName = getUserInstanceName(userId);
    const liveMsgs = await EvolutionEngine.fetchChatMessages(instanceName, chat.remoteJid, limit).catch(() => []);
    for (const m of liveMsgs) {
      try {
        await prisma.whatsAppMessage.upsert({
          where: { userId_waMessageId: { userId, waMessageId: m.waMessageId } },
          create: {
            chatId: chat.id,
            userId,
            remoteJid: chat.remoteJid,
            waMessageId: m.waMessageId,
            fromMe: m.fromMe,
            senderName: m.senderName,
            senderPhone: m.senderPhone,
            text: m.text,
            mediaType: m.mediaType,
            timestamp: m.timestamp,
            isRead: m.fromMe,
          },
          update: {},
        });
      } catch {}
    }
  }

  const total = await prisma.whatsAppMessage.count({ where: { userId, chatId: chat.id } });
  const rows = await prisma.whatsAppMessage.findMany({
    where: { userId, chatId: chat.id },
    orderBy: { timestamp: 'desc' },
    skip: (page - 1) * limit,
    take: limit,
    select: {
      id: true,
      waMessageId: true,
      fromMe: true,
      senderName: true,
      senderPhone: true,
      text: true,
      mediaType: true,
      timestamp: true,
      isRead: true,
    },
  });

  return {
    chat: {
      id: chat.id,
      remoteJid: chat.remoteJid,
      phoneNumber: chat.phoneNumber,
      name: chat.name,
      isGroup: chat.isGroup,
      unreadCount: chat.unreadCount,
      lastMessageAt: chat.lastMessageAt,
    },
    messages: rows.reverse(),
    total,
    page,
    hasMore: page * limit < total,
  };
}

/**
 * Unread summary across all user's WhatsApp chats.
 */
export async function getUserUnreadSummary(userId: string, sync = true) {
  if (sync) {
    await syncWhatsAppInboxForUser(userId, { syncMessagesForTopChats: 5 }).catch(() => null);
  }

  const unreadChats = await prisma.whatsAppChat.findMany({
    where: { userId, unreadCount: { gt: 0 } },
    orderBy: { lastMessageAt: 'desc' },
    take: 30,
    select: {
      id: true,
      remoteJid: true,
      phoneNumber: true,
      name: true,
      unreadCount: true,
      lastMessageText: true,
      lastMessageAt: true,
    },
  });

  const totalUnread = unreadChats.reduce((acc, c) => acc + c.unreadCount, 0);
  return {
    totalUnread,
    unreadChatCount: unreadChats.length,
    chats: unreadChats.map((c) => ({
      chatId: c.id,
      name: c.name || c.phoneNumber || c.remoteJid,
      phoneNumber: c.phoneNumber,
      unreadCount: c.unreadCount,
      preview: String(c.lastMessageText || '').slice(0, 120),
      lastMessageAt: c.lastMessageAt,
    })),
  };
}

async function resolveRetailerWebhookOwner(
  instanceName: string
): Promise<{ userId: string; listingId: string } | null> {
  if (!/^tolee_retailer_/.test(instanceName)) return null;

  const cfg = await prisma.retailerWhatsappConfig.findFirst({
    where: { phoneNumberId: instanceName },
    select: {
      listingId: true,
      listing: { select: { userId: true } },
    },
  });
  if (cfg?.listing?.userId) {
    return { userId: cfg.listing.userId, listingId: cfg.listingId };
  }

  const suffix = instanceName.slice('tolee_retailer_'.length);
  if (suffix.length >= 20) {
    const listing = await prisma.expoListing.findUnique({
      where: { id: suffix },
      select: { id: true, userId: true },
    });
    if (listing) {
      return { userId: listing.userId, listingId: listing.id };
    }
  }
  return null;
}

async function upsertRetailerCustomerFromMessage(params: {
  listingId: string;
  ownerUserId: string;
  phoneNumber: string;
  senderName: string | null;
  fromMe: boolean;
  timestamp: Date;
}) {
  const digits = params.phoneNumber.replace(/\D/g, '');
  if (digits.length < 10) return;
  const last10 = digits.slice(-10);

  const existing = await prisma.retailerCustomer.findFirst({
    where: {
      listingId: params.listingId,
      ownerUserId: params.ownerUserId,
      OR: [
        { phone: params.phoneNumber },
        { phone: digits },
        { phone: { endsWith: last10 } },
      ],
    },
    select: { id: true },
  });

  if (existing) {
    await prisma.retailerCustomer.update({
      where: { id: existing.id },
      data: { lastInteractionAt: params.timestamp },
    });
    return;
  }

  if (params.fromMe) return;

  await prisma.retailerCustomer.create({
    data: {
      listingId: params.listingId,
      ownerUserId: params.ownerUserId,
      name: params.senderName?.trim() || params.phoneNumber,
      phone: params.phoneNumber,
      source: 'WHATSAPP_INBOUND',
      whatsappOptIn: true,
      lastInteractionAt: params.timestamp,
    },
  });
}

/**
 * Real-time webhook ingestion from Evolution Go / Evolution v2.
 * Logs ONLY counts, chatId, and timestamps — NEVER full message text.
 */
export async function ingestEvolutionWebhook(payload: any): Promise<{ ok: boolean; processed: number }> {
  const event = String(payload?.event || payload?.type || '').toUpperCase();
  const instanceName = String(
    payload?.instance ||
      payload?.instanceName ||
      payload?.Instance ||
      payload?.data?.instance ||
      payload?.data?.instanceName ||
      ''
  ).trim();
  const userMatch = instanceName.match(/^tolee_user_(.+)$/);
  const retailerOwner = userMatch ? null : await resolveRetailerWebhookOwner(instanceName);
  const userId = userMatch ? userMatch[1] : retailerOwner?.userId || null;
  if (!userId) {
    return { ok: true, processed: 0 };
  }

  if (event.includes('CONNECTION')) {
    const state = String(payload?.data?.state || payload?.state || '').toLowerCase();
    if (state === 'close' || state === 'disconnected') {
      if (retailerOwner) {
        await prisma.retailerWhatsappConfig.updateMany({
          where: { listingId: retailerOwner.listingId },
          data: { connectionStatus: 'DISCONNECTED' },
        });
      } else {
        await prisma.whatsAppSession.updateMany({
          where: { userId },
          data: { status: 'DISCONNECTED', lastActivityAt: new Date() },
        });
      }
    }
    console.info('[WA_WEBHOOK_CONN]', { userId, listingId: retailerOwner?.listingId || null, state, at: new Date().toISOString() });
    return { ok: true, processed: 1 };
  }

  if (!event.includes('MESSAGE')) {
    return { ok: true, processed: 0 };
  }

  const rawItems = Array.isArray(payload?.data)
    ? payload.data
    : payload?.data?.messages
      ? payload.data.messages
      : payload?.data
        ? [payload.data]
        : [];

  let processed = 0;
  for (const item of rawItems) {
    const norm = normalizeEvolutionMessage(item);
    if (!norm || norm.remoteJid === 'status@broadcast') continue;

    const isGroup = norm.remoteJid.endsWith('@g.us');
    // Group messages must NOT enter Retailer WhatsApp CRM inbox
    if (retailerOwner && isGroup) continue;

    // Dedupe BEFORE updating unreadCount so webhook retries do not inflate unread badges
    const alreadyExists = await prisma.whatsAppMessage.findUnique({
      where: { userId_waMessageId: { userId, waMessageId: norm.waMessageId } },
      select: { id: true },
    });
    if (alreadyExists) continue;

    const phoneNumber = isGroup ? null : formatWhatsAppJidToPhone(norm.remoteJid);
    const chat = await prisma.whatsAppChat.upsert({
      where: { userId_remoteJid: { userId, remoteJid: norm.remoteJid } },
      create: {
        userId,
        remoteJid: norm.remoteJid,
        phoneNumber,
        name: !norm.fromMe ? norm.senderName || phoneNumber : phoneNumber,
        isGroup,
        unreadCount: norm.fromMe ? 0 : 1,
        lastMessageText: norm.text,
        lastMessageAt: norm.timestamp,
        lastMessageFromMe: norm.fromMe,
      },
      update: {
        ...(!norm.fromMe && norm.senderName ? { name: norm.senderName } : {}),
        unreadCount: norm.fromMe ? 0 : { increment: 1 },
        lastMessageText: norm.text,
        lastMessageAt: norm.timestamp,
        lastMessageFromMe: norm.fromMe,
      },
      select: { id: true },
    });

    await prisma.whatsAppMessage.create({
      data: {
        chatId: chat.id,
        userId,
        remoteJid: norm.remoteJid,
        waMessageId: norm.waMessageId,
        fromMe: norm.fromMe,
        senderName: norm.senderName,
        senderPhone: norm.senderPhone,
        text: norm.text,
        mediaType: norm.mediaType,
        timestamp: norm.timestamp,
        isRead: norm.fromMe,
      },
    });

    if (retailerOwner && phoneNumber) {
      await upsertRetailerCustomerFromMessage({
        listingId: retailerOwner.listingId,
        ownerUserId: userId,
        phoneNumber,
        senderName: norm.senderName,
        fromMe: norm.fromMe,
        timestamp: norm.timestamp,
      }).catch(() => {});
    }

    processed++;
    console.info('[WA_WEBHOOK_MSG]', {
      userId,
      listingId: retailerOwner?.listingId || null,
      chatId: chat.id,
      fromMe: norm.fromMe,
      mediaType: norm.mediaType,
      at: norm.timestamp.toISOString(),
    });
  }

  return { ok: true, processed };
}

/**
 * Ensures the Evolution Go webhook is registered for a retailer instance without pulling chat history.
 */
export async function ensureRetailerWebhook(userId: string, listingId: string): Promise<boolean> {
  if (!isExternalEvolutionConfigured()) return false;
  const webhookUrl = getWebhookUrl();
  if (!webhookUrl) return false;
  const { instanceName } = await resolveOwnerInstance({ kind: 'retailer', listingId, userId });
  return EvolutionEngine.setWebhook(instanceName, webhookUrl).catch(() => false);
}

/**
 * Manual, limited sync for Retailer WhatsApp CRM ("Sync" button only):
 * registers webhook + pulls up to 15 recent 1-to-1 chats & 20 messages each.
 */
export async function syncRetailerChatsOnce(
  userId: string,
  listingId: string
): Promise<{ syncedChats: number; syncedMessages: number }> {
  if (!isExternalEvolutionConfigured()) {
    return { syncedChats: 0, syncedMessages: 0 };
  }

  const { instanceName } = await resolveOwnerInstance({ kind: 'retailer', listingId, userId });
  const webhookUrl = getWebhookUrl();
  if (webhookUrl) {
    EvolutionEngine.setWebhook(instanceName, webhookUrl).catch(() => {});
  }

  const remoteChats = await EvolutionEngine.fetchChats(instanceName).catch(() => []);
  const directChats = remoteChats
    .filter((c) => !c.isGroup && !c.remoteJid.endsWith('@g.us') && c.remoteJid !== 'status@broadcast')
    .slice(0, 15);

  let syncedChats = 0;
  let syncedMessages = 0;

  for (const c of directChats) {
    try {
      const savedChat = await prisma.whatsAppChat.upsert({
        where: { userId_remoteJid: { userId, remoteJid: c.remoteJid } },
        create: {
          userId,
          remoteJid: c.remoteJid,
          phoneNumber: c.phoneNumber,
          name: c.name,
          isGroup: false,
          unreadCount: c.unreadCount,
          lastMessageText: c.lastMessageText,
          lastMessageAt: c.lastMessageAt,
          lastMessageFromMe: c.lastMessageFromMe,
        },
        update: {
          ...(c.name ? { name: c.name } : {}),
          ...(c.phoneNumber ? { phoneNumber: c.phoneNumber } : {}),
          ...(c.lastMessageText ? { lastMessageText: c.lastMessageText } : {}),
          ...(c.lastMessageAt ? { lastMessageAt: c.lastMessageAt } : {}),
          lastMessageFromMe: c.lastMessageFromMe,
        },
        select: { id: true },
      });
      syncedChats++;

      if (c.phoneNumber) {
        await upsertRetailerCustomerFromMessage({
          listingId,
          ownerUserId: userId,
          phoneNumber: c.phoneNumber,
          senderName: c.name,
          fromMe: c.lastMessageFromMe,
          timestamp: c.lastMessageAt || new Date(),
        }).catch(() => {});
      }

      const msgs = await EvolutionEngine.fetchChatMessages(instanceName, c.remoteJid, 20).catch(() => []);
      for (const m of msgs) {
        try {
          await prisma.whatsAppMessage.upsert({
            where: { userId_waMessageId: { userId, waMessageId: m.waMessageId } },
            create: {
              chatId: savedChat.id,
              userId,
              remoteJid: c.remoteJid,
              waMessageId: m.waMessageId,
              fromMe: m.fromMe,
              senderName: m.senderName,
              senderPhone: m.senderPhone,
              text: m.text,
              mediaType: m.mediaType,
              timestamp: m.timestamp,
              isRead: m.fromMe,
            },
            update: {},
          });
          syncedMessages++;
        } catch {}
      }
    } catch {}
  }

  return { syncedChats, syncedMessages };
}

/**
 * Phase 1b: 1-to-1 send via the existing Evolution + WhatsAppShoot backend.
 */
export async function sendSingleWhatsAppMessage(params: {
  userId: string;
  recipientPhone: string;
  messageText: string;
  recipientName?: string;
}): Promise<{ success: boolean; messageId?: string; shootId?: string; phone?: string; error?: string }> {
  const phone = normalizeWhatsAppDigits(params.recipientPhone);
  if (!phone) {
    return { success: false, error: 'Valid 10+ digit phone number required.' };
  }
  const text = String(params.messageText || '').trim();
  if (!text) {
    return { success: false, error: 'Message text empty hai.' };
  }

  const live = await getWhatsAppStatus({ kind: 'user', userId: params.userId }, { syncDb: true }).catch(() => null);
  if (!live || !live.connected || !live.phoneNumber) {
    return { success: false, error: live?.error || 'WhatsApp connected nahi hai. Pehle QR scan karke connect karein.' };
  }

  const shoot = await prisma.whatsAppShoot.create({
    data: {
      userId: params.userId,
      title: `AI Manager 1-to-1 (${params.recipientName || `+${phone}`})`,
      templateMessage: text,
      totalMessages: 1,
      pendingCount: 1,
      status: 'RUNNING',
      startedAt: new Date(),
    },
  });

  const shootMsg = await prisma.whatsAppShootMessage.create({
    data: {
      shootId: shoot.id,
      messageNumber: 1,
      recipient: phone,
      recipientName: params.recipientName || `+${phone}`,
      message: text,
      customVar: 'ai-manager-1to1|delay=0s',
      status: 'PROCESSING',
    },
  });

  const sendRes = await sendWhatsAppMessage({
    owner: { kind: 'user', userId: params.userId },
    toPhone: phone,
    text,
  });
  if (!sendRes.success) {
    await prisma.whatsAppShootMessage.update({
      where: { id: shootMsg.id },
      data: { status: 'FAILED', errorMessage: sendRes.error || 'Send failed' },
    });
    await prisma.whatsAppShoot.update({
      where: { id: shoot.id },
      data: { status: 'FAILED', failedCount: 1, pendingCount: 0, completedAt: new Date() },
    });
    return { success: false, shootId: shoot.id, phone: `+${phone}`, error: sendRes.error || 'Message send failed' };
  }

  await prisma.whatsAppShootMessage.update({
    where: { id: shootMsg.id },
    data: {
      status: 'SENT',
      openwaMessageId: sendRes.messageId || `wa_${Date.now()}`,
      sentAt: new Date(),
    },
  });
  await prisma.whatsAppShoot.update({
    where: { id: shoot.id },
    data: { status: 'COMPLETED', sentCount: 1, pendingCount: 0, completedAt: new Date() },
  });

  const remoteJid = `${phone}@s.whatsapp.net`;
  const now = new Date();
  const chat = await prisma.whatsAppChat.upsert({
    where: { userId_remoteJid: { userId: params.userId, remoteJid } },
    create: {
      userId: params.userId,
      remoteJid,
      phoneNumber: `+${phone}`,
      name: params.recipientName || `+${phone}`,
      isGroup: false,
      unreadCount: 0,
      lastMessageText: text,
      lastMessageAt: now,
      lastMessageFromMe: true,
    },
    update: {
      unreadCount: 0,
      lastMessageText: text,
      lastMessageAt: now,
      lastMessageFromMe: true,
    },
    select: { id: true },
  });

  await prisma.whatsAppMessage.upsert({
    where: {
      userId_waMessageId: {
        userId: params.userId,
        waMessageId: sendRes.messageId || `sent_${shootMsg.id}`,
      },
    },
    create: {
      chatId: chat.id,
      userId: params.userId,
      remoteJid,
      waMessageId: sendRes.messageId || `sent_${shootMsg.id}`,
      fromMe: true,
      senderName: 'You',
      senderPhone: live.phoneNumber,
      text,
      mediaType: 'text',
      timestamp: now,
      isRead: true,
    },
    update: {},
  });

  console.info('[WA_1TO1_SEND]', { userId: params.userId, chatId: chat.id, shootId: shoot.id, at: now.toISOString() });
  return { success: true, messageId: sendRes.messageId, shootId: shoot.id, phone: `+${phone}` };
}
