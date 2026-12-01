import { headers } from 'next/headers';
import { prisma } from '@/lib/prisma';

export interface GeoProfile {
  countryCode: string;
  countryName: string;
  languages: string[];
  newsLanguageNames: string[];
  nativeScriptRegex: RegExp | null;
  foreignScriptRegex: RegExp | null;
  keywords: string[];
  tiktokTags: string[];
  igTags: string[];
}

export interface UserGeoContext extends GeoProfile {
  userCity: string | null;
  userStateOrLocation: string | null;
}

const INDIAN_LOCATION_TOKENS = [
  'mumbai', 'pune', 'delhi', 'bangalore', 'bengaluru', 'hyderabad', 'chennai', 'kolkata',
  'ahmedabad', 'jaipur', 'lucknow', 'nagpur', 'indore', 'surat', 'kalyan', 'thane',
  'varanasi', 'mulund', 'ghatkopar', 'bhiwandi', 'panvel', 'dadar', 'chembur', 'vikroli',
  'vikhroli', 'kharadi', 'kurla', 'sion', 'govandi', 'noida', 'gurgaon', 'gurugram',
  'chakan', 'matunga', 'manikonda', 'bengal', 'maharashtra', 'karnataka', 'telangana',
  'gujarat', 'rajasthan', 'uttar pradesh', 'madhya pradesh', 'india', 'dombivli', 'navi mumbai',
];

const CHINESE_LOCATION_TOKENS = [
  'china', 'beijing', 'shanghai', 'shenzhen', 'guangzhou', 'hangzhou', 'chengdu',
  'wuhan', 'nanjing', 'chongqing', 'tianjin', 'suzhou', 'hong kong', 'zhuhai',
];

