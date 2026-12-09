export type ShootSpeedPresetId = 'safe' | 'normal';

export const HARD_MIN_GAP_SEC = 45;
export const GREETING_GAP_MIN_SEC = 8;
export const GREETING_GAP_MAX_SEC = 15;
export const MAX_DAILY_CAP = 500;

export const SHOOT_SPEED_PRESETS: Record<
  ShootSpeedPresetId,
  {
    id: ShootSpeedPresetId;
    label: string;
    description: string;
    minGapSec: number;
    maxGapSec: number;
    breakEvery: number;
    breakMinSec: number;
    breakMaxSec: number;
  }
> = {
  safe: {
    id: 'safe',
    label: 'Safe (Recommended)',
    description: '60–150s gap + 5–10m break every 15 msgs',
    minGapSec: 60,
    maxGapSec: 150,
    breakEvery: 15,
    breakMinSec: 300,
    breakMaxSec: 600,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    description: '45–90s gap + 4–6m break every 20 msgs',
    minGapSec: 45,
    maxGapSec: 90,
    breakEvery: 20,
    breakMinSec: 240,
    breakMaxSec: 360,
  },
};

export const DEFAULT_WARMUP_GREETINGS = [
  'Hello {{name}} ji, kaise ho aap?',
  'Hi {{name}}, hope your day is going well!',
  'Namaste {{name}} ji, sab badhiya?',
  'Hey {{name}}, ek chhota sa update share karna tha.',
];

export interface AntiBlockStats {
  pairedDays: number;
  dailyCap: number;
  hourlyCap: number;
  tomorrowCap: number;
  dayAfterCap: number;
  sentToday: number;
  sentLastHour: number;
  remainingToday: number;
  remainingHour: number;
}

export function calculateCapLadder(pairedAt?: Date | string | null): {
  pairedDays: number;
  dailyCap: number;
  hourlyCap: number;
  tomorrowCap: number;
  dayAfterCap: number;
} {
  const parsedMs = pairedAt ? new Date(pairedAt).getTime() : NaN;
  const pairedDays = Number.isFinite(parsedMs)
    ? Math.max(1, Math.floor((Date.now() - parsedMs) / 86400000) + 1)
    : 1;
  const dailyCap = Math.min(MAX_DAILY_CAP, 100 + (pairedDays - 1) * 30);
  const tomorrowCap = Math.min(MAX_DAILY_CAP, dailyCap + 30);
  const dayAfterCap = Math.min(MAX_DAILY_CAP, tomorrowCap + 30);
  const hourlyCap = Math.max(25, Math.round(dailyCap * 0.25));
  return { pairedDays, dailyCap, hourlyCap, tomorrowCap, dayAfterCap };
}

export function buildAntiBlockStats(params: {
  pairedAt?: Date | string | null;
  sentToday: number;
  sentLastHour: number;
}): AntiBlockStats {
  const ladder = calculateCapLadder(params.pairedAt);
  return {
    ...ladder,
    sentToday: params.sentToday,
    sentLastHour: params.sentLastHour,
    remainingToday: Math.max(0, ladder.dailyCap - params.sentToday),
    remainingHour: Math.max(0, ladder.hourlyCap - params.sentLastHour),
  };
}

export function pickStepDelaySec(presetId: ShootSpeedPresetId, index: number): { baseDelay: number; batchPause: number } {
  const p = SHOOT_SPEED_PRESETS[presetId] || SHOOT_SPEED_PRESETS.safe;
  const minG = Math.max(HARD_MIN_GAP_SEC, p.minGapSec);
  const maxG = Math.max(minG, p.maxGapSec);
  const baseDelay = minG + Math.floor(Math.random() * (maxG - minG + 1));
  const needsBreak = (index + 1) % p.breakEvery === 0;
  const batchPause = needsBreak
    ? p.breakMinSec + Math.floor(Math.random() * (p.breakMaxSec - p.breakMinSec + 1))
    : 0;
  return { baseDelay, batchPause };
}

export function estimateShootMinutes(params: {
  count: number;
  presetId: ShootSpeedPresetId;
  warmUpGreeting: boolean;
}): { minMinutes: number; maxMinutes: number } {
  const n = Math.max(0, params.count);
  if (n <= 0) return { minMinutes: 0, maxMinutes: 0 };
  const p = SHOOT_SPEED_PRESETS[params.presetId] || SHOOT_SPEED_PRESETS.safe;
  const gaps = Math.max(0, n - 1);
  const breaks = Math.floor(gaps / p.breakEvery);
  const greetMin = params.warmUpGreeting ? n * GREETING_GAP_MIN_SEC : 0;
  const greetMax = params.warmUpGreeting ? n * GREETING_GAP_MAX_SEC : 0;
  const minSec = gaps * p.minGapSec + breaks * p.breakMinSec + greetMin;
  const maxSec = gaps * p.maxGapSec + breaks * p.breakMaxSec + greetMax;
  return {
    minMinutes: Math.max(1, Math.round(minSec / 60)),
    maxMinutes: Math.max(1, Math.round(maxSec / 60)),
  };
}

export function pickWarmupGreeting(params: {
  templates?: string[];
  recipientName?: string | null;
  seed?: number;
}): string {
  const pool = (params.templates || []).map((s) => s.trim()).filter(Boolean);
  const list = pool.length > 0 ? pool : DEFAULT_WARMUP_GREETINGS;
  const idx = Math.abs(Number(params.seed || 0)) % list.length;
  const raw = list[idx];
  return raw.replace(/\{\{name\}\}/gi, params.recipientName || 'Friend');
}
