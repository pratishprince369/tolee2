import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  checkAndConsumeDailyCap,
  getAIConfig,
  selectModelRoute,
} from '@/lib/ai-gateway/muse-config';
import { handleAIManagerWhatsAppCommand } from '@/lib/aiManagerWhatsapp';
import { handleToleeOrAmbiguousInbox } from '@/lib/aiManagerInboxRouter';
import { requiresLiveWebSearch, searchAndGroundQuery } from '@/lib/web-search';
import { ToleeMem0Engine } from '@/lib/ai-gateway/mem0-service';
import { CentralAIEngine } from '@/lib/ai-gateway/central-engine';
import { normalizeIndicToRoman } from '@/lib/hindiTransliterate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SYSTEM_PROMPT = `You are Tolee AI Personal Manager, 24x7 — talk like a sharp, helpful human assistant, NOT a scripted bot.
Rules:
1. Default language: English (unless the user explicitly writes in Hindi or Marathi script). Keep replies crisp (1-3 sentences for normal replies).
2. Real data first, always. If you don't know or data isn't synced, say honestly ("I don't have that synced yet"). Never invent names, dates, numbers, failed counts, or messages.
3. NEVER use empty filler like "chat box khul chuka hai", "main ready hoon", "aap yahan kuch bhi pooch sakte hain", or "kya karna chahte hain?".
4. Remember user corrections across turns (e.g., if user says "lekin mene tolee chat ka bola hai", stay on Tolee Chat).
5. Know the difference: Tolee Chat (/chat DMs), WhatsApp (Evolution QR session), and this AI Manager chat are THREE separate systems.
6. Tolee AI Manager HAS live integration with WhatsApp (/api/whatsapp/*), Tolee Chat (/api/tolee/chat/inbox), and Tolee Songs (/songs). NEVER say you lack access to them.
7. WhatsApp safety rules: NEVER auto-shoot after a status check (on disconnect -> QR -> "Yes", only guide/generate QR). For rewrite preview requests, reply directly with 3 numbered samples ("1. ...", "2. ...", "3. ...") for approval before any shoot; never call a send tool during preview.`;

function needsToolExecution(message: string): boolean {
  const q = normalizeIndicToRoman(message || '').toLowerCase();
  return /\b(song|songs|gana|gaana|geet|music|play|bajao|chalao|sunao|suno|band\s*karo|rok\s*do|ruko|pause|resume|phir\s*se\s*chalao|wapas\s*chalao|stop\s*(?:the\s*)?(?:song|music)|tolee songs|tolee chat|send message|message bhejo|reply in chat|create post|publish|post banao|reel banao|generate image|image banao|video banao|reminder|yaad dilana|yaad dilao|schedule|calendar|crm|contact add|task banao|my tasks|my reminders|my posts|my groups|my messages|my chat|my balance|birthdays|finance|browse|competitor|backlink)\b|गाना|गीत|सॉन्ग|म्यूजिक|बजाओ|चलाओ|प्ले|बंद|रोक|पॉज़|पॉज/i.test(
    q
  );
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const email = session?.user?.email;
    if (!email) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const message = String(body.message || '').trim();
    const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
    const mediaAttachment = body.mediaAttachment;
    const hasImage = Boolean(
      mediaAttachment?.url &&
        (/\.(png|jpe?g|webp|gif)(\?|$)/i.test(mediaAttachment.url) ||
          String(mediaAttachment.type || '').startsWith('image') ||
          String(mediaAttachment.url).startsWith('data:image'))
    );

    if (!message && !mediaAttachment?.url && !mediaAttachment?.content) {
      return NextResponse.json({ success: false, error: 'Message is required' }, { status: 400 });
    }

    // Enforce per-user daily cap
    const cap = checkAndConsumeDailyCap(user.id);
    if (!cap.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Daily free-tier limit (${cap.limit} messages/day) reached. Kal dobara try karein.`,
        },
        { status: 429 }
      );
    }

    const cfg = getAIConfig();
    if (cfg.apiKeys.length === 0) {
      return NextResponse.json({ success: false, error: 'AI abhi available nahi hai' }, { status: 503 });
    }

    const inputMode = body.inputMode === 'voice' ? 'voice' : 'text';
    const normalizedMessage = normalizeIndicToRoman(message);
    console.info('[AI_MANAGER_ROUTE]', {
      inputMode,
      rawLength: message.length,
      normalizedPreview: normalizedMessage.slice(0, 60),
    });

    // 0. Tolee Chat inbox & ambiguous "chat" clarification (NEVER route Tolee Chat to WhatsApp)
    const toleeInboxResult = await handleToleeOrAmbiguousInbox({ userId: user.id, text: normalizedMessage || message, history });
    if (toleeInboxResult?.handled) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: 'TOKEN', text: toleeInboxResult.response })}\n\n`)
          );
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'DONE',
                verified: toleeInboxResult.verified,
                failed: toleeInboxResult.failed,
                failReason: toleeInboxResult.failReason,
                interactiveAction: toleeInboxResult.interactiveAction,
              })}\n\n`
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // 1. WhatsApp Muse flow handoff
    const waResult = await handleAIManagerWhatsAppCommand({ userId: user.id, text: normalizedMessage || message, history });
    if (waResult?.handled) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: 'TOKEN', text: waResult.response })}\n\n`)
          );
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'DONE',
                verified: waResult.verified,
                failed: waResult.failed,
                failReason: waResult.failReason,
                interactiveAction: waResult.interactiveAction,
              })}\n\n`
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // 2. Tool-heavy / ApprovalEngine / Media generation requests -> CentralAIEngine
    if (needsToolExecution(message)) {
      const result = await CentralAIEngine.execute({
        message,
        history,
        userId: user.id,
        userEmail: email,
        clientISO: body.clientLocalISO,
        timeZone: body.timeZone,
        mediaAttachment,
      });

      if (user.id && message) {
        ToleeMem0Engine.extractAndStoreMemories(user.id, message, result.content).catch(() => {});
      }

      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: 'TOKEN', text: result.content })}\n\n`)
          );
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'DONE',
                verified: Boolean(result.interactiveAction && (result as any).success !== false),
                interactiveAction: result.interactiveAction,
                approvalPayload:
                  result.interactiveAction?.type === 'APPROVAL_REQUEST'
                    ? result.interactiveAction.payload
                    : (result as any).approvalPayload,
                browserSession:
                  (result as any).browserSession ||
                  (result.interactiveAction?.type === 'BROWSER_SESSION' ? result.interactiveAction.payload : undefined),
                taskRecord:
                  (result as any).taskRecord ||
                  (result.interactiveAction?.type === 'OPENMUSE_TASK' ? result.interactiveAction.payload : undefined),
              })}\n\n`
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // 3. Fast / Primary / Vision SSE streaming directly from NVIDIA NIM / Muse-compatible endpoint
    const route = selectModelRoute(message, hasImage);

    // Parallel: recall user Mem0 context + live web search if needed
    const [memories, webGround] = await Promise.all([
      prisma.aIMemory
        .findMany({ where: { userId: user.id }, orderBy: { updatedAt: 'desc' }, take: 8 })
        .catch(() => []),
      requiresLiveWebSearch(message) || /\b(aaj|today|news|khabar|competitor|price|trend)\b/i.test(message)
        ? searchAndGroundQuery(message).catch(() => null)
        : Promise.resolve(null),
    ]);

    const memoryContext =
      memories.length > 0
        ? `\n\n[USER MEMORY]:\n${memories.map((m) => `- ${m.key}: ${m.value}`).join('\n')}`
        : '';

    const webContext = webGround?.context
      ? `\n\n[LIVE WEB SEARCH (${new Date().toISOString().slice(0, 10)})]:\n${webGround.context}\nAlways mention the date and source URLs from above.`
      : '';

    const docContext = mediaAttachment?.content
      ? `\n\n[UPLOADED DOCUMENT (${mediaAttachment.name || 'file'})]:\n${String(mediaAttachment.content).slice(0, 12000)}`
      : '';

    const userContent: any = hasImage
      ? [
          { type: 'text', text: message || 'Describe and analyze this image.' },
          { type: 'image_url', image_url: { url: mediaAttachment.url } },
        ]
      : message;

    const olderHistory = history.slice(0, -6);
    const tailHistory = history.slice(-6);
    const historySummary =
      olderHistory.length > 0
        ? `\n\n[EARLIER CONTEXT SUMMARY]: ${olderHistory
            .map((m: any) => `${m.role === 'assistant' ? 'A' : 'U'}: ${String(m.content || '').replace(/\s+/g, ' ').slice(0, 90)}`)
            .join(' | ')}`
        : '';

    const apiMessages = [
      { role: 'system', content: `${SYSTEM_PROMPT}${memoryContext}${webContext}${docContext}${historySummary}` },
      ...tailHistory.map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') })),
      { role: 'user', content: userContent },
    ];

    const { getKeyForModel } = await import('@/lib/ai-gateway/muse-config');
    const modelsToTry = hasImage ? [cfg.primaryModel] : [route.model, cfg.fastModel, cfg.secondFallbackModel];
    let upstreamRes: Response | null = null;
    for (const model of Array.from(new Set(modelsToTry))) {
      const resolved = getKeyForModel(model, cfg);
      if (!resolved) continue;
      const { apiKey, keyName } = resolved;
      console.info(`[AI_MANAGER_MODEL] model=${model} keyName=${keyName}`);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: apiMessages,
              temperature: 0.4,
              max_tokens: route.maxTokens,
              stream: true,
              chat_template_kwargs: { enable_thinking: false },
            }),
            signal: AbortSignal.timeout(30000),
          });
          if (res.status === 401) {
            console.error(`[AI_MANAGER_MODEL] key invalid for ${model} (${keyName})`);
            break;
          }
          if (res.status === 429 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1000));
            continue;
          }
          if (res.ok && res.body) {
            upstreamRes = res;
            break;
          }
          break;
        } catch {
          break;
        }
      }
      if (upstreamRes) break;
    }

    if (!upstreamRes || !upstreamRes.body) {
      return NextResponse.json({ success: false, error: 'AI abhi available nahi hai' }, { status: 503 });
    }

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let fullText = '';

    const sseStream = new ReadableStream({
      async start(controller) {
        const reader = upstreamRes!.body!.getReader();
        let buffer = '';
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const payload = trimmed.slice(5).trim();
              if (payload === '[DONE]') continue;
              try {
                const parsed = JSON.parse(payload);
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === 'string' && delta.length > 0) {
                  fullText += delta;
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'TOKEN', text: delta })}\n\n`));
                }
              } catch {}
            }
          }
        } finally {
          const { enforceNoUnverifiedClaim } = await import('@/lib/ai-gateway/factualGuardrail');
          const guard = enforceNoUnverifiedClaim({
            turnId: `stream_${Date.now()}`,
            userId: user.id,
            replyText: fullText,
            toolExecuted: false,
          });
          if (user.id && message && fullText && !guard.blocked) {
            ToleeMem0Engine.extractAndStoreMemories(user.id, message, fullText).catch(() => {});
          }
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'DONE',
                verified: false,
                ...(guard.blocked ? { replaceText: guard.text, blockedRule: guard.matchedRule } : {}),
              })}\n\n`
            )
          );
          controller.close();
        }
      },
    });

    return new Response(sseStream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (err: any) {
    console.error('[POST /api/ai-manager/stream]:', err);
    return NextResponse.json({ success: false, error: 'AI abhi available nahi hai' }, { status: 500 });
  }
}
