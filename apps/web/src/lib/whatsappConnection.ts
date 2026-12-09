import QRCode from 'qrcode';
import { prisma } from '@/lib/prisma';
import { decryptSecret, encryptSecret } from '@/lib/expoEntitlements';

/**
 * Single Unified WhatsApp Connection Layer (Evolution Go)
 *
 * Replaces all scattered EvolutionEngine / retailerWhatsappInstance / route-level
 * connection, QR, status, disconnect, wake, and send logic.
 */

export type WhatsAppOwner =
  | { kind: 'retailer'; listingId: string }
  | { kind: 'user'; userId: string };

export interface WhatsAppLiveStatus {
  connected: boolean;
  state: 'open' | 'connecting' | 'close';
  exists: boolean;
  phoneNumber: string | null;
  profileName: string | null;
  instanceName: string;
  instanceToken: string;
  source?: 'RETAILER_QR' | 'WHATSAPP_DASHBOARD';
  error?: string;
}

export interface WhatsAppQrResult {
  success: boolean;
  status: 'CONNECTED' | 'SCAN_QR' | 'CONNECTING' | 'ERROR';
  connected: boolean;
  qrDataUrl: string | null;
  phoneNumber: string | null;
  profileName: string | null;
  instanceName: string;
  error?: string;
}

export interface WhatsAppSendResult {
  success: boolean;
  messageId?: string;
  notConnected?: boolean;
  error?: string;
}

interface EvolutionInstanceRecord {
  id?: string;
  name: string;
  token?: string;
  jid?: string;
  connected?: boolean;
  profileName?: string;
}

