import { streamText } from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { getAIConfig, getKeyForModel, type RouteTier } from '@/lib/ai-gateway/muse-config';
import { ToleeMem0Engine } from '@/lib/ai-gateway/mem0-service';

export function isAISDKEnabled(): boolean {
  return process.env.AI_SDK_ENABLED === 'true';
}

export async function streamWithVercelAISDK(params: {
  userId: string;
  message: string;
  systemPrompt: string;
  history: Array<{ role: string; content: string }>;
  userContent: any;
  hasImage: boolean;
  route: { tier: RouteTier; model: string; maxTokens: number };
  remainingToday: number;
}): Promise<{ response: Response; model: string; firstTokenMs?: number } | null> {
  const cfg = getAIConfig();
  const modelsToTry = Array.from(
    new Set(params.hasImage ? [cfg.primaryModel] : [params.route.model, cfg.fastModel, cfg.secondFallbackModel])
  );

  for (const modelId of modelsToTry) {
    const resolved = getKeyForModel(modelId, cfg);
    if (!resolved) continue;
    const { apiKey, keyName } = resolved;
    console.info(`[AI_MANAGER_SDK] model=${modelId} keyName=${keyName}`);

    try {
      const provider = createOpenAICompatible({
        name: 'tolee-nim',
        baseURL: cfg.baseUrl,
        apiKey,
      });

      const messages: any[] = [
        ...params.history.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || ''),
        })),
        { role: 'user', content: params.userContent },
      ];

      const startedAt = Date.now();
      const result = streamText({
        model: provider.chatModel(modelId),
        system: params.systemPrompt,
        messages,
        temperature: 0.4,
        maxOutputTokens: params.route.maxTokens,
      });

      const reader = result.textStream.getReader();
      const firstChunk = await reader.read();
      if (firstChunk.done && !firstChunk.value) {
        continue;
      }

      const firstTokenMs = Date.now() - startedAt;
      const encoder = new TextEncoder();
      let fullText = firstChunk.value || '';

      const sseStream = new ReadableStream({
        async start(controller) {
          try {
            if (firstChunk.value) {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ type: 'TOKEN', text: firstChunk.value })}\n\n`)
              );
            }
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                fullText += value;
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'TOKEN', text: value })}\n\n`));
              }
            }
            if (params.userId && params.message && fullText.trim()) {
              ToleeMem0Engine.extractAndStoreMemories(params.userId, params.message, fullText).catch(() => {});
            }
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  type: 'DONE',
                  model: modelId,
                  tier: params.route.tier,
                  remainingToday: params.remainingToday,
                  sdk: 'vercel-ai-v7',
                })}\n\n`
              )
            );
          } catch (err) {
            console.error('[AI_MANAGER_SDK] Stream error:', err);
          } finally {
            controller.close();
          }
        },
      });

      return {
        model: modelId,
        firstTokenMs,
        response: new Response(sseStream, {
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          },
        }),
      };
    } catch (err: any) {
      const status = err?.statusCode || err?.status;
      if (status === 401) {
        console.error(`[AI_MANAGER_SDK] key invalid for ${modelId} (${keyName})`);
      }
      continue;
    }
  }

  return null;
}
