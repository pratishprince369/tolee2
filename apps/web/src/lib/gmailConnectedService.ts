import crypto from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { decryptSecret, encryptSecret } from '@/lib/expoEntitlements';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
];

function getAppOrigin(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://www.tolee.in')
    .trim()
    .replace(/\/+$/, '');
}

export function getGmailRedirectUri(): string {
  return `${getAppOrigin()}/api/ai/connected-apps/gmail/callback`;
}

function getStateSecret(): string {
  return (
    process.env.NEXTAUTH_SECRET ||
    process.env.SUPER_ADMIN_JWT_SECRET ||
    'tolee-gmail-oauth-state-fallback'
  );
}

export function signGmailOAuthState(payload: { listingId: string; userId: string }): string {
  const data = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 15 * 60 * 1000 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getStateSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyGmailOAuthState(token: string): { listingId: string; userId: string } | null {
  const [data, sig] = String(token || '').split('.');
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', getStateSecret()).update(data).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed?.listingId || !parsed?.userId || !parsed?.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    return { listingId: String(parsed.listingId), userId: String(parsed.userId) };
  } catch {
    return null;
  }
}

export function buildGmailAuthUrl(params: { listingId: string; userId: string }): string | null {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) return null;
  const state = signGmailOAuthState(params);
  const qs = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getGmailRedirectUri(),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: GMAIL_SCOPES.join(' '),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${qs.toString()}`;
}

export async function exchangeAndSaveGmailCode(params: {
  code: string;
  listingId: string;
  userId: string;
}) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth client is not configured.');
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: getGmailRedirectUri(),
      grant_type: 'authorization_code',
    }).toString(),
  });
  const tokenJson = await tokenRes.json().catch(() => null);
  if (!tokenRes.ok || !tokenJson?.access_token) {
    throw new Error('Failed to exchange Google OAuth code.');
  }

  const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const userJson = await userRes.json().catch(() => null);
  const accountEmail = String(userJson?.email || '').trim().toLowerCase();
  if (!accountEmail) {
    throw new Error('Could not read Gmail email address.');
  }

  const expiresAt = tokenJson.expires_in
    ? new Date(Date.now() + Number(tokenJson.expires_in) * 1000)
    : null;

  const accessTokenEncrypted = encryptSecret(String(tokenJson.access_token));
  const refreshTokenEncrypted = tokenJson.refresh_token
    ? encryptSecret(String(tokenJson.refresh_token))
    : null;

  await prisma.connectedAccount.upsert({
    where: { listingId_provider: { listingId: params.listingId, provider: 'GMAIL' } },
    create: {
      listingId: params.listingId,
      userId: params.userId,
      provider: 'GMAIL',
      accountEmail,
      scopes: GMAIL_SCOPES,
      accessTokenEncrypted,
      refreshTokenEncrypted,
      tokenExpiresAt: expiresAt,
      status: 'CONNECTED',
    },
    update: {
      userId: params.userId,
      accountEmail,
      scopes: GMAIL_SCOPES,
      accessTokenEncrypted,
      ...(refreshTokenEncrypted ? { refreshTokenEncrypted } : {}),
      tokenExpiresAt: expiresAt,
      status: 'CONNECTED',
    },
  });

  return { accountEmail };
}

export async function getGmailConnectionStatus(listingId: string): Promise<{
  connected: boolean;
  email: string | null;
  scopes: string[];
}> {
  const acc = await prisma.connectedAccount.findUnique({
    where: { listingId_provider: { listingId, provider: 'GMAIL' } },
    select: { status: true, accountEmail: true, scopes: true },
  });
  if (!acc || acc.status !== 'CONNECTED') {
    return { connected: false, email: null, scopes: [] };
  }
  return { connected: true, email: acc.accountEmail, scopes: acc.scopes || [] };
}

export async function disconnectGmail(listingId: string): Promise<void> {
  await prisma.connectedAccount.updateMany({
    where: { listingId, provider: 'GMAIL' },
    data: {
      status: 'DISCONNECTED',
      accessTokenEncrypted: '',
      refreshTokenEncrypted: null,
      tokenExpiresAt: null,
    },
  });
}

async function getValidGmailAccessToken(listingId: string): Promise<{
  accessToken: string;
  accountEmail: string;
} | null> {
  const acc = await prisma.connectedAccount.findUnique({
    where: { listingId_provider: { listingId, provider: 'GMAIL' } },
  });
  if (!acc || acc.status !== 'CONNECTED' || !acc.accessTokenEncrypted) {
    return null;
  }

  const now = Date.now();
  const expired = acc.tokenExpiresAt ? acc.tokenExpiresAt.getTime() - 60_000 <= now : false;
  if (!expired) {
    const token = decryptSecret(acc.accessTokenEncrypted);
    if (token) return { accessToken: token, accountEmail: acc.accountEmail };
  }

  const refreshToken = decryptSecret(acc.refreshTokenEncrypted);
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!refreshToken || !clientId || !clientSecret) return null;

  const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
  });
  const refreshJson = await refreshRes.json().catch(() => null);
  if (!refreshRes.ok || !refreshJson?.access_token) {
    return null;
  }

  const nextToken = String(refreshJson.access_token);
  const nextExp = refreshJson.expires_in
    ? new Date(Date.now() + Number(refreshJson.expires_in) * 1000)
    : null;

  await prisma.connectedAccount.update({
    where: { id: acc.id },
    data: {
      accessTokenEncrypted: encryptSecret(nextToken),
      tokenExpiresAt: nextExp,
    },
  });

  return { accessToken: nextToken, accountEmail: acc.accountEmail };
}

export async function searchShopGmail(listingId: string, query: string, maxResults = 5) {
  const auth = await getValidGmailAccessToken(listingId);
  if (!auth) {
    return { success: false, connected: false, error: 'Gmail is not connected. Please connect Gmail first.' };
  }

  const qs = new URLSearchParams({
    q: query.trim() || 'in:inbox',
    maxResults: String(Math.min(10, Math.max(1, maxResults))),
  });
  const listRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${auth.accessToken}` },
  });
  const listJson = await listRes.json().catch(() => null);
  if (!listRes.ok) {
    return { success: false, error: 'Could not read Gmail messages right now.' };
  }

  const ids: string[] = Array.isArray(listJson?.messages)
    ? listJson.messages.map((m: any) => String(m.id)).slice(0, 5)
    : [];

  const emails = await Promise.all(
    ids.map(async (id) => {
      const mRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        { headers: { Authorization: `Bearer ${auth.accessToken}` } }
      );
      const mJson = await mRes.json().catch(() => null);
      const headers: Array<{ name: string; value: string }> = mJson?.payload?.headers || [];
      const h = (name: string) =>
        headers.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        id,
        from: h('From'),
        subject: h('Subject') || '(No subject)',
        date: h('Date'),
        snippet: String(mJson?.snippet || '').slice(0, 200),
      };
    })
  );

  return { success: true, accountEmail: auth.accountEmail, count: emails.length, emails };
}