function getEvolutionConfig() {
  const baseUrl = (process.env.EVOLUTION_GO_URL || process.env.EVOLUTION_API_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const keySource = process.env.EVOLUTION_GO_API_KEY
    ? 'EVOLUTION_GO_API_KEY'
    : process.env.EVOLUTION_API_KEY
      ? 'EVOLUTION_API_KEY'
      : 'FALLBACK';
  const apiKey = (
    process.env.EVOLUTION_GO_API_KEY ||
    process.env.EVOLUTION_API_KEY ||
    'tolee_evolution_secret_key'
  ).trim();
  return { baseUrl, apiKey, keySource, keyLen: apiKey.length };
}

export function isWhatsAppGatewayConfigured(): boolean {
  return Boolean(getEvolutionConfig().baseUrl);
}

export function formatWhatsAppJidToPhone(jid: string | null | undefined): string | null {
  if (!jid) return null;
  const raw = String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
  if (raw.length < 10) return null;
  return `+${raw}`;
}

function defaultInstanceName(owner: WhatsAppOwner): string {
  return owner.kind === 'retailer'
    ? `tolee_retailer_${owner.listingId}`
    : `tolee_user_${owner.userId}`;
}

function defaultInstanceToken(instanceName: string): string {
  return `tolee_token_${instanceName}`;
}

async function normalizeQrToDataUrl(rawQr: string | null | undefined): Promise<string | null> {
  if (!rawQr || typeof rawQr !== 'string') return null;
  const trimmed = rawQr.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (/^[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length > 200) {
    return `data:image/png;base64,${trimmed}`;
  }
  try {
    return await QRCode.toDataURL(trimmed, { width: 280, margin: 2 });
  } catch {
    return null;
  }
}

function formatStepError(step: string, status: number | null, rawBody: string, err?: any): string {
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError' || /aborted|timeout/i.test(String(err?.message || ''))) {
    return `[${step}] WhatsApp gateway timed out waking up on Render. Please retry in a few seconds.`;
  }
  const msg = rawBody.trim() || err?.message || 'Unknown error';
  if (status === 401 || /not authorized|unauthorized/i.test(msg)) {
    const cfg = getEvolutionConfig();
    return `[${step}] HTTP ${status || 401}: not authorized (url=${cfg.baseUrl}, header=apikey, source=${cfg.keySource}, len=${cfg.keyLen}) — verify Render active auth key matches.`;
  }
  return status ? `[${step}] HTTP ${status}: ${msg.slice(0, 180)}` : `[${step}] ${msg.slice(0, 180)}`;
}

async function evolutionFetch(
  step: string,
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    token?: string;
    body?: Record<string, any>;
    timeoutMs?: number;
    wakeRetry?: boolean;
  } = {}
): Promise<{ ok: boolean; status: number; data: any; rawText: string; error?: string }> {
  const { baseUrl, apiKey } = getEvolutionConfig();
  if (!baseUrl) {
    return {
      ok: false,
      status: 503,
      data: null,
      rawText: '',
      error: `[${step}] EVOLUTION_GO_URL is not configured on the server.`,
    };
  }

  const doFetch = async (timeoutMs: number) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        apikey: options.token || apiKey,
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    const rawText = await res.text().catch(() => '');
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = {};
    }
    return { res, rawText, data };
  };

  try {
    const first = await doFetch(options.timeoutMs ?? 10000);
    if (
      options.wakeRetry !== false &&
      (first.res.status === 502 || first.res.status === 503 || first.res.status === 504)
    ) {
      await fetch(`${baseUrl}/instance/all`, {
        method: 'GET',
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(25000),
        cache: 'no-store',
      }).catch(() => null);
      const retry = await doFetch(12000);
      if (retry.res.ok) {
        return { ok: true, status: retry.res.status, data: retry.data, rawText: retry.rawText };
      }
      const errMsg = retry.data?.error || retry.data?.message || retry.rawText;
      return {
        ok: false,
        status: retry.res.status,
        data: retry.data,
        rawText: retry.rawText,
        error: formatStepError(step, retry.res.status, String(errMsg || retry.res.statusText)),
      };
    }

    if (first.res.ok) {
      return { ok: true, status: first.res.status, data: first.data, rawText: first.rawText };
    }
    const errMsg = first.data?.error || first.data?.message || first.rawText;
    return {
      ok: false,
      status: first.res.status,
      data: first.data,
      rawText: first.rawText,
      error: formatStepError(step, first.res.status, String(errMsg || first.res.statusText)),
    };
  } catch (err: any) {
    if (options.wakeRetry !== false) {
      try {
        await fetch(`${baseUrl}/instance/all`, {
          method: 'GET',
          headers: { apikey: apiKey },
          signal: AbortSignal.timeout(25000),
          cache: 'no-store',
        }).catch(() => null);
        const retry = await doFetch(12000);
        if (retry.res.ok) {
          return { ok: true, status: retry.res.status, data: retry.data, rawText: retry.rawText };
        }
        const errMsg = retry.data?.error || retry.data?.message || retry.rawText;
        return {
          ok: false,
          status: retry.res.status,
          data: retry.data,
          rawText: retry.rawText,
          error: formatStepError(step, retry.res.status, String(errMsg || retry.res.statusText)),
        };
      } catch (retryErr: any) {
        return {
          ok: false,
          status: 0,
          data: null,
          rawText: '',
          error: formatStepError(step, null, '', retryErr),
        };
      }
    }
    return {
      ok: false,
      status: 0,
      data: null,
      rawText: '',
      error: formatStepError(step, null, '', err),
    };
  }
}

async function listAllInstances(): Promise<{
  ok: boolean;
  instances: EvolutionInstanceRecord[];
  error?: string;
}> {
  const res = await evolutionFetch('listInstances GET /instance/all', '/instance/all', {
    method: 'GET',
    timeoutMs: 10000,
  });
  if (!res.ok) {
    return { ok: false, instances: [], error: res.error };
  }
  const list: any[] = Array.isArray(res.data?.data)
    ? res.data.data
    : Array.isArray(res.data)
      ? res.data
      : [];
  const mapped: EvolutionInstanceRecord[] = list
    .map((item) => ({
      id: item?.id ? String(item.id) : undefined,
      name: String(item?.name || item?.instanceName || item?.instance?.instanceName || '').trim(),
      token: item?.token ? String(item.token) : undefined,
      jid: item?.jid ? String(item.jid) : undefined,
      connected: typeof item?.connected === 'boolean' ? item.connected : undefined,
      profileName: item?.profileName ? String(item.profileName) : undefined,
    }))
    .filter((i) => Boolean(i.name));
  return { ok: true, instances: mapped };
}

