import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyExpoListingAccess } from '@/lib/expoListingAuth';
import { getAIConfig } from '@/lib/ai-gateway/muse-config';
import {
  MUTATING_TOOLS,
  READ_ONLY_TOOLS,
  RETAILER_AI_TOOL_DEFINITIONS,
  executeRetailerAiTool,
} from '@/lib/retailerAiTools';
import { translate } from '@/lib/i18n';
import { getUserPreferredLanguage } from '@/lib/i18n/server';
import { enforceNoUnverifiedClaim } from '@/lib/ai-gateway/factualGuardrail';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

function formatPendingSummary(toolName: string, args: any): string {
  switch (toolName) {
    case 'add_product':
      return `Add Product: "${args.name}" — ₹${args.price}${args.imageUrl ? ' (with attached photo)' : ''} → Microsite par publish hoga.`;
    case 'update_product_price':
      return `Update Product Price: "${args.productName || args.productId}" → ₹${args.newPrice} (Microsite + Products me update hoga).`;
    case 'delete_product':
      return `Delete Product: "${args.productName || args.productId}" (will be removed from Microsite & Products).`;
    case 'manage_gallery':
      return args.mode === 'add'
        ? `Add Photo to Gallery${args.title ? `: "${args.title}"` : ''}.`
        : `Remove Gallery Item (${args.galleryId}).`;
    case 'update_offer_or_pricing':
      return `Update Offer/Pricing: ${JSON.stringify(args)}`;
    case 'send_whatsapp_message':
      return args.target === 'all_customers'
        ? `Send WhatsApp Message to ALL shop customers:\n"${args.message}"`
        : `Send WhatsApp Message to ${args.customerName || ''} (${args.customerPhone}):\n"${args.message}"`;
    case 'issue_and_send_scratch_card':
      return args.target === 'all_customers'
        ? `Issue & Send Scratch Card via WhatsApp to ALL shop customers.`
        : `Issue & Send Scratch Card via WhatsApp to ${args.customerName || ''} (${args.customerPhone}).`;
    case 'create_and_send_gst_bill':
      return `Create GST Bill & Send PDF on WhatsApp to ${args.customerName} (${args.customerPhone}) — Items: ${(args.items || [])
        .map((i: any) => `${i.name} x${i.quantity} @ ₹${i.rate}`)
        .join(', ')}`;
    default:
      return `${toolName}: ${JSON.stringify(args)}`;
  }
}

function formatReceiptText(toolName: string, result: any): string {
  if (!result?.success) {
    return `Nahi ho paya: ${result?.error || 'Unknown error'}`;
  }
  switch (toolName) {
    case 'add_product':
      return `Done ✓ Product "${result.name}" (₹${result.price}) add ho gaya aur microsite par live hai.\n• Product ID: ${result.productId}\n• Microsite: ${result.micrositeUrl}`;
    case 'update_product_price':
      return `Done ✓ "${result.name}" ka price ₹${result.oldPrice} se ₹${result.newPrice} update ho gaya.\n• Product ID: ${result.productId}\n• Microsite: ${result.micrositeUrl}`;
    case 'delete_product':
      return `Done ✓ Product "${result.name}" delete ho gaya (ID: ${result.deletedProductId}).`;
    case 'manage_gallery':
      return result.galleryId
        ? `Done ✓ Gallery me photo add ho gayi (ID: ${result.galleryId}).\n• Microsite: ${result.micrositeUrl}`
        : `Done ✓ Gallery item remove ho gaya (ID: ${result.removedGalleryId}).`;
    case 'update_offer_or_pricing':
      return `Done ✓ Offer/Pricing update ho gaya (${result.offerLabel}, ₹${result.expoPrice}).\n• Microsite: ${result.micrositeUrl}`;
    case 'send_whatsapp_message':
      return result.messageId
        ? `Done ✓ WhatsApp message bhej diya gaya (${result.recipient}).\n• Message ID: ${result.messageId}`
        : `Done ✓ WhatsApp shoot complete: ${result.sent} Sent, ${result.failed} Failed.\n• Message IDs: ${(result.messageIds || []).join(', ')}`;
    case 'issue_and_send_scratch_card':
      return `Done ✓ Scratch Card issue & send (${result.sentCount}/${result.total}).\n${(result.results || [])
        .map((r: any) => `• ${r.phone}: Code ${r.claimCode}${r.messageId ? ` (Msg ID: ${r.messageId})` : ` (Failed: ${r.error})`}`)
        .join('\n')}`;
    case 'create_and_send_gst_bill':
      return `Done ✓ GST Bill ${result.invoiceNumber} (₹${Number(result.grandTotal).toFixed(2)}) ban gaya aur WhatsApp par PDF bhej diya gaya.\n• Message ID: ${result.messageId}\n• PDF: ${result.pdfUrl}`;
    default:
      return `Done ✓ ${JSON.stringify(result)}`;
  }
}

