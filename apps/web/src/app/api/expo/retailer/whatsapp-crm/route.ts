import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';
import { getExpoRetailerActor } from '@/lib/expoListingAuth';
import { sendWhatsAppMessage } from '@/lib/whatsappConnection';
import {
  ensureRetailerWebhook,
  normalizeWhatsAppDigits,
  syncRetailerChatsOnce,
} from '@/lib/whatsappInboxService';

export const dynamic = 'force-dynamic';

const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  source: true,
  tags: true,
  whatsappOptIn: true,
  notes: true,
  lastInteractionAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

function phoneMatchKey(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

const DEFAULT_PRESET_TAGS = [
  { name: 'VIP', color: '#f59e0b' },
  { name: 'New', color: '#3b82f6' },
  { name: 'Pending Payment', color: '#ef4444' },
  { name: 'Regular', color: '#10b981' },
];

function sanitizeTagColor(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : '#10b981';
}

// GET /api/expo/retailer/whatsapp-crm?listingId=...&q=...&tag=...&customerId=...&sync=1&ensureWebhook=1
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const q = (searchParams.get('q') || '').trim();
    const tagFilter = (searchParams.get('tag') || '').trim();
    const customerId = (searchParams.get('customerId') || '').trim();
    const shouldSync = searchParams.get('sync') === '1';
    const shouldEnsureWebhook = searchParams.get('ensureWebhook') === '1';

    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (
      !resolved.listing ||
      resolved.listing.userId !== userId ||
      Boolean(resolved.listing.isDemo) !== actor.isDemoActor
    ) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    if (resolved.isFrozen || (resolved.hasAssignment && !resolved.canUseFeature('customerDashboard') && !resolved.isInGracePeriod)) {
      return NextResponse.json(
        { success: false, error: 'Your free trial or plan has expired. Please renew to continue.' },
        { status: 402 }
      );
    }

    let syncSummary: { syncedChats: number; syncedMessages: number } | null = null;
    if (shouldSync) {
      syncSummary = await syncRetailerChatsOnce(userId, resolved.listing.id).catch(() => ({
        syncedChats: 0,
        syncedMessages: 0,
      }));
    } else if (shouldEnsureWebhook) {
      await ensureRetailerWebhook(userId, resolved.listing.id).catch(() => false);
    }

    const where: Record<string, unknown> = {
      listingId: resolved.listing.id,
      ownerUserId: userId,
    };

    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { notes: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (tagFilter) {
      where.tags = { has: tagFilter };
    }

    const [customers, chats, whatsappConfig, existingTagDefs] = await Promise.all([
      prisma.retailerCustomer.findMany({
        where,
        orderBy: [{ lastInteractionAt: 'desc' }, { updatedAt: 'desc' }],
        take: 200,
        select: CUSTOMER_SELECT,
      }),
      prisma.whatsAppChat.findMany({
        where: { userId, isGroup: false },
        orderBy: { lastMessageAt: 'desc' },
        take: 250,
        select: {
          id: true,
          remoteJid: true,
          phoneNumber: true,
          unreadCount: true,
          lastMessageText: true,
          lastMessageAt: true,
          lastMessageFromMe: true,
        },
      }),
      prisma.retailerWhatsappConfig.findUnique({
        where: { listingId: resolved.listing.id },
        select: {
          connectionStatus: true,
          displayPhone: true,
          mode: true,
        },
      }),
      prisma.retailerTag.findMany({
        where: { listingId: resolved.listing.id, ownerUserId: userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, color: true },
      }),
    ]);

    let tagDefs = existingTagDefs;
    if (tagDefs.length === 0) {
      await prisma.retailerTag
        .createMany({
          data: DEFAULT_PRESET_TAGS.map((t) => ({
            listingId: resolved.listing!.id,
            ownerUserId: userId,
            name: t.name,
            color: t.color,
          })),
          skipDuplicates: true,
        })
        .catch(() => {});
      tagDefs = await prisma.retailerTag.findMany({
        where: { listingId: resolved.listing.id, ownerUserId: userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, color: true },
      });
    }

    const chatByPhoneKey = new Map<string, (typeof chats)[number]>();
    for (const ch of chats) {
      const key = phoneMatchKey(ch.phoneNumber || ch.remoteJid.split('@')[0]);
      if (key && !chatByPhoneKey.has(key)) {
        chatByPhoneKey.set(key, ch);
      }
    }

    const enrichedCustomers = customers
      .map((c) => {
        const key = phoneMatchKey(c.phone);
        const chat = key ? chatByPhoneKey.get(key) : undefined;
        return {
          ...c,
          chatId: chat?.id || null,
          lastMessageText: chat?.lastMessageText || null,
          lastMessageAt: chat?.lastMessageAt ? chat.lastMessageAt.toISOString() : null,
          lastMessageFromMe: chat?.lastMessageFromMe ?? false,
          unreadCount: chat?.unreadCount ?? 0,
        };
      })
      .sort((a, b) => {
        const ta = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
        const tb = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
        if (ta !== tb) return tb - ta;
        return 0;
      });

    let messages: Array<{
      id: string;
      waMessageId: string;
      fromMe: boolean;
      senderName: string | null;
      text: string;
      mediaType: string;
      timestamp: string;
      isRead: boolean;
    }> = [];

    if (customerId) {
      const selected = customers.find((c) => c.id === customerId);
      if (selected) {
        const selectedKey = phoneMatchKey(selected.phone);
        const matchedChat = selectedKey ? chatByPhoneKey.get(selectedKey) : undefined;
        if (matchedChat) {
          const rows = await prisma.whatsAppMessage.findMany({
            where: { chatId: matchedChat.id, userId },
            orderBy: { timestamp: 'asc' },
            take: 80,
            select: {
              id: true,
              waMessageId: true,
              fromMe: true,
              senderName: true,
              text: true,
              mediaType: true,
              timestamp: true,
              isRead: true,
            },
          });

          messages = rows.map((m) => ({
            ...m,
            timestamp: m.timestamp.toISOString(),
          }));

          if (matchedChat.unreadCount > 0) {
            await Promise.all([
              prisma.whatsAppChat.updateMany({
                where: { id: matchedChat.id, userId },
                data: { unreadCount: 0 },
              }),
              prisma.whatsAppMessage.updateMany({
                where: { chatId: matchedChat.id, userId, isRead: false },
                data: { isRead: true },
              }),
            ]);
            const idx = enrichedCustomers.findIndex((c) => c.id === customerId);
            if (idx !== -1) {
              enrichedCustomers[idx].unreadCount = 0;
            }
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      customers: enrichedCustomers,
      messages,
      tagDefs,
      syncSummary,
      whatsappStatus: whatsappConfig
        ? {
            connectionStatus: whatsappConfig.connectionStatus,
            displayPhone: whatsappConfig.displayPhone,
            mode: whatsappConfig.mode,
          }
        : {
            connectionStatus: 'DISCONNECTED',
            displayPhone: null,
            mode: null,
          },
    });
  } catch (err: unknown) {
    console.error('[whatsapp-crm GET]', err);
    return NextResponse.json({ success: false, error: 'Failed to load WhatsApp CRM data' }, { status: 500 });
  }
}

// POST /api/expo/retailer/whatsapp-crm — manual 1-to-1 reply OR tag management
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const action = typeof body?.action === 'string' ? body.action.trim() : '';
    const listingId = typeof body?.listingId === 'string' ? body.listingId : null;
    const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';
    const messageText = typeof body?.messageText === 'string' ? body.messageText.trim() : '';

    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (action === 'CREATE_TAG' || action === 'UPDATE_TAG' || action === 'DELETE_TAG' || action === 'IMPORT_CSV') {
      const resolved = await resolveRetailerEntitlements({ userId, listingId });
      if (
        !resolved.listing ||
        resolved.listing.userId !== userId ||
        Boolean(resolved.listing.isDemo) !== actor.isDemoActor
      ) {
        return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
      }
      if (resolved.isFrozen || (resolved.hasAssignment && !resolved.canUseFeature('customerDashboard') && !resolved.isInGracePeriod)) {
        return NextResponse.json(
          { success: false, error: 'Your free trial or plan has expired. Please renew to continue.' },
          { status: 402 }
        );
      }
      const shopId = resolved.listing.id;

      if (action === 'CREATE_TAG') {
        const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 32) : '';
        if (!name) {
          return NextResponse.json({ success: false, error: 'Tag name is required' }, { status: 400 });
        }
        const color = sanitizeTagColor(body?.color);
        const tag = await prisma.retailerTag.upsert({
          where: { listingId_name: { listingId: shopId, name } },
          create: { listingId: shopId, ownerUserId: userId, name, color },
          update: { color },
          select: { id: true, name: true, color: true },
        });
        return NextResponse.json({ success: true, tag });
      }

      if (action === 'UPDATE_TAG') {
        const tagId = typeof body?.tagId === 'string' ? body.tagId.trim() : '';
        const newName = typeof body?.name === 'string' ? body.name.trim().slice(0, 32) : '';
        const color = sanitizeTagColor(body?.color);
        if (!tagId || !newName) {
          return NextResponse.json({ success: false, error: 'tagId and name are required' }, { status: 400 });
        }
        const existing = await prisma.retailerTag.findFirst({
          where: { id: tagId, listingId: shopId, ownerUserId: userId },
          select: { id: true, name: true },
        });
        if (!existing) {
          return NextResponse.json({ success: false, error: 'Tag not found' }, { status: 404 });
        }
        const updated = await prisma.retailerTag.update({
          where: { id: existing.id },
          data: { name: newName, color },
          select: { id: true, name: true, color: true },
        });
        if (existing.name !== newName) {
          const affected = await prisma.retailerCustomer.findMany({
            where: { listingId: shopId, ownerUserId: userId, tags: { has: existing.name } },
            select: { id: true, tags: true },
          });
          for (const cust of affected) {
            const nextTags = Array.from(new Set(cust.tags.map((t) => (t === existing.name ? newName : t))));
            await prisma.retailerCustomer.update({ where: { id: cust.id }, data: { tags: nextTags } });
          }
        }
        return NextResponse.json({ success: true, tag: updated });
      }

      if (action === 'DELETE_TAG') {
        const tagId = typeof body?.tagId === 'string' ? body.tagId.trim() : '';
        if (!tagId) {
          return NextResponse.json({ success: false, error: 'tagId is required' }, { status: 400 });
        }
        const existing = await prisma.retailerTag.findFirst({
          where: { id: tagId, listingId: shopId, ownerUserId: userId },
          select: { id: true, name: true },
        });
        if (!existing) {
          return NextResponse.json({ success: false, error: 'Tag not found' }, { status: 404 });
        }
        await prisma.retailerTag.delete({ where: { id: existing.id } });
        const affected = await prisma.retailerCustomer.findMany({
          where: { listingId: shopId, ownerUserId: userId, tags: { has: existing.name } },
          select: { id: true, tags: true },
        });
        for (const cust of affected) {
          await prisma.retailerCustomer.update({
            where: { id: cust.id },
            data: { tags: cust.tags.filter((t) => t !== existing.name) },
          });
        }
        return NextResponse.json({ success: true });
      }

      if (action === 'IMPORT_CSV') {
        const rawRows = Array.isArray(body?.rows) ? body.rows : [];
        if (rawRows.length === 0) {
          return NextResponse.json({ success: false, error: 'No CSV rows provided' }, { status: 400 });
        }
        if (rawRows.length > 500) {
          return NextResponse.json({ success: false, error: 'Maximum 500 rows allowed per CSV import' }, { status: 400 });
        }
        const duplicateMode = body?.duplicateMode === 'update' ? 'update' : 'skip';

        const existingCusts = await prisma.retailerCustomer.findMany({
          where: { listingId: shopId, ownerUserId: userId },
          select: { id: true, phone: true, tags: true, notes: true },
        });
        const existingByKey = new Map<string, (typeof existingCusts)[number]>();
        for (const c of existingCusts) {
          const k = phoneMatchKey(c.phone);
          if (k && !existingByKey.has(k)) existingByKey.set(k, c);
        }

        const seenInBatch = new Set<string>();
        const newTagNames = new Set<string>();
        let imported = 0;
        let updated = 0;
        let skipped = 0;
        let invalid = 0;

        for (const raw of rawRows) {
          const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : '';
          const digits = String(raw?.phone || '').replace(/\D/g, '');
          const key = phoneMatchKey(digits);
          if (!name || digits.length < 10 || digits.length > 15 || !key) {
            invalid++;
            continue;
          }
          if (seenInBatch.has(key)) {
            skipped++;
            continue;
          }
          seenInBatch.add(key);

          const fullPhone = digits.length === 10 ? `+91${digits}` : `+${digits}`;
          const rawTags = Array.isArray(raw?.tags)
            ? raw.tags
            : typeof raw?.tags === 'string'
              ? raw.tags.split(',')
              : [];
          const cleanTags: string[] = Array.from(
            new Set<string>(
              rawTags
                .map((t: unknown) => (typeof t === 'string' ? t.trim().slice(0, 32) : ''))
                .filter(Boolean)
            )
          ).slice(0, 15);
          cleanTags.forEach((t) => newTagNames.add(t));

          const cleanNotes = typeof raw?.notes === 'string' && raw.notes.trim()
            ? raw.notes.trim().slice(0, 4000)
            : null;

          const existing = existingByKey.get(key);
          if (existing) {
            if (duplicateMode === 'skip') {
              skipped++;
              continue;
            }
            const mergedTags = Array.from(new Set([...(existing.tags || []), ...cleanTags])).slice(0, 15);
            await prisma.retailerCustomer.update({
              where: { id: existing.id },
              data: {
                name,
                tags: mergedTags,
                ...(cleanNotes ? { notes: cleanNotes } : {}),
              },
            });
            updated++;
          } else {
            await prisma.retailerCustomer.create({
              data: {
                listingId: shopId,
                ownerUserId: userId,
                name,
                phone: fullPhone,
                tags: cleanTags,
                notes: cleanNotes,
                source: 'CSV_IMPORT',
                whatsappOptIn: true,
                toleeShootOptIn: true,
              },
            });
            imported++;
          }
        }

        if (newTagNames.size > 0) {
          await prisma.retailerTag
            .createMany({
              data: Array.from(newTagNames).map((name) => ({
                listingId: shopId,
                ownerUserId: userId,
                name,
                color: '#10b981',
              })),
              skipDuplicates: true,
            })
            .catch(() => {});
        }

        return NextResponse.json({ success: true, imported, updated, skipped, invalid });
      }
    }

    if (!customerId || !messageText) {
      return NextResponse.json(
        { success: false, error: 'customerId and messageText are required' },
        { status: 400 }
      );
    }

    if (messageText.length > 4000) {
      return NextResponse.json(
        { success: false, error: 'Message is too long (max 4000 characters)' },
        { status: 400 }
      );
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (
      !resolved.listing ||
      resolved.listing.userId !== userId ||
      Boolean(resolved.listing.isDemo) !== actor.isDemoActor
    ) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    if (resolved.isFrozen || (resolved.hasAssignment && !resolved.canUseFeature('customerDashboard') && !resolved.isInGracePeriod)) {
      return NextResponse.json(
        { success: false, error: 'Your free trial or plan has expired. Please renew to continue.' },
        { status: 402 }
      );
    }

    const customer = await prisma.retailerCustomer.findFirst({
      where: {
        id: customerId,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      select: { id: true, name: true, phone: true },
    });

    if (!customer) {
      return NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 });
    }

    const normalizedDigits = normalizeWhatsAppDigits(customer.phone);
    if (!normalizedDigits) {
      return NextResponse.json(
        { success: false, error: 'Customer phone number is invalid for WhatsApp' },
        { status: 400 }
      );
    }

    const sendRes = await sendWhatsAppMessage({
      owner: { kind: 'retailer', listingId: resolved.listing.id, userId },
      toPhone: normalizedDigits,
      text: messageText,
    });

    if (!sendRes.success) {
      return NextResponse.json(
        {
          success: false,
          notConnected: Boolean(sendRes.notConnected),
          error: sendRes.error || 'Failed to send WhatsApp reply',
        },
        { status: sendRes.notConnected ? 409 : 502 }
      );
    }

    const now = new Date();
    const remoteJid = `${normalizedDigits}@s.whatsapp.net`;
    const waMessageId = sendRes.messageId || `crm_out_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const chat = await prisma.whatsAppChat.upsert({
      where: { userId_remoteJid: { userId, remoteJid } },
      create: {
        userId,
        remoteJid,
        phoneNumber: `+${normalizedDigits}`,
        name: customer.name || `+${normalizedDigits}`,
        isGroup: false,
        unreadCount: 0,
        lastMessageText: messageText,
        lastMessageAt: now,
        lastMessageFromMe: true,
      },
      update: {
        unreadCount: 0,
        lastMessageText: messageText,
        lastMessageAt: now,
        lastMessageFromMe: true,
      },
      select: { id: true },
    });

    const savedMsg = await prisma.whatsAppMessage.upsert({
      where: { userId_waMessageId: { userId, waMessageId } },
      create: {
        chatId: chat.id,
        userId,
        remoteJid,
        waMessageId,
        fromMe: true,
        senderName: 'You',
        senderPhone: null,
        text: messageText,
        mediaType: 'text',
        timestamp: now,
        isRead: true,
      },
      update: {},
      select: {
        id: true,
        waMessageId: true,
        fromMe: true,
        senderName: true,
        text: true,
        mediaType: true,
        timestamp: true,
        isRead: true,
      },
    });

    await prisma.retailerCustomer.updateMany({
      where: {
        id: customer.id,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      data: { lastInteractionAt: now },
    });

    return NextResponse.json({
      success: true,
      message: {
        ...savedMsg,
        timestamp: savedMsg.timestamp.toISOString(),
      },
    });
  } catch (err: unknown) {
    console.error('[whatsapp-crm POST]', err);
    return NextResponse.json({ success: false, error: 'Failed to send WhatsApp reply' }, { status: 500 });
  }
}

// PATCH /api/expo/retailer/whatsapp-crm
export async function PATCH(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const listingId = typeof body?.listingId === 'string' ? body.listingId : null;
    const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';

    const actor = await getExpoRetailerActor({ requestedListingId: listingId });
    const userId = actor.userId;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!customerId) {
      return NextResponse.json({ success: false, error: 'customerId is required' }, { status: 400 });
    }

    const resolved = await resolveRetailerEntitlements({ userId, listingId });
    if (
      !resolved.listing ||
      resolved.listing.userId !== userId ||
      Boolean(resolved.listing.isDemo) !== actor.isDemoActor
    ) {
      return NextResponse.json({ success: false, error: 'Retailer listing not found' }, { status: 404 });
    }

    if (resolved.isFrozen || (resolved.hasAssignment && !resolved.canUseFeature('customerDashboard') && !resolved.isInGracePeriod)) {
      return NextResponse.json(
        { success: false, error: 'Your free trial or plan has expired. Please renew to continue.' },
        { status: 402 }
      );
    }

    const existing = await prisma.retailerCustomer.findFirst({
      where: {
        id: customerId,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 });
    }

    const dataUpdate: Record<string, unknown> = {};
    if (body?.notes !== undefined) {
      const rawNotes = typeof body?.notes === 'string' ? body.notes.trim() : '';
      dataUpdate.notes = rawNotes ? rawNotes.slice(0, 4000) : null;
    }
    if (Array.isArray(body?.tags)) {
      dataUpdate.tags = Array.from(
        new Set(
          body.tags
            .map((t: unknown) => (typeof t === 'string' ? t.trim().slice(0, 32) : ''))
            .filter(Boolean)
        )
      ).slice(0, 15);
    }

    await prisma.retailerCustomer.updateMany({
      where: {
        id: customerId,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      data: dataUpdate,
    });

    const updated = await prisma.retailerCustomer.findFirst({
      where: {
        id: customerId,
        listingId: resolved.listing.id,
        ownerUserId: userId,
      },
      select: CUSTOMER_SELECT,
    });

    return NextResponse.json({ success: true, customer: updated });
  } catch (err: unknown) {
    console.error('[whatsapp-crm PATCH]', err);
    return NextResponse.json({ success: false, error: 'Failed to update customer note' }, { status: 500 });
  }
}
