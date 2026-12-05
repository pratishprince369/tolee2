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
  source?: 'RETAILER_QR' | 'WHATSAPP_DASHBOARD';
}> {
  const { instanceName, instanceToken } = await resolveRetailerEvolutionInstance(listingId);
  if (!isExternalEvolutionConfigured()) {
    return { connected: false, phoneNumber: null, instanceName, instanceToken };
  }
  const live = await EvolutionEngine.ensureInstanceConnected(instanceName, instanceToken).catch(() => null);
  const retailerConnected = Boolean(live && live.state === 'open' && live.phoneNumber);
  const retailerPhone = retailerConnected ? live!.phoneNumber || null : null;

  await prisma.retailerWhatsappConfig
    .updateMany({
      where: { listingId, mode: 'EVOLUTION_QR' },
      data: {
        connectionStatus: retailerConnected ? 'CONNECTED' : 'DISCONNECTED',
        ...(retailerPhone ? { displayPhone: retailerPhone } : {}),
        lastVerifiedAt: new Date(),
      },
    })
    .catch(() => {});

  if (retailerConnected) {
    return {
      connected: true,
      phoneNumber: retailerPhone,
      instanceName,
      instanceToken,
      source: 'RETAILER_QR',
    };
  }

  // Fallback: connect GST Billing / Retailer tools to the shop owner's /whatsapp-dashboard session
  const listing = await prisma.expoListing
    .findUnique({
      where: { id: listingId },
      select: { userId: true },
    })
    .catch(() => null);

  if (listing?.userId) {
    const userInstanceName = `tolee_user_${listing.userId}`;
    const userInstanceToken = `tolee_token_${userInstanceName}`;
    const userLive = await EvolutionEngine.ensureInstanceConnected(userInstanceName, userInstanceToken).catch(() => null);
    if (userLive && userLive.state === 'open' && userLive.phoneNumber) {
      return {
        connected: true,
        phoneNumber: userLive.phoneNumber,
        instanceName: userInstanceName,
        instanceToken: userInstanceToken,
        source: 'WHATSAPP_DASHBOARD',
      };
    }
  }

  return {
    connected: false,
    phoneNumber: null,
    instanceName,
    instanceToken,
  };
}
