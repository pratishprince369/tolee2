import { prisma } from '@/lib/prisma';
import {
  fetchMspServices,
  MarginConfigLike,
  MspServiceRaw,
  parseMspCsvServices,
} from '@/lib/mspPanelClient';

export async function getOrCreateSmmMarginConfig(): Promise<MarginConfigLike> {
  let cfg = await prisma.smmMarginConfig.findFirst();
  if (!cfg) {
    cfg = await prisma.smmMarginConfig.create({
      data: { defaultPercent: 30.0 },
    });
  }
  return {
    defaultPercent: cfg.defaultPercent,
    categoryMargins: (cfg.categoryMargins as any) || {},
    serviceMargins: (cfg.serviceMargins as any) || {},
  };
}

export async function syncSmmServicesFromList(rawList: MspServiceRaw[]): Promise<number> {
  const now = new Date();
  let count = 0;
  // Batch in chunks of 50 to avoid connection pool exhaustion
  for (let i = 0; i < rawList.length; i += 50) {
    const chunk = rawList.slice(i, i + 50);
    await prisma.$transaction(
      chunk.map((s) =>
        prisma.smmService.upsert({
          where: { mspServiceId: s.service },
          create: {
            mspServiceId: s.service,
            name: s.name,
            category: s.category,
            type: s.type || 'Default',
            mspRatePer1000: s.rate,
            min: s.min,
            max: s.max,
            refill: s.refill,
            cancel: s.cancel,
            description: s.description || null,
            isActive: true,
            lastSyncedAt: now,
          },
          update: {
            name: s.name,
            category: s.category,
            type: s.type || 'Default',
            mspRatePer1000: s.rate,
            min: s.min,
            max: s.max,
            refill: s.refill,
            cancel: s.cancel,
            description: s.description || null,
            isActive: true,
            lastSyncedAt: now,
          },
        })
      )
    );
    count += chunk.length;
  }
  return count;
}

export async function syncSmmServicesFromGateway(): Promise<{
  syncedCount: number;
  lastSyncedAt: Date;
  error?: string;
}> {
  try {
    const raw = await fetchMspServices();
    const syncedCount = await syncSmmServicesFromList(raw);
    return { syncedCount, lastSyncedAt: new Date() };
  } catch (err: any) {
    return { syncedCount: 0, lastSyncedAt: new Date(), error: err?.message || 'Sync failed' };
  }
}

export async function importSmmServicesFromCsv(csvText: string): Promise<number> {
  const parsed = parseMspCsvServices(csvText);
  if (parsed.length === 0) {
    throw new Error('No valid services found in CSV.');
  }
  return syncSmmServicesFromList(parsed);
}