const GEO_PROFILES: Record<string, GeoProfile> = {
  IN: {
    countryCode: 'IN',
    countryName: 'India',
    languages: ['hi', 'mr', 'en'],
    newsLanguageNames: ['Hindi', 'Marathi', 'English'],
    nativeScriptRegex: /[\u0900-\u097F]/,
    foreignScriptRegex: /[\u0400-\u04FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\u0600-\u06FF]/,
    keywords: [
      'india', 'indian', 'hindi', 'marathi', 'bollywood', 'cricket', 'indiancricket',
      'mumbai', 'delhi', 'pune', 'maharashtra', 'desh', 'bharat', 'desi', 'ipl', 'bcci',
      'kalyan', 'thane', 'sanatan', 'krishna', 'hindustan',
    ],
    tiktokTags: ['india', 'hindi', 'bollywood', 'indiancricket', 'desivibes'],
    igTags: [
      'https://www.instagram.com/explore/tags/indianreels/',
      'https://www.instagram.com/explore/tags/hindireels/',
      'https://www.instagram.com/explore/tags/bollywoodreels/',
      'https://www.instagram.com/explore/tags/cricketreels/',
    ],
  },
  CN: {
    countryCode: 'CN',
    countryName: 'China',
    languages: ['zh', 'en'],
    newsLanguageNames: ['Chinese', 'Mandarin', 'English'],
    nativeScriptRegex: /[\u4E00-\u9FFF]/,
    foreignScriptRegex: /[\u0400-\u04FF\u0900-\u097F\u0600-\u06FF\uAC00-\uD7AF]/,
    keywords: ['china', 'chinese', 'beijing', 'shanghai', 'shenzhen', 'mandarin', 'douyin', 'cpop'],
    tiktokTags: ['china', 'chinese', 'shanghai', 'beijing', 'cpop'],
    igTags: [
      'https://www.instagram.com/explore/tags/china/',
      'https://www.instagram.com/explore/tags/chinatravel/',
      'https://www.instagram.com/explore/tags/shanghai/',
    ],
  },
  US: {
    countryCode: 'US',
    countryName: 'United States',
    languages: ['en'],
    newsLanguageNames: ['English'],
    nativeScriptRegex: null,
    foreignScriptRegex: /[\u0400-\u04FF\u4E00-\u9FFF\u0900-\u097F\u3040-\u30FF\uAC00-\uD7AF\u0600-\u06FF]/,
    keywords: ['usa', 'america', 'american', 'new york', 'california', 'texas', 'nba', 'nfl'],
    tiktokTags: ['usa', 'fyp', 'trending', 'viral', 'tech'],
    igTags: [
      'https://www.instagram.com/explore/tags/trendingreels/',
      'https://www.instagram.com/explore/tags/usatravel/',
    ],
  },
  AE: {
    countryCode: 'AE',
    countryName: 'UAE',
    languages: ['ar', 'en', 'hi'],
    newsLanguageNames: ['Arabic', 'English', 'Hindi'],
    nativeScriptRegex: /[\u0600-\u06FF]/,
    foreignScriptRegex: /[\u0400-\u04FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/,
    keywords: ['uae', 'dubai', 'abu dhabi', 'emirates', 'arabic', 'burj'],
    tiktokTags: ['dubai', 'uae', 'abudhabi', 'arabic'],
    igTags: [
      'https://www.instagram.com/explore/tags/dubaireels/',
      'https://www.instagram.com/explore/tags/dubai/',
    ],
  },
  GB: {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    languages: ['en'],
    newsLanguageNames: ['English'],
    nativeScriptRegex: null,
    foreignScriptRegex: /[\u0400-\u04FF\u4E00-\u9FFF\u0900-\u097F\u3040-\u30FF\uAC00-\uD7AF\u0600-\u06FF]/,
    keywords: ['uk', 'london', 'britain', 'british', 'england', 'premier league'],
    tiktokTags: ['uk', 'london', 'british', 'viral'],
    igTags: ['https://www.instagram.com/explore/tags/londonreels/'],
  },
  CA: {
    countryCode: 'CA',
    countryName: 'Canada',
    languages: ['en', 'fr'],
    newsLanguageNames: ['English', 'French'],
    nativeScriptRegex: null,
    foreignScriptRegex: /[\u0400-\u04FF\u4E00-\u9FFF\u0900-\u097F\u3040-\u30FF\uAC00-\uD7AF\u0600-\u06FF]/,
    keywords: ['canada', 'canadian', 'toronto', 'vancouver', 'montreal'],
    tiktokTags: ['canada', 'toronto', 'vancouver'],
    igTags: ['https://www.instagram.com/explore/tags/canadareels/'],
  },
  JP: {
    countryCode: 'JP',
    countryName: 'Japan',
    languages: ['ja', 'en'],
    newsLanguageNames: ['Japanese', 'English'],
    nativeScriptRegex: /[\u3040-\u30FF\u4E00-\u9FFF]/,
    foreignScriptRegex: /[\u0400-\u04FF\u0900-\u097F\u0600-\u06FF\uAC00-\uD7AF]/,
    keywords: ['japan', 'japanese', 'tokyo', 'osaka', 'kyoto', 'anime'],
    tiktokTags: ['japan', 'tokyo', 'japanese'],
    igTags: ['https://www.instagram.com/explore/tags/japanreels/'],
  },
  KR: {
    countryCode: 'KR',
    countryName: 'South Korea',
    languages: ['ko', 'en'],
    newsLanguageNames: ['Korean', 'English'],
    nativeScriptRegex: /[\uAC00-\uD7AF]/,
    foreignScriptRegex: /[\u0400-\u04FF\u0900-\u097F\u0600-\u06FF]/,
    keywords: ['korea', 'korean', 'seoul', 'kpop', 'kdrama'],
    tiktokTags: ['korea', 'seoul', 'kdrama', 'kpop'],
    igTags: ['https://www.instagram.com/explore/tags/seoul/'],
  },
  RU: {
    countryCode: 'RU',
    countryName: 'Russia',
    languages: ['ru', 'en'],
    newsLanguageNames: ['Russian', 'English'],
    nativeScriptRegex: /[\u0400-\u04FF]/,
    foreignScriptRegex: /[\u4E00-\u9FFF\u0900-\u097F\u3040-\u30FF\uAC00-\uD7AF\u0600-\u06FF]/,
    keywords: ['russia', 'russian', 'moscow'],
    tiktokTags: ['russia', 'moscow'],
    igTags: ['https://www.instagram.com/explore/tags/russia/'],
  },
};

export function getGeoProfile(countryCode: string): GeoProfile {
  const code = (countryCode || 'IN').toUpperCase().trim();
  return GEO_PROFILES[code] || GEO_PROFILES.IN;
}

export function inferCountryCodeFromLocation(locationText?: string | null): string | null {
  if (!locationText) return null;
  const loc = locationText.toLowerCase();
  if (INDIAN_LOCATION_TOKENS.some((t) => loc.includes(t))) return 'IN';
  if (CHINESE_LOCATION_TOKENS.some((t) => loc.includes(t))) return 'CN';
  if (loc.includes('united states') || loc.includes('usa') || loc.includes('america') || loc.includes('new york')) return 'US';
  if (loc.includes('uae') || loc.includes('emirates') || loc.includes('dubai') || loc.includes('abu dhabi')) return 'AE';
  if (loc.includes('united kingdom') || loc.includes('london') || /\buk\b/.test(loc)) return 'GB';
  if (loc.includes('canada') || loc.includes('toronto') || loc.includes('vancouver')) return 'CA';
  if (loc.includes('japan') || loc.includes('tokyo')) return 'JP';
  if (loc.includes('korea') || loc.includes('seoul')) return 'KR';
  if (loc.includes('russia') || loc.includes('moscow')) return 'RU';
  return null;
}

export async function resolveUserGeoContext(currentUserId?: string | null): Promise<UserGeoContext> {
  let userLocation: string | null = null;
  let userSubLocation: string | null = null;

  if (currentUserId) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: currentUserId },
        select: { location: true, subLocation: true },
      });
      userLocation = user?.location || null;
      userSubLocation = user?.subLocation || null;
    } catch {
      // Ignore user location lookup failure and fall back to headers
    }
  }

  const combinedUserLoc = [userSubLocation, userLocation].filter(Boolean).join(', ');
  let detectedCountry = inferCountryCodeFromLocation(combinedUserLoc);
  let headerCity: string | null = null;

  try {
    const reqHeaders = headers();
    const countryHeader =
      reqHeaders.get('x-vercel-ip-country') ||
      reqHeaders.get('cf-ipcountry') ||
      reqHeaders.get('x-country-code');
    headerCity = reqHeaders.get('x-vercel-ip-city') || null;

    if (!detectedCountry && countryHeader && countryHeader !== 'XX') {
      detectedCountry = countryHeader.toUpperCase().trim();
    }

    if (!detectedCountry) {
      const acceptLanguage = (reqHeaders.get('accept-language') || '').toLowerCase();
      if (acceptLanguage.includes('zh')) detectedCountry = 'CN';
      else if (acceptLanguage.includes('ja')) detectedCountry = 'JP';
      else if (acceptLanguage.includes('ko')) detectedCountry = 'KR';
      else if (acceptLanguage.includes('ru')) detectedCountry = 'RU';
      else if (acceptLanguage.includes('ar-ae')) detectedCountry = 'AE';
      else if (acceptLanguage.includes('en-gb')) detectedCountry = 'GB';
      else if (acceptLanguage.includes('en-ca') || acceptLanguage.includes('fr-ca')) detectedCountry = 'CA';
      else if (acceptLanguage.includes('hi') || acceptLanguage.includes('mr') || acceptLanguage.includes('en-in')) {
        detectedCountry = 'IN';
      }
    }
  } catch {
    // Outside request context
  }

  const profile = getGeoProfile(detectedCountry || 'IN');
  return {
    ...profile,
    userCity: userSubLocation || userLocation || headerCity || null,
    userStateOrLocation: userLocation || null,
  };
}

