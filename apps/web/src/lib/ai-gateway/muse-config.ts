/**
 * Config-driven AI Model Layer for Tolee AI Manager (NVIDIA NIM + Muse-ready).
 *
 * TODO (Paid Production Switch):
 * Set AI_PAID_PROVIDER_ENABLED=true, AI_API_BASE_URL=https://api.meta.ai/v1,
 * AI_MODEL_PRIMARY=muse-spark-1.3, and NVIDIA_NIM_API_KEY=<paid_key> in Vercel env vars.
 * Zero code changes required to switch providers.
 */

export interface AIConfig {
  baseUrl: string;
  apiKeys: string[];
  primaryModel: string;
  fastModel: string;
  secondFallbackModel: string;
  primaryKey?: string;
  fastKey?: string;
  secondFallbackKey?: string;
  dailyUserCap: number;
  isPaidProvider: boolean;
}

export function getAIConfig(): AIConfig {
  const keys = [
    process.env.NVIDIA_NIM_API_KEY,
    process.env.NVIDIA_API_KEY,
    process.env.NVIDIA_LLM_KEY,
    process.env.NVIDIA_API_KEY_2,
    process.env.NVIDIA_API_KEY_3,
    process.env.NVIDIA_API_KEY_4,
    process.env.NVIDIA_API_KEY_5,
    process.env.MUSE_API_KEY,
  ].filter((k): k is string => Boolean(k && k.trim()));

  const primaryKey = process.env.AI_MODEL_PRIMARY_KEY?.trim() || undefined;
  const fastKey = process.env.AI_MODEL_FALLBACK_KEY?.trim() || undefined;
  const secondFallbackKey = process.env.AI_MODEL_SECOND_FALLBACK_KEY?.trim() || undefined;
  const allKeys = Array.from(new Set([...keys, ...(primaryKey ? [primaryKey] : []), ...(fastKey ? [fastKey] : []), ...(secondFallbackKey ? [secondFallbackKey] : [])]));

  return {
    baseUrl: (process.env.AI_API_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, ''),
    apiKeys: allKeys,
    primaryModel: (process.env.AI_MODEL_PRIMARY || 'nvidia/nemotron-3.5-super-vl-120b-a12b').trim(),
    fastModel: (process.env.AI_MODEL_FALLBACK || 'nvidia/nemotron-3.5-lightning-30b-a3b').trim(),
    secondFallbackModel: (process.env.AI_MODEL_SECOND_FALLBACK || 'moonshotai/kimi-k3.1-pro').trim(),
    primaryKey,
    fastKey,
    secondFallbackKey,
    dailyUserCap: Math.max(1, Number(process.env.AI_DAILY_USER_CAP || 50)),
    isPaidProvider: process.env.AI_PAID_PROVIDER_ENABLED === 'true',
  };
}

export function getKeyForModel(model: string, cfg = getAIConfig()): { apiKey: string; keyName: string } | null {
  if (model === cfg.primaryModel && cfg.primaryKey) {
    return { apiKey: cfg.primaryKey, keyName: 'AI_MODEL_PRIMARY_KEY' };
  }
  if (model === cfg.fastModel && cfg.fastKey) {
    return { apiKey: cfg.fastKey, keyName: 'AI_MODEL_FALLBACK_KEY' };
  }
  if (model === cfg.secondFallbackModel && cfg.secondFallbackKey) {
    return { apiKey: cfg.secondFallbackKey, keyName: 'AI_MODEL_SECOND_FALLBACK_KEY' };
  }
  const defaultKey = process.env.NVIDIA_NIM_API_KEY?.trim() || process.env.NVIDIA_API_KEY?.trim() || cfg.apiKeys[0];
  if (!defaultKey) return null;
  const keyName = process.env.NVIDIA_NIM_API_KEY?.trim()
    ? 'NVIDIA_NIM_API_KEY'
    : process.env.NVIDIA_API_KEY?.trim()
      ? 'NVIDIA_API_KEY'
      : 'DEFAULT_AI_KEY';
  return { apiKey: defaultKey, keyName };
}

