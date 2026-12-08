import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { getAIConfig } from '@/lib/ai-gateway/muse-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const ONBOARDING_TOOL = [
  {
    type: 'function',
    function: {
      name: 'update_listing_fields',
      description: 'Update one or more fields of the retailer microsite/listing creation form live.',
      parameters: {
        type: 'object',
        properties: {
          brandName: { type: 'string' },
          category: { type: 'string', enum: ['fashion', 'wellness', 'food', 'jewellery', 'tech', 'general'] },
          subcategory: { type: 'string' },
          ownerName: { type: 'string' },
          contactNumber: { type: 'string' },
          whatsappNumber: { type: 'string' },
          email: { type: 'string' },
          websiteUrl: { type: 'string' },
          address: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          shortDescription: { type: 'string' },
          fullDescription: { type: 'string' },
          productName: { type: 'string' },
          offerLabel: { type: 'string' },
          offerDescription: { type: 'string' },
          originalPrice: { type: 'string' },
          expoPrice: { type: 'string' },
          couponCode: { type: 'string' },
          customSlug: { type: 'string' },
          tags: { type: 'string' },
        },
      },
    },
  },
];

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!(session?.user as any)?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const messages = Array.isArray(body.messages) ? body.messages.slice(-10) : [];
    const formData = body.formData && typeof body.formData === 'object' ? body.formData : {};
    const currentStep = Number(body.currentStep || 1);

    const cfg = getAIConfig();
    const apiKey = cfg.apiKeys[0];
    if (!apiKey) {
      return NextResponse.json({
        success: true,
        reply: 'AI Assistant is temporarily unavailable, but you can fill or edit any field directly in the form on the left.',
        fieldUpdates: {},
      });
    }

    const systemPrompt = `You are Tolee Retail AI Manager helping a shop owner fill their 6-step Expo Microsite form (currently on Step ${currentStep}).
Current form state: ${JSON.stringify(formData)}
Rules:
1. Whenever the retailer shares business details (name, category, phone, WhatsApp, city, state, address, description, product/offer name, prices, slug), ALWAYS call update_listing_fields with those values so the form updates live.
2. When on Step 2 (Branding) or asked about logo/cover banner, NEVER ask the retailer to paste image URLs — tell them to use the Upload buttons on the left (click or drag & drop JPG/PNG/WebP from phone or PC).
3. Reply concisely in friendly Hinglish/English, confirm what fields you updated, and ask for the next missing required field (Step 1 needs brandName, contactNumber, city; Step 3 needs productName, expoPrice).
4. Never invent phone numbers or prices not given by the user.
5. Never mention packages, plans, upgrades, or pricing tiers (Silver, Gold, Platinum, Diamond) to the retailer.`;

    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: cfg.primaryModel || cfg.fastModel,
        temperature: 0.2,
        max_tokens: 800,
        tools: ONBOARDING_TOOL,
        tool_choice: 'auto',
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.map((m: any) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: String(m.content || '').slice(0, 1500),
          })),
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return NextResponse.json({
        success: true,
        reply: 'I could not reach the AI model right now — please type your details directly in the form on the left.',
        fieldUpdates: {},
      });
    }

    const data = await res.json().catch(() => null);
    const msg = data?.choices?.[0]?.message;
    let fieldUpdates: Record<string, string> = {};

    if (Array.isArray(msg?.tool_calls)) {
      for (const tc of msg.tool_calls) {
        if (tc?.function?.name === 'update_listing_fields' && tc.function.arguments) {
          try {
            const parsed = JSON.parse(tc.function.arguments);
            if (parsed && typeof parsed === 'object') {
              fieldUpdates = { ...fieldUpdates, ...parsed };
            }
          } catch {}
        }
      }
    }

    const updatedKeys = Object.keys(fieldUpdates);
    const reply =
      String(msg?.content || '').trim() ||
      (updatedKeys.length > 0
        ? `Updated ${updatedKeys.join(', ')} in your form! What else would you like to add?`
        : 'Tell me your shop name, city, phone, or main offer and I will fill the form for you.');

    return NextResponse.json({ success: true, reply, fieldUpdates });
  } catch (err: any) {
    console.error('[POST /api/expo/retailer/ai-manager/onboarding]:', err?.message || err);
    return NextResponse.json({
      success: true,
      reply: 'Temporary issue connecting to AI Manager. You can continue filling the form directly on the left.',
      fieldUpdates: {},
    });
  }
}
