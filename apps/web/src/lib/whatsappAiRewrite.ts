/**
 * Server-side WhatsApp message variation engine (anti-spam / anti-block).
 * Uses Nvidia NIM keys first, then falls back to other configured backend AI APIs.
 * Never imported by client components; all API keys stay strictly server-side.
 */

const NVIDIA_KEYS = [
  process.env.NVIDIA_API_KEY,
  process.env.NVIDIA_API_KEY_2,
  process.env.NVIDIA_API_KEY_3,
  process.env.NVIDIA_API_KEY_4,
  process.env.NVIDIA_API_KEY_5,
  process.env.NVIDIA_RERANK_KEY,
].filter(Boolean) as string[];

type ProviderTarget = {
  url: string;
  apiKey: string;
  model: string;
};

function getProviderTargets(): ProviderTarget[] {
  const targets: ProviderTarget[] = [];
  const nvidiaModels = ['nvidia/nemotron-3.5-bolt-e4b', 'nvidia/nemotron-3.5-lightning-30b-a3b'];

  for (const model of nvidiaModels) {
    for (const apiKey of NVIDIA_KEYS) {
      targets.push({
        url: 'https://integrate.api.nvidia.com/v1/chat/completions',
        apiKey,
        model,
      });
    }
  }

  if (process.env.FCC_BASE_URL) {
    targets.push({
      url: `${process.env.FCC_BASE_URL.replace(/\/+$/, '')}/chat/completions`,
      apiKey: process.env.FCC_API_KEY || 'fcc-local',
      model: process.env.FCC_MODEL || 'nvidia_nim/nvidia/nemotron-3-super-120b-a12b',
    });
  }
  if (process.env.OPENAI_BASE_URL) {
    targets.push({
      url: `${process.env.OPENAI_BASE_URL.replace(/\/+$/, '')}/chat/completions`,
      apiKey: process.env.OPENAI_API_KEY || 'default-proxy',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    });
  }
  if (process.env.OPENAI_API_KEY) {
    targets.push({
      url: 'https://api.openai.com/v1/chat/completions',
      apiKey: process.env.OPENAI_API_KEY,
      model: 'gpt-4o-mini',
    });
  }
  if (process.env.GROQ_API_KEY) {
    targets.push({
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: process.env.GROQ_API_KEY,
      model: 'llama-3.1-8b-instant',
    });
  }

  return targets;
}

function normalizeForCompare(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanModelOutput(raw: string): string {
  return raw
    .trim()
    .replace(/^```[\w-]*\n?/i, '')
    .replace(/\n?```$/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();
}

async function callRewriteAI(
  systemPrompt: string,
  userPrompt: string,
  temperature: number
): Promise<{ text: string | null; error?: string }> {
  const targets = getProviderTargets();
  if (targets.length === 0) {
    return { text: null, error: 'No AI API keys configured on server (NVIDIA_API_KEY missing).' };
  }
  let lastError = 'All AI providers failed.';
  for (const target of targets) {
    try {
      const res = await fetch(target.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${target.apiKey}`,
        },
        body: JSON.stringify({
          model: target.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature,
          max_tokens: 800,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        lastError = `${target.model} HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`;
        continue;
      }
      const data = await res.json().catch(() => null);
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) {
        return { text: cleanModelOutput(content) };
      }
      lastError = `${target.model} returned empty content`;
    } catch (e: any) {
      lastError = e?.message || 'AI request timed out';
      continue;
    }
  }
  return { text: null, error: lastError };
}

export async function rewriteWhatsAppTemplate(params: {
  template: string;
  shopName?: string;
  avoidVariants?: string[];
  variationSeed?: number;
}): Promise<{ text: string; mode: 'ai-rewritten' | 'fallback'; error?: string }> {
  const template = params.template.trim();
  if (!template) return { text: template, mode: 'fallback' };

  const avoidSet = new Set((params.avoidVariants || []).map(normalizeForCompare));
  avoidSet.add(normalizeForCompare(template));

  const hasNameTag = /\{\{name\}\}/i.test(template);
  const systemPrompt = `You rewrite a shop owner's WhatsApp message into a fresh, natural variation so each recipient receives slightly different wording while keeping the exact same meaning.

STRICT RULES:
1. Keep the EXACT same language/script as the input (Hindi, Hinglish, or English).
2. NEVER change any offer details, prices, discounts, dates, URLs/links, phone numbers, or shop name (${params.shopName || 'keep as written'}).
3. Keep similar length, friendly tone, and call-to-action.
4. ${hasNameTag ? 'MUST preserve the exact placeholder {{name}} in the rewritten message.' : 'Do not invent placeholders.'}
5. Return ONLY the rewritten WhatsApp message text — no quotes, no explanation, no labels.`;

  const recentAvoid = (params.avoidVariants || []).slice(-4);
  const userPrompt = `Original message:
${template}
${recentAvoid.length > 0 ? `\nAlready sent versions (do NOT repeat these exact wordings):\n- ${recentAvoid.join('\n- ')}` : ''}

Write variation #${(params.variationSeed ?? 1) + 1} with fresh wording now:`;

  let lastError: string | undefined;
  for (const temp of [0.85, 0.98]) {
    const aiRes = await callRewriteAI(systemPrompt, userPrompt, temp);
    if (!aiRes.text) {
      lastError = aiRes.error;
      continue;
    }
    const candidate = aiRes.text;
    if (hasNameTag && !/\{\{name\}\}/i.test(candidate)) {
      lastError = 'AI dropped {{name}} placeholder';
      continue;
    }
    if (!avoidSet.has(normalizeForCompare(candidate))) {
      return { text: candidate, mode: 'ai-rewritten' };
    }
    lastError = 'AI returned duplicate wording';
  }

  return { text: template, mode: 'fallback', error: lastError };
}

export async function generateRewriteSamples(params: {
  template: string;
  shopName?: string;
  sampleName?: string;
  count?: number;
}): Promise<{ samples: string[]; aiAvailable: boolean; error?: string }> {
  const count = Math.min(Math.max(params.count || 3, 1), 3);
  const samples: string[] = [];
  const avoid: string[] = [];
  let aiHits = 0;
  let lastError: string | undefined;

  for (let i = 0; i < count; i++) {
    const res = await rewriteWhatsAppTemplate({
      template: params.template,
      shopName: params.shopName,
      avoidVariants: avoid,
      variationSeed: i,
    });
    if (res.mode === 'ai-rewritten') {
      aiHits++;
      avoid.push(res.text);
      samples.push(res.text.replace(/\{\{name\}\}/gi, params.sampleName || 'Aarav'));
    } else if (res.error) {
      lastError = res.error;
    }
  }

  return {
    samples,
    aiAvailable: aiHits > 0,
    error: aiHits === 0 ? lastError || 'AI could not generate rewritten variations.' : undefined,
  };
}
