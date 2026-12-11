import { prisma } from '@/lib/prisma';
import { isTriggersEnabled, isAiApprovalCardsEnabled } from '@/lib/expoFlags';
import { createApprovalCard } from '@/lib/aiApprovalCards';
import { resolveRetailerEntitlements } from '@/lib/expoEntitlements';

export const TRIGGER_TYPES = [
  { value: 'WEEKDAY_SALES_SUMMARY', label: 'Weekday 9:00 IST Sales Summary', kind: 'SCHEDULED' },
  { value: 'PENDING_PAYMENT_FOLLOWUP', label: 'Pending-Payment Follow-up', kind: 'SCHEDULED' },
  { value: 'REVIEW_REPLY', label: 'Google Review Reply Draft', kind: 'SCHEDULED' },
  { value: 'RENEWAL_REMINDER', label: '3-Day Renewal Reminder Draft', kind: 'SCHEDULED' },
  { value: 'NEW_ORDER_THANKYOU', label: 'New Order / Payment Thank-You', kind: 'EVENT' },
  { value: 'NEW_CUSTOMER_WELCOME', label: 'New Customer Welcome (QR / CRM)', kind: 'EVENT' },
] as const;

export function getIstNowParts(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  const dayOfWeek = ist.getUTCDay(); // 0=Sun..6=Sat
  const dateKey = ist.toISOString().slice(0, 10);
  return { ist, hour, minute, dayOfWeek, dateKey };
}

export function isQuietHoursIst(quietStart = 22, quietEnd = 8, date = new Date()): boolean {
  const { hour } = getIstNowParts(date);
  if (quietStart > quietEnd) {
    return hour >= quietStart || hour < quietEnd;
  }
  return hour >= quietStart && hour < quietEnd;
}

async function createDraftWithCard(params: {
  trigger: { id: string; listingId: string | null; ownerUserId: string; title: string; triggerType: string };
  summary: string;
  toolName: string;
  args: Record<string, any>;
  dedupeKey?: string | null;
}) {
  const { trigger, summary, toolName, args, dedupeKey } = params;
  let approvalCardId: string | null = null;

  if (isAiApprovalCardsEnabled(trigger.listingId)) {
    const card = await createApprovalCard({
      scope: 'RETAIL',
      listingId: trigger.listingId,
      userId: trigger.ownerUserId,
      toolName,
      summary,
      payload: {
        triggerId: trigger.id,
        triggerType: trigger.triggerType,
        args,
      },
    });
    approvalCardId = card.id;
  }

  if (trigger.listingId) {
    await prisma.retailerAiMessage
      .create({
        data: {
          listing: { connect: { id: trigger.listingId } },
          userId: trigger.ownerUserId,
          role: 'assistant',
          content: `[Routine Draft: ${trigger.title}]\n${summary}${approvalCardId ? '\n(Approval Card ready — tap Allow to send, Edit to change, or Deny to skip.)' : ''}`,
        },
      })
      .catch(() => {});
  }

  return prisma.aiTriggerRun.create({
    data: {
      triggerId: trigger.id,
      listingId: trigger.listingId,
      status: 'DRAFTED',
      approvalCardId,
      dedupeKey: dedupeKey || null,
      summary,
    },
  });
}

