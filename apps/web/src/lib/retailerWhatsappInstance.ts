import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/expoEntitlements';
import { EvolutionEngine, isExternalEvolutionConfigured } from '@/lib/evolutionApiService';

export async function resolveRetailerEvolutionInstance(listingId: string): Promise<{
  instanceName: string;
  instanceToken: string;
}> {
  const existingConfig = await prisma.retailerWhatsappConfig
    .findUnique({
      where: { listingId },
      select: { phoneNumberId: true, accessTokenEncrypted: true },
    })
    .catch(() => null);

  if (existingConfig?.phoneNumberId && existingConfig.phoneNumberId.startsWith('tolee_retailer_')) {
    let token: string | undefined;
    if (existingConfig.accessTokenEncrypted) {
      try {
        const plain = decryptSecret(existingConfig.accessTokenEncrypted);
        const parsed = JSON.parse(plain);
        token = parsed?.token || undefined;
      } catch {}
    }
    const instanceName = existingConfig.phoneNumberId;
    return {
      instanceName,
      instanceToken: token || `tolee_token_${instanceName}`,
    };
  }

  const legacyName = `tolee_retailer_${listingId.slice(-8)}`;
  const legacyFound = await EvolutionEngine.findInstanceByName(legacyName).catch(() => null);
  if (legacyFound) {
    return {
      instanceName: legacyName,
      instanceToken: legacyFound.token || `tolee_token_${legacyName}`,
    };
  }

  const instanceName = `tolee_retailer_${listingId}`;
  return {
    instanceName,
    instanceToken: `tolee_token_${instanceName}`,
  };
}

export async function getRetailerWhatsAppLiveStatus(listingId: string): Promise<{
  connected: boolean;
  phoneNumber: string | null;
  instanceName: string;
  instanceToken: string;
}> {
  const { instanceName, instanceToken } = await resolveRetailerEvolutionInstance(listingId);
  if (!isExternalEvolutionConfigured()) {
    return { connected: false, phoneNumber: null, instanceName, instanceToken };
  }
  const live = await EvolutionEngine.ensureInstanceConnected(instanceName, instanceToken).catch(() => null);
  const connected = Boolean(live && live.state === 'open' && live.phoneNumber);
  const phoneNumber = connected ? live!.phoneNumber || null : null;

  await prisma.retailerWhatsappConfig
    .updateMany({
      where: { listingId, mode: 'EVOLUTION_QR' },
      data: {
        connectionStatus: connected ? 'CONNECTED' : 'DISCONNECTED',
        ...(phoneNumber ? { displayPhone: phoneNumber } : {}),
        lastVerifiedAt: new Date(),
      },
    })
    .catch(() => {});

  return {
    connected,
    phoneNumber,
    instanceName,
    instanceToken,
  };
}
