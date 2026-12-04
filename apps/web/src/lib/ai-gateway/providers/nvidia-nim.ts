import { AIProvider, AIRequestOptions, AICompletionResult, AIStreamChunk } from '../types';
import { getAIConfig } from '../muse-config';

export class NvidiaNIMProvider implements AIProvider {
  readonly name = 'NVIDIA NIM Frontier Cluster';
  readonly type = 'nvidia' as const;

  private getKeyPool(): string[] {
    return getAIConfig().apiKeys;
  }

  private getRandomKey(): string {
    const pool = this.getKeyPool();
    return pool[Math.floor(Math.random() * pool.length)] || '';
  }

  /**
   * Health Check: GET /v1/models against NVIDIA NIM
   */
  async isAvailable(): Promise<boolean> {
    const key = this.getRandomKey();
    if (!key) return false;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const res = await fetch('https://integrate.api.nvidia.com/v1/models', {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}` },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      return res.ok;
    } catch {
      return true;
    }
  }

  async generateText(options: AIRequestOptions): Promise<AICompletionResult> {
    const startTime = Date.now();
    const cfg = getAIConfig();
    const candidateModels = [
      options.model,
      cfg.primaryModel,
      cfg.fastModel,
      cfg.secondFallbackModel,
    ].filter(Boolean) as string[];

    const keys = this.getKeyPool();
    let lastError: any = null;

    for (const model of candidateModels.slice(0, 2)) {
      for (const apiKey of keys.slice(0, 2)) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 7000); // Fail-fast: 7 seconds per attempt

          const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
              Accept: 'application/json',
            },
            body: JSON.stringify({
              model,
              messages: options.messages.map((m) => ({ role: m.role, content: m.content })),
              temperature: options.temperature ?? 0.2,
              top_p: 0.9,
              max_tokens: options.maxTokens ?? 2048,
              stream: false,
            }),
            signal: options.signal || controller.signal,
          });

          clearTimeout(timeoutId);

          if (!response.ok) {
            const err = await response.text().catch(() => 'NVIDIA error');
            lastError = new Error(`NVIDIA NIM (${response.status}): ${err}`);
            continue;
          }

          const data = await response.json();
          const text = data.choices?.[0]?.message?.content || '';

          if (text && text.trim()) {
            return {
              text,
              provider: 'nvidia',
              model,
              tokensUsed: data.usage
                ? {
                    promptTokens: data.usage.prompt_tokens || 0,
                    completionTokens: data.usage.completion_tokens || 0,
                    totalTokens: data.usage.total_tokens || 0,
                  }
                : undefined,
              latencyMs: Date.now() - startTime,
            };
          }
        } catch (err: any) {
          lastError = err;
        }
      }
    }

    throw lastError || new Error('All NVIDIA NIM API keys and models failed to generate a response.');
  }

  async streamText(
    options: AIRequestOptions,
    onChunk: (chunk: AIStreamChunk) => void
  ): Promise<AICompletionResult> {
    const startTime = Date.now();
    const model = options.model || 'meta/llama-3.2-11b-vision-instruct';
    const keys = this.getKeyPool();

    for (const apiKey of keys.slice(0, 2)) {
      try {
        const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            model,
            messages: options.messages.map((m) => ({ role: m.role, content: m.content })),
            temperature: options.temperature ?? 0.7,
            top_p: 0.9,
            max_tokens: options.maxTokens ?? 2048,
            stream: true,
          }),
          signal: options.signal,
        });

        if (!response.ok || !response.body) {
          continue;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let fullText = '';
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const dataStr = trimmed.replace(/^data:\s*/, '');
            if (dataStr === '[DONE]') {
              onChunk({ text: '', done: true, provider: 'nvidia', model });
              continue;
            }

            try {
              const parsed = JSON.parse(dataStr);
              const delta = parsed.choices?.[0]?.delta?.content || '';
              if (delta) {
                fullText += delta;
                onChunk({
                  text: delta,
                  done: false,
                  provider: 'nvidia',
                  model,
                });
              }
            } catch {
              // ignore malformed SSE line
            }
          }
        }

        onChunk({ text: '', done: true, provider: 'nvidia', model });

        return {
          text: fullText,
          provider: 'nvidia',
          model,
          latencyMs: Date.now() - startTime,
        };
      } catch {
        continue;
      }
    }

    // Fallback to non-streaming if stream drops
    return this.generateText(options);
  }
}