export async function sendShopGmail(
  listingId: string,
  params: { to: string; subject: string; body: string }
) {
  const auth = await getValidGmailAccessToken(listingId);
  if (!auth) {
    return { success: false, error: 'Gmail is not connected. Please connect Gmail first.' };
  }

  const to = params.to.trim();
  const subject = params.subject.trim() || 'Message from shop';
  const body = params.body.trim();
  if (!to || !body) {
    return { success: false, error: 'Recipient email (to) and body are required.' };
  }

  const mime = [
    `From: ${auth.accountEmail}`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    body,
  ].join('\r\n');

  const raw = Buffer.from(mime, 'utf8').toString('base64url');
  const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });
  const sendJson = await sendRes.json().catch(() => null);
  if (!sendRes.ok || !sendJson?.id) {
    const apiErrMsg = String(sendJson?.error?.message || '');
    const apiReason = String(sendJson?.error?.errors?.[0]?.reason || '');
    console.error('[sendShopGmail]', { listingId, status: sendRes.status, reason: apiReason, message: apiErrMsg });
    if (/has not been used in project|is disabled/i.test(apiErrMsg) || apiReason === 'accessNotConfigured') {
      return {
        success: false,
        error: 'Gmail API is disabled in the Google Cloud project. Enable Gmail API in Google Cloud Console and retry.',
      };
    }
    if (sendRes.status === 403 || /insufficient|permission/i.test(apiErrMsg)) {
      return {
        success: false,
        error: 'Gmail send permission is missing. Disconnect and reconnect Gmail to grant send permission.',
      };
    }
    return { success: false, error: 'Gmail send failed. Please reconnect Gmail if permissions expired.' };
  }

  return {
    success: true,
    messageId: String(sendJson.id),
    from: auth.accountEmail,
    to,
    subject,
  };
}
