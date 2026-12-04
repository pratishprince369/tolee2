/**
 * Lightweight Devanagari (Hindi/Marathi) -> Roman Hinglish transliterator & fuzzy matcher
 * so browser SpeechRecognition (hi-IN Devanagari) and typed Roman Hinglish share the exact same intent router and catalog search.
 */

const COMMON_PHRASE_MAP: Array<[RegExp, string]> = [
  [/तेरे\s+नाम/g, 'tere naam'],
  [/प्ले\s*करो|चलाओ|बजाओ/g, 'play karo'],
  [/बंद\s*करो/g, 'band karo'],
  [/रोक\s*दो|रुको|रोको/g, 'rok do'],
  [/पॉज़\s*करो|पॉज\s*करो|पॉज़|पॉज/g, 'pause karo'],
  [/फिर\s*से\s*चलाओ|वापस\s*चलाओ|रिज़्यूम\s*करो/g, 'phir se chalao'],
  [/गाना|गीत|सॉन्ग|म्यूजिक/g, 'gana'],
  [/सुनाओ|सुनो/g, 'sunao'],
  [/कोई\s+अच्छा/g, 'koi achha'],
  [/अच्छा/g, 'achha'],
  [/कोई/g, 'koi'],
  [/व्हाट्सएप|वॉट्सऐप/g, 'whatsapp'],
  [/स्टेटस/g, 'status'],
  [/कनेक्टेड/g, 'connected'],
  [/कनेक्ट/g, 'connect'],
  [/कनेक्शन/g, 'connection'],
  [/सिंक/g, 'sync'],
  [/चैट्स/g, 'chats'],
  [/चैट/g, 'chat'],
  [/क्यूआर/g, 'qr'],
  [/कितने/g, 'kitne'],
  [/मैसेज|मेसेज/g, 'message'],
  [/भेजो|भेज\s*दो/g, 'bhejo'],
  [/रिमाइंड\s*करो|याद\s*दिलाओ/g, 'remind karo'],
];

const CHAR_MAP: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऋ: 'ri',
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
  ळ: 'l', क्ष: 'ksh', त्र: 'tr', ज्ञ: 'gy',
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '', '़': '',
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

export function normalizeIndicToRoman(input: string): string {
  let out = String(input || '').trim();
  if (!out) return '';

  // Apply common Hinglish STT phrase replacements first
  for (const [pattern, replacement] of COMMON_PHRASE_MAP) {
    out = out.replace(pattern, replacement);
  }

  // Transliterate any remaining Devanagari characters
  if (/[\u0900-\u097F]/.test(out)) {
    let translit = '';
    for (const ch of out) {
      translit += CHAR_MAP[ch] ?? ch;
    }
    out = translit;
  }

  return out.replace(/\s+/g, ' ').trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = s[i - 1] === t[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[n];
}

export function fuzzyScoreSongTitle(query: string, title: string): number {
  const q = normalizeIndicToRoman(query).toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const t = normalizeIndicToRoman(title).toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!q || !t) return 0;
  if (t === q) return 1;
  if (t.includes(q) || q.includes(t)) return 0.9;
  const dist = levenshteinDistance(q, t);
  const maxLen = Math.max(q.length, t.length);
  return Math.max(0, 1 - dist / maxLen);
}