// Per-user daily cap tracker (in-memory per server instance, resets at UTC midnight)
const dailyUsageMap = new Map<string, { day: string; count: number }>();

export function checkAndConsumeDailyCap(userId: string): { allowed: boolean; remaining: number; limit: number } {
  const { dailyUserCap } = getAIConfig();
  const today = new Date().toISOString().slice(0, 10);
  const existing = dailyUsageMap.get(userId);
  if (!existing || existing.day !== today) {
    dailyUsageMap.set(userId, { day: today, count: 1 });
    return { allowed: true, remaining: dailyUserCap - 1, limit: dailyUserCap };
  }
  if (existing.count >= dailyUserCap) {
    return { allowed: false, remaining: 0, limit: dailyUserCap };
  }
  existing.count += 1;
  return { allowed: true, remaining: dailyUserCap - existing.count, limit: dailyUserCap };
}

export type RouteTier = 'FAST' | 'PRIMARY' | 'LONG_FORM';

export function selectModelRoute(message: string, hasImage: boolean): {
  tier: RouteTier;
  model: string;
  maxTokens: number;
} {
  const cfg = getAIConfig();
  if (hasImage) {
    // Super VL 120B is the only vision-language model
    return { tier: 'PRIMARY', model: cfg.primaryModel, maxTokens: 1024 };
  }

  const q = (message || '').trim().toLowerCase();
  const isLongForm = /\b(blog|detailed plan|full script|essay|complete guide|architecture|long form|step by step plan)\b/i.test(q);
  if (isLongForm) {
    return { tier: 'LONG_FORM', model: cfg.primaryModel, maxTokens: 2048 };
  }

  const isGreetingOrQuick =
    q.length <= 60 &&
    /^(hi|hello|hey|namaste|namaskar|kaise ho|kya haal|good morning|good evening|thanks|thank you|ok|who are you|what is|reel script|competitor check|whatsapp status)\b/i.test(
      q
    );
  if (isGreetingOrQuick) {
    return { tier: 'FAST', model: cfg.fastModel, maxTokens: 1024 };
  }

  return { tier: 'PRIMARY', model: cfg.primaryModel, maxTokens: 1024 };
}

export async function callChatCompletionsWithFallback(params: {
  messages: Array<{ role: string; content: any }>;
  preferredModel?: string;
  hasImage?: boolean;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}): Promise<{ ok: boolean; content: string; model: string; error?: string }> {
  const cfg = getAIConfig();
  if (cfg.apiKeys.length === 0) {
    return { ok: false, content: 'AI abhi available nahi hai', model: 'none', error: 'API key missing' };
  }

  const models = params.hasImage
    ? [params.preferredModel || cfg.primaryModel]
    : Array.from(new Set([params.preferredModel || cfg.primaryModel, cfg.fastModel, cfg.secondFallbackModel]));

  let lastError = 'AI request failed';
  for (const model of models) {
    const resolved = getKeyForModel(model, cfg);
    if (!resolved) continue;
    const { apiKey, keyName } = resolved;
    let attempt = 0;
    while (attempt < 2) {
      attempt++;
      try {
        const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: params.messages,
            temperature: params.temperature ?? 0.4,
            max_tokens: params.maxTokens ?? 1024,
            ...(params.jsonMode ? { response_format: { type: 'json_object' } } : {}),
            chat_template_kwargs: { enable_thinking: false },
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (res.status === 401) {
          console.error(`[AI_GATEWAY] key invalid for ${model} (${keyName})`);
          lastError = `key invalid for ${model}`;
          break;
        }
        if (res.status === 429 && attempt < 2) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        if (!res.ok) {
          lastError = `HTTP ${res.status}`;
          break;
        }
        const data = await res.json().catch(() => null);
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content === 'string' && content.trim()) {
          return { ok: true, content: content.trim(), model };
        }
        lastError = 'Empty response';
        break;
      } catch (err: any) {
        lastError = err?.message || 'Timeout';
        break;
      }
    }
  }

  return {
    ok: false,
    content: 'AI abhi available nahi hai. Kripya thodi der baad dobara try karein.',
    model: 'none',
    error: lastError,
  };
}
