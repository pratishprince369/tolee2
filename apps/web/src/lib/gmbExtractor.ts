import { getAIConfig } from '@/lib/ai-gateway/muse-config';

export type ExpoCategoryId = 'fashion' | 'wellness' | 'food' | 'jewellery' | 'tech' | 'general';

export interface GmbExtractedFields {
  brandName?: string;
  category?: ExpoCategoryId;
  subcategory?: string;
  shortDescription?: string;
  fullDescription?: string;
  contactNumber?: string;
  whatsappNumber?: string;
  websiteUrl?: string;
  address?: string;
  city?: string;
  state?: string;
  googleMapsUrl?: string;
  coverUrl?: string;
  customSlug?: string;
  tags?: string;
}

export interface GmbExtractResult {
  source: 'places_api' | 'url_nim_fallback' | 'partial';
  resolvedUrl: string;
  fields: GmbExtractedFields;
  warning?: string;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function mapCategory(raw: string): ExpoCategoryId {
  const s = raw.toLowerCase();
  if (/cloth|apparel|fashion|boutique|saree|garment|shoe|footwear|tailor|textile/.test(s)) return 'fashion';
  if (/health|wellness|clinic|pharmacy|medical|salon|spa|gym|fitness|ayurved|hospital/.test(s)) return 'wellness';
  if (/food|restaurant|cafe|bakery|sweet|grocery|catering|kitchen|hotel|tea|coffee/.test(s)) return 'food';
  if (/jewel|gold|diamond|silver|watch|ornament|accessor/.test(s)) return 'jewellery';
  if (/laptop|mobile|phone|computer|electronic|tech|gadget|repair|software|it\b|camera/.test(s)) return 'tech';
  return 'general';
}

function normalizePhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91 ${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2)}`;
  if (digits.length >= 10) return digits.slice(-10);
  return '';
}

function parseFromResolvedUrl(resolvedUrl: string, html: string) {
  let queryName = '';
  let lat: string | null = null;
  let lng: string | null = null;
  let kgmid = '';

  try {
    const u = new URL(resolvedUrl);
    const qParam = u.searchParams.get('q') || u.searchParams.get('query') || '';
    if (qParam && !/^https?:\/\//i.test(qParam)) {
      queryName = qParam.replace(/\+/g, ' ').trim();
    }
    kgmid = u.searchParams.get('kgmid') || '';

    const placeMatch = u.pathname.match(/\/maps\/place\/([^/]+)/i);
    if (placeMatch?.[1] && !queryName) {
      queryName = decodeURIComponent(placeMatch[1]).replace(/\+/g, ' ').trim();
    }
    const coordMatch = resolvedUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (coordMatch) {
      lat = coordMatch[1];
      lng = coordMatch[2];
    }
  } catch {}

  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || '';
  const ogTitle = html.match(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1]?.trim() || '';
  const ogDesc = html.match(/property=["']og:description["'][^>]*content=["']([^"']+)["']/i)?.[1]?.trim() || '';
  const ogImage = html.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1]?.trim() || '';

  const cleanTitle = [ogTitle, titleMatch]
    .map((t) => t.replace(/\s*[-–|]\s*Google\s*(Maps|Search).*$/i, '').trim())
    .find((t) => t && !/^google(\s+(maps|search))?$/i.test(t));

  return {
    queryName: queryName || cleanTitle || '',
    lat,
    lng,
    kgmid,
    ogDesc: ogDesc && !/google\s*maps/i.test(ogDesc) ? ogDesc : '',
    ogImage: ogImage && /^https?:\/\//i.test(ogImage) && !/gstatic\.com\/images\/branding/i.test(ogImage) ? ogImage : '',
  };
}

async function fetchViaPlacesApi(
  apiKey: string,
  query: string,
  lat: string | null,
  lng: string | null
): Promise<GmbExtractedFields | null> {
  if (!query) return null;
  const searchParams = new URLSearchParams({ query, key: apiKey });
  if (lat && lng) searchParams.set('location', `${lat},${lng}`);

  const searchRes = await fetch(
    `https://maps.googleapis.com/maps/api/place/textsearch/json?${searchParams.toString()}`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (!searchRes.ok) return null;
  const searchJson = await searchRes.json().catch(() => null);
  const top = searchJson?.results?.[0];
  if (!top?.place_id) return null;

  const detailParams = new URLSearchParams({
    place_id: top.place_id,
    fields:
      'name,formatted_address,address_components,formatted_phone_number,international_phone_number,website,url,types,editorial_summary,photos',
    key: apiKey,
  });
  const detailRes = await fetch(
    `https://maps.googleapis.com/maps/api/place/details/json?${detailParams.toString()}`,
    { signal: AbortSignal.timeout(8000) }
  );
  const detailJson = await detailRes.json().catch(() => null);
  const p = detailJson?.result || top;

  const components: Array<{ long_name: string; types: string[] }> = p.address_components || [];
  const city =
    components.find((c) => c.types.includes('locality'))?.long_name ||
    components.find((c) => c.types.includes('administrative_area_level_2'))?.long_name ||
    '';
  const state = components.find((c) => c.types.includes('administrative_area_level_1'))?.long_name || '';

  const typesJoined = Array.isArray(p.types) ? p.types.join(' ') : '';
  const brandName = String(p.name || query).trim();
  const category = mapCategory(`${brandName} ${typesJoined}`);
  const phone = normalizePhone(p.international_phone_number || p.formatted_phone_number);
  const summary = p.editorial_summary?.overview ? String(p.editorial_summary.overview).trim() : '';

  const photoRef = p.photos?.[0]?.photo_reference;
  const coverUrl = photoRef
    ? `https://maps.googleapis.com/maps/api/place/photo?maxwidth=1200&photo_reference=${encodeURIComponent(photoRef)}&key=${encodeURIComponent(apiKey)}`
    : undefined;

  return {
    brandName,
    category,
    subcategory: Array.isArray(p.types)
      ? p.types.filter((t: string) => !['point_of_interest', 'establishment'].includes(t)).slice(0, 2).join(', ').replace(/_/g, ' ')
      : '',
    contactNumber: phone,
    whatsappNumber: phone.replace(/\D/g, '').slice(-10),
    websiteUrl: p.website ? String(p.website).trim() : undefined,
    address: p.formatted_address ? String(p.formatted_address).trim() : undefined,
    city,
    state,
    googleMapsUrl: p.url ? String(p.url).trim() : undefined,
    shortDescription: summary || `${brandName}${city ? ` in ${city}` : ''} — verified local store on Tolee Expo.`,
    fullDescription: summary || `${brandName}${p.formatted_address ? ` located at ${p.formatted_address}` : ''}.`,
    customSlug: slugify(brandName),
    coverUrl,
    tags: [brandName, city, category].filter(Boolean).join(', '),
  };
}

