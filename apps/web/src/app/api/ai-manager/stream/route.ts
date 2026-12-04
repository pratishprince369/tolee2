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
import { requiresLiveWebSearch, searchAndGroundQuery } from '@/lib/web-search';
import { ToleeMem0Engine } from '@/lib/ai-gateway/mem0-service';
import { CentralAIEngine } from '@/lib/ai-gateway/central-engine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SYSTEM_PROMPT = `You are Tolee AI Personal Manager, 24x7.
User jis language me bole — Hinglish, Hindi, Marathi ya English — usi me jawab do. Hinglish Roman script by default.
Helpful, concise, kabhi facts invent mat karo.
IMPORTANT: Tolee AI Manager HAS full live integration with:
1. WhatsApp (/api/whatsapp/* tools: status, QR, shoot, report)
2. Tolee Songs & Music Player (/songs catalog search & audio playback)
3. Tolee Chat (/chat read & reply)
NEVER say "mere paas WhatsApp integration nahi hai", "mere paas music player / Tolee songs / chat ka access nahi hai", "main connect nahi kar sakti", or "main sirf text mein baat kar sakti hoon".
Never fake status, numbers, dates, or tool outputs. If a tool fails, say "check nahi ho paya, dobara try karo" honestly.`;

function needsToolExecution(message: string): boolean {
  const q = (message || '').toLowerCase();
  return /\b(song|songs|gana|gaana|music|play|bajao|chalao|sunao|suno|tolee songs|tolee chat|send message|message bhejo|reply in chat|create post|publish|post banao|reel banao|generate image|image banao|video banao|reminder|yaad dilana|yaad dilao|schedule|calendar|crm|contact add|task banao|my tasks|my reminders|my posts|my groups|my messages|my chat|my balance|birthdays|finance|browse|competitor|backlink)\b|गाना|सॉन्ग|म्यूजिक|बजाओ|चलाओ/i.test(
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

    // 1. WhatsApp Muse flow handoff
    const waResult = await handleAIManagerWhatsAppCommand({ userId: user.id, text: message, history });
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

    const apiMessages = [
      { role: 'system', content: `${SYSTEM_PROMPT}${memoryContext}${webContext}${docContext}` },
      ...history.map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') })),
      { role: 'user', content: userContent },
    ];

    const { isAISDKEnabled, streamWithVercelAISDK } = await import('@/lib/ai-gateway/vercel-ai-sdk');
    if (isAISDKEnabled()) {
      const sdkStream = await streamWithVercelAISDK({
        userId: user.id,
        message,
        systemPrompt: `${SYSTEM_PROMPT}${memoryContext}${webContext}${docContext}`,
        history,
        userContent,
        hasImage,
        route,
        remainingToday: cap.remaining,
      });
      if (sdkStream) {
        return sdkStream.response;
      }
    }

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
          if (user.id && message && fullText) {
            ToleeMem0Engine.extractAndStoreMemories(user.id, message, fullText).catch(() => {});
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'DONE' })}\n\n`));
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