export async function resolveOwnerInstance(owner: WhatsAppOwner): Promise<{
  instanceName: string;
  instanceToken: string;
}> {
  if (owner.kind === 'retailer') {
    const cfg = await prisma.retailerWhatsappConfig
      .findUnique({
        where: { listingId: owner.listingId },
        select: { phoneNumberId: true, accessTokenEncrypted: true },
      })
      .catch(() => null);

    if (cfg?.phoneNumberId && cfg.phoneNumberId.startsWith('tolee_retailer_')) {
      let token: string | undefined;
      if (cfg.accessTokenEncrypted) {
        try {
          const parsed = JSON.parse(decryptSecret(cfg.accessTokenEncrypted));
          token = parsed?.token || undefined;
        } catch {}
      }
      return {
        instanceName: cfg.phoneNumberId,
        instanceToken: token || defaultInstanceToken(cfg.phoneNumberId),
      };
    }

    const legacyName = `tolee_retailer_${owner.listingId.slice(-8)}`;
    const primaryName = defaultInstanceName(owner);
    const listed = await listAllInstances().catch(() => ({ ok: false, instances: [] as EvolutionInstanceRecord[] }));
    const found = listed.instances.find((i) => i.name === primaryName || i.name === legacyName);
    if (found) {
      return {
        instanceName: found.name,
        instanceToken: found.token || defaultInstanceToken(found.name),
      };
    }

    return {
      instanceName: primaryName,
      instanceToken: defaultInstanceToken(primaryName),
    };
  }

  const instanceName = defaultInstanceName(owner);
  return {
    instanceName,
    instanceToken: defaultInstanceToken(instanceName),
  };
}

async function syncDbStatus(owner: WhatsAppOwner, status: WhatsAppLiveStatus): Promise<void> {
  if (owner.kind === 'retailer') {
    await prisma.retailerWhatsappConfig
      .updateMany({
        where: { listingId: owner.listingId, mode: 'EVOLUTION_QR' },
        data: {
          connectionStatus: status.connected ? 'CONNECTED' : 'DISCONNECTED',
          ...(status.connected && status.phoneNumber ? { displayPhone: status.phoneNumber } : {}),
          ...(!status.connected ? { displayPhone: null } : {}),
          lastVerifiedAt: new Date(),
        },
      })
      .catch(() => {});
    return;
  }

  await prisma.whatsAppSession
    .upsert({
      where: { userId: owner.userId },
      create: {
        userId: owner.userId,
        openwaSessionId: status.instanceName,
        phoneNumber: status.connected ? status.phoneNumber : null,
        status: status.connected ? 'CONNECTED' : 'DISCONNECTED',
        lastConnectedAt: status.connected ? new Date() : null,
        lastActivityAt: new Date(),
      },
      update: {
        openwaSessionId: status.instanceName,
        status: status.connected ? 'CONNECTED' : 'DISCONNECTED',
        phoneNumber: status.connected ? status.phoneNumber : null,
        lastConnectedAt: status.connected ? new Date() : null,
        lastActivityAt: new Date(),
      },
    })
    .catch(() => {});
}