/**
 * Checks whether a post/reel's text/language fits the target geo without unrelated foreign scripts.
 */
export function isTextAllowedForGeo(
  text: string | null | undefined,
  geo: GeoProfile,
  postLocation?: string | null,
  postLanguage?: string | null
): boolean {
  const cleanText = (text || '').trim();
  const locLower = (postLocation || '').toLowerCase();
  const langLower = (postLanguage || '').toLowerCase();

  // Reject content explicitly marked for a different country when user is in a specific country
  if (locLower) {
    const postCountry = inferCountryCodeFromLocation(locLower);
    if (postCountry && postCountry !== geo.countryCode) {
      return false;
    }
  }

  // Reject unrelated news language if explicitly tagged
  if (langLower && !geo.newsLanguageNames.some((n) => n.toLowerCase() === langLower)) {
    return false;
  }

  if (!cleanText || !geo.foreignScriptRegex) return true;

  // Allow if native script is also present; otherwise block foreign-script text (e.g., Cyrillic in India)
  if (geo.foreignScriptRegex.test(cleanText)) {
    if (geo.nativeScriptRegex && geo.nativeScriptRegex.test(cleanText)) {
      return true;
    }
    return false;
  }

  return true;
}

/**
 * Scores a post/reel/news item by how strongly it matches the user's location and language.
 */
export function scorePostForGeo(
  post: {
    caption?: string | null;
    content?: string | null;
    location?: string | null;
    subLocation?: string | null;
    newsRelation?: { headline?: string | null; language?: string | null; category?: string | null } | null;
  },
  geo: UserGeoContext
): number {
  const headline = post.newsRelation?.headline || '';
  const body = post.caption || post.content || '';
  const fullText = `${headline} ${body}`.toLowerCase();
  const rawText = `${headline} ${body}`;
  const locCombined = `${post.subLocation || ''} ${post.location || ''}`.toLowerCase();
  const newsLang = (post.newsRelation?.language || '').toLowerCase();

  let score = 0;

  // 1. User's city / local area match
  if (geo.userCity) {
    const cityTokens = geo.userCity
      .toLowerCase()
      .split(/[,\s]+/)
      .filter((t) => t.length >= 3);
    if (cityTokens.some((tok) => locCombined.includes(tok) || fullText.includes(tok))) {
      score += 45;
    }
  }

  // 2. Country location match
  if (locCombined.includes(geo.countryName.toLowerCase())) {
    score += 25;
  } else if (locCombined.trim()) {
    const postCountry = inferCountryCodeFromLocation(locCombined);
    if (postCountry === geo.countryCode) score += 25;
    else if (postCountry && postCountry !== geo.countryCode) score -= 40;
  }

  // 3. Language & native script match (e.g., Hindi/Marathi for IN, Chinese for CN)
  if (newsLang && geo.newsLanguageNames.some((n) => n.toLowerCase() === newsLang)) {
    // Prefer regional non-English language first when available (e.g. Hindi/Marathi in India, Chinese in China)
    score += newsLang === 'english' ? 12 : 30;
  }
  if (geo.nativeScriptRegex && geo.nativeScriptRegex.test(rawText)) {
    score += 30;
  }

  // 4. Regional keyword match
  if (geo.keywords.some((kw) => fullText.includes(kw))) {
    score += 15;
  }

  return score;
}
