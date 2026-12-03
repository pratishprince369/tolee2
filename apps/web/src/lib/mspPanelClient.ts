/**
 * Server-side MSP Panel API v2 client & Tolee SMM margin engine.
 * Reads MSP_API_URL and MSP_API_KEY strictly from server environment variables.
 * Never imported by client components; never exposes MSP rates or API keys to users.
 */

export interface MspServiceRaw {
  service: number;
  name: string;
  type?: string;
  category: string;
  rate: number;
  min: number;
  max: number;
  refill: boolean;
  cancel: boolean;
  description?: string;
}

export interface MarginOverride {
  type: 'percent' | 'fixed';
  value: number;
}

export interface MarginConfigLike {
  defaultPercent: number;
  categoryMargins?: Record<string, MarginOverride> | null;
  serviceMargins?: Record<string, MarginOverride> | null;
}

function getMspConfig(): { apiUrl: string; apiKey: string } {
  const apiUrl = (process.env.MSP_API_URL || 'https://msp-panel.com/api/v2').trim();
  const apiKey = (process.env.MSP_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('SMM gateway API key is not configured on server (MSP_API_KEY).');
  }
  return { apiUrl, apiKey };
}

async function postMspForm<T = any>(params: Record<string, string | number>): Promise<T> {
  const { apiUrl, apiKey } = getMspConfig();
  const body = new URLSearchParams();
  body.set('key', apiKey);
  for (const [k, v] of Object.entries(params)) {
    body.set(k, String(v));
  }

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || `SMM API HTTP ${res.status}`);
  }
  if (data && typeof data === 'object' && !Array.isArray(data) && data.error) {
    throw new Error(String(data.error));
  }
  return data as T;
}

export async function fetchMspServices(): Promise<MspServiceRaw[]> {
  const data = await postMspForm<any[]>({ action: 'services' });
  if (!Array.isArray(data)) {
    throw new Error('Unexpected services payload from SMM gateway.');
  }
  return data
    .map((item) => ({
      service: Number(item.service),
      name: String(item.name || '').trim(),
      type: item.type ? String(item.type) : 'Default',
      category: String(item.category || 'General').trim(),
      rate: Number(item.rate || 0),
      min: Math.max(1, Number(item.min || 1)),
      max: Math.max(1, Number(item.max || 10000)),
      refill: Boolean(item.refill),
      cancel: Boolean(item.cancel),
      description: item.desc || item.description ? String(item.desc || item.description) : undefined,
    }))
    .filter((s) => Number.isFinite(s.service) && s.service > 0 && s.name);
}

export async function fetchMspBalance(): Promise<{ balance: number; currency: string }> {
  const data = await postMspForm<{ balance: string | number; currency?: string }>({ action: 'balance' });
  return {
    balance: Number(data?.balance ?? 0),
    currency: String(data?.currency || 'INR'),
  };
}

export async function placeMspOrder(input: {
  service: number;
  link: string;
  quantity: number;
}): Promise<{ order: number }> {
  const data = await postMspForm<{ order: string | number }>({
    action: 'add',
    service: input.service,
    link: input.link,
    quantity: input.quantity,
  });
  const orderId = Number(data?.order);
  if (!Number.isFinite(orderId) || orderId <= 0) {
    throw new Error('SMM gateway did not return a valid order ID.');
  }
  return { order: orderId };
}

export async function fetchMspOrderStatus(orderId: number): Promise<{
  charge: number;
  startCount: number | null;
  status: string;
  remains: number | null;
  currency: string;
}> {
  const data = await postMspForm<any>({ action: 'status', order: orderId });
  return {
    charge: Number(data?.charge || 0),
    startCount: data?.start_count != null && data.start_count !== '' ? Number(data.start_count) : null,
    status: String(data?.status || 'Pending'),
    remains: data?.remains != null && data.remains !== '' ? Number(data.remains) : null,
    currency: String(data?.currency || 'INR'),
  };
}

export async function createMspRefill(orderId: number): Promise<{ refill: string }> {
  const data = await postMspForm<any>({ action: 'refill', order: orderId });
  return { refill: String(data?.refill || '') };
}

export async function fetchMspRefillStatus(refillId: string): Promise<{ status: string }> {
  const data = await postMspForm<any>({ action: 'refill_status', refill: refillId });
  return { status: String(data?.status || 'Pending') };
}

export function computeToleeRatePer1000(
  mspRatePer1000: number,
  category: string,
  mspServiceId: number,
  config: MarginConfigLike
): number {
  const svcOverride = config.serviceMargins?.[String(mspServiceId)];
  const catOverride = config.categoryMargins?.[category];
  const rule: MarginOverride = svcOverride || catOverride || {
    type: 'percent',
    value: Number.isFinite(config.defaultPercent) ? config.defaultPercent : 30,
  };

  if (rule.type === 'fixed') {
    return Number(Math.max(0.01, mspRatePer1000 + rule.value).toFixed(4));
  }
  return Number(Math.max(0.01, mspRatePer1000 * (1 + rule.value / 100)).toFixed(4));
}

export function computeOrderPricing(params: {
  mspRatePer1000: number;
  category: string;
  mspServiceId: number;
  quantity: number;
  config: MarginConfigLike;
}): {
  mspCost: number;
  toleeRatePer1000: number;
  toleePrice: number;
  marginAmount: number;
  marginPercent: number;
} {
  const toleeRatePer1000 = computeToleeRatePer1000(
    params.mspRatePer1000,
    params.category,
    params.mspServiceId,
    params.config
  );
  const mspCost = Number(((params.mspRatePer1000 / 1000) * params.quantity).toFixed(4));
  const toleePrice = Number(Math.max(0.01, (toleeRatePer1000 / 1000) * params.quantity).toFixed(2));
  const marginAmount = Number((toleePrice - mspCost).toFixed(4));
  const marginPercent = mspCost > 0 ? Number(((marginAmount / mspCost) * 100).toFixed(2)) : 0;
  return { mspCost, toleeRatePer1000, toleePrice, marginAmount, marginPercent };
}

export function parseMspCsvServices(csvText: string): MspServiceRaw[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitRow = (line: string) => {
    const cols: string[] = [];
    let cur = '';
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuote = !inQuote;
      } else if (ch === ',' && !inQuote) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const idxOf = (...names: string[]) => headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));
  const idIdx = headers.findIndex((h) => h === 'id' || h === 'service_id' || h === 'service id');
  const resolvedIdIdx = idIdx >= 0 ? idIdx : idxOf('id', 'service');
  const nameIdx = headers.findIndex(
    (h, idx) => idx !== resolvedIdIdx && (h === 'service' || h === 'name' || h.includes('service name'))
  );
  const catIdx = idxOf('category');
  const rateIdx = idxOf('rate', 'price');
  const minIdx = idxOf('min');
  const maxIdx = idxOf('max');

  if (resolvedIdIdx < 0 || nameIdx < 0 || rateIdx < 0) return [];

  const deduped = new Map<number, MspServiceRaw>();
  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    const service = Number(cols[resolvedIdIdx]);
    const rate = Number(String(cols[rateIdx] || '0').replace(/[^\d.]/g, ''));
    if (!Number.isFinite(service) || service <= 0 || !cols[nameIdx]) continue;
    deduped.set(service, {
      service,
      name: cols[nameIdx],
      category: cols[catIdx] || 'General',
      rate: Number.isFinite(rate) ? rate : 0,
      min: Math.max(1, Number(cols[minIdx] || 10)),
      max: Math.max(1, Number(cols[maxIdx] || 10000)),
      refill: false,
      cancel: false,
    });
  }
  return Array.from(deduped.values());
}