async function checkInstanceLive(
  instanceName: string,
  fallbackToken: string,
  listed?: { ok: boolean; instances: EvolutionInstanceRecord[]; error?: string }
): Promise<WhatsAppLiveStatus> {
  const catalog = listed || (await listAllInstances());
  if (!catalog.ok) {
    return {
      connected: false,
      state: 'close',
      exists: false,
      phoneNumber: null,
      profileName: null,
      instanceName,
      instanceToken: fallbackToken,
      error: catalog.error,
    };
  }

  const found = catalog.instances.find((i) => i.name === instanceName);
  if (!found) {
    // Do not poll /instance/connectionState on non-existent instances (prevents 404 log spam).
    return {
      connected: false,
      state: 'close',
      exists: false,
      phoneNumber: null,
      profileName: null,
      instanceName,
      instanceToken: fallbackToken,
    };
  }

  const activeToken = found.token || fallbackToken;
  const statusRes = await evolutionFetch('getStatus GET /instance/status', '/instance/status', {
    method: 'GET',
    token: activeToken,
    timeoutMs: 8000,
    wakeRetry: false,
  });

  if (statusRes.ok) {
    const payload = statusRes.data?.data || statusRes.data || {};
    const rawState = String(payload?.state || payload?.status || '').toLowerCase();
    const isConnected =
      Boolean(payload?.Connected || payload?.connected) || rawState === 'open' || rawState === 'connected';
    const isLoggedIn = payload?.LoggedIn !== false;
    const jid = payload?.jid || payload?.Jid || found.jid;
    const phoneNumber = formatWhatsAppJidToPhone(jid);

    if (isConnected && isLoggedIn && phoneNumber) {
      return {
        connected: true,
        state: 'open',
        exists: true,
        phoneNumber,
        profileName: payload?.profileName || found.profileName || null,
        instanceName,
        instanceToken: activeToken,
      };
    }

    const state: 'connecting' | 'close' =
      rawState === 'connecting' ? 'connecting' : 'close';
    return {
      connected: false,
      state,
      exists: true,
      phoneNumber: null,
      profileName: null,
      instanceName,
      instanceToken: activeToken,
    };
  }

  if (found.connected && found.jid) {
    const phone = formatWhatsAppJidToPhone(found.jid);
    if (phone) {
      return {
        connected: true,
        state: 'open',
        exists: true,
        phoneNumber: phone,
        profileName: found.profileName || null,
        instanceName,
        instanceToken: activeToken,
      };
    }
  }

  return {
    connected: false,
    state: 'close',
    exists: true,
    phoneNumber: null,
    profileName: null,
    instanceName,
    instanceToken: activeToken,
    error: statusRes.error,
  };
}

/**
 * ONE Status Function:
 * Always checks live Evolution Go state. Never trusts stale DB flags.
 * For retailers, falls back to the shop owner's /whatsapp-dashboard session if retailer QR is disconnected.
 */
export async function getWhatsAppStatus(
  owner: WhatsAppOwner,
  opts: { allowOwnerFallback?: boolean; syncDb?: boolean } = {}
): Promise<WhatsAppLiveStatus> {
  const { instanceName, instanceToken } = await resolveOwnerInstance(owner);
  if (!isWhatsAppGatewayConfigured()) {
    return {
      connected: false,
      state: 'close',
      exists: false,
      phoneNumber: null,
      profileName: null,
      instanceName,
      instanceToken,
      error: '[getWhatsAppStatus] EVOLUTION_GO_URL is not configured on the server.',
    };
  }

  const catalog = await listAllInstances();
  const primary = await checkInstanceLive(instanceName, instanceToken, catalog);
  if (opts.syncDb !== false) {
    await syncDbStatus(owner, primary);
  }

  if (primary.connected) {
    return {
      ...primary,
      source: owner.kind === 'retailer' ? 'RETAILER_QR' : 'WHATSAPP_DASHBOARD',
    };
  }

  if (owner.kind === 'retailer' && opts.allowOwnerFallback !== false) {
    const listing = await prisma.expoListing
      .findUnique({ where: { id: owner.listingId }, select: { userId: true } })
      .catch(() => null);
    if (listing?.userId) {
      const userInstanceName = defaultInstanceName({ kind: 'user', userId: listing.userId });
      const userInstanceToken = defaultInstanceToken(userInstanceName);
      const userLive = await checkInstanceLive(userInstanceName, userInstanceToken, catalog);
      if (userLive.connected) {
        return {
          ...userLive,
          source: 'WHATSAPP_DASHBOARD',
        };
      }
    }
  }

  return primary;
}

/**
 * ONE QR Flow:
 * Create-or-reuse instance on Evolution Go, start connect, fetch QR once without hanging 30s.
 */