async function buildAndDraftTrigger(
  trigger: {
    id: string;
    listingId: string | null;
    ownerUserId: string;
    title: string;
    triggerType: string;
    templateText: string | null;
  },
  eventData?: Record<string, any>
) {
  if (!trigger.listingId) {
    return prisma.aiTriggerRun.create({
      data: {
        triggerId: trigger.id,
        listingId: null,
        status: 'SKIPPED_EMPTY',
        summary: 'No listing attached to trigger.',
      },
    });
  }

  const listing = await prisma.expoListing.findUnique({
    where: { id: trigger.listingId },
    select: { id: true, userId: true, brandName: true, contactNumber: true, whatsappNumber: true },
  });
  if (!listing) {
    return prisma.aiTriggerRun.create({
      data: {
        triggerId: trigger.id,
        listingId: trigger.listingId,
        status: 'SKIPPED_EMPTY',
        summary: 'Listing not found.',
      },
    });
  }

  const ownerPhone = listing.whatsappNumber || listing.contactNumber || '';
  const { dateKey } = getIstNowParts();

  if (trigger.triggerType === 'WEEKDAY_SALES_SUMMARY') {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [invAgg, newLeads, totalCustomers] = await Promise.all([
      prisma.gstInvoice.aggregate({
        where: { listingId: listing.id, createdAt: { gte: since } },
        _count: { id: true },
        _sum: { grandTotal: true },
      }),
      prisma.expoEnquiry.count({ where: { listingId: listing.id, createdAt: { gte: since } } }),
      prisma.retailerCustomer.count({ where: { listingId: listing.id } }),
    ]);

    const billCount = invAgg._count.id || 0;
    const salesTotal = Number(invAgg._sum.grandTotal || 0).toFixed(2);
    const draftMsg =
      trigger.templateText?.trim() ||
      `Daily Summary for ${listing.brandName}: Last 24h bills: ${billCount} (₹${salesTotal}), New leads: ${newLeads}, Total CRM customers: ${totalCustomers}.`;

    return createDraftWithCard({
      trigger,
      summary: `Send daily sales summary to owner (${ownerPhone || 'WhatsApp'}): "${draftMsg}"`,
      toolName: 'send_whatsapp_message',
      args: {
        customerName: listing.brandName,
        customerPhone: ownerPhone,
        message: draftMsg,
      },
      dedupeKey: `weekday_summary_${dateKey}`,
    });
  }

  if (trigger.triggerType === 'PENDING_PAYMENT_FOLLOWUP') {
    const unpaid = await prisma.gstInvoice.findFirst({
      where: { listingId: listing.id, paymentStatus: { in: ['UNPAID', 'PENDING', 'PARTIAL'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, invoiceNumber: true, customerName: true, customerPhone: true, grandTotal: true },
    });
    if (!unpaid) {
      return prisma.aiTriggerRun.create({
        data: {
          triggerId: trigger.id,
          listingId: listing.id,
          status: 'SKIPPED_EMPTY',
          summary: 'No unpaid bills found for follow-up.',
        },
      });
    }
    const dedupeKey = `payment_followup_${unpaid.customerPhone}_${dateKey}`;
    const alreadyDrafted = await prisma.aiTriggerRun.findFirst({
      where: { listingId: listing.id, dedupeKey, status: 'DRAFTED' },
      select: { id: true },
    });
    if (alreadyDrafted) {
      return prisma.aiTriggerRun.create({
        data: {
          triggerId: trigger.id,
          listingId: listing.id,
          status: 'SKIPPED_EMPTY',
          dedupeKey,
          summary: `Already drafted follow-up for ${unpaid.customerName} today.`,
        },
      });
    }
    const draftMsg = (
      trigger.templateText?.trim() ||
      `Namaste {{name}}, gentle reminder from ${listing.brandName} regarding bill ${unpaid.invoiceNumber} (₹${Number(unpaid.grandTotal).toFixed(2)}). Please let us know if you need any help.`
    ).replace(/\{\{name\}\}/gi, unpaid.customerName || 'Customer');

    return createDraftWithCard({
      trigger,
      summary: `Payment follow-up draft for ${unpaid.customerName} (${unpaid.customerPhone}): "${draftMsg}"`,
      toolName: 'send_whatsapp_message',
      args: {
        customerName: unpaid.customerName,
        customerPhone: unpaid.customerPhone,
        message: draftMsg,
      },
      dedupeKey,
    });
  }

  if (trigger.triggerType === 'RENEWAL_REMINDER') {
    const ent = await resolveRetailerEntitlements({ userId: listing.userId, listingId: listing.id });
    const inRenewalWindow = Boolean(ent.isActive && ent.daysRemaining !== null && ent.daysRemaining <= 3);
    if (!inRenewalWindow) {
      return prisma.aiTriggerRun.create({
        data: {
          triggerId: trigger.id,
          listingId: listing.id,
          status: 'SKIPPED_EMPTY',
          summary: 'Subscription/trial is not within 3-day renewal window.',
        },
      });
    }
    const draftMsg =
      trigger.templateText?.trim() ||
      `Reminder for ${listing.brandName}: Your Tolee Retail CRM plan (${ent.daysRemaining} day(s) left) is nearing renewal. Renew in Retail Dashboard to avoid interruption.`;

    return createDraftWithCard({
      trigger,
      summary: `3-day renewal reminder draft (${ownerPhone || 'WhatsApp'}): "${draftMsg}"`,
      toolName: 'send_whatsapp_message',
      args: {
        customerName: listing.brandName,
        customerPhone: ownerPhone,
        message: draftMsg,
      },
      dedupeKey: `renewal_reminder_${dateKey}`,
    });
  }

  if (trigger.triggerType === 'REVIEW_REPLY') {
    const reviewer = String(eventData?.reviewerName || 'Customer');
    const draftMsg =
      trigger.templateText?.trim() ||
      `Thank you ${reviewer} for your valuable feedback for ${listing.brandName}! We look forward to serving you again.`;
    return createDraftWithCard({
      trigger,
      summary: `Review reply draft for ${reviewer}: "${draftMsg}"`,
      toolName: 'send_whatsapp_message',
      args: {
        customerName: reviewer,
        customerPhone: String(eventData?.customerPhone || ownerPhone),
        message: draftMsg,
      },
    });
  }

  if (trigger.triggerType === 'NEW_CUSTOMER_WELCOME') {
    const custName = String(eventData?.customerName || 'Friend');
    const custPhone = String(eventData?.customerPhone || ownerPhone);
    const draftMsg = (
      trigger.templateText?.trim() ||
      `Welcome ${custName}! Thank you for connecting with ${listing.brandName}. Reply here anytime for offers & bookings.`
    ).replace(/\{\{name\}\}/gi, custName);

    return createDraftWithCard({
      trigger,
      summary: `Welcome message draft for ${custName} (${custPhone}): "${draftMsg}"`,
      toolName: 'send_whatsapp_message',
      args: {
        customerName: custName,
        customerPhone: custPhone,
        message: draftMsg,
      },
    });
  }

  if (trigger.triggerType === 'NEW_ORDER_THANKYOU') {
    const custName = String(eventData?.customerName || 'Customer');
    const custPhone = String(eventData?.customerPhone || ownerPhone);
    const amountStr = eventData?.amount ? ` (₹${Number(eventData.amount).toFixed(2)})` : '';
    const draftMsg = (
      trigger.templateText?.trim() ||
      `Thank you ${custName} for your payment${amountStr} at ${listing.brandName}! We appreciate your business.`
    ).replace(/\{\{name\}\}/gi, custName);

    return createDraftWithCard({
      trigger,
      summary: `Thank-you receipt draft for ${custName} (${custPhone}): "${draftMsg}"`,
      toolName: 'send_whatsapp_message',
      args: {
        customerName: custName,
        customerPhone: custPhone,
        message: draftMsg,
      },
    });
  }

  return prisma.aiTriggerRun.create({
    data: {
      triggerId: trigger.id,
      listingId: trigger.listingId,
      status: 'SKIPPED_EMPTY',
      summary: `Unsupported triggerType: ${trigger.triggerType}`,
    },
  });
}

export async function runTriggerById(params: {
  triggerId: string;
  bypassQuietHours?: boolean;
  eventData?: Record<string, any>;
}) {
  const trigger = await prisma.aiTrigger.findUnique({ where: { id: params.triggerId } });
  if (!trigger) return { ok: false, error: 'Trigger not found' };
  if (!isTriggersEnabled(trigger.listingId)) {
    return { ok: false, error: 'Triggers feature flag is disabled for this shop' };
  }

  if (!params.bypassQuietHours && isQuietHoursIst(trigger.quietStartIst, trigger.quietEndIst)) {
    const run = await prisma.aiTriggerRun.create({
      data: {
        triggerId: trigger.id,
        listingId: trigger.listingId,
        status: 'SKIPPED_QUIET',
        summary: `Skipped during quiet hours (${trigger.quietStartIst}:00–${trigger.quietEndIst}:00 IST).`,
      },
    });
    return { ok: true, run };
  }

  const locked = await prisma.aiTrigger.updateMany({
    where: { id: trigger.id, isRunning: false },
    data: { isRunning: true },
  });
  if (locked.count === 0) {
    const run = await prisma.aiTriggerRun.create({
      data: {
        triggerId: trigger.id,
        listingId: trigger.listingId,
        status: 'SKIPPED_RUNNING',
        summary: 'Skipped because previous run is still active.',
      },
    });
    return { ok: true, run };
  }

  try {
    const run = await buildAndDraftTrigger(trigger, params.eventData);
    await prisma.aiTrigger.update({
      where: { id: trigger.id },
      data: { lastRunAt: new Date() },
    });
    return { ok: true, run };
  } catch (err: any) {
    const run = await prisma.aiTriggerRun.create({
      data: {
        triggerId: trigger.id,
        listingId: trigger.listingId,
        status: 'FAILED',
        summary: 'Trigger run failed.',
        error: String(err?.message || err).slice(0, 400),
      },
    });
    return { ok: false, run, error: run.error };
  } finally {
    await prisma.aiTrigger
      .update({
        where: { id: trigger.id },
        data: { isRunning: false },
      })
      .catch(() => {});
  }
}

export async function runScheduledAiTriggers() {
  const triggers = await prisma.aiTrigger.findMany({
    where: { enabled: true, kind: 'SCHEDULED' },
    take: 100,
  });

  const { hour, dayOfWeek } = getIstNowParts();
  const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
  const results: Array<{ id: string; status: string }> = [];

  for (const trig of triggers) {
    if (!isTriggersEnabled(trig.listingId)) continue;
    if (trig.triggerType === 'WEEKDAY_SALES_SUMMARY' && !isWeekday) continue;
    const targetHour = Number(String(trig.scheduleTimeIst || '09:00').split(':')[0]);
    if (Number.isFinite(targetHour) && targetHour !== hour) continue;

    const res = await runTriggerById({ triggerId: trig.id });
    if (res.run) results.push({ id: trig.id, status: res.run.status });
  }
  return results;
}

export async function fireAiTriggerEvent(params: {
  listingId: string;
  triggerType: 'NEW_ORDER_THANKYOU' | 'NEW_CUSTOMER_WELCOME' | 'REVIEW_REPLY';
  eventData: Record<string, any>;
}) {
  if (!isTriggersEnabled(params.listingId)) return;
  const triggers = await prisma.aiTrigger.findMany({
    where: {
      listingId: params.listingId,
      enabled: true,
      triggerType: params.triggerType,
    },
    take: 5,
  });
  for (const trig of triggers) {
    await runTriggerById({ triggerId: trig.id, eventData: params.eventData }).catch(() => {});
  }
}