async function enrichWithNimFallback(
  parsed: ReturnType<typeof parseFromResolvedUrl>,
  resolvedUrl: string
): Promise<GmbExtractedFields> {
  const baseName = parsed.queryName;
  const fallback: GmbExtractedFields = {
    brandName: baseName || undefined,
    category: baseName ? mapCategory(baseName) : undefined,
    shortDescription: parsed.ogDesc || (baseName ? `${baseName} — official digital storefront on Tolee Expo.` : undefined),
    fullDescription: parsed.ogDesc || undefined,
    googleMapsUrl: resolvedUrl,
    customSlug: baseName ? slugify(baseName) : undefined,
    coverUrl: parsed.ogImage || undefined,
  };

  const cfg = getAIConfig();
  const apiKey = cfg.apiKeys[0];
  if (!apiKey || (!baseName && !parsed.ogDesc)) return fallback;

  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: cfg.fastModel || cfg.primaryModel,
        temperature: 0.2,
        max_tokens: 450,
        messages: [
          {
            role: 'system',
            content:
              'Extract business listing JSON from Google profile hints. Return ONLY valid JSON with optional keys: brandName, category (one of: fashion, wellness, food, jewellery, tech, general), subcategory, city, state, address, shortDescription (max 120 chars), fullDescription (2 sentences), tags (comma-separated). Do not invent phone numbers.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              nameHint: baseName,
              descriptionHint: parsed.ogDesc,
              resolvedUrl,
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return fallback;
    const data = await res.json().catch(() => null);
    const rawText: string = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallback;
    const ai = JSON.parse(jsonMatch[0]);
    const validCat: ExpoCategoryId = ['fashion', 'wellness', 'food', 'jewellery', 'tech', 'general'].includes(ai.category)
      ? ai.category
      : fallback.category || 'general';
    const finalName = String(ai.brandName || fallback.brandName || '').trim();
    return {
      ...fallback,
      brandName: finalName || undefined,
      category: validCat,
      subcategory: ai.subcategory ? String(ai.subcategory).trim() : undefined,
      city: ai.city ? String(ai.city).trim() : undefined,
      state: ai.state ? String(ai.state).trim() : undefined,
      address: ai.address ? String(ai.address).trim() : undefined,
      shortDescription: ai.shortDescription ? String(ai.shortDescription).trim() : fallback.shortDescription,
      fullDescription: ai.fullDescription ? String(ai.fullDescription).trim() : fallback.fullDescription,
      tags: ai.tags ? String(ai.tags).trim() : undefined,
      customSlug: finalName ? slugify(finalName) : fallback.customSlug,
    };
  } catch {
    return fallback;
  }
}

export async function extractGmbBusinessProfile(inputUrl: string): Promise<GmbExtractResult> {
  const trimmed = inputUrl.trim();
  let resolvedUrl = trimmed;
  let html = '';

  try {
    const res = await fetch(trimmed, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(9000),
    });
    resolvedUrl = res.url || trimmed;
    html = await res.text().catch(() => '');
  } catch {
    // Keep original URL and proceed gracefully
  }

  const parsed = parseFromResolvedUrl(resolvedUrl, html);
  const mapsKey = (process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '').trim();

  if (mapsKey && parsed.queryName) {
    try {
      const placesFields = await fetchViaPlacesApi(mapsKey, parsed.queryName, parsed.lat, parsed.lng);
      if (placesFields?.brandName) {
        return {
          source: 'places_api',
          resolvedUrl,
          fields: {
            ...placesFields,
            googleMapsUrl: placesFields.googleMapsUrl || resolvedUrl,
          },
        };
      }
    } catch {
      // Fall through to Option B fallback
    }
  }

  const fallbackFields = await enrichWithNimFallback(parsed, resolvedUrl);
  const hasUsefulData = Boolean(fallbackFields.brandName);
  return {
    source: hasUsefulData ? 'url_nim_fallback' : 'partial',
    resolvedUrl,
    fields: fallbackFields,
    warning: hasUsefulData
      ? 'Fetched profile name and details from your Google link. Please verify phone number, city, and offer details before submitting.'
      : 'Could not read full details from this link automatically. Fill in the form or chat with AI Manager on the right.',
  };
}