export async function requestWhatsAppQr(owner: WhatsAppOwner): Promise<WhatsAppQrResult> {
  const { instanceName, instanceToken } = await resolveOwnerInstance(owner);
  if (!isWhatsAppGatewayConfigured()) {
    return {
      success: false,
      status: 'ERROR',
      connected: false,
      qrDataUrl: null,
      phoneNumber: null,
      profileName: null,
      instanceName,
      error: '[requestWhatsAppQr] EVOLUTION_GO_URL is not configured on the server.',
    };
  }

  const catalog = await listAllInstances();
  if (!catalog.ok) {
    return {
      success: false,
      status: 'ERROR',
      connected: false,
      qrDataUrl: null,
      phoneNumber: null,
      profileName: null,
      instanceName,
      error: catalog.error,
    };
  }

  let found = catalog.instances.find((i) => i.name === instanceName);
  let activeToken = found?.token || instanceToken;

  if (found) {
    const live = await checkInstanceLive(instanceName, activeToken, catalog);
    if (live.connected && live.phoneNumber) {
      await syncDbStatus(owner, live);
      return {
        success: true,
        status: 'CONNECTED',
        connected: true,
        qrDataUrl: null,
        phoneNumber: live.phoneNumber,
        profileName: live.profileName,
        instanceName,
      };
    }
  } else {
    const created = await evolutionFetch('createInstance POST /instance/create', '/instance/create', {
      method: 'POST',
      timeoutMs: 10000,
      body: {
        name: instanceName,
        instanceName,
        token: activeToken,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS',
        reject_call: false,
        msg_call: 'Calls are not supported.',
        groupsIgnore: false,
        alwaysOnline: true,
        readMessages: false,
        readStatus: false,
        syncFullHistory: false,
        sync_full_history: false,
      },
    });
    if (!created.ok) {
      return {
        success: false,
        status: 'ERROR',
        connected: false,
        qrDataUrl: null,
        phoneNumber: null,
        profileName: null,
        instanceName,
        error: created.error,
      };
    }
    const createdToken = created.data?.data?.token || created.data?.token;
    if (createdToken) activeToken = String(createdToken);
  }

  if (owner.kind === 'retailer') {
    const encrypted = encryptSecret(JSON.stringify({ token: activeToken }));
    await prisma.retailerWhatsappConfig
      .upsert({
        where: { listingId: owner.listingId },
        create: {
          listingId: owner.listingId,
          ownerUserId: '',
          mode: 'EVOLUTION_QR',
          phoneNumberId: instanceName,
          accessTokenEncrypted: encrypted,
          connectionStatus: 'DISCONNECTED',
        },
        update: {
          mode: 'EVOLUTION_QR',
          phoneNumberId: instanceName,
          accessTokenEncrypted: encrypted,
        },
      })
      .catch(() => {});
  }

  const appBase = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')
  )
    .trim()
    .replace(/\/+$/, '');
  const webhookUrl = appBase ? `${appBase}/api/whatsapp/webhook` : '';

  const conn = await evolutionFetch('connectInstance POST /instance/connect', '/instance/connect', {
    method: 'POST',
    token: activeToken,
    body: webhookUrl
      ? { webhookUrl, subscribe: ['MESSAGE', 'READ_RECEIPT', 'CONNECTION'] }
      : {},
    timeoutMs: 8000,
    wakeRetry: false,
  });

  if (!conn.ok && conn.status !== 409 && !/already/i.test(conn.rawText || '')) {
    return {
      success: false,
      status: 'ERROR',
      connected: false,
      qrDataUrl: null,
      phoneNumber: null,
      profileName: null,
      instanceName,
      error: conn.error,
    };
  }

  const connQrRaw =
    conn.data?.data?.Qrcode ||
    conn.data?.data?.qrcode ||
    conn.data?.base64 ||
    conn.data?.qrcode?.base64 ||
    conn.data?.code;
  const connQr = await normalizeQrToDataUrl(connQrRaw);
  if (connQr) {
    return {
      success: true,
      status: 'SCAN_QR',
      connected: false,
      qrDataUrl: connQr,
      phoneNumber: null,
      profileName: null,
      instanceName,
    };
  }

  const qrRes = await evolutionFetch('fetchQr GET /instance/qr', '/instance/qr', {
    method: 'GET',
    token: activeToken,
    timeoutMs: 6000,
    wakeRetry: false,
  });

  if (qrRes.ok) {
    const qrRaw =
      qrRes.data?.data?.Qrcode ||
      qrRes.data?.data?.qrcode ||
      qrRes.data?.base64 ||
      qrRes.data?.qrcode ||
      qrRes.data?.code;
    const qrDataUrl = await normalizeQrToDataUrl(qrRaw);
    if (qrDataUrl) {
      return {
        success: true,
        status: 'SCAN_QR',
        connected: false,
        qrDataUrl,
        phoneNumber: null,
        profileName: null,
        instanceName,
      };
    }
  }

  // Not ready yet: tell UI to poll cleanly instead of blocking the serverless function
  return {
    success: true,
    status: 'CONNECTING',
    connected: false,
    qrDataUrl: null,
    phoneNumber: null,
    profileName: null,
    instanceName,
  };
}