async function callNimWithTools(messages: any[], hasImage = false) {
  const cfg = getAIConfig();
  // Speed Track (Harness2 L2): text-only tool turns use fastModel (lightning-30b); image turns use primaryModel (super-vl-120b)
  const models = (
    hasImage
      ? [cfg.primaryModel, cfg.fastModel, cfg.secondFallbackModel]
      : [cfg.fastModel, cfg.primaryModel, cfg.secondFallbackModel]
  ).filter(Boolean);
  const keys = cfg.apiKeys;
  if (keys.length === 0) {
    throw new Error('NVIDIA NIM API key is not configured.');
  }

  let lastErr: any = null;
  for (const model of models) {
    for (const key of keys.slice(0, 3)) {
      try {
        const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model,
            messages,
            tools: RETAILER_AI_TOOL_DEFINITIONS,
            tool_choice: 'auto',
            temperature: 0.2,
            max_tokens: 1500,
          }),
          signal: AbortSignal.timeout(18000),
        });
        if (!res.ok) {
          lastErr = new Error(`NIM ${res.status}: ${await res.text().catch(() => '')}`);
          continue;
        }
        const data = await res.json();
        const choice = data?.choices?.[0]?.message;
        if (choice) return { choice, model };
      } catch (e: any) {
        lastErr = e;
      }
    }
  }
  throw lastErr || new Error('All AI models failed.');
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = String(searchParams.get('listingId') || '').trim();
    if (!listingId) return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });

    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });

    const messages = await prisma.retailerAiMessage.findMany({
      where: { listingId },
      orderBy: { createdAt: 'asc' },
      take: 60,
    });
    return NextResponse.json({ success: true, messages }, { headers: NO_STORE_HEADERS });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load chat' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const listingId = String(searchParams.get('listingId') || '').trim();
    if (!listingId) return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });

    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });

    await prisma.retailerAiMessage.deleteMany({ where: { listingId } });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to clear chat' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const listingId = String(body.listingId || '').trim();
    if (!listingId) return NextResponse.json({ success: false, error: 'listingId required' }, { status: 400 });

    const access = await verifyExpoListingAccess(listingId);
    if (!access.allowed || !access.listing) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }
    const userId = access.userId;
    const lang = await getUserPreferredLanguage(userId);

    // 1. Handle explicit Confirm / Cancel of a pendingAction
    if (body.cancelMessageId) {
      await prisma.retailerAiMessage.updateMany({
        where: { id: String(body.cancelMessageId), listingId },
        data: { pendingAction: null as any },
      });
      const reply = await prisma.retailerAiMessage.create({
        data: { listingId, userId, role: 'assistant', content: translate(lang, 'retailAi.cancelled') },
      });
      return NextResponse.json({ success: true, message: reply });
    }

    if (body.confirmMessageId) {
      const targetMsg = await prisma.retailerAiMessage.findFirst({
        where: { id: String(body.confirmMessageId), listingId },
      });
      const pending = targetMsg?.pendingAction as any;
      if (!targetMsg || !pending?.toolName) {
        return NextResponse.json({ success: false, error: 'Pending action not found or already processed.' }, { status: 404 });
      }
      const result = await executeRetailerAiTool(listingId, pending.toolName, pending.args || {});
      await prisma.retailerAiMessage.update({
        where: { id: targetMsg.id },
        data: { actionConfirmed: true, pendingAction: null as any },
      });
      const receiptMsg = await prisma.retailerAiMessage.create({
        data: {
          listingId,
          userId,
          role: 'assistant',
          content: formatReceiptText(pending.toolName, result),
          toolCalls: [{ name: pending.toolName, args: pending.args, receipt: result }],
        },
      });
      return NextResponse.json({ success: true, message: receiptMsg, mutated: Boolean(result?.success), section: result?.section });
    }

    // 2. Normal user message
    const userText = String(body.message || '').trim();
    const imageUrl = body.imageUrl ? String(body.imageUrl).trim() : null;
    if (!userText && !imageUrl) {
      return NextResponse.json({ success: false, error: 'Message or image required.' }, { status: 400 });
    }

    await prisma.retailerAiMessage.create({
      data: {
        listingId,
        userId,
        role: 'user',
        content: userText || '[Photo attached]',
        imageUrl,
      },
    });

    const recentHistory = await prisma.retailerAiMessage.findMany({
      where: { listingId },
      orderBy: { createdAt: 'desc' },
      take: 12,
    });
    const orderedHistory = recentHistory.reverse();
    const olderHistory = orderedHistory.slice(0, -6);
    const tailHistory = orderedHistory.slice(-6);
    const historySummary =
      olderHistory.length > 0
        ? `\n[EARLIER CONTEXT SUMMARY]: ${olderHistory
            .map((m) => `${m.role === 'assistant' ? 'A' : 'U'}: ${String(m.content || '').replace(/\s+/g, ' ').slice(0, 90)}`)
            .join(' | ')}`
        : '';
    const todayIso = new Date().toISOString().slice(0, 10);

    const systemPrompt = `You are the Retail AI Manager for "${access.listing.brandName}" (listingId: ${listingId}) inside Tolee Retailer Dashboard.
STRICT RULES:
1. Language: Reply in English by default unless the shop owner explicitly writes in Hindi or Marathi script. Keep replies crisp (1-3 lines).
2. Scope: ONLY this shop ("${access.listing.brandName}"). Never mention or access any other shop.
3. Truthfulness & Batching: NEVER guess prices, scan counts, GSTIN, customer phone numbers, or WhatsApp connection status. Call read-only tools immediately and batch independent read-only tool calls in one round when multiple facts are needed.
4. Attached Photo: ${imageUrl ? `The owner attached this uploaded photo URL: ${imageUrl}. Pass this exact URL as imageUrl/mediaUrl if adding a product or gallery photo.` : 'No photo attached in this turn.'}
5. Mutating Actions (add_product, update_product_price, delete_product, manage_gallery, update_offer_or_pricing, send_whatsapp_message, issue_and_send_scratch_card, create_and_send_gst_bill): Call the tool with exact parameters so the system can show a Confirmation Card before executing. NEVER claim an action is "done" before confirmation and receipt.
   - For discounts/offers, call update_offer_or_pricing with offerLabel (and expoPrice if provided).
   - For "today's customers", call list_customers_and_leads with todayOnly=true (today is ${todayIso}).
6. Disconnect Honesty: If WhatsApp is disconnected (check via get_shop_overview), inform the owner clearly using "${translate(lang, 'retailAi.connectWhatsappPrompt')}" instead of claiming any send.
7. Never invent a GSTIN or price — if missing, ask the owner.${historySummary}`;

    const hasAnyImage = Boolean(imageUrl || tailHistory.some((m) => m.role === 'user' && m.imageUrl));
    const llmMessages: any[] = [
      { role: 'system', content: systemPrompt },
      ...tailHistory.map((m) => {
        if (m.role === 'user' && m.imageUrl) {
          return {
            role: 'user',
            content: [
              { type: 'text', text: `${m.content}\n[Attached imageUrl: ${m.imageUrl}]` },
              { type: 'image_url', image_url: { url: m.imageUrl } },
            ],
          };
        }
        return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content };
      }),
    ];

    const executedTools: Array<{ name: string; args: any; receipt: any }> = [];
    let pendingAction: { toolName: string; args: any; summary: string } | null = null;
    let finalText = '';

    for (let round = 0; round < 4; round++) {
      const { choice } = await callNimWithTools(llmMessages, hasAnyImage);
      const toolCalls = Array.isArray(choice.tool_calls) ? choice.tool_calls : [];

      if (toolCalls.length === 0) {
        finalText = String(choice.content || '').trim();
        break;
      }

      llmMessages.push({
        role: 'assistant',
        content: choice.content || '',
        tool_calls: toolCalls,
      });

      let hitMutating = false;
      for (const tc of toolCalls) {
        const fnName = tc.function?.name;
        let parsedArgs: any = {};
        try {
          parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          parsedArgs = {};
        }

        if (MUTATING_TOOLS.has(fnName)) {
          // Pre-check WhatsApp / GSTIN before even asking confirmation if possible
          if (['send_whatsapp_message', 'issue_and_send_scratch_card', 'create_and_send_gst_bill'].includes(fnName)) {
            const ov = await executeRetailerAiTool(listingId, 'get_shop_overview', {});
            if (!ov.whatsappConnected) {
              finalText = translate(lang, 'retailAi.connectWhatsappPrompt');
              hitMutating = true;
              break;
            }
            if (fnName === 'create_and_send_gst_bill' && !ov.gstin) {
              finalText = translate(lang, 'retailAi.missingGstinPrompt');
              hitMutating = true;
              break;
            }
          }
          if (imageUrl && fnName === 'add_product' && !parsedArgs.imageUrl) parsedArgs.imageUrl = imageUrl;
          if (imageUrl && fnName === 'manage_gallery' && !parsedArgs.mediaUrl) parsedArgs.mediaUrl = imageUrl;

          pendingAction = {
            toolName: fnName,
            args: parsedArgs,
            summary: formatPendingSummary(fnName, parsedArgs),
          };
          finalText = `Confirm karein:\n${pendingAction.summary}`;
          hitMutating = true;
          break;
        }

        if (READ_ONLY_TOOLS.has(fnName)) {
          const result = await executeRetailerAiTool(listingId, fnName, parsedArgs);
          executedTools.push({ name: fnName, args: parsedArgs, receipt: result });
          llmMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(result),
          });
        }
      }

      if (hitMutating) break;
    }

    if (!finalText) {
      finalText = translate(lang, 'retailAi.readyFallback');
    }

    if (executedTools.length === 0 && !pendingAction) {
      const guard = enforceNoUnverifiedClaim({
        turnId: `retail_${Date.now()}`,
        userId,
        replyText: finalText,
        toolExecuted: false,
      });
      if (guard.blocked) finalText = guard.text;
    }

    const savedAssistant = await prisma.retailerAiMessage.create({
      data: {
        listingId,
        userId,
        role: 'assistant',
        content: finalText,
        toolCalls: executedTools.length > 0 ? executedTools : undefined,
        pendingAction: pendingAction ? (pendingAction as any) : undefined,
      },
    });

    return NextResponse.json({ success: true, message: savedAssistant }, { headers: NO_STORE_HEADERS });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/ai-manager]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Retail AI Manager error' }, { status: 500 });
  }
}