/**
 * ONE Connect / Poll Flow:
 * Used by UI polling while QR is displayed or warming up.
 */
export async function pollWhatsAppQrStatus(owner: WhatsAppOwner): Promise<WhatsAppQrResult> {
  const live = await getWhatsAppStatus(owner, { allowOwnerFallback: false, syncDb: true });
  if (live.error && !live.exists) {
    return {
      success: false,
      status: 'ERROR',
      connected: false,
      qrDataUrl: null,
      phoneNumber: null,
      profileName: null,
      instanceName: live.instanceName,
      error: live.error,
    };
  }

  if (live.connected && live.phoneNumber) {
    return {
      success: true,
      status: 'CONNECTED',
      connected: true,
      qrDataUrl: null,
      phoneNumber: live.phoneNumber,
      profileName: live.profileName,
      instanceName: live.instanceName,
    };
  }

  if (!live.exists) {
    return requestWhatsAppQr(owner);
  }

  const qrRes = await evolutionFetch('pollQr GET /instance/qr', '/instance/qr', {
    method: 'GET',
    token: live.instanceToken,
    timeoutMs: 6000,
    wakeRetry: false,
  });

  if (qrRes.ok) {
    const qrRaw =
      qrRes.data?.data?.Qrcode ||
      qrRes.data?.data?.qrcode ||
      qrRes.data?.base64 ||
      qrRes.data?.qrcode ||
      qrRes.data?.code;
    const qrDataUrl = await normalizeQrToDataUrl(qrRaw);
    if (qrDataUrl) {
      return {
        success: true,
        status: 'SCAN_QR',
        connected: false,
        qrDataUrl,
        phoneNumber: null,
        profileName: null,
        instanceName: live.instanceName,
      };
    }
  }

  return {
    success: true,
    status: 'CONNECTING',
    connected: false,
    qrDataUrl: null,
    phoneNumber: null,
    profileName: null,
    instanceName: live.instanceName,
  };
}

/**
 * ONE Disconnect Flow:
 * Cleanly disconnects & removes instance on Evolution Go + clears DB state
 * so re-pairing works cleanly on the first attempt.
 */
export async function disconnectWhatsApp(owner: WhatsAppOwner): Promise<{ success: boolean; error?: string }> {
  const { instanceName, instanceToken } = await resolveOwnerInstance(owner);
  const catalog = await listAllInstances().catch(() => ({ ok: false, instances: [] as EvolutionInstanceRecord[] }));
  const found = catalog.instances.find((i) => i.name === instanceName);
  const activeToken = found?.token || instanceToken;

  if (found) {
    await evolutionFetch('disconnect POST /instance/disconnect', '/instance/disconnect', {
      method: 'POST',
      token: activeToken,
      timeoutMs: 6000,
      wakeRetry: false,
    }).catch(() => null);

    await evolutionFetch(
      `logout DELETE /instance/logout/${instanceName}`,
      `/instance/logout/${encodeURIComponent(instanceName)}`,
      { method: 'DELETE', timeoutMs: 6000, wakeRetry: false }
    ).catch(() => null);

    if (found.id) {
      await evolutionFetch(
        `delete DELETE /instance/delete/${found.id}`,
        `/instance/delete/${encodeURIComponent(found.id)}`,
        { method: 'DELETE', timeoutMs: 6000, wakeRetry: false }
      ).catch(() => null);
    }
  }

  await syncDbStatus(owner, {
    connected: false,
    state: 'close',
    exists: false,
    phoneNumber: null,
    profileName: null,
    instanceName,
    instanceToken: activeToken,
  });

  return { success: true };
}

/**
 * Wake a sleeping Evolution Go session from persisted creds (no QR) if needed,
 * then return live status.
 */
export async function wakeAndVerifySession(owner: WhatsAppOwner): Promise<WhatsAppLiveStatus> {
  const status = await getWhatsAppStatus(owner, { allowOwnerFallback: owner.kind === 'retailer', syncDb: true });
  if (status.connected) return status;
  if (!status.exists) return status;

  await evolutionFetch('wakeReconnect POST /instance/connect', '/instance/connect', {
    method: 'POST',
    token: status.instanceToken,
    body: {},
    timeoutMs: 8000,
    wakeRetry: true,
  }).catch(() => null);

  await new Promise((r) => setTimeout(r, 1500));
  return getWhatsAppStatus(owner, { allowOwnerFallback: owner.kind === 'retailer', syncDb: true });
}

/**
 * ONE Send Path:
 * Every feature (Shoot, Broadcast, GST Bill, Scratch Card, AI Manager, Quick Send)
 * sends through this single function.
 */
export async function sendWhatsAppMessage(params: {
  owner: WhatsAppOwner;
  toPhone: string;
  text?: string;
  media?: {
    urlOrBase64: string;
    type: 'image' | 'video' | 'document';
    caption?: string;
    fileName?: string;
  };
  allowOwnerFallback?: boolean;
}): Promise<WhatsAppSendResult> {
  const cleanNumber = params.toPhone.replace(/[^\d]/g, '');
  if (cleanNumber.length < 10) {
    return { success: false, error: '[sendWhatsAppMessage] Invalid recipient phone number.' };
  }

  let live = await getWhatsAppStatus(params.owner, {
    allowOwnerFallback: params.allowOwnerFallback ?? params.owner.kind === 'retailer',
    syncDb: true,
  });

  if (!live.connected && live.exists) {
    live = await wakeAndVerifySession(params.owner);
  }

  if (!live.connected) {
    return {
      success: false,
      notConnected: true,
      error: live.error || '[sendWhatsAppMessage] WhatsApp is not connected. Please scan QR to connect.',
    };
  }

function extractEvolutionMessageId(resData: any): string | null {
  const payload = resData?.data || resData || {};
  const id =
    payload?.key?.id ||
    payload?.Info?.ID ||
    payload?.Info?.id ||
    payload?.ID ||
    payload?.id ||
    payload?.messageId ||
    payload?.MessageId ||
    payload?.Id ||
    resData?.Info?.ID ||
    resData?.key?.id ||
    resData?.ID ||
    resData?.id ||
    resData?.messageId;
  if (id) return String(id);
  if (
    resData?.message === 'success' ||
    resData?.status === 'success' ||
    resData?.success === true ||
    payload?.message === 'success'
  ) {
    return `evo_${Date.now()}`;
  }
  return null;
}

  if (params.media) {
    const fileName =
      params.media.fileName ||
      (params.media.type === 'document'
        ? 'document.pdf'
        : params.media.type === 'video'
          ? 'video.mp4'
          : 'image.jpg');
    const rawMedia = params.media.urlOrBase64.trim();
    const goMediaUrl = /^https?:\/\//i.test(rawMedia)
      ? rawMedia
      : rawMedia.replace(/^data:[^;]+;base64,/i, '');

    const typingDelayMs = 2000 + Math.floor(Math.random() * 2500);
    const res = await evolutionFetch('sendMedia POST /send/media', '/send/media', {
      method: 'POST',
      token: live.instanceToken,
      timeoutMs: 18000,
      body: {
        number: cleanNumber,
        type: params.media.type,
        url: goMediaUrl,
        filename: fileName,
        caption: params.media.caption || '',
        options: {
          delay: typingDelayMs,
          presence: 'composing',
        },
      },
    });

    const messageId = extractEvolutionMessageId(res.data);
    if (res.ok && messageId) {
      return { success: true, messageId };
    }
    return {
      success: false,
      error: res.error || `[sendMedia POST /send/media] HTTP ${res.status}: Media send did not return a messageId.`,
    };
  }

  const typingDelayMs = 2000 + Math.floor(Math.random() * 2500);
  const res = await evolutionFetch('sendText POST /send/text', '/send/text', {
    method: 'POST',
    token: live.instanceToken,
    timeoutMs: 12000,
    body: {
      number: cleanNumber,
      text: params.text || '',
      options: {
        delay: typingDelayMs,
        presence: 'composing',
        linkPreview: true,
      },
    },
  });

  const messageId = extractEvolutionMessageId(res.data);
  if (res.ok && messageId) {
    return { success: true, messageId };
  }
  return {
    success: false,
    error: res.error || '[sendText POST /send/text] Text send failed without a messageId.',
  };
}
